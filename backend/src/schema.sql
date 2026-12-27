
-- ==========================================
-- TWIGGY GENIE DATABASE SCHEMA
-- ==========================================

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    city VARCHAR(100) NOT NULL,
    diet VARCHAR(30) NOT NULL DEFAULT 'any',
    allergens TEXT[] NOT NULL DEFAULT '{}',
    budget NUMERIC(10,2),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS restaurants (
    id VARCHAR(10) PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    city VARCHAR(100) NOT NULL,
    cuisine VARCHAR(100),
    description TEXT,
    lat DOUBLE PRECISION,
    lng DOUBLE PRECISION,
    rating NUMERIC(2,1),
    open_hours VARCHAR(20),
    is_open BOOLEAN DEFAULT TRUE,
    price_band INTEGER
);

CREATE TABLE IF NOT EXISTS dishes (
    id VARCHAR(10) PRIMARY KEY,
    restaurant_id VARCHAR(10) NOT NULL
        REFERENCES restaurants(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    veg_type VARCHAR(20) NOT NULL,
    jain_friendly BOOLEAN DEFAULT FALSE,
    spice_level INTEGER,
    allergens TEXT[] NOT NULL DEFAULT '{}',
    price NUMERIC(10,2) NOT NULL,
    prep_minutes INTEGER,
    rating NUMERIC(2,1)
);

CREATE TABLE IF NOT EXISTS carts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cart_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    dish_id VARCHAR(10) NOT NULL REFERENCES dishes(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(cart_id, dish_id)
);

CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    restaurant_id VARCHAR(10) NOT NULL REFERENCES restaurants(id),
    status VARCHAR(30) NOT NULL DEFAULT 'placed',
    subtotal NUMERIC(10,2) NOT NULL,
    delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
    total NUMERIC(10,2) NOT NULL,
    eta_minutes INTEGER,
    delivery_address TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    dish_id VARCHAR(10) NOT NULL REFERENCES dishes(id),
    dish_name VARCHAR(150) NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(10,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS order_confirmations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    total NUMERIC(10,2) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==========================================
-- INDEXES FOR SEARCH PERFORMANCE
-- ==========================================

CREATE INDEX IF NOT EXISTS idx_restaurants_city
ON restaurants(city);

CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine
ON restaurants(cuisine);

CREATE INDEX IF NOT EXISTS idx_dishes_restaurant
ON dishes(restaurant_id);

CREATE INDEX IF NOT EXISTS idx_dishes_price
ON dishes(price);

CREATE INDEX IF NOT EXISTS idx_orders_user
ON orders(user_id);

CREATE INDEX IF NOT EXISTS idx_orders_status
ON orders(status);
-- Additional fields for authentication and user profiles

ALTER TABLE users
ADD COLUMN IF NOT EXISTS address TEXT;

ALTER TABLE user_preferences
ADD COLUMN IF NOT EXISTS jain_friendly BOOLEAN NOT NULL DEFAULT FALSE;