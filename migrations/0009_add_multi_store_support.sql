-- Multi-Store Support Migration
-- Adds users table and user_stores junction for managing multiple stores per user

-- Users table (represents a person who can own multiple stores)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- User-Store relationship (many-to-many)
CREATE TABLE IF NOT EXISTS user_stores (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  role TEXT DEFAULT 'owner', -- owner, admin, member
  is_default INTEGER DEFAULT 0, -- Default store for this user
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
  UNIQUE(user_id, store_id)
);

CREATE INDEX IF NOT EXISTS idx_user_stores_user ON user_stores(user_id);
CREATE INDEX IF NOT EXISTS idx_user_stores_store ON user_stores(store_id);

-- Add user_id to sessions (nullable for backward compatibility)
ALTER TABLE sessions ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;

-- Add current_store_id to sessions (for store switching)
ALTER TABLE sessions ADD COLUMN current_store_id TEXT REFERENCES stores(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
