-- Add Seasonal Days setting to store_preferences
-- When enabled, automatically themes ads around upcoming holidays and shopping events

ALTER TABLE store_preferences ADD COLUMN seasonal_days INTEGER DEFAULT 0;

-- Also add to stores table for stores without preferences yet
ALTER TABLE stores ADD COLUMN seasonal_days INTEGER DEFAULT 0;
