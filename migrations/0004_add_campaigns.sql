-- Meta Ads Campaigns
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  meta_connection_id TEXT NOT NULL,
  meta_campaign_id TEXT,
  name TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT 'OUTCOME_SALES',
  status TEXT NOT NULL DEFAULT 'PAUSED',
  daily_budget INTEGER,
  lifetime_budget INTEGER,
  start_time TEXT,
  end_time TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (store_id) REFERENCES stores(id),
  FOREIGN KEY (meta_connection_id) REFERENCES meta_connections(id)
);

-- Ad Sets (targeting groups within campaigns)
CREATE TABLE IF NOT EXISTS ad_sets (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  meta_adset_id TEXT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PAUSED',
  daily_budget INTEGER,
  lifetime_budget INTEGER,
  billing_event TEXT DEFAULT 'IMPRESSIONS',
  optimization_goal TEXT DEFAULT 'OFFSITE_CONVERSIONS',
  bid_strategy TEXT DEFAULT 'LOWEST_COST_WITHOUT_CAP',
  targeting TEXT,
  start_time TEXT,
  end_time TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id)
);

-- Ads (creative + ad set combination)
CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY,
  ad_set_id TEXT NOT NULL,
  generated_ad_id TEXT,
  meta_ad_id TEXT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PAUSED',
  creative_id TEXT,
  headline TEXT,
  primary_text TEXT,
  description TEXT,
  call_to_action TEXT DEFAULT 'SHOP_NOW',
  link_url TEXT,
  image_url TEXT,
  video_url TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ad_set_id) REFERENCES ad_sets(id),
  FOREIGN KEY (generated_ad_id) REFERENCES generated_ads(id)
);

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_campaigns_store ON campaigns(store_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_meta ON campaigns(meta_campaign_id);
CREATE INDEX IF NOT EXISTS idx_adsets_campaign ON ad_sets(campaign_id);
CREATE INDEX IF NOT EXISTS idx_ads_adset ON ads(ad_set_id);
