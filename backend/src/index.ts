import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer } from "./mcp.js";
import { authenticateToken, type AuthRequest } from "./middleware/auth.js";
import authRoutes from "./routes/auth.js";
import genieRoutes from "./routes/genie.js";
import cartRoutes from "./routes/cart.js";
import evalRoutes from "./routes/eval.js";
import orderRoutes from "./routes/orders.js";
import express from "express";
import profileRoutes from "./routes/profile.js";
import cors from "cors";
import dotenv from "dotenv";
import { pool } from "./db.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/genie", genieRoutes);
app.use("/api/eval", evalRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/orders", orderRoutes);

// Health check
app.get("/api/health", (_req, res) => {
  res.json({
    status: "OK",
    service: "Twiggy Genie Backend"
  });
});

// Search restaurants   
app.get("/api/restaurants", async (req, res) => {
  try {
    const { city, cuisine, name } = req.query;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (city) {
      values.push(String(city));
      conditions.push(`city ILIKE $${values.length}`);
    }

    if (cuisine) {
      values.push(`%${String(cuisine)}%`);
      conditions.push(`cuisine ILIKE $${values.length}`);
    }

    if (name) {
      values.push(`%${String(name)}%`);
      conditions.push(`name ILIKE $${values.length}`);
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const result = await pool.query(
      `SELECT * FROM restaurants
       ${whereClause}
       ORDER BY rating DESC
       LIMIT 50`,
      values
    );

    res.json({
      count: result.rowCount,
      restaurants: result.rows
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to search restaurants" });
  }
});

// Get restaurant menu
app.get("/api/restaurants/:id/menu", async (req, res) => {
  try {
    const { id } = req.params;

    const restaurant = await pool.query(
      "SELECT * FROM restaurants WHERE id = $1",
      [id]
    );

    if (restaurant.rows.length === 0) {
      return res.status(404).json({
        error: "Restaurant not found"
      });
    }

    const menu = await pool.query(
      `SELECT * FROM dishes
       WHERE restaurant_id = $1
       ORDER BY rating DESC`,
      [id]
    );

    res.json({
      restaurant: restaurant.rows[0],
      count: menu.rowCount,
      dishes: menu.rows
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to fetch menu" });
  }
});

// Search dishes with dietary and allergy filters
app.get("/api/dishes", async (req, res) => {
  try {
    const {
      city,
      diet,
      jain,
      maxPrice,
      maxPrepTime,
      excludeAllergens,
      spiceLevel
    } = req.query;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (city) {
      values.push(String(city));
      conditions.push(
        `r.city ILIKE $${values.length}`
      );
    }

    if (diet && diet !== "any") {
      if (diet === "veg") {
        conditions.push(`d.veg_type = 'veg'`);
      } else if (diet === "nonveg") {
        conditions.push(`d.veg_type = 'nonveg'`);
      } else {
        return res.status(400).json({
          error: "Unsupported diet filter"
        });
      }
    }

    if (jain === "true") {
      conditions.push(`d.jain_friendly = TRUE`);
    }

    if (maxPrice) {
      const price = Number(maxPrice);

      if (!Number.isFinite(price) || price < 0) {
        return res.status(400).json({
          error: "Invalid maxPrice"
        });
      }

      values.push(price);
      conditions.push(`d.price <= $${values.length}`);
    }

    if (maxPrepTime) {
      const time = Number(maxPrepTime);

      if (!Number.isFinite(time) || time < 0) {
        return res.status(400).json({
          error: "Invalid maxPrepTime"
        });
      }

      values.push(time);
      conditions.push(`d.prep_minutes <= $${values.length}`);
    }

    if (spiceLevel) {
      const spice = Number(spiceLevel);

      if (!Number.isInteger(spice) || spice < 1 || spice > 5) {
        return res.status(400).json({
          error: "spiceLevel must be between 1 and 5"
        });
      }

      values.push(spice);
      conditions.push(`d.spice_level <= $${values.length}`);
    }

    if (excludeAllergens) {
      const allergens = String(excludeAllergens)
        .split(",")
        .map(a => a.trim().toLowerCase())
        .filter(Boolean);

      if (allergens.length > 0) {
        values.push(allergens);
        conditions.push(`
          NOT EXISTS (
            SELECT 1
            FROM unnest(d.allergens) AS allergen
            WHERE LOWER(allergen) = ANY($${values.length}::text[])
          )
        `);
      }
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const result = await pool.query(
      `
      SELECT
        d.*,
        r.name AS restaurant_name,
        r.city,
        r.cuisine
      FROM dishes d
      JOIN restaurants r ON r.id = d.restaurant_id
      ${whereClause}
      ORDER BY d.rating DESC
      LIMIT 100
      `,
      values
    );

    res.json({
      count: result.rowCount,
      filters: req.query,
      dishes: result.rows
    });

  } catch (error) {
    console.error("Dish search error:", error);
    res.status(500).json({
      error: "Failed to search dishes"
    });
  }
});

// MCP Streamable HTTP endpoint
app.all(
  "/mcp",
  authenticateToken,
  async (req: AuthRequest, res) => {
    try {
      const userId = req.user?.id;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized"
        });
      }

      // Create a user-specific MCP server
      const mcpServer = createMcpServer(userId);

      // Create a fresh stateless transport for this request
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined
      });

      // Connect MCP server to transport
      await mcpServer.connect(transport);

      // Handle the incoming MCP request
      await transport.handleRequest(req, res, req.body);

    } catch (error) {
      console.error("MCP endpoint error:", error);

      if (!res.headersSent) {
        res.status(500).json({
          error: "MCP request failed"
        });
      }
    }
  }
);

app.listen(Number(PORT), "0.0.0.0", ()=> {
  console.log(`Twiggy Genie backend running on port ${PORT}`);
});
