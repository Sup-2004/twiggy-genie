
import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../db.js";

const router = Router();

router.post("/token", async (_req: Request, res: Response) => {
  const client = await pool.connect();

  try {
    const secret = process.env.JWT_SECRET;

    if (!secret) {
      throw new Error("JWT_SECRET is missing");
    }

    // Generate a fresh evaluation user
    const email = `eval-${crypto.randomUUID()}@twiggy-genie.local`;
    const passwordHash = await bcrypt.hash(
      crypto.randomUUID(),
      10
    );

    await client.query("BEGIN");

    const userResult = await client.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email`,
      ["Evaluation User", email, passwordHash]
    );

    const user = userResult.rows[0];

    // Default evaluation preferences
    await client.query(
      `INSERT INTO user_preferences
       (user_id, city, diet, allergens, budget, jain_friendly)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [user.id, "Bengaluru", "any", [], 2000, false]
    );

    await client.query("COMMIT");

    const token = jwt.sign(
      { userId: user.id },
      secret,
      { expiresIn: "1d" }
    );

    return res.status(201).json({
      message: "Evaluation user created",
      token,
      user
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Evaluation token error:", error);

    return res.status(500).json({
      error: "Failed to create evaluation user"
    });
  } finally {
    client.release();
  }
});

export default router;
