
import { Router, Response } from "express";
import { pool } from "../db.js";
import { authenticateToken, AuthRequest } from "../middleware/auth.js";

const router = Router();

// ADD A DISH TO CART
router.post("/items", authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const { dish_id, quantity } = req.body;

    if (
      typeof dish_id !== "string" ||
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      return res.status(400).json({
        error: "Valid dish_id and positive quantity are required"
      });
    }

    const dishResult = await pool.query(
      `SELECT d.*, r.is_open
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = $1`,
      [dish_id]
    );

    if (dishResult.rows.length === 0) {
      return res.status(404).json({ error: "Dish not found" });
    }

    if (!dishResult.rows[0].is_open) {
      return res.status(400).json({
        error: "Restaurant is currently closed"
      });
    }

    const dish = dishResult.rows[0];

    // Fetch the user's saved dietary preferences
    const preferenceResult = await pool.query(
      `SELECT diet, allergens, jain_friendly
       FROM user_preferences
       WHERE user_id = $1`,
      [userId]
    );

    if (preferenceResult.rows.length === 0) {
      return res.status(400).json({
        error: "User preferences not found"
      });
    }

    const preferences = preferenceResult.rows[0];

    // 1. Check vegetarian / non-vegetarian preference
    if (
      preferences.diet === "veg" &&
      dish.veg_type !== "veg"
    ) {
      return res.status(403).json({
        error: "Cannot add non-vegetarian food to a vegetarian user's cart"
      });
    }

    if (
      preferences.diet === "nonveg" &&
      dish.veg_type === "veg"
    ) {
      return res.status(403).json({
        error: "This user's preference is non-vegetarian only"
      });
    }

    // 2. Check Jain preference
    if (
      preferences.jain_friendly &&
      !dish.jain_friendly
    ) {
      return res.status(403).json({
        error: "This dish is not Jain-friendly"
      });
    }

    // 3. Check allergens
    const userAllergens: string[] = (
      preferences.allergens || []
    ).map((item: string) => item.trim().toLowerCase());

    const dishAllergens: string[] = (
      dish.allergens || []
    ).map((item: string) => item.trim().toLowerCase());

    const matchedAllergens = userAllergens.filter(
      allergen => dishAllergens.includes(allergen)
    );

    if (matchedAllergens.length > 0) {
      return res.status(403).json({
        error: "Dish contains allergens saved in your profile",
        blocked_allergens: matchedAllergens
      });
    }


    // Get or create the user's active cart
    let cartResult = await pool.query(
      `SELECT id FROM carts
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    let cartId: string;

    if (cartResult.rows.length === 0) {
      const newCart = await pool.query(
        `INSERT INTO carts (user_id)
         VALUES ($1) RETURNING id`,
        [userId]
      );
      cartId = newCart.rows[0].id;
    } else {
      cartId = cartResult.rows[0].id;
    }

    // A cart can contain items from only one restaurant
    const existingItems = await pool.query(
      `SELECT DISTINCT d.restaurant_id
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       WHERE ci.cart_id = $1`,
      [cartId]
    );

    if (
      existingItems.rows.length > 0 &&
      existingItems.rows[0].restaurant_id !== dish.restaurant_id
    ) {
      return res.status(400).json({
        error: "Your cart contains items from another restaurant. Clear it first."
      });
    }

    await pool.query(
      `INSERT INTO cart_items (cart_id, dish_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (cart_id, dish_id)
       DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
      [cartId, dish_id, quantity]
    );

    return res.status(201).json({
      message: "Dish added to cart",
      cart_id: cartId,
      dish: {
        id: dish.id,
        name: dish.name,
        price: dish.price,
        quantity
      }
    });
  } catch (error) {
    console.error("Add to cart error:", error);
    return res.status(500).json({ error: "Failed to add dish to cart" });
  }
});

// VIEW CART
router.get("/", authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    const cartResult = await pool.query(
      `SELECT id FROM carts
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    if (cartResult.rows.length === 0) {
      return res.json({
        items: [],
        subtotal: 0,
        total: 0
      });
    }

    const cartId = cartResult.rows[0].id;

    const itemsResult = await pool.query(
      `SELECT
         ci.dish_id,
         d.name AS dish_name,
         d.price,
         ci.quantity,
         (d.price * ci.quantity) AS item_total,
         r.id AS restaurant_id,
         r.name AS restaurant_name
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE ci.cart_id = $1`,
      [cartId]
    );

    const subtotal = itemsResult.rows.reduce(
      (sum, item) => sum + Number(item.item_total),
      0
    );

    return res.json({
      cart_id: cartId,
      items: itemsResult.rows,
      subtotal,
      total: subtotal
    });
  } catch (error) {
    console.error("View cart error:", error);
    return res.status(500).json({ error: "Failed to fetch cart" });
  }
});

// UPDATE CART ITEM QUANTITY
router.put(
  "/items/:dishId",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const dishId = String(req.params.dishId);
      const { quantity } = req.body;

      if (!Number.isInteger(quantity) || quantity <= 0) {
        return res.status(400).json({
          error: "Quantity must be a positive integer"
        });
      }

      const result = await pool.query(
        `UPDATE cart_items ci
         SET quantity = $1
         FROM carts c
         WHERE ci.cart_id = c.id
           AND c.user_id = $2
           AND c.status = 'active'
           AND ci.dish_id = $3
         RETURNING ci.dish_id, ci.quantity`,
        [quantity, userId, dishId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "Cart item not found"
        });
      }

      return res.json({
        message: "Cart quantity updated",
        item: result.rows[0]
      });
    } catch (error) {
      console.error("Update cart error:", error);
      return res.status(500).json({
        error: "Failed to update cart quantity"
      });
    }
  }
);

// CLEAR ENTIRE CART
router.delete(
  "/",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.id;

      const result = await pool.query(
        `UPDATE carts
         SET status = 'cleared',
             updated_at = NOW()
         WHERE user_id = $1
           AND status = 'active'
         RETURNING id`,
        [userId]
      );

      return res.json({
        message: "Cart cleared successfully",
        cleared_carts: result.rowCount
      });
    } catch (error) {
      console.error("Clear cart error:", error);
      return res.status(500).json({
        error: "Failed to clear cart"
      });
    }
  }
);

// REMOVE A DISH FROM CART
router.delete("/items/:dishId", authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const dishId = String(req.params.dishId);

    const result = await pool.query(
      `DELETE FROM cart_items ci
       USING carts c
       WHERE ci.cart_id = c.id
         AND c.user_id = $1
         AND c.status = 'active'
         AND ci.dish_id = $2
       RETURNING ci.dish_id`,
      [userId, dishId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Cart item not found" });
    }

    return res.json({ message: "Dish removed from cart" });
  } catch (error) {
    console.error("Remove cart item error:", error);
    return res.status(500).json({ error: "Failed to remove cart item" });
  }
});

export default router;
