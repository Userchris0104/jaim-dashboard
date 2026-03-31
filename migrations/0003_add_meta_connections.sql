-- Meta Ad Account Connections
-- Stores merchant Meta/Facebook ad account connections

CREATE TABLE IF NOT EXISTS meta_connections (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL UNIQUE,

  -- User/Account Info
  meta_user_id TEXT,

  -- Access Token (long-lived, ~60 days)
  access_token TEXT NOT NULL,
  token_expires_at TEXT,

  -- Primary Ad Account
  ad_account_id TEXT NOT NULL,
  ad_account_name TEXT,
  ad_account_currency TEXT DEFAULT 'USD',

  -- Primary Facebook Page (for posting ads)
  page_id TEXT,
  page_name TEXT,
  page_access_token TEXT,

  -- Connection Status
  is_active INTEGER DEFAULT 1,
  last_sync_at TEXT,

  -- Timestamps
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_meta_conn_store ON meta_connections(store_id);
CREATE INDEX IF NOT EXISTS idx_meta_conn_active ON meta_connections(is_active);

-- Meta Campaigns (created by JAIM)
CREATE TABLE IF NOT EXISTS meta_campaigns (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  meta_connection_id TEXT NOT NULL,

  -- Meta IDs
  meta_campaign_id TEXT UNIQUE,

  -- Campaign Details
  name TEXT NOT NULL,
  objective TEXT NOT NULL, -- OUTCOME_SALES, OUTCOME_TRAFFIC, etc.
  status TEXT DEFAULT 'PAUSED', -- ACTIVE, PAUSED
  daily_budget INTEGER, -- in cents
  lifetime_budget INTEGER, -- in cents

  -- Targeting
  target_countries TEXT, -- JSON array
  target_age_min INTEGER DEFAULT 18,
  target_age_max INTEGER DEFAULT 65,
  target_interests TEXT, -- JSON array

  -- Timestamps
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
  FOREIGN KEY (meta_connection_id) REFERENCES meta_connections(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_campaigns_store ON meta_campaigns(store_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON meta_campaigns(status);

-- Meta Ad Sets
CREATE TABLE IF NOT EXISTS meta_ad_sets (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,

  -- Meta IDs
  meta_ad_set_id TEXT UNIQUE,

  -- Ad Set Details
  name TEXT NOT NULL,
  optimization_goal TEXT NOT NULL, -- CONVERSIONS, LINK_CLICKS, etc.
  billing_event TEXT DEFAULT 'IMPRESSIONS',
  bid_strategy TEXT DEFAULT 'LOWEST_COST_WITHOUT_CAP',
  status TEXT DEFAULT 'PAUSED',

  -- Placements (JSON array)
  facebook_positions TEXT,
  instagram_positions TEXT,

  -- Schedule
  start_time TEXT,
  end_time TEXT,

  -- Timestamps
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (campaign_id) REFERENCES meta_campaigns(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ad_sets_campaign ON meta_ad_sets(campaign_id);

-- Meta Ads (links generated_ads to Meta)
CREATE TABLE IF NOT EXISTS meta_ads (
  id TEXT PRIMARY KEY,
  ad_set_id TEXT NOT NULL,
  generated_ad_id TEXT NOT NULL, -- Link to our generated_ads table

  -- Meta IDs
  meta_ad_id TEXT UNIQUE,
  meta_creative_id TEXT,

  -- Ad Details
  name TEXT NOT NULL,
  status TEXT DEFAULT 'PAUSED',

  -- Performance Metrics (updated periodically)
  impressions INTEGER DEFAULT 0,
  clicks INTEGER DEFAULT 0,
  spend REAL DEFAULT 0,
  conversions INTEGER DEFAULT 0,
  revenue REAL DEFAULT 0,
  ctr REAL DEFAULT 0,
  cpc REAL DEFAULT 0,
  roas REAL DEFAULT 0,

  -- Last metrics sync
  metrics_updated_at TEXT,

  -- Timestamps
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (ad_set_id) REFERENCES meta_ad_sets(id) ON DELETE CASCADE,
  FOREIGN KEY (generated_ad_id) REFERENCES generated_ads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_meta_ads_ad_set ON meta_ads(ad_set_id);
CREATE INDEX IF NOT EXISTS idx_meta_ads_generated ON meta_ads(generated_ad_id);
CREATE INDEX IF NOT EXISTS idx_meta_ads_roas ON meta_ads(roas);
