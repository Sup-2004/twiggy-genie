
import { Router } from "express";
import { authenticateToken, type AuthRequest } from "../middleware/auth.js";
import { runGenie } from "../agent/genie.js";

const router = Router();

router.post("/chat", authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.user?.id;
    const { message } = req.body;

    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        error: "A valid message is required",
      });
    }

    const reply = await runGenie(userId, message.trim());

    return res.json({ reply });
  } catch (error) {
    console.error("Genie chat error details:", error);

    return res.status(500).json({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

export default router;
