
import { Router, Response } from "express";
import { pool } from "../db.js";
import {
  authenticateToken,
  AuthRequest
} from "../middleware/auth.js";

const router = Router();

const DELIVERY_FEE = 30;
const TRAVEL_MINUTES = 20;

// =====================================================
// 1. PREVIEW ORDER
// POST /api/orders/preview
// =====================================================

router.post(
  "/preview",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.id;

      const cartResult = await pool.query(
        `SELECT
            c.id AS cart_id,
            ci.dish_id,
            ci.quantity,
            d.name AS dish_name,
            d.price,
            d.veg_type,
            d.jain_friendly,
            d.prep_minutes,
            d.restaurant_id,
            r.name AS restaurant_name,
            r.is_open
         FROM carts c
         JOIN cart_items ci ON ci.cart_id = c.id
         JOIN dishes d ON d.id = ci.dish_id
         JOIN restaurants r ON r.id = d.restaurant_id
         WHERE c.user_id = $1
           AND c.status = 'active'
         ORDER BY ci.created_at`,
        [userId]
      );

      if (cartResult.rows.length === 0) {
        return res.status(400).json({
          error: "Your cart is empty"
        });
      }

      const items = cartResult.rows;

      const restaurantIds = [
        ...new Set(items.map((item: any) => item.restaurant_id))
      ];

      if (restaurantIds.length !== 1) {
        return res.status(400).json({
          error: "Please order from one restaurant at a time"
        });
      }

      const restaurant = items[0];

      if (!restaurant.is_open) {
        return res.status(400).json({
          error: "Restaurant is currently closed"
        });
      }

// Fetch user's dietary preferences
const profileResult = await pool.query(
  `SELECT diet, allergens, jain_friendly
   FROM user_preferences
   WHERE user_id = $1`,
  [userId]
);

const profile = profileResult.rows[0];

if (!profile) {
  return res.status(400).json({
    error: "User preferences not found"
  });
}

// Normalize allergen names (milk and dairy are equivalent)
const normalizeAllergen = (allergen: string): string => {
  const value = allergen.trim().toLowerCase();

  const aliases: Record<string, string> = {
    milk: "milk",
    dairy: "milk"
  };

  return aliases[value] || value;
};

const blockedAllergens: string[] = (
  profile.allergens || []
).map(normalizeAllergen);

// Validate every cart item
for (const item of items) {
  // Vegetarian restriction
  if (
    profile.diet === "veg" &&
    item.veg_type !== "veg"
  ) {
    return res.status(400).json({
      error: `Dish ${item.dish_name} does not meet your vegetarian preference`
    });
  }

  // Jain restriction
  if (
    profile.jain_friendly === true &&
    item.jain_friendly !== true
  ) {
    return res.status(400).json({
      error: `Dish ${item.dish_name} is not Jain-friendly`
    });
  }

  // Allergen restriction
  const dishResult = await pool.query(
    `SELECT allergens
     FROM dishes
     WHERE id = $1`,
    [item.dish_id]
  );

  const dishAllergens: string[] = (
    dishResult.rows[0]?.allergens || []
  );

  const matchedAllergens = dishAllergens.filter(
    (allergen: string) =>
      blockedAllergens.includes(normalizeAllergen(allergen))
  );

  if (matchedAllergens.length > 0) {
    return res.status(400).json({
      error: `Dish contains allergens saved in your profile: ${matchedAllergens.join(", ")}`
    });
  }
}

      const subtotal = items.reduce(
        (sum: number, item: any) =>
          sum + Number(item.price) * Number(item.quantity),
        0
      );

      const total = subtotal + DELIVERY_FEE;

      const prepMinutes = Math.max(
        ...items.map((item: any) =>
          Number(item.prep_minutes || 0)
        )
      );

      const etaMinutes = prepMinutes + TRAVEL_MINUTES;

      // Save confirmation ID for 10 minutes
      const confirmationResult = await pool.query(
        `INSERT INTO order_confirmations
          (user_id, cart_id, total, expires_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')
         RETURNING id, expires_at`,
        [userId, restaurant.cart_id, total]
      );

      const confirmation = confirmationResult.rows[0];

      return res.json({
        message: "Order preview generated",
        restaurant: restaurant.restaurant_name,
        items: items.map((item: any) => ({
          dish_id: item.dish_id,
          dish_name: item.dish_name,
          quantity: Number(item.quantity),
          unit_price: Number(item.price),
          item_total:
            Number(item.price) * Number(item.quantity)
        })),
        subtotal,
        delivery_fee: DELIVERY_FEE,
        total,
        eta_minutes: etaMinutes,
        confirmation_id: confirmation.id,
        confirmation_expires_at: confirmation.expires_at,
        requires_confirmation: true
      });

    } catch (error) {
      console.error("Order preview error:", error);

      return res.status(500).json({
        error: "Failed to preview order"
      });
    }
  }
);

// =====================================================
// 2. PLACE ORDER
// POST /api/orders/place
// =====================================================

