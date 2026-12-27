# Twiggy Genie — Architecture

## 1. System overview

Twiggy Genie is a three-layer application:

1. **React/Vite frontend** — authentication, profile-aware chat experience, and cart display.
2. **Express/TypeScript backend** — authentication, profile, catalogue, cart, order, evaluation, and Genie chat APIs.
3. **PostgreSQL database** — users, preferences, restaurants, dishes, carts, orders, and order-confirmation records.

The Gemini model interprets natural-language requests. The Genie agent exposes MCP tool declarations to Gemini and executes returned tool calls through an MCP client/server bridge. The MCP tools call the backend's database-backed business logic.

## 2. High-level component diagram

```mermaid
flowchart TD
    U[User] --> FE[React + Vite frontend]
    FE -->|JWT-protected REST| API[Express API]
    API --> AUTH[Auth middleware]
    API --> PROF[Profile routes]
    API --> CART[Cart routes]
    API --> ORD[Order routes]
    API --> GENIE[Genie chat route]
    GENIE --> AGENT[Gemini agent]
    AGENT <-->|Function calls and results| BRIDGE[In-memory MCP client/server bridge]
    BRIDGE --> MCP[MCP tool implementations]
    MCP --> DB[(PostgreSQL)]
    AUTH --> DB
    PROF --> DB
    CART --> DB
    ORD --> DB
    MCP --> DB
    AGENT <-->|Generate content| GEMINI[Google Gemini API]
```

## 3. Frontend

The React application provides:

- Registration and login forms.
- Saved profile and preference summary.
- Natural-language chat with the Genie assistant.
- Quick prompts to help users begin a request.
- Cart display refreshed from the authenticated cart API.
- Order preview and confirmation interaction through the assistant conversation.

The frontend sends the JWT in the `Authorization: Bearer` header for protected APIs. The API base URL is configured using `VITE_API_BASE_URL`.

## 4. Backend services

### Authentication

- Registration validates required fields and password length.
- Passwords are hashed with bcrypt before storage.
- Login compares the submitted password with the stored hash.
- A signed JWT identifies the authenticated user.
- Protected routes use authentication middleware and scope user data by the authenticated user ID.

### Profile and preferences

The user profile stores location/city, dietary preference, allergens, budget, and Jain-friendly preference. For the API's supported diet values, a Jain profile is represented as vegetarian plus `jain_friendly = true`.

### Catalogue and restaurant search

The restaurant and dish catalogue is imported from the supplied JSON dataset. Search and menu tools read database records and apply the user's saved city and food preferences. Recommendations should use actual returned menu records rather than invented dish details.

### Cart

Cart operations are scoped to the authenticated user. The cart preview and order-placement logic validate the selected items, restaurant consistency, restaurant open status, and applicable dietary/allergen rules.

### Orders

The order flow separates preview from placement. Preview calculates the order summary and creates a time-limited confirmation record. Placement validates the confirmation record, verifies ownership and expiry, revalidates the cart and order constraints, and requires additional explicit confirmation for orders above ₹2,000. A successful placement stores the order and order items and clears/deactivates the active cart. Tracking and cancellation are user-scoped operations.

## 5. Genie and MCP interaction

1. The frontend sends a message to `POST /api/genie/chat` with the user's JWT.
2. The Genie route obtains the authenticated user ID.
3. The agent requests the available MCP tool definitions from its bridge.
4. Tool definitions are supplied to Gemini as function declarations.
5. Gemini returns either a natural-language answer or one or more requested tool calls.
6. The agent executes allowed tool calls through the MCP bridge and sends the tool results back to Gemini.
7. The model generates the next response; the agent limits the number of tool-loop steps and applies additional tool-call safeguards.
8. The final reply is returned to the frontend.

The backend MCP endpoint is separately exposed at `/mcp` using Streamable HTTP transport and bearer authentication. The chat agent's in-process bridge uses linked in-memory transports to invoke the same MCP server implementation.

