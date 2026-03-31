-- Add winning model columns to stores table
-- Each store has unique models; these track which models perform best

ALTER TABLE stores ADD COLUMN winning_female_model_id TEXT DEFAULT NULL;
ALTER TABLE stores ADD COLUMN winning_male_model_id TEXT DEFAULT NULL;
