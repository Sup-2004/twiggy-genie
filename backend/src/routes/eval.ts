
import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { pool } from "../db.js";

const router = Router();

router.post("/token", async (req: Request, res: Response) => {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    return res.status(500).json({
      error: "Authentication configuration error"
    });
  }

  // Accept either a direct profile or { profile: {...} }.
  const suppliedProfile =
    req.body?.profile &&
    typeof req.body.profile === "object" &&
    !Array.isArray(req.body.profile)
      ? req.body.profile
      : req.body;

  const profile =
    suppliedProfile && typeof suppliedProfile === "object"
      ? suppliedProfile
      : {};

  const city =
    typeof profile.city === "string" && profile.city.trim()
      ? profile.city.trim()
      : "Bengaluru";

  const requestedDiet =
    typeof profile.diet === "string"
      ? profile.diet.toLowerCase().trim()
      : "any";

  const validDiets = [
    "any",
    "veg",
    "jain",
    "eggetarian",
    "nonveg"
  ];

  if (!validDiets.includes(requestedDiet)) {
    return res.status(400).json({
      error: "Invalid diet preference"
    });
  }

  const allergens = profile.allergens ?? [];

  if (
    !Array.isArray(allergens) ||
    !allergens.every(
      (item: unknown) => typeof item === "string"
    )
  ) {
    return res.status(400).json({
      error: "Allergens must be an array of strings"
    });
  }

  const budget =
    profile.budget === undefined ? 2000 : profile.budget;

  if (
    budget !== null &&
    (!Number.isFinite(Number(budget)) || Number(budget) < 0)
  ) {
    return res.status(400).json({
      error: "Invalid budget"
    });
  }

  // Jain is stored as vegetarian plus the Jain flag.
  const storedDiet =
    requestedDiet === "jain" ? "veg" : requestedDiet;

  const jainFriendly =
    requestedDiet === "jain" ||
    profile.jain_friendly === true;

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    const email =
      `eval-${randomUUID()}@twiggy-genie.local`;

    const passwordHash = await bcrypt.hash(
      randomUUID(),
      10
    );

    await client.query("BEGIN");
    transactionStarted = true;

    const userResult = await client.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email`,
      ["Evaluation User", email, passwordHash]
    );

    const user = userResult.rows[0];

    await client.query(
      `INSERT INTO user_preferences
       (user_id, city, diet, allergens, budget, jain_friendly)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        user.id,
        city,
        storedDiet,
        allergens.map((item: string) =>
          item.trim().toLowerCase()
        ),
        budget,
        jainFriendly
      ]
    );

    await client.query("COMMIT");
    transactionStarted = false;

    const token = jwt.sign(
      { userId: user.id },
      secret,
      { expiresIn: "1d" }
    );

    return res.status(201).json({
      message: "Evaluation user created",
      token,
      user,
      profile: {
        city,
        diet: requestedDiet,
        allergens,
        budget,
        jain_friendly: jainFriendly
      }
    });
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
    }

    console.error("Evaluation token error:", error);

    return res.status(500).json({
      error: "Failed to create evaluation user"
    });
  } finally {
    client.release();
  }
});

export default router;