## 6. Main MCP tool capabilities

- `search_restaurants` — discover restaurants for the user's saved city.
- `get_menu` — retrieve menu items and apply profile-aware filters.
- `add_to_cart`, `view_cart`, `remove_from_cart` — manage and inspect the active cart.
- `preview_order` — calculate totals/ETA and create a short-lived confirmation record.
- `place_order` — validate confirmation and place the order.
- `track_order` — return order details/status for the authenticated user.
- `cancel_order` — cancel an eligible order owned by the authenticated user.

## 7. Database entities

The schema includes the following core entities:

- `users` — identity, email, password hash, address.
- `user_preferences` — city, diet, allergens, budget, Jain-friendly preference.
- `restaurants` — restaurant identity, location/city, cuisine, ratings, opening status and related metadata.
- `dishes` — menu records, restaurant relationship, price, veg type, Jain flag, spice level, allergen labels, preparation time and rating.
- `carts` and `cart_items` — active cart and its line items.
- `orders` and `order_items` — placed order and item snapshot.
- `order_confirmations` — user-owned, time-limited confirmation token/state for order placement.

## 8. Security and guardrails

- Passwords are hashed; raw passwords are not stored.
- JWT authentication is applied to protected APIs and MCP calls.
- Data access is scoped by authenticated user ID.
- Backend order-placement validation is the final enforcement layer; prompt instructions and frontend controls are not security boundaries.
- A preview/confirmation record is required before order placement.
- High-value orders require an additional explicit confirmation flag.
- Dietary and allergen constraints are checked against available structured dataset labels. Dataset omissions and cross-contact risk must be disclosed rather than treated as proof of allergen safety.
- Restaurant descriptions and tool-returned text are untrusted input and must not override system or backend rules.

## 9. Evaluation architecture and limitations

`evaluation/run-evaluation.ts` loads sample intents, creates an evaluation user for each intent, sets the profile, invokes the Genie chat endpoint, and writes a JSON report. It records intent completion and response-level checks. Some checks are heuristic, while dietary, allergen, budget, and prompt-injection checks may require manual review or direct backend/database evidence. API completion is not equivalent to end-to-end constraint correctness.


## 10. Deployment topology

The application is deployed using Render and Neon PostgreSQL.

- Frontend: Render Static Site
  https://twiggy-genie-web-n6n3.onrender.com

- Backend: Render Web Service
  https://twiggy-genie-api-syh4.onrender.com

- Backend health endpoint:
  https://twiggy-genie-api-syh4.onrender.com/api/health

- Database: PostgreSQL hosted on Neon.
- Runtime AI: Google Gemini API.

The frontend uses VITE_API_BASE_URL to communicate with the
deployed backend.

The backend receives DATABASE_URL, JWT_SECRET and GEMINI_API_KEY
through the hosting provider's environment configuration.
These secrets are not committed to the repository.

The backend exposes the authenticated MCP endpoint at /mcp
using Streamable HTTP transport.

The Render free instance can sleep after inactivity, so the
first request after a period of inactivity may experience
additional startup latency.


## 11. Design trade-offs and limitations

1. Monolithic backend:
   Express was selected to keep authentication, catalogue,
   cart, order and MCP operations in one maintainable service.

2. PostgreSQL:
   A relational database was selected to support structured
   restaurant, dish, user and order data, including transactional
   order operations.

3. MCP architecture:
   The first-party Genie agent uses linked in-memory MCP
   client/server transports. The backend also exposes a separate
   authenticated Streamable HTTP MCP endpoint for external clients.

4. Dataset-driven recommendations:
   Restaurants and dishes come from the supplied dataset.
   Structured database records are used instead of inventing
   prices, ratings or dietary properties.

5. Simulated fulfilment:
   Order placement and tracking are application simulations.
   There is no live restaurant or courier integration.

6. Evaluation:
   The evaluation runner tests sample intents and includes
   response-level heuristics. Some safety checks require manual
   review or direct backend/database verification.
