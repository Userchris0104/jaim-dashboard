-- JAIM D1 Database Schema Extension
-- Migration: Hybrid Autopilot System
--
-- Extends existing tables for:
-- - Product autopilot eligibility and performance scoring
-- - Ad inbox workflow with new statuses
-- - Autopilot settings and guardrails

--------------------------------------------
-- 1. EXTEND PRODUCTS TABLE
--------------------------------------------

-- Add autopilot and performance scoring columns to products
ALTER TABLE products ADD COLUMN autopilot_enabled INTEGER DEFAULT 0;
ALTER TABLE products ADD COLUMN performance_score REAL;
ALTER TABLE products ADD COLUMN performance_reason_tags TEXT; -- JSON array
ALTER TABLE products ADD COLUMN last_score_updated_at TEXT;

-- Index for autopilot-enabled products sorted by score
CREATE INDEX IF NOT EXISTS idx_products_autopilot ON products(autopilot_enabled, performance_score DESC);

--------------------------------------------
-- 2. EXTEND GENERATED_ADS TABLE
--------------------------------------------

-- Add source tracking (manual, scheduled_autopilot, triggered_suggestion)
ALTER TABLE generated_ads ADD COLUMN source TEXT DEFAULT 'manual';

-- Add parent_ad_id for versioning (when regenerating an ad)
ALTER TABLE generated_ads ADD COLUMN parent_ad_id TEXT;

-- Add suggestion_reason for autopilot-generated ads
ALTER TABLE generated_ads ADD COLUMN suggestion_reason TEXT;

-- Index for finding child versions of an ad
CREATE INDEX IF NOT EXISTS idx_ads_parent ON generated_ads(parent_ad_id);

-- Index for source filtering
CREATE INDEX IF NOT EXISTS idx_ads_source ON generated_ads(source);

--------------------------------------------
-- 3. CREATE AUTOPILOT_SETTINGS TABLE
--------------------------------------------

CREATE TABLE IF NOT EXISTS autopilot_settings (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL UNIQUE,

  -- Generation mode
  generation_mode TEXT DEFAULT 'manual', -- manual, scheduled, hybrid

  -- Guardrails
  max_ads_per_week INTEGER DEFAULT 10,
  max_ads_per_product_per_week INTEGER DEFAULT 2,
  min_days_between_same_product INTEGER DEFAULT 3,

  -- Approval workflow
  approval_required INTEGER DEFAULT 1,

  -- Platform settings (JSON arrays)
  platforms_enabled TEXT DEFAULT '["META"]', -- JSON array: META, TIKTOK, etc.
  creative_types_enabled TEXT DEFAULT '["STATIC_IMAGE"]', -- JSON array (static image ads only)

  -- Schedule settings
  schedule_days TEXT DEFAULT '["monday", "wednesday", "friday"]', -- JSON array
  schedule_time TEXT DEFAULT '09:00', -- Time in HH:MM format

  -- Timestamps
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_autopilot_settings_store ON autopilot_settings(store_id);

--------------------------------------------
-- 4. CREATE AUTOPILOT_GENERATION_LOG TABLE
--------------------------------------------

-- Track when autopilot generates ads to enforce guardrails
CREATE TABLE IF NOT EXISTS autopilot_generation_log (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  ad_id TEXT NOT NULL,
  source TEXT NOT NULL, -- scheduled_autopilot, triggered_suggestion
  generated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (ad_id) REFERENCES generated_ads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_autopilot_log_store_product ON autopilot_generation_log(store_id, product_id, generated_at);
CREATE INDEX IF NOT EXISTS idx_autopilot_log_generated ON autopilot_generation_log(generated_at);

--------------------------------------------
-- 5. DOCUMENTATION: NEW STATUS VALUES
--------------------------------------------

-- The generated_ads.status column now supports these values:
--
-- PROCESSING STATES (existing):
--   DRAFT, GENERATING_SCRIPT, SCRIPT_READY, GENERATING_VIDEO
--
-- WORKFLOW STATES (new inbox flow):
--   inbox          - Ad is ready, waiting for user review
--   approved       - User approved, ready for campaign
--   in_campaign    - Added to a campaign (not yet published)
--   archived       - User archived (hidden but recoverable)
--   trash          - User deleted (soft delete)
--
-- LEGACY (still supported for backward compat):
--   VIDEO_READY    - Maps to 'inbox' in UI
--   PUBLISHED      - Ad is live on platform
--   FAILED         - Generation failed

--------------------------------------------
-- 6. MIGRATION NOTES
--------------------------------------------

-- After running this migration:
--
-- 1. Update the generation pipeline to set status='inbox' instead of 'VIDEO_READY'
-- 2. Update UI to show new tabs: Inbox, Approved, In Campaign, Archived, Trash
-- 3. Campaign ad selector should filter: WHERE status = 'approved'
-- 4. Existing VIDEO_READY ads can be treated as 'inbox' in the UI