router.post(
  "/place",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    const client = await pool.connect();
    let transactionStarted = false;

    try {
      const userId = req.user!.id;

      const { confirmation_id, delivery_address } = req.body;

      if (
        typeof confirmation_id !== "string" ||
        typeof delivery_address !== "string" ||
        !delivery_address.trim()
      ) {
        return res.status(400).json({
          error: "Valid confirmation_id and delivery_address are required"
        });
      }

      await client.query("BEGIN");
      transactionStarted = true;

      // Validate confirmation
      const confirmationResult = await client.query(
        `SELECT *
         FROM order_confirmations
         WHERE id = $1 AND user_id = $2
         FOR UPDATE`,
        [confirmation_id, userId]
      );

      if (confirmationResult.rows.length === 0) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(404).json({
          error: "Invalid confirmation ID"
        });
      }

      const confirmation = confirmationResult.rows[0];

      if (confirmation.used_at) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(409).json({
          error: "Confirmation ID already used"
        });
      }

      if (
        new Date(confirmation.expires_at).getTime() <= Date.now()
      ) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error: "Confirmation expired. Please preview again."
        });
      }

      // Fetch confirmed cart
      const cartResult = await client.query(
        `SELECT
            c.id AS cart_id,
            c.status AS cart_status,
            ci.dish_id,
            ci.quantity,
            d.name AS dish_name,
            d.price,
            d.prep_minutes,
            d.restaurant_id,
            r.name AS restaurant_name,
            r.is_open
         FROM carts c
         JOIN cart_items ci ON ci.cart_id = c.id
         JOIN dishes d ON d.id = ci.dish_id
         JOIN restaurants r ON r.id = d.restaurant_id
         WHERE c.id = $1 AND c.user_id = $2
         FOR UPDATE OF c, ci`,
        [confirmation.cart_id, userId]
      );

      if (cartResult.rows.length === 0) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error: "Confirmed cart is empty or unavailable"
        });
      }

      const items = cartResult.rows;

      if (items[0].cart_status !== "active") {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error: "Cart is no longer active"
        });
      }

      const restaurantIds = [
        ...new Set(items.map((item: any) => item.restaurant_id))
      ];

      if (restaurantIds.length !== 1) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error: "All items must belong to one restaurant"
        });
      }

      const restaurant = items[0];

      if (!restaurant.is_open) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error: "Restaurant is currently closed"
        });
      }

      // Recalculate total
      const subtotal = items.reduce(
        (sum: number, item: any) =>
          sum + Number(item.price) * Number(item.quantity),
        0
      );

      const total = subtotal + DELIVERY_FEE;

      if (
        Math.abs(total - Number(confirmation.total)) > 0.001
      ) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(409).json({
          error: "Cart total changed. Please preview again."
        });
      }

      const prepMinutes = Math.max(
        ...items.map((item: any) =>
          Number(item.prep_minutes || 0)
        )
      );

      const etaMinutes = prepMinutes + TRAVEL_MINUTES;

      // Create order
      const orderResult = await client.query(
        `INSERT INTO orders
          (user_id, restaurant_id, status, subtotal,
           delivery_fee, total, eta_minutes, delivery_address)
         VALUES ($1, $2, 'placed', $3, $4, $5, $6, $7)
         RETURNING id, status, total, eta_minutes, created_at`,
        [
          userId,
          restaurant.restaurant_id,
          subtotal,
          DELIVERY_FEE,
          total,
          etaMinutes,
          delivery_address.trim()
        ]
      );

      const order = orderResult.rows[0];

      // Save order items
      for (const item of items) {
        await client.query(
          `INSERT INTO order_items
            (order_id, dish_id, dish_name, quantity, unit_price)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            order.id,
            item.dish_id,
            item.dish_name,
            item.quantity,
            item.price
          ]
        );
      }

      // Mark confirmation as used
      await client.query(
        `UPDATE order_confirmations
         SET used_at = NOW()
         WHERE id = $1`,
        [confirmation_id]
      );

      // Close cart
      await client.query(
        `UPDATE carts
         SET status = 'checked_out', updated_at = NOW()
         WHERE id = $1`,
        [confirmation.cart_id]
      );

      await client.query("COMMIT");
      transactionStarted = false;

      return res.status(201).json({
        message: "Order placed successfully",
        order: {
          order_id: order.id,
          restaurant: restaurant.restaurant_name,
          status: order.status,
          subtotal,
          delivery_fee: DELIVERY_FEE,
          total: Number(order.total),
          eta_minutes: order.eta_minutes,
          delivery_address: delivery_address.trim(),
          created_at: order.created_at
        },
        items: items.map((item: any) => ({
          dish_id: item.dish_id,
          dish_name: item.dish_name,
          quantity: Number(item.quantity),
          unit_price: Number(item.price),
          item_total:
            Number(item.price) * Number(item.quantity)
        }))
      });

    } catch (error) {
      if (transactionStarted) {
        await client.query("ROLLBACK");
      }

      console.error("Place order error:", error);

      return res.status(500).json({
        error: "Failed to place order"
      });

    } finally {
      client.release();
    }
  }
);

// GET LATEST ORDER
// GET /api/orders/latest

router.get(
  "/latest",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.id;

      const result = await pool.query(
        `SELECT
           o.id AS order_id,
           o.status,
           o.subtotal,
           o.delivery_fee,
           o.total,
           o.eta_minutes,
           o.created_at,
           r.name AS restaurant_name
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.user_id = $1
         ORDER BY o.created_at DESC
         LIMIT 1`,
        [userId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "No orders found"
        });
      }

      return res.json({
        order: result.rows[0]
      });

    } catch (error) {
      console.error("Latest order error:", error);

      return res.status(500).json({
        error: "Failed to fetch latest order"
      });
    }
  }
);

// =====================================================
// 3. TRACK ORDER
// GET /api/orders/:id
// =====================================================

router.get(
  "/:id",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const orderId = String(req.params.id);

      const orderResult = await pool.query(
        `SELECT
            o.id AS order_id,
            o.status,
            o.subtotal,
            o.delivery_fee,
            o.total,
            o.eta_minutes,
            o.delivery_address,
            o.created_at,
            o.updated_at,
            r.name AS restaurant_name,
            r.city AS restaurant_city
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.id = $1 AND o.user_id = $2`,
        [orderId, userId]
      );

      if (orderResult.rows.length === 0) {
        return res.status(404).json({
          error: "Order not found"
        });
      }

      const itemsResult = await pool.query(
        `SELECT
            dish_id,
            dish_name,
            quantity,
            unit_price,
            quantity * unit_price AS item_total
         FROM order_items
         WHERE order_id = $1`,
        [orderId]
      );

      return res.json({
        order: orderResult.rows[0],
        items: itemsResult.rows
      });

    } catch (error) {
      console.error("Track order error:", error);

      return res.status(500).json({
        error: "Failed to track order"
      });
    }
  }
);

// =====================================================
// 4. CANCEL ORDER
// POST /api/orders/:id/cancel
// =====================================================

router.post(
  "/:id/cancel",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const orderId = String(req.params.id);

      const result = await pool.query(
        `UPDATE orders
         SET status = 'cancelled', updated_at = NOW()
         WHERE id = $1
           AND user_id = $2
           AND status = 'placed'
         RETURNING id, status, total, updated_at`,
        [orderId, userId]
      );

      if (result.rows.length === 0) {
        const existing = await pool.query(
          `SELECT id, status
           FROM orders
           WHERE id = $1 AND user_id = $2`,
          [orderId, userId]
        );

        if (existing.rows.length === 0) {
          return res.status(404).json({
            error: "Order not found"
          });
        }

        return res.status(400).json({
          error: "This order cannot be cancelled",
          current_status: existing.rows[0].status,
          allowed_status: "placed"
        });
      }

      return res.json({
        message: "Order cancelled successfully",
        order: result.rows[0]
      });

    } catch (error) {
      console.error("Cancel order error:", error);

      return res.status(500).json({
        error: "Failed to cancel order"
      });
    }
  }
);
// TRACK ORDER
router.get(
  "/:orderId/track",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const orderId = String(req.params.orderId);

      const result = await pool.query(
        `SELECT o.id AS order_id,
                o.status,
                o.subtotal,
                o.delivery_fee,
                o.total,
                o.eta_minutes,
                o.delivery_address,
                o.created_at,
                o.updated_at,
                r.name AS restaurant_name
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.id = $1 AND o.user_id = $2`,
        [orderId, userId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "Order not found"
        });
      }

      const order = result.rows[0];

      const items = await pool.query(
        `SELECT dish_id, dish_name, quantity, unit_price
         FROM order_items
         WHERE order_id = $1`,
        [orderId]
      );

      return res.json({
        message: "Order tracking details fetched",
        order,
        items: items.rows
      });
    } catch (error) {
      console.error("Track order error:", error);
      return res.status(500).json({
        error: "Failed to track order"
      });
    }
  }
);
// CANCEL ORDER
router.post(
  "/:orderId/cancel",
  authenticateToken,
  async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const orderId = String(req.params.orderId);

      const result = await pool.query(
        `UPDATE orders
         SET status = 'cancelled',
             updated_at = NOW()
         WHERE id = $1
           AND user_id = $2
           AND status IN ('placed', 'confirmed')
         RETURNING id, status, updated_at`,
        [orderId, userId]
      );

      if (result.rows.length === 0) {
        return res.status(400).json({
          error: "Order cannot be cancelled. It may not exist or may already be processing."
        });
      }

      return res.json({
        message: "Order cancelled successfully",
        order: result.rows[0]
      });
    } catch (error) {
      console.error("Cancel order error:", error);
      return res.status(500).json({
        error: "Failed to cancel order"
      });
    }
  }
);
export default router;
