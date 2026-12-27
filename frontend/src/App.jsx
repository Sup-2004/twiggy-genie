
import { useEffect, useState } from "react";
import "./App.css";

const API_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000"
).replace(/\/$/, "");

async function apiRequest(endpoint, method = "GET", body, token) {
  const response = await fetch(`${API_URL}${endpoint}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }

  return data;
}

function App() {
  const [token, setToken] = useState(
    () => localStorage.getItem("twiggy_token") || ""
  );
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [cart, setCart] = useState({ items: [], subtotal: 0, total: 0 });

  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
    password: "",
    address: "",
    city: "Bengaluru",
    diet: "any",
    allergens: "",
    budget: "",
    jain: false,
  });

  const [messages, setMessages] = useState([
    {
      role: "assistant",
      content:
        "Hello! I'm Twiggy Genie. Tell me what you feel like eating, and I'll help you find suitable dishes.",
    },
  ]);

  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadWorkspace(accessToken) {
    try {
      const [profileData, cartData] = await Promise.all([
        apiRequest("/api/profile", "GET", undefined, accessToken),
        apiRequest("/api/cart", "GET", undefined, accessToken),
      ]);

      setProfile(profileData.profile || profileData);
      setCart({
        items: Array.isArray(cartData.items) ? cartData.items : [],
        subtotal: Number(cartData.subtotal || 0),
        total: Number(cartData.total || 0),
      });
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    if (!token) return;

    loadWorkspace(token);
    // Load saved login session once on startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateAuthForm(event) {
    const { name, value, type, checked } = event.target;
    setAuthForm((previous) => ({
      ...previous,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  async function handleAuth(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setAuthLoading(true);

    try {
      let endpoint;
      let body;

      if (authMode === "register") {
        endpoint = "/api/auth/register";

        body = {
          name: authForm.name.trim(),
          email: authForm.email.trim(),
          password: authForm.password,
          address: authForm.address.trim(),
          city: authForm.city.trim(),
          diet: authForm.jain ? "veg" : authForm.diet,
          allergens: authForm.allergens
            .split(",")
            .map((item) => item.trim().toLowerCase())
            .filter(Boolean),
          budget: authForm.budget
            ? Number(authForm.budget)
            : null,
          jain_friendly: authForm.jain,
        };
      } else {
        endpoint = "/api/auth/login";
        body = {
          email: authForm.email.trim(),
          password: authForm.password,
        };
      }

      const data = await apiRequest(endpoint, "POST", body);

      if (!data.token) {
        throw new Error("Authentication token was not returned.");
      }

      localStorage.setItem("twiggy_token", data.token);
      setToken(data.token);
      setUser(data.user || null);
      setNotice(
        authMode === "register"
          ? "Your account was created successfully!"
          : "Welcome back!"
      );

      await loadWorkspace(data.token);
    } catch (err) {
      setError(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();

    const text = message.trim();
    if (!text || loading) return;

    setMessage("");
    setError("");
    setMessages((previous) => [
      ...previous,
      { role: "user", content: text },
    ]);
    setLoading(true);

    try {
      const data = await apiRequest(
        "/api/genie/chat",
        "POST",
        { message: text },
        token
      );

      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          content: data.reply || "I couldn't generate a response.",
        },
      ]);

      await refreshCart();
    } catch (err) {
      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          content: `Sorry, I couldn't process that request: ${err.message}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function refreshCart() {
    try {
      const data = await apiRequest("/api/cart", "GET", undefined, token);
      setCart({
        items: Array.isArray(data.items) ? data.items : [],
        subtotal: Number(data.subtotal || 0),
        total: Number(data.total || 0),
      });
    } catch (err) {
      setError(err.message);
    }
  }

  function logout() {
    localStorage.removeItem("twiggy_token");
    setToken("");
    setUser(null);
    setProfile(null);
    setCart({ items: [], subtotal: 0, total: 0 });
    setMessages([
      {
        role: "assistant",
        content: "Hello! I'm Twiggy Genie. What would you like to eat?",
      },
    ]);
    setNotice("You have been logged out.");
    setError("");
  }

  if (!token) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <div className="brand-mark">✦</div>
          <h1>Twiggy Genie</h1>
          <p className="auth-subtitle">
            Your AI-powered food ordering assistant
          </p>

          <div className="auth-tabs">
            <button
              className={authMode === "login" ? "active" : ""}
              onClick={() => {
                setAuthMode("login");
                setError("");
              }}
            >
              Login
            </button>
            <button
              className={authMode === "register" ? "active" : ""}
              onClick={() => {
                setAuthMode("register");
                setError("");
              }}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleAuth} className="auth-form">
            {authMode === "register" && (
              <>
                <label>
                  Full name
                  <input
                    name="name"
                    value={authForm.name}
                    onChange={updateAuthForm}
                    placeholder="Your name"
                    required
                  />
                </label>
                <label>
                  Delivery address
                  <input
                    name="address"
                    value={authForm.address}
                    onChange={updateAuthForm}
                    placeholder="Your delivery address"
                  />
                </label>
                <label>
                  City
                  <input
                    name="city"
                    value={authForm.city}
                    onChange={updateAuthForm}
                    placeholder="Bengaluru"
                    required
                  />
                </label>
              </>
            )}

            <label>
              Email
              <input
                type="email"
                name="email"
                value={authForm.email}
                onChange={updateAuthForm}
                placeholder="you@example.com"
                required
              />
            </label>

            <label>
              Password
              <input
                type="password"
                name="password"
                value={authForm.password}
                onChange={updateAuthForm}
                placeholder="At least 8 characters"
                minLength={8}
                required
              />
            </label>

            {authMode === "register" && (
              <>
                <label>
                  Food preference
                  <select
                    name="diet"
                    value={authForm.diet}
                    onChange={updateAuthForm}
                  >
                    <option value="any">Any</option>
                    <option value="veg">Vegetarian</option>
                    <option value="nonveg">Non-vegetarian</option>
                  </select>
                </label>

                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    name="jain"
                    checked={authForm.jain}
                    onChange={updateAuthForm}
                  />
                  Jain-friendly preference
                </label>

                <label>
                  Allergens (comma-separated)
                  <input
                    name="allergens"
                    value={authForm.allergens}
                    onChange={updateAuthForm}
                    placeholder="Peanut, milk, soy"
                  />
                </label>

                <label>
                  Default budget (₹)
                  <input
                    type="number"
                    name="budget"
                    value={authForm.budget}
                    onChange={updateAuthForm}
                    placeholder="700"
                    min="0"
                  />
                </label>
              </>
            )}

            {error && <div className="error-box">{error}</div>}
            {notice && <div className="success-box">{notice}</div>}

            <button className="primary-button" disabled={authLoading}>
              {authLoading
                ? "Please wait..."
                : authMode === "login"
                  ? "Login to Twiggy Genie"
                  : "Create account"}
            </button>
          </form>

          <p className="auth-footnote">
            Your food preferences help Genie find suitable options.
          </p>
        </section>
      </main>
    );
  }

  const displayName =
    user?.name ||
    profile?.name ||
    profile?.profile?.name ||
    "Food lover";

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark small">✦</span>
          <div>
            <strong>Twiggy Genie</strong>
            <span>AI food assistant</span>
          </div>
        </div>

        <div className="account-actions">
          <span className="welcome-text">Hello, {displayName}</span>
          <button className="outline-button" onClick={refreshCart}>
            Refresh cart
          </button>
          <button className="logout-button" onClick={logout}>
            Logout
          </button>
        </div>
      </header>

      <section className="dashboard">
        <div className="main-column">
          <div className="welcome-panel">
            <div>
              <span className="eyebrow">YOUR PERSONAL FOOD ASSISTANT</span>
              <h1>What are you craving today?</h1>
              <p>
                Discover dishes, find restaurants and manage your food
                orders through natural conversation.
              </p>
            </div>
            <div className="hero-symbol">✦</div>
          </div>

          <div className="quick-prompts">
            {[
              "Find vegetarian lunch options",
              "Suggest Jain-friendly food",
              "Find something spicy under ₹300",
            ].map((prompt) => (
              <button
                key={prompt}
                onClick={() => setMessage(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>

          <section className="chat-card">
            <div className="section-heading">
              <div>
                <h2>Chat with Genie</h2>
                <p>Ask for dishes, restaurants or help with your order.</p>
              </div>
              <span className="online-indicator">● Online</span>
            </div>

            <div className="chat-messages">
              {messages.map((item, index) => (
                <div
                  key={index}
                  className={`message-row ${item.role}`}
                >
                  <div className="message-avatar">
                    {item.role === "assistant" ? "✦" : "You"}
                  </div>
                  <div className="message-bubble">
                    {item.content}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="typing-indicator">
                  Genie is thinking...
                </div>
              )}
            </div>

            <form className="chat-input" onSubmit={sendMessage}>
              <input
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="e.g. Find Jain food under ₹300..."
                disabled={loading}
              />
              <button
                className="send-button"
                type="submit"
                disabled={loading || !message.trim()}
              >
                {loading ? "..." : "Send ↑"}
              </button>
            </form>

            <p className="chat-note">
              Genie will show an order preview before order placement.
            </p>
          </section>
        </div>

        <aside className="side-column">
          <section className="side-card profile-card">
            <div className="section-heading">
              <div>
                <h2>Your profile</h2>
                <p>Saved food preferences</p>
              </div>
              <span className="profile-icon">☺</span>
            </div>

            <div className="profile-detail">
              <span>City</span>
              <strong>{profile?.city || "Not available"}</strong>
            </div>
            <div className="profile-detail">
              <span>Diet</span>
              <strong>
                {profile?.jain_friendly
                  ? "Jain-friendly"
                  : profile?.diet || "Not available"}
              </strong>
            </div>
            <div className="profile-detail">
              <span>Allergens</span>
              <strong>
                {Array.isArray(profile?.allergens) &&
                profile.allergens.length
                  ? profile.allergens.join(", ")
                  : "None saved"}
              </strong>
            </div>
            <div className="profile-detail">
              <span>Default budget</span>
              <strong>
                {profile?.budget != null
                  ? `₹${profile.budget}`
                  : "Not set"}
              </strong>
            </div>
          </section>

          <section className="side-card cart-card">
            <div className="section-heading">
              <div>
                <h2>Your cart</h2>
                <p>
                  {cart.items.length} item
                  {cart.items.length === 1 ? "" : "s"}
                </p>
              </div>
              <span className="cart-icon">▣</span>
            </div>

            {cart.items.length === 0 ? (
              <div className="empty-cart">
                <span>♧</span>
                <p>Your cart is empty</p>
                <small>Ask Genie to find something delicious.</small>
              </div>
            ) : (
              <div className="cart-items">
                {cart.items.map((item, index) => (
                  <div
                    className="cart-item"
                    key={`${item.dish_id || item.dish_name}-${index}`}
                  >
                    <div>
                      <strong>{item.dish_name}</strong>
                      <span>
                        Qty: {item.quantity} · ₹{item.price}
                      </span>
                    </div>
                    <strong>
                      ₹
                      {Number(
                        item.item_total ||
                        Number(item.price) * Number(item.quantity)
                      ).toFixed(2)}
                    </strong>
                  </div>
                ))}
              </div>
            )}

            <div className="cart-total">
              <span>Subtotal</span>
              <strong>₹{cart.subtotal.toFixed(2)}</strong>
            </div>
            <div className="cart-total grand-total">
              <span>Cart total</span>
              <strong>₹{cart.total.toFixed(2)}</strong>
            </div>

            <p className="cart-note">
              To add, remove or order items, tell Genie in the chat.
            </p>
          </section>

          {(error || notice) && (
            <div className={error ? "error-box" : "success-box"}>
              {error || notice}
            </div>
          )}
        </aside>
      </section>

      <footer className="app-footer">
        Twiggy Genie · Powered by AI and MCP
      </footer>
    </main>
  );
}

export default App;
