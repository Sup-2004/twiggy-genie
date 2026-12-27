
import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../db.js";

const router = Router();

function createToken(userId: string): string {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET is missing");
  }

  return jwt.sign({ userId }, secret, {
    expiresIn: "1d"
  });
}

// REGISTER
router.post("/register", async (req: Request, res: Response) => {
  try {
    const {
      name,
      email,
      password,
      address,
      city,
      diet,
      allergens,
      budget,
      jain_friendly
    } = req.body;

    if (!name || !email || !password || !city) {
      return res.status(400).json({
        error: "Name, email, password and city are required"
      });
    }

    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({
        error: "Password must contain at least 8 characters"
      });
    }

    if (typeof name !== "string" || typeof email !== "string" ||
        typeof city !== "string") {
      return res.status(400).json({
        error: "Invalid registration details"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const validDiets = ["any", "veg", "nonveg"];

    if (diet !== undefined && !validDiets.includes(diet)) {
      return res.status(400).json({ error: "Invalid diet preference" });
    }

    if (allergens !== undefined &&
        (!Array.isArray(allergens) ||
         !allergens.every((a: unknown) => typeof a === "string"))) {
      return res.status(400).json({ error: "Allergens must be an array of strings" });
    }

    if (budget !== undefined && budget !== null &&
        (!Number.isFinite(Number(budget)) || Number(budget) < 0)) {
      return res.status(400).json({ error: "Invalid budget" });
    }

    const existing = await pool.query(
      "SELECT id FROM users WHERE email = $1",
      [normalizedEmail]
    );

    if (existing.rows.length > 0) {
      return res.status(409).json({
        error: "Email already registered"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const userResult = await client.query(
        `INSERT INTO users (name, email, password_hash, address)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, email, address`,
        [name.trim(), normalizedEmail, passwordHash, address ?? null]
      );

      const user = userResult.rows[0];

      await client.query(
        `INSERT INTO user_preferences
         (user_id, city, diet, allergens, budget, jain_friendly)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          user.id,
          city.trim(),
          diet ?? "any",
          allergens ?? [],
          budget ?? null,
          jain_friendly === true
        ]
      );

      await client.query("COMMIT");

      const token = createToken(user.id);

      return res.status(201).json({
        message: "Registration successful",
        token,
        user
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Registration error:", error);
    return res.status(500).json({
      error: "Registration failed"
    });
  }
});

// LOGIN
router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({
        error: "Valid email and password are required"
      });
    }

    const result = await pool.query(
      `SELECT id, name, email, password_hash, address
       FROM users WHERE email = $1`,
      [email.trim().toLowerCase()]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: "Invalid email or password"
      });
    }

    const user = result.rows[0];

    const passwordMatches = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        error: "Invalid email or password"
      });
    }

    const token = createToken(user.id);

    return res.json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        address: user.address
      }
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      error: "Login failed"
    });
  }
});

export default router;
