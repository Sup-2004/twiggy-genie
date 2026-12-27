
import fs from "node:fs/promises";
import path from "node:path";
import { pool } from "./db.js";

interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function insertInBatches(
  table: "restaurants" | "dishes",
  columns: string[],
  rows: unknown[][],
  batchSize = 200
) {
  for (let start = 0; start < rows.length; start += batchSize) {
    const batch = rows.slice(start, start + batchSize);
    const values: unknown[] = [];

    const placeholders = batch.map((row, rowIndex) => {
      const rowPlaceholders = row.map((value, colIndex) => {
        values.push(value);
        return `$${rowIndex * columns.length + colIndex + 1}`;
      });

      return `(${rowPlaceholders.join(", ")})`;
    });

    const sql = `
      INSERT INTO ${table} (${columns.join(", ")})
      VALUES ${placeholders.join(", ")}
      ON CONFLICT (id) DO NOTHING
    `;

    await pool.query(sql, values);
  }
}

async function setupDatabase() {
  try {
    console.log("Starting Twiggy Genie database setup...");

    // 1. Execute database schema
    const schemaPath = path.resolve(process.cwd(), "src/schema.sql");
    const schema = await fs.readFile(schemaPath, "utf-8");

    await pool.query(schema);

    console.log("Database tables created successfully!");

    // 2. Read restaurant dataset
    const restaurantPath = path.resolve(
      process.cwd(),
      "../data/restaurants.json"
    );

    const restaurants = JSON.parse(
      await fs.readFile(restaurantPath, "utf-8")
    ) as Restaurant[];

    console.log(`Found ${restaurants.length} restaurants.`);

    // 3. Import restaurants
    const restaurantColumns = [
      "id",
      "name",
      "city",
      "cuisine",
      "description",
      "lat",
      "lng",
      "rating",
      "open_hours",
      "is_open",
      "price_band"
    ];

    const restaurantRows = restaurants.map((r) => [
      r.id,
      r.name,
      r.city,
      r.cuisine,
      r.description,
      r.lat,
      r.lng,
      r.rating,
      r.open_hours,
      r.is_open,
      r.price_band
    ]);

    await insertInBatches(
      "restaurants",
      restaurantColumns,
      restaurantRows
    );

    console.log("Restaurants imported successfully!");

    // 4. Read dish dataset
    const dishPath = path.resolve(
      process.cwd(),
      "../data/dishes.json"
    );

    const dishes = JSON.parse(
      await fs.readFile(dishPath, "utf-8")
    ) as Dish[];

    console.log(`Found ${dishes.length} dishes.`);

    // 5. Import dishes
    const dishColumns = [
      "id",
      "restaurant_id",
      "name",
      "veg_type",
      "jain_friendly",
      "spice_level",
      "allergens",
      "price",
      "prep_minutes",
      "rating"
    ];

    const dishRows = dishes.map((d) => [
      d.id,
      d.restaurant_id,
      d.name,
      d.veg_type,
      d.jain_friendly,
      d.spice_level,
      d.allergens,
      d.price,
      d.prep_minutes,
      d.rating
    ]);

    await insertInBatches("dishes", dishColumns, dishRows);

    console.log("Dishes imported successfully!");

    // 6. Verify record counts
    const restaurantCount = await pool.query(
      "SELECT COUNT(*) FROM restaurants"
    );

    const dishCount = await pool.query(
      "SELECT COUNT(*) FROM dishes"
    );

    console.log("--------------------------------");
    console.log("DATABASE IMPORT COMPLETED");
    console.log("Restaurants:", restaurantCount.rows[0].count);
    console.log("Dishes:", dishCount.rows[0].count);
    console.log("--------------------------------");

  } catch (error) {
    console.error("Database setup failed:", error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

setupDatabase();
