-- Migration: Add cleaned_image_key to products table
-- This caches the R2 key of background-removed product images
-- for the two-stage ad generation pipeline (Claid + GPT Image)

ALTER TABLE products ADD COLUMN cleaned_image_key TEXT;

-- Index for quick lookups when checking cache
CREATE INDEX IF NOT EXISTS idx_products_cleaned_image_key ON products(cleaned_image_key);
