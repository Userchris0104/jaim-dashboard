-- Add ad_copy JSON field to generated_ads
-- This field stores the complete ad copy as JSON for easier access
-- Format: { headline, primaryText, ctaButton, description }
ALTER TABLE generated_ads ADD COLUMN ad_copy TEXT;
