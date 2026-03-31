/**
 * Metrics Sync Service
 *
 * Syncs performance metrics from Meta Ads API and updates
 * ad performance scores for winning ad detection.
 */

import type { Database, GeneratedAd } from "~/lib/db.server";
import { getAdInsights, getMetaConnectionByStore, type MetaConnection } from "./meta.server";
import {
  calculatePerformanceScore,
  parseMetricsFromMetaAd,
  updateAdPerformance,
  getOrCreateConfig,
  type PerformanceMetrics,
  type PerformanceScore,
} from "./winning-variations.server";

// ============================================================================
// Types
// ============================================================================

export interface MetaAdRecord {
  id: string;
  generated_ad_id: string;
  meta_ad_id: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  revenue: number;
  ctr: number;
  cpc: number;
  roas: number;
}

export interface SyncResult {
  storeId: string;
  synced: number;
  errors: string[];
  newWinners: string[];
}

// ============================================================================
// Core Sync Functions
// ============================================================================

/**
 * Sync metrics for a single store's Meta ads
 */
export async function syncStoreMetrics(
  db: Database,
  storeId: string,
  env: { DB: D1Database }
): Promise<SyncResult> {
  const result: SyncResult = {
    storeId,
    synced: 0,
    errors: [],
    newWinners: [],
  };

  try {
    // Get Meta connection for this store
    const connection = await getMetaConnectionByStore(env, storeId);

    if (!connection || !connection.access_token) {
      result.errors.push("No Meta connection found for store");
      return result;
    }

    // Get config for scoring
    const config = await getOrCreateConfig(db, storeId);

    // Get all meta_ads for this store that are active
    const metaAds = await db.db
      .prepare(`
        SELECT ma.*, ga.id as jaim_ad_id, ga.is_winning as was_winning
        FROM meta_ads ma
        INNER JOIN generated_ads ga ON ma.generated_ad_id = ga.id
        WHERE ga.store_id = ?
          AND ga.status = 'in_campaign'
          AND ma.meta_ad_id IS NOT NULL
      `)
      .bind(storeId)
      .all<MetaAdRecord & { jaim_ad_id: string; was_winning: number }>();

    if (!metaAds.results || metaAds.results.length === 0) {
      return result;
    }

    // Fetch insights for each ad
    for (const metaAd of metaAds.results) {
      try {
        // Fetch fresh metrics from Meta API
        const insights = await getAdInsights(
          metaAd.meta_ad_id,
          connection.access_token,
          "last_7d"
        );

        // Update meta_ads table with fresh metrics
        const now = new Date().toISOString();
        await db.db
          .prepare(`
            UPDATE meta_ads
            SET impressions = ?,
                clicks = ?,
                spend = ?,
                conversions = ?,
                revenue = ?,
                ctr = ?,
                cpc = ?,
                roas = ?,
                metrics_updated_at = ?
            WHERE id = ?
          `)
          .bind(
            insights.impressions,
            insights.clicks,
            insights.spend,
            insights.conversions,
            insights.spend * insights.roas, // Calculate revenue
            insights.ctr,
            insights.cpc,
            insights.roas,
            now,
            metaAd.id
          )
          .run();

        // Calculate performance score
        const metrics = parseMetricsFromMetaAd({
          impressions: insights.impressions,
          clicks: insights.clicks,
          spend: insights.spend,
          conversions: insights.conversions,
          revenue: insights.spend * insights.roas,
          ctr: insights.ctr,
          roas: insights.roas,
        });

        const score = calculatePerformanceScore(metrics, config);

        // Update generated_ads with performance data
        await updateAdPerformance(db, metaAd.generated_ad_id, score);

        // Track new winners
        if (score.isWinning && !metaAd.was_winning) {
          result.newWinners.push(metaAd.generated_ad_id);
        }

        result.synced++;

        console.log(`[MetricsSync] Updated ad ${metaAd.meta_ad_id}: score=${score.score}, winning=${score.isWinning}`);
      } catch (adError) {
        const errorMsg = adError instanceof Error ? adError.message : "Unknown error";
        result.errors.push(`Ad ${metaAd.meta_ad_id}: ${errorMsg}`);
        console.error(`[MetricsSync] Failed to sync ad ${metaAd.meta_ad_id}:`, adError);
      }
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Unknown error";
    result.errors.push(`Store sync failed: ${errorMsg}`);
    console.error(`[MetricsSync] Failed to sync store ${storeId}:`, error);
  }

  return result;
}

/**
 * Sync metrics for all active stores
 */
export async function syncAllStoreMetrics(
  db: Database,
  env: { DB: D1Database }
): Promise<SyncResult[]> {
  // Get all stores with Meta connections
  const stores = await db.db
    .prepare(`
      SELECT DISTINCT s.id
      FROM stores s
      INNER JOIN meta_connections mc ON s.id = mc.store_id
      WHERE mc.is_active = 1
    `)
    .all<{ id: string }>();

  const results: SyncResult[] = [];

  for (const store of stores.results || []) {
    const result = await syncStoreMetrics(db, store.id, env);
    results.push(result);
  }

  return results;
}

/**
 * Get ads needing metrics sync (not synced recently)
 */
export async function getAdsNeedingSync(
  db: Database,
  storeId: string,
  maxAgeHours: number = 6
): Promise<GeneratedAd[]> {
  const cutoff = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000).toISOString();

  const results = await db.db
    .prepare(`
      SELECT ga.*
      FROM generated_ads ga
      INNER JOIN meta_ads ma ON ga.id = ma.generated_ad_id
      WHERE ga.store_id = ?
        AND ga.status = 'in_campaign'
        AND (ga.last_metrics_sync_at IS NULL OR ga.last_metrics_sync_at < ?)
      ORDER BY ga.last_metrics_sync_at ASC
      LIMIT 50
    `)
    .bind(storeId, cutoff)
    .all<GeneratedAd>();

  return results.results || [];
}

