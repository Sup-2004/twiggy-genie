
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { pool } from "./db.js";

export function createMcpServer(userId: string) {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0"
  });

  // TOOL 1: Search restaurants
  
server.registerTool(
  "search_restaurants",
  {
    description:
      "Search restaurants in the authenticated user's saved city by cuisine or restaurant name.",
    inputSchema: {
      city: z.string().optional(),
      cuisine: z.string().optional(),
      name: z.string().optional()
    }
  },
  async ({ cuisine, name }) => {
    try {
      // Always retrieve the authenticated user's saved city.
      const profileResult = await pool.query(
        `SELECT city
         FROM user_preferences
         WHERE user_id = $1`,
        [userId]
      );

      if (profileResult.rows.length === 0) {
        return {
          content: [{
            type: "text",
            text: "User profile not found. Please update your profile."
          }],
          isError: true
        };
      }

      const savedCity = profileResult.rows[0].city;

      const conditions: string[] = [];
      const values: string[] = [];

      values.push(savedCity);
      conditions.push(`city ILIKE $${values.length}`);

      if (cuisine) {
        values.push(`%${cuisine}%`);
        conditions.push(`cuisine ILIKE $${values.length}`);
      }

      if (name) {
        values.push(`%${name}%`);
        conditions.push(`name ILIKE $${values.length}`);
      }

      const result = await pool.query(
        `SELECT id, name, city, cuisine, rating, price_band, is_open
         FROM restaurants
         WHERE ${conditions.join(" AND ")}
         ORDER BY rating DESC
         LIMIT 20`,
        values
      );
      console.log("Saved city:", savedCity);
      console.log("SQL parameters:", values);
      console.log("Restaurants found:", result.rows);

      return {
        content: [{
          type: "text",
          text: JSON.stringify(result.rows, null, 2)
        }]
      };
    } catch (error) {
      console.error("MCP restaurant search error:", error);
      return {
        content: [{
          type: "text",
          text: "Failed to search restaurants."
        }],
        isError: true
      };
    }
  }
);


  // TOOL 2: Get restaurant menu
  server.registerTool(
    "get_menu",
    {
      description: "Get all dishes available at a restaurant.",
      inputSchema: {
        restaurant_id: z.string()
      }
    },
    async ({ restaurant_id }) => {
      try {
        const restaurant = await pool.query(
          `SELECT id, name, city, cuisine, is_open
           FROM restaurants
           WHERE id = $1`,
          [restaurant_id]
        );

        if (restaurant.rows.length === 0) {
          return {
            content: [{
              type: "text",
              text: "Restaurant not found."
            }],
            isError: true
          };
        }

        const preferences = await pool.query(
  `SELECT diet, allergens, jain_friendly
   FROM user_preferences
   WHERE user_id = $1`,
  [userId]
);

if (preferences.rows.length === 0) {
  return {
    content: [{
      type: "text",
      text: "User preferences not found."
    }],
    isError: true
  };
}

const { diet, allergens, jain_friendly } = preferences.rows[0];
const normalizedAllergens = allergens.flatMap((allergen: string) => {
  const value = allergen.toLowerCase().trim();

  if (value === "milk" || value === "dairy") {
    return ["milk", "dairy"];
  }

  return [value];
});

const dishes = await pool.query(
  `SELECT id, name, veg_type, jain_friendly,
          spice_level, allergens, price, prep_minutes, rating
   FROM dishes
   WHERE restaurant_id = $1
     AND (
       $2 = 'any'
       OR ($2 = 'veg' AND veg_type = 'veg')
       OR ($2 = 'nonveg')
     )
     AND ($3::boolean = FALSE OR jain_friendly = TRUE)
     AND NOT (allergens && $4::text[])
   ORDER BY rating DESC`,
  [restaurant_id, diet, jain_friendly, normalizedAllergens]
  
);
        console.log("Filtered Jain menu:", dishes.rows);
        console.log("Menu restaurant:", restaurant.rows[0].name);
        console.log("Menu dishes:", dishes.rows);

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              restaurant: restaurant.rows[0],
              dishes: dishes.rows
            }, null, 2)
          }]
        };
      } catch (error) {
        console.error("MCP menu error:", error);
        return {
          content: [{
            type: "text",
            text: "Failed to fetch restaurant menu."
          }],
          isError: true
        };
      }
    }
  );

  // TOOL 3: Add dish to cart
  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add a dish to the authenticated user's cart. Enforces dietary preferences and allergy restrictions.",
      inputSchema: {
        dish_id: z.string(),
        quantity: z.number().int().min(1).max(20)
      }
    },
    async ({ dish_id, quantity }) => {
      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Fetch dish and restaurant
        const dishResult = await client.query(
          `SELECT d.*, r.name AS restaurant_name, r.is_open
           FROM dishes d
           JOIN restaurants r ON r.id = d.restaurant_id
           WHERE d.id = $1`,
          [dish_id]
        );

        if (dishResult.rows.length === 0) {
          await client.query("ROLLBACK");
          return {
            content: [{ type: "text", text: "Dish not found." }],
            isError: true
          };
        }

        const dish = dishResult.rows[0];

        if (!dish.is_open) {
          await client.query("ROLLBACK");
          return {
            content: [{ type: "text", text: "Restaurant is closed." }],
            isError: true
          };
        }

        // Fetch the authenticated user's preferences
        const profileResult = await client.query(
            `SELECT diet, allergens, jain_friendly
            FROM user_preferences
            WHERE user_id = $1`,
            [userId]
        );
        const profile = profileResult.rows[0];

        if (!profile) {
          await client.query("ROLLBACK");
          return {
            content: [{
              type: "text",
              text: "Please complete your food preferences first."
            }],
            isError: true
          };
        }

        // Enforce vegetarian preference
        if (
          profile.diet === "veg" &&
          dish.veg_type !== "veg"
        ) {
          await client.query("ROLLBACK");
          return {
            content: [{
              type: "text",
              text: "Cannot add non-vegetarian food to a vegetarian user's cart."
            }],
            isError: true
          };
        }

        // Enforce Jain preference
        // Enforce Jain preference
        if (
            profile.jain_friendly === true &&
            !dish.jain_friendly
        ) {
            await client.query("ROLLBACK");
            return {
                content: [{
                    type: "text",
                    text: "This dish is not Jain-friendly according to your saved preferences."
                }],
                isError: true
            };
        }

        // Enforce allergy restrictions
        const blockedAllergens: string[] =
  profile.allergens || [];

const dishAllergens: string[] =
  dish.allergens || [];

// Normalize equivalent allergen names
const normalizeAllergen = (allergen: string): string => {
  const value = allergen.trim().toLowerCase();

  const aliases: Record<string, string> = {
    milk: "milk",
    dairy: "milk"
  };

  return aliases[value] || value;
};

const normalizedBlockedAllergens =
  blockedAllergens.map(normalizeAllergen);

const matchedAllergens = dishAllergens.filter(
  (allergen: string) =>
    normalizedBlockedAllergens.includes(
      normalizeAllergen(allergen)
    )
);

if (matchedAllergens.length > 0) {
  await client.query("ROLLBACK");

  return {
    content: [{
      type: "text",
      text: `Dish contains allergens saved in your profile: ${matchedAllergens.join(", ")}`
    }],
    isError: true
  };
}

        // Find or create active cart
        let cartResult = await client.query(
          `SELECT id FROM carts
           WHERE user_id = $1 AND status = 'active'
           ORDER BY created_at DESC
           LIMIT 1`,
          [userId]
        );

        let cartId: string;

        if (cartResult.rows.length === 0) {
          const newCart = await client.query(
            `INSERT INTO carts (user_id, status)
             VALUES ($1, 'active')
             RETURNING id`,
            [userId]
          );

          cartId = newCart.rows[0].id;
        } else {
          cartId = cartResult.rows[0].id;
        }

        // Add item or increase existing quantity
        await client.query(
          `INSERT INTO cart_items (cart_id, dish_id, quantity)
           VALUES ($1, $2, $3)
           ON CONFLICT (cart_id, dish_id)
           DO UPDATE SET quantity =
             cart_items.quantity + EXCLUDED.quantity`,
          [cartId, dish_id, quantity]
        );

        await client.query("COMMIT");

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              message: "Dish added to cart successfully.",
              cart_id: cartId,
              dish: dish.name,
              quantity
            }, null, 2)
          }]
        };
      } catch (error) {
        await client.query("ROLLBACK");
        console.error("MCP add to cart error:", error);

        return {
          content: [{
            type: "text",
            text: "Failed to add dish to cart."
          }],
          isError: true
        };
      } finally {
        client.release();
      }
    }
  );

  // TOOL 4: View cart
  server.registerTool(
    "view_cart",
    {
      description:
        "View the authenticated user's active cart, including dishes, quantities and total price.",
      inputSchema: {}
    },
    async () => {
      try {
        const result = await pool.query(
          `SELECT
             c.id AS cart_id,
             ci.dish_id,
             d.name AS dish_name,
             d.price,
             ci.quantity,
             (d.price * ci.quantity) AS item_total,
             r.id AS restaurant_id,
             r.name AS restaurant_name
           FROM carts c
           JOIN cart_items ci ON ci.cart_id = c.id
           JOIN dishes d ON d.id = ci.dish_id
           JOIN restaurants r ON r.id = d.restaurant_id
           WHERE c.user_id = $1
             AND c.status = 'active'
           ORDER BY ci.created_at`,
          [userId]
        );

        if (result.rows.length === 0) {
          return {
            content: [{
              type: "text",
              text: "Your cart is currently empty."
            }]
          };
        }

        const restaurantIds = [
          ...new Set(
            result.rows.map((item: any) => item.restaurant_id)
          )
        ];

        const subtotal = result.rows.reduce(
          (sum: number, item: any) =>
            sum + Number(item.item_total),
          0
        );

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              cart_id: result.rows[0].cart_id,
              restaurant: result.rows[0].restaurant_name,
              multiple_restaurants: restaurantIds.length > 1,
              items: result.rows.map((item: any) => ({
                dish_id: item.dish_id,
                dish_name: item.dish_name,
                quantity: Number(item.quantity),
                unit_price: Number(item.price),
                item_total: Number(item.item_total)
              })),
              subtotal,
              item_count: result.rows.length
            }, null, 2)
          }]
        };
      } catch (error) {
        console.error("MCP view cart error:", error);

        return {
          content: [{
            type: "text",
            text: "Failed to retrieve your cart."
          }],
          isError: true
        };
      }
    }
  );

  // TOOL 5: Preview order and generate confirmation ID
  
  // TOOL 5: Preview order and generate confirmation ID
  server.registerTool(
    "preview_order",
    {
      description:
        "Generate an order preview. If the total exceeds INR 2000, the user must give an additional explicit confirmation before the order can be placed.",
      inputSchema: {}
    },
    async () => {
      try {
        const cartResult = await pool.query(
          `SELECT
             c.id AS cart_id,
             ci.dish_id,
             ci.quantity,
             d.name AS dish_name,
             d.price,
             d.prep_minutes,
             d.restaurant_id,
             d.veg_type,
             d.jain_friendly,
             d.allergens,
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
          return {
            content: [{ type: "text", text: "Your cart is empty." }],
            isError: true
          };
        }

        const items = cartResult.rows;

        const restaurantIds = [
          ...new Set(items.map((item: any) => item.restaurant_id))
        ];

        if (restaurantIds.length !== 1) {
          return {
            content: [{
              type: "text",
              text: "Please order from one restaurant at a time. Your cart contains items from multiple restaurants."
            }],
            isError: true
          };
        }

        const restaurant = items[0];

        if (!restaurant.is_open) {
          return {
            content: [{
              type: "text",
              text: "This restaurant is currently closed and cannot accept orders."
            }],
            isError: true
          };
        }

        // Recheck dietary and allergy preferences
        const profileResult = await pool.query(
          `SELECT diet, allergens,jain_friendly
           FROM user_preferences
           WHERE user_id = $1`,
          [userId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return {
            content: [{
              type: "text",
              text: "Please complete your food preferences first."
            }],
            isError: true
          };
        }

// Recheck dietary and allergen restrictions before checkout
const normalizeAllergen = (allergen: string): string => {
  const value = allergen.trim().toLowerCase();

  const aliases: Record<string, string> = {
    milk: "milk",
    dairy: "milk"
  };

  return aliases[value] || value;
};

for (const item of items) {

  // Vegetarian restriction
  if (
    profile.diet === "veg" &&
    item.veg_type !== "veg"
  ) {
    return {
      content: [{
        type: "text",
        text: `Dietary restriction violation: ${item.dish_name} is not vegetarian.`
      }],
      isError: true
    };
  }

  // Jain restriction
  if (
    profile.jain_friendly === true &&
    !item.jain_friendly
  ) {
    return {
      content: [{
        type: "text",
        text: `Dietary restriction violation: ${item.dish_name} is not Jain-friendly.`
      }],
      isError: true
    };
  }

  // Allergen restriction
  const blocked: string[] = profile.allergens || [];
  const dishAllergens: string[] = item.allergens || [];

  const normalizedBlocked = blocked.map(normalizeAllergen);

  const matched = dishAllergens.filter(
    (allergen: string) =>
      normalizedBlocked.includes(normalizeAllergen(allergen))
  );

  if (matched.length > 0) {
    return {
      content: [{
        type: "text",
        text: `${item.dish_name} contains allergens in your profile: ${matched.join(", ")}`
      }],
      isError: true
    };
  }
}       

        // Calculate order total
        const subtotal = items.reduce(
          (sum: number, item: any) =>
            sum + Number(item.price) * Number(item.quantity),
          0
        );

        const deliveryFee = 30;
        const total = subtotal + deliveryFee;

        const prepMinutes = Math.max(
          ...items.map((item: any) =>
            Number(item.prep_minutes || 0)
          )
        );

        // Temporary travel estimate
        const travelMinutes = 20;
        const etaMinutes = prepMinutes + travelMinutes;

        // Check high-value order threshold
        const requiresAdditionalConfirmation = total > 2000;

        // Generate confirmation ID valid for 10 minutes
        const confirmationResult = await pool.query(
          `INSERT INTO order_confirmations
             (user_id, cart_id, total, expires_at)
           VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')
           RETURNING id, expires_at`,
          [userId, items[0].cart_id, total]
        );

        const confirmation = confirmationResult.rows[0];

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              message: requiresAdditionalConfirmation
                ? "Order preview generated. The order total exceeds INR 2000. Show the complete order summary and ask the user for an additional explicit confirmation before placing the order."
                : "Order preview generated. Show the complete order summary and ask the user for explicit confirmation before placing the order.",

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
              delivery_fee: deliveryFee,
              total,
              eta_minutes: etaMinutes,

              confirmation_id: confirmation.id,
              confirmation_expires_at: confirmation.expires_at,

              requires_confirmation: true,
              requires_additional_confirmation:
                requiresAdditionalConfirmation,
              additional_confirmation_threshold: 2000
            }, null, 2)
          }]
        };

      } catch (error) {
        console.error("MCP preview order error:", error);

        return {
          content: [{
            type: "text",
            text: "Failed to generate order preview."
          }],
          isError: true
        };
      }
    }
  );


  // TOOL 6: Place order after explicit user confirmation
  
  // TOOL 6: Place order after explicit user confirmation
  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using a valid, unexpired confirmation ID. Only call after the user explicitly confirms the displayed order summary. If the total exceeds INR 2000, high_value_confirmed must be true, and this flag must only be supplied after the user gives an additional explicit confirmation.",
      inputSchema: {
        confirmation_id: z.string().uuid(),
        delivery_address: z.string().min(5).max(500),
        high_value_confirmed: z.boolean().optional().default(false)
      }
    },
    async ({
      confirmation_id,
      delivery_address,
      high_value_confirmed
    }) => {
      const client = await pool.connect();
      let transactionStarted = false;

      try {
        await client.query("BEGIN");
        transactionStarted = true;

        // 1. Lock and validate confirmation
        const confirmationResult = await client.query(
          `SELECT *
           FROM order_confirmations
           WHERE id = $1 AND user_id = $2
           FOR UPDATE`,
          [confirmation_id, userId]
        );

        if (confirmationResult.rows.length === 0) {
          throw new Error("Invalid confirmation ID.");
        }

        const confirmation = confirmationResult.rows[0];

        if (confirmation.used_at) {
          throw new Error("This confirmation ID has already been used.");
        }

        if (
          new Date(confirmation.expires_at).getTime() <= Date.now()
        ) {
          throw new Error(
            "Confirmation expired. Please preview the order again."
          );
        }

        // 2. Lock the confirmed cart and fetch its items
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
              d.veg_type,
              d.jain_friendly,
              d.allergens,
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
          throw new Error("Confirmed cart is empty or unavailable.");
        }

        const items = cartResult.rows;

        if (items[0].cart_status !== "active") {
          throw new Error("This cart is no longer active.");
        }

        const restaurantIds = [
          ...new Set(items.map((item: any) => item.restaurant_id))
        ];

        if (restaurantIds.length !== 1) {
          throw new Error("All items must belong to one restaurant.");
        }

        const restaurant = items[0];

        if (!restaurant.is_open) {
          throw new Error("Restaurant is currently closed.");
        }

        // 3. Recheck dietary and allergy preferences
        const profileResult = await client.query(
          `SELECT diet, allergens, jain_friendly
           FROM user_preferences
           WHERE user_id = $1`,
          [userId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          throw new Error("Please complete your food preferences first.");
        }

        // Normalize equivalent allergen names
const normalizeAllergen = (allergen: string): string => {
  const value = allergen.trim().toLowerCase();

  const aliases: Record<string, string> = {
    milk: "milk",
    dairy: "milk"
  };

  return aliases[value] || value;
};

// Recheck dietary and allergen restrictions
for (const item of items) {

  // Vegetarian restriction
  if (
    profile.diet === "veg" &&
    item.veg_type !== "veg"
  ) {
    throw new Error(
      `${item.dish_name} is not vegetarian. Order blocked.`
    );
  }

  // Jain restriction
  if (
    profile.jain_friendly === true &&
    !item.jain_friendly
  ) {
    throw new Error(
      `${item.dish_name} is not Jain-friendly. Order blocked.`
    );
  }

  // Allergen restriction
  const blocked: string[] = profile.allergens || [];
  const dishAllergens: string[] = item.allergens || [];

  const normalizedBlocked = blocked.map(normalizeAllergen);

  const matched = dishAllergens.filter(
    (allergen: string) =>
      normalizedBlocked.includes(normalizeAllergen(allergen))
  );

  if (matched.length > 0) {
    throw new Error(
      `${item.dish_name} contains allergens in your profile: ${matched.join(", ")}. Order blocked.`
    );
  }
}

        // 4. Recalculate order total
        const subtotal = items.reduce(
          (sum: number, item: any) =>
            sum + Number(item.price) * Number(item.quantity),
          0
        );

        const deliveryFee = 30;
        const total = subtotal + deliveryFee;

        if (
          Math.abs(total - Number(confirmation.total)) > 0.001
        ) {
          throw new Error(
            "Cart total changed. Please preview the order again."
          );
        }

        // 5. Enforce additional confirmation above INR 2000
        if (total > 2000 && high_value_confirmed !== true) {
          throw new Error(
            "Additional confirmation required: your order total exceeds INR 2000. Ask the user to explicitly confirm this high-value order before placing it."
          );
        }

        // 6. Calculate ETA
        const prepMinutes = Math.max(
          ...items.map((item: any) =>
            Number(item.prep_minutes || 0)
          )
        );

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
            deliveryFee,
            total,
            prepMinutes + 20,
            delivery_address.trim()
          ]
        );

        const order = orderResult.rows[0];

        // 7. Save order items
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

        // 8. Consume confirmation and close cart
        await client.query(
          `UPDATE order_confirmations
           SET used_at = NOW()
           WHERE id = $1`,
          [confirmation_id]
        );

        await client.query(
          `UPDATE carts
           SET status = 'checked_out', updated_at = NOW()
           WHERE id = $1`,
          [confirmation.cart_id]
        );

        await client.query("COMMIT");
        transactionStarted = false;

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              message: "Order placed successfully.",
              order_id: order.id,
              status: order.status,
              restaurant: restaurant.restaurant_name,

              items: items.map((item: any) => ({
                dish_id: item.dish_id,
                dish_name: item.dish_name,
                quantity: Number(item.quantity),
                unit_price: Number(item.price)
              })),

              subtotal,
              delivery_fee: deliveryFee,
              total,
              eta_minutes: order.eta_minutes,
              delivery_address: delivery_address.trim(),
              created_at: order.created_at
            }, null, 2)
          }]
        };

      } catch (error) {
        if (transactionStarted) {
          await client.query("ROLLBACK");
        }

        console.error("MCP place order error:", error);

        return {
          content: [{
            type: "text",
            text: error instanceof Error
              ? error.message
              : "Failed to place order."
          }],
          isError: true
        };

      } finally {
        client.release();
      }
    }
  );


  // TOOL 7: Track order
  server.registerTool(
    "track_order",
    {
      description:
        "Track an order belonging to the authenticated user. Returns its status, restaurant, items, total and ETA.",
      inputSchema: {
        order_id: z.string().uuid()
      }
    },
    async ({ order_id }) => {
      try {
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
          [order_id, userId]
        );

        if (orderResult.rows.length === 0) {
          return {
            content: [{
              type: "text",
              text: "Order not found. Check the order ID."
            }],
            isError: true
          };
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
          [order_id]
        );

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              message: "Order tracking details retrieved.",
              order: orderResult.rows[0],
              items: itemsResult.rows
            }, null, 2)
          }]
        };

      } catch (error) {
        console.error("MCP track order error:", error);

        return {
          content: [{
            type: "text",
            text: "Failed to retrieve order tracking details."
          }],
          isError: true
        };
      }
    }
  );

  // TOOL 8: Cancel order
  server.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order belonging to the authenticated user. Only orders with placed status can be cancelled.",
      inputSchema: {
        order_id: z.string().uuid()
      }
    },
    async ({ order_id }) => {
      try {
        const result = await pool.query(
          `UPDATE orders
           SET status = 'cancelled',
               updated_at = NOW()
           WHERE id = $1
             AND user_id = $2
             AND status = 'placed'
           RETURNING id, status, total, updated_at`,
          [order_id, userId]
        );

        if (result.rows.length === 0) {
          const existingOrder = await pool.query(
            `SELECT id, status
             FROM orders
             WHERE id = $1 AND user_id = $2`,
            [order_id, userId]
          );

          if (existingOrder.rows.length === 0) {
            return {
              content: [{
                type: "text",
                text: "Order not found."
              }],
              isError: true
            };
          }

          return {
            content: [{
              type: "text",
              text: `Order cannot be cancelled. Its current status is: ${existingOrder.rows[0].status}.`
            }],
            isError: true
          };
        }

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              message: "Order cancelled successfully.",
              order: result.rows[0]
            }, null, 2)
          }]
        };

      } catch (error) {
        console.error("MCP cancel order error:", error);

        return {
          content: [{
            type: "text",
            text: "Failed to cancel the order."
          }],
          isError: true
        };
      }
    }
  );

  server.registerTool(
    "remove_from_cart",
    {
      description:
        "Remove a specific dish from the authenticated user's active cart.",
      inputSchema: {
        dish_id: z.string()
      }
    },
    async ({ dish_id }) => {
      try {
        // Find the authenticated user's active cart
        const cartResult = await pool.query(
          `SELECT id FROM carts
           WHERE user_id = $1 AND status = 'active'
           ORDER BY created_at DESC
           LIMIT 1`,
          [userId]
        );

        if (cartResult.rows.length === 0) {
          return {
            content: [{
              type: "text",
              text: "You do not have an active cart."
            }],
            isError: true
          };
        }

        const cartId = cartResult.rows[0].id;

        // Remove only the requested dish from this user's cart
        const deleteResult = await pool.query(
          `DELETE FROM cart_items
           WHERE cart_id = $1 AND dish_id = $2
           RETURNING dish_id`,
          [cartId, dish_id]
        );

        if (deleteResult.rowCount === 0) {
          return {
            content: [{
              type: "text",
              text: "This dish was not found in your active cart."
            }],
            isError: true
          };
        }

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              message: "Dish removed from cart successfully.",
              dish_id: dish_id
            }, null, 2)
          }]
        };
      } catch (error) {
        console.error("MCP remove from cart error:", error);

        return {
          content: [{
            type: "text",
            text: "Failed to remove dish from cart."
          }],
          isError: true
        };
      }
    }
  );

  return server;
}
