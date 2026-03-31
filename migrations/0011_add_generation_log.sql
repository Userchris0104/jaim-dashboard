-- Migration: Add generation_log table
-- Purpose: Prevent same product × strategy × format combination within 14 days
-- This prevents ad fatigue from repetitive creatives

-- =============================================================================
-- GENERATION LOG TABLE
-- Tracks every ad generation to enforce deduplication rules
-- =============================================================================

CREATE TABLE IF NOT EXISTS generation_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    -- Core identifiers
    store_id TEXT NOT NULL,
    product_id TEXT NOT NULL,

    -- Creative combination (the deduplication key)
    creative_strategy TEXT NOT NULL,  -- Maps to CreativeStrategy (9 types)
    platform_format TEXT NOT NULL,    -- Maps to PlatformFormat (square, portrait, story, tiktok, landscape)
    human_presence TEXT,              -- 'none', 'hands', 'model' (optional for more granular dedup)

    -- Generated ad reference
    ad_id TEXT NOT NULL,

    -- Metadata for debugging and analytics
    brand_tone TEXT,                  -- Brand tone used
    color_tier TEXT,                  -- Color psychology tier used
    ci_scores TEXT,                   -- JSON: { humanScore, sceneScore, specsScore, ugcScore }

    -- Timestamps
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,         -- Pre-calculated: created_at + 14 days

    -- Foreign keys (soft - no enforcement for flexibility)
    -- FOREIGN KEY (store_id) REFERENCES stores(id),
    -- FOREIGN KEY (product_id) REFERENCES products(id),
    -- FOREIGN KEY (ad_id) REFERENCES generated_ads(id)

    -- Unique constraint: one combination per product × strategy × format at a time
    -- Note: We don't enforce uniqueness here since we want to track history
    -- The service layer checks expires_at for deduplication
    UNIQUE(store_id, product_id, creative_strategy, platform_format, ad_id)
);

-- Index for fast deduplication lookups
-- Query pattern: WHERE product_id = ? AND creative_strategy = ? AND platform_format = ? AND expires_at > datetime('now')
CREATE INDEX IF NOT EXISTS idx_generation_log_dedup
    ON generation_log(product_id, creative_strategy, platform_format, expires_at);

-- Index for product history queries
CREATE INDEX IF NOT EXISTS idx_generation_log_product
    ON generation_log(product_id, created_at DESC);

-- Index for store-level analytics
CREATE INDEX IF NOT EXISTS idx_generation_log_store
    ON generation_log(store_id, created_at DESC);

-- Index for cleanup of expired entries
CREATE INDEX IF NOT EXISTS idx_generation_log_expires
    ON generation_log(expires_at);

-- =============================================================================
-- VIEWS
-- =============================================================================

-- View: Active (non-expired) generation combinations per product
CREATE VIEW IF NOT EXISTS v_active_generation_combos AS
SELECT
    gl.product_id,
    gl.creative_strategy,
    gl.platform_format,
    gl.human_presence,
    gl.ad_id,
    gl.created_at,
    gl.expires_at,
    CAST((julianday(gl.expires_at) - julianday('now')) AS INTEGER) as days_until_available
FROM generation_log gl
WHERE gl.expires_at > datetime('now');

-- Note: v_available_strategies view removed due to SQLite compound SELECT limits
-- Available strategies are computed in application code via suggestAlternativeStrategies()
