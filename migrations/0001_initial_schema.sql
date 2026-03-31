-- JAIM D1 Database Schema
-- Initial migration

-- Stores (Shopify connections)
CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  shopify_domain TEXT UNIQUE NOT NULL,
  shopify_access_token TEXT NOT NULL,
  shopify_shop_id TEXT UNIQUE NOT NULL,
  shop_name TEXT,
  shop_email TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_stores_domain ON stores(shopify_domain);

-- Products (synced from Shopify)
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  shopify_product_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  image_urls TEXT, -- JSON array of image URLs
  price REAL,
  currency TEXT DEFAULT 'USD',
  product_url TEXT,
  product_type TEXT,
  vendor TEXT,
  is_active INTEGER DEFAULT 1,
  synced_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
  UNIQUE(store_id, shopify_product_id)
);

CREATE INDEX IF NOT EXISTS idx_products_store ON products(store_id);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);

-- Generated Ads
CREATE TABLE IF NOT EXISTS generated_ads (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  product_id TEXT,

  -- Script & Concept
  script TEXT NOT NULL,
  concept TEXT,
  tone TEXT, -- casual, professional, energetic, etc.
  target_audience TEXT,
  hook TEXT,
  cta TEXT,

  -- Ad Platform Copy (Meta/TikTok)
  ad_primary_text TEXT,   -- Main ad copy above creative
  ad_headline TEXT,       -- Bold headline below creative
  ad_description TEXT,    -- Supporting description
  ad_cta_button TEXT,     -- CTA button text

  -- Video Details
  video_style TEXT NOT NULL, -- AVATAR_SPOKESPERSON, PRODUCT_SHOWCASE, HYBRID
  video_provider TEXT, -- HEYGEN, HIGGSFIELD
  video_url TEXT,
  thumbnail_url TEXT,
  duration INTEGER, -- in seconds

  -- Status
  status TEXT DEFAULT 'DRAFT', -- DRAFT, GENERATING_SCRIPT, SCRIPT_READY, GENERATING_VIDEO, VIDEO_READY, PUBLISHED, FAILED
  error_message TEXT,

  -- Metadata
  title TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_ads_store ON generated_ads(store_id);
CREATE INDEX IF NOT EXISTS idx_ads_status ON generated_ads(status);
CREATE INDEX IF NOT EXISTS idx_ads_created ON generated_ads(created_at);

-- Video Generation Jobs (for tracking async generation)
CREATE TABLE IF NOT EXISTS video_jobs (
  id TEXT PRIMARY KEY,
  ad_id TEXT NOT NULL,
  provider TEXT NOT NULL, -- HEYGEN, HIGGSFIELD
  external_job_id TEXT, -- Provider's job ID
  status TEXT DEFAULT 'PENDING', -- PENDING, PROCESSING, COMPLETED, FAILED
  attempts INTEGER DEFAULT 0,
  max_attempts INTEGER DEFAULT 3,
  error_message TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (ad_id) REFERENCES generated_ads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON video_jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_ad ON video_jobs(ad_id);

-- Sessions (for user authentication)
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_store ON sessions(store_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- Waitlist (for pre-launch signups)
CREATE TABLE IF NOT EXISTS waitlist (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  shopify_store TEXT,
  source TEXT,
  unsubscribed INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_waitlist_email ON waitlist(email);
