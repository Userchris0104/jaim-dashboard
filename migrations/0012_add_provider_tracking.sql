-- Add provider tracking to generated_ads table
-- Shows which AI provider generated each ad (gemini, flux, bria, fashn, ideogram)

ALTER TABLE generated_ads ADD COLUMN provider TEXT DEFAULT 'gemini';
ALTER TABLE generated_ads ADD COLUMN generation_duration_ms INTEGER;

-- Index for filtering by provider
CREATE INDEX IF NOT EXISTS idx_generated_ads_provider ON generated_ads(provider);
