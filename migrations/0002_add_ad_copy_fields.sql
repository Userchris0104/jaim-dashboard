-- Add ad platform copy fields to generated_ads
ALTER TABLE generated_ads ADD COLUMN ad_primary_text TEXT;
ALTER TABLE generated_ads ADD COLUMN ad_headline TEXT;
ALTER TABLE generated_ads ADD COLUMN ad_description TEXT;
ALTER TABLE generated_ads ADD COLUMN ad_cta_button TEXT;
