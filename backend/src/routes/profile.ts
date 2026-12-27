
import { Router, Response } from "express";
import { pool } from "../db.js";
import { authenticateToken, AuthRequest } from "../middleware/auth.js";

const router = Router();

// GET LOGGED-IN USER'S PROFILE
router.get("/", authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    const result = await pool.query(
      `SELECT
         u.id,
         u.name,
         u.email,
         u.address,
         p.city,
         p.diet,
         p.allergens,
         p.budget,
         p.jain_friendly
       FROM users u
       JOIN user_preferences p ON p.user_id = u.id
       WHERE u.id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Profile not found" });
    }

    return res.json({
      message: "Profile fetched successfully",
      profile: result.rows[0]
    });
  } catch (error) {
    console.error("Profile fetch error:", error);
    return res.status(500).json({ error: "Failed to fetch profile" });
  }
});

// UPDATE LOGGED-IN USER'S PROFILE
router.put("/", authenticateToken, async (req: AuthRequest, res: Response) => {
  const client = await pool.connect();

  try {
    const userId = req.user!.id;

    const {
      name,
      address,
      city,
      diet,
      allergens,
      budget,
      jain_friendly
    } = req.body;

    if (
      typeof city !== "string" ||
      !city.trim() ||
      !["any", "veg", "nonveg"].includes(diet)
    ) {
      return res.status(400).json({
        error: "Valid city and diet (any, veg, nonveg) are required"
      });
    }

    if (
      !Array.isArray(allergens) ||
      !allergens.every((item: unknown) => typeof item === "string")
    ) {
      return res.status(400).json({
        error: "Allergens must be an array of strings"
      });
    }

    if (
      budget !== null &&
      budget !== undefined &&
      (!Number.isFinite(Number(budget)) || Number(budget) < 0)
    ) {
      return res.status(400).json({ error: "Invalid budget" });
    }

    if (name !== undefined && typeof name !== "string") {
      return res.status(400).json({ error: "Invalid name" });
    }

    if (address !== undefined && address !== null &&
        typeof address !== "string") {
      return res.status(400).json({ error: "Invalid address" });
    }

    if (jain_friendly !== undefined &&
        typeof jain_friendly !== "boolean") {
      return res.status(400).json({
        error: "jain_friendly must be true or false"
      });
    }

    await client.query("BEGIN");

    await client.query(
      `UPDATE users
       SET name = COALESCE($1, name),
           address = $2
       WHERE id = $3`,
      [name ?? null, address ?? null, userId]
    );

    await client.query(
      `UPDATE user_preferences
       SET city = $1,
           diet = $2,
           allergens = $3,
           budget = $4,
           jain_friendly = $5,
           updated_at = NOW()
       WHERE user_id = $6`,
      [
        city.trim(),
        diet,
        allergens.map((item: string) => item.trim().toLowerCase()),
        budget ?? null,
        jain_friendly ?? false,
        userId
      ]
    );

    await client.query("COMMIT");

    return res.json({ message: "Profile updated successfully" });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Profile update error:", error);
    return res.status(500).json({ error: "Failed to update profile" });
  } finally {
    client.release();
  }
});

export default router;
