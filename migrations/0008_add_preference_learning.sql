-- Store Preference Learning System ("Ad Tinder")
-- Migration for swipe deck generation and preference learning

-- ============================================
-- Part 1: Add columns to generated_ads table
-- ============================================
ALTER TABLE generated_ads ADD COLUMN deck_id TEXT;
ALTER TABLE generated_ads ADD COLUMN slot_number INTEGER;
ALTER TABLE generated_ads ADD COLUMN creative_strategy TEXT;
ALTER TABLE generated_ads ADD COLUMN human_presence TEXT CHECK(human_presence IN ('none','hands','model'));
ALTER TABLE generated_ads ADD COLUMN color_mood TEXT;
ALTER TABLE generated_ads ADD COLUMN brand_tone TEXT;

CREATE INDEX IF NOT EXISTS idx_generated_ads_deck ON generated_ads(deck_id);

-- ============================================
-- Part 2: Swipe Signal Storage
-- ============================================
CREATE TABLE IF NOT EXISTS store_swipe_signals (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id            TEXT NOT NULL,
  ad_id               TEXT NOT NULL,
  product_id          TEXT NOT NULL,
  deck_id             TEXT NOT NULL,
  signal              TEXT NOT NULL CHECK(signal IN ('like','dislike','save','skip')),
  creative_strategy   TEXT NOT NULL,
  human_presence      TEXT NOT NULL CHECK(human_presence IN ('none','hands','model')),
  color_mood          TEXT NOT NULL,
  brand_tone          TEXT NOT NULL,
  slot_number         INTEGER NOT NULL,
  swiped_at           DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_swipe_store ON store_swipe_signals(store_id, swiped_at DESC);
CREATE INDEX IF NOT EXISTS idx_swipe_deck ON store_swipe_signals(deck_id);

-- ============================================
-- Part 3: Store Preference Profile
-- ============================================
CREATE TABLE IF NOT EXISTS store_preferences (
  store_id              TEXT PRIMARY KEY,
  preferred_strategies  TEXT NOT NULL DEFAULT '[]',  -- JSON array, ranked best first
  avoided_strategies    TEXT NOT NULL DEFAULT '[]',  -- JSON array
  preferred_human       TEXT NOT NULL DEFAULT 'mixed', -- 'none'|'hands'|'model'|'mixed'
  preferred_color_mood  TEXT NOT NULL DEFAULT 'rich_warm',
  preferred_brand_tone  TEXT NOT NULL DEFAULT 'warm_organic',
  confidence            REAL NOT NULL DEFAULT 0.0,   -- 0.0-1.0
  signal_count          INTEGER NOT NULL DEFAULT 0,
  updated_at            DATETIME DEFAULT CURRENT_TIMESTAMP
);