// ============================================================================
// Mock Metrics (for development without Meta API)
// ============================================================================

/**
 * Generate mock metrics for testing
 */
export function generateMockMetrics(seed?: string): PerformanceMetrics {
  // Use seed for consistent randomness if provided
  const random = (min: number, max: number) => {
    const seedNum = seed ? seed.split("").reduce((a, c) => a + c.charCodeAt(0), 0) : Math.random() * 1000;
    const val = Math.sin(seedNum) * 10000;
    const normalized = val - Math.floor(val);
    return min + normalized * (max - min);
  };

  const impressions = Math.floor(random(50, 5000));
  const ctr = random(0.5, 4.0);
  const clicks = Math.floor(impressions * (ctr / 100));
  const conversionRate = random(1.0, 8.0);
  const conversions = Math.floor(clicks * (conversionRate / 100));
  const cpc = random(0.3, 2.5);
  const spend = clicks * cpc;
  const avgOrderValue = random(30, 150);
  const revenue = conversions * avgOrderValue;
  const roas = spend > 0 ? revenue / spend : 0;

  return {
    impressions,
    clicks,
    conversions,
    spend: Math.round(spend * 100) / 100,
    revenue: Math.round(revenue * 100) / 100,
    ctr: Math.round(ctr * 100) / 100,
    conversionRate: Math.round(conversionRate * 100) / 100,
    roas: Math.round(roas * 100) / 100,
  };
}

/**
 * Sync mock metrics for development
 */
export async function syncMockMetrics(
  db: Database,
  storeId: string
): Promise<SyncResult> {
  const result: SyncResult = {
    storeId,
    synced: 0,
    errors: [],
    newWinners: [],
  };

  try {
    const config = await getOrCreateConfig(db, storeId);

    // Get all in_campaign ads for this store
    const ads = await db.db
      .prepare(`
        SELECT id, is_winning
        FROM generated_ads
        WHERE store_id = ?
          AND status = 'in_campaign'
      `)
      .bind(storeId)
      .all<{ id: string; is_winning: number }>();

    for (const ad of ads.results || []) {
      // Generate mock metrics
      const metrics = generateMockMetrics(ad.id);
      const score = calculatePerformanceScore(metrics, config);

      // Update ad with mock performance data
      await updateAdPerformance(db, ad.id, score);

      if (score.isWinning && !ad.is_winning) {
        result.newWinners.push(ad.id);
      }

      result.synced++;
    }

    console.log(`[MetricsSync] Mock sync completed for store ${storeId}: ${result.synced} ads, ${result.newWinners.length} new winners`);
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Unknown error";
    result.errors.push(`Mock sync failed: ${errorMsg}`);
  }

  return result;
}
