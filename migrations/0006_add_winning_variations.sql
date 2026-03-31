-- Migration: Add Winning Ad Variations Support
-- Purpose: Track ad performance scores and enable automatic variation generation for winning ads

-- 1. Add performance scoring fields to generated_ads
ALTER TABLE generated_ads ADD COLUMN performance_score REAL;
ALTER TABLE generated_ads ADD COLUMN performance_metrics TEXT; -- JSON: {roas, ctr, cr, impressions, clicks, conversions, spend, revenue}
ALTER TABLE generated_ads ADD COLUMN last_metrics_sync_at TEXT;
ALTER TABLE generated_ads ADD COLUMN is_winning INTEGER DEFAULT 0;
ALTER TABLE generated_ads ADD COLUMN winning_detected_at TEXT;

-- 2. Add variation type tracking (copy_only, image_only, full)
ALTER TABLE generated_ads ADD COLUMN variation_type TEXT;

-- 3. Indexes for finding winning ads and variations
CREATE INDEX IF NOT EXISTS idx_ads_winning ON generated_ads(store_id, is_winning, performance_score DESC);
CREATE INDEX IF NOT EXISTS idx_ads_metrics_sync ON generated_ads(last_metrics_sync_at);
CREATE INDEX IF NOT EXISTS idx_ads_variation_type ON generated_ads(variation_type);

-- 4. Winning variations configuration per store
CREATE TABLE IF NOT EXISTS winning_variations_config (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL UNIQUE,

  -- Thresholds for "winning" status (minimum requirements)
  min_impressions INTEGER DEFAULT 100,
  min_roas REAL DEFAULT 1.5,
  min_ctr REAL DEFAULT 1.0,
  min_conversion_rate REAL DEFAULT 1.0,

  -- Score weights for multi-metric attribution (must sum to 100)
  weight_roas INTEGER DEFAULT 40,
  weight_ctr INTEGER DEFAULT 25,
  weight_conversion_rate INTEGER DEFAULT 20,
  weight_impressions INTEGER DEFAULT 15,

  -- Variation generation settings
  max_variations_per_winner INTEGER DEFAULT 3,
  variation_cooldown_hours INTEGER DEFAULT 24,
  auto_generate_enabled INTEGER DEFAULT 1,

  -- Timestamps
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
);

-- 5. Variation generation log for tracking and analytics
CREATE TABLE IF NOT EXISTS winning_variation_log (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  parent_ad_id TEXT NOT NULL,
  variation_ad_id TEXT NOT NULL,

  -- Variation details
  variation_type TEXT NOT NULL, -- 'copy_only' | 'image_only' | 'full'
  trigger_reason TEXT NOT NULL, -- 'high_overall' | 'high_ctr_low_cr' | 'low_ctr_high_cr' | 'high_roas_low_volume' | 'manual'

  -- Snapshot of parent metrics at time of generation
  parent_metrics TEXT, -- JSON snapshot
  parent_score REAL,

  -- Timestamps
  generated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_ad_id) REFERENCES generated_ads(id) ON DELETE CASCADE,
  FOREIGN KEY (variation_ad_id) REFERENCES generated_ads(id) ON DELETE CASCADE
);

-- 6. Indexes for variation log queries
CREATE INDEX IF NOT EXISTS idx_winning_var_log_parent ON winning_variation_log(parent_ad_id, generated_at);
CREATE INDEX IF NOT EXISTS idx_winning_var_log_store ON winning_variation_log(store_id, generated_at);
CREATE INDEX IF NOT EXISTS idx_winning_var_log_type ON winning_variation_log(variation_type);
