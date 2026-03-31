/**
 * Winning Variations Service
 *
 * Identifies high-performing ads using multi-metric attribution
 * and automatically generates variations to scale successful creatives.
 *
 * Attribution Model:
 * - ROAS (40%) - Return on ad spend
 * - CTR (25%) - Click-through rate
 * - Conversion Rate (20%) - Conversions/clicks
 * - Impressions (15%) - Volume/reach bonus
 */

import type { Database, GeneratedAd } from "~/lib/db.server";

// ============================================================================
// Types
// ============================================================================

export interface PerformanceMetrics {
  roas: number;           // Return on Ad Spend (revenue / spend)
  ctr: number;            // Click-Through Rate (%)
  conversionRate: number; // Conversion Rate (%)
  impressions: number;    // Total impressions
  clicks: number;         // Total clicks
  conversions: number;    // Total conversions
  spend: number;          // Total spend ($)
  revenue: number;        // Total revenue ($)
}

export interface PerformanceScore {
  score: number;          // 0-100 normalized score
  isWinning: boolean;     // Meets winning thresholds
  hasStatisticalSignificance: boolean;
  metrics: PerformanceMetrics;
  componentScores: {
    roasScore: number;
    ctrScore: number;
    conversionRateScore: number;
    impressionsScore: number;
  };
}

export type MetricPattern =
  | "high_overall"           // All metrics strong - scale with full variations
  | "high_ctr_low_cr"        // Good hooks, poor conversion - try copy/audience variations
  | "low_ctr_high_cr"        // Poor hooks, good conversion - try image/hook variations
  | "high_roas_low_volume"   // Efficient but needs scale - try audience expansion
  | "balanced_performer";    // Moderate across board - try incremental improvements

export type VariationType = "copy_only" | "image_only" | "full";

export interface VariationStrategy {
  variationType: VariationType;
  count: number;
  reason: string;
  pattern: MetricPattern;
}

export interface WinningVariationsConfig {
  // Thresholds
  minImpressions: number;
  minRoas: number;
  minCtr: number;
  minConversionRate: number;

  // Score weights (must sum to 100)
  weightRoas: number;
  weightCtr: number;
  weightConversionRate: number;
  weightImpressions: number;

  // Variation settings
  maxVariationsPerWinner: number;
  variationCooldownHours: number;
  autoGenerateEnabled: boolean;
}

// Default configuration
export const DEFAULT_CONFIG: WinningVariationsConfig = {
  minImpressions: 100,
  minRoas: 1.5,
  minCtr: 1.0,
  minConversionRate: 1.0,
  weightRoas: 40,
  weightCtr: 25,
  weightConversionRate: 20,
  weightImpressions: 15,
  maxVariationsPerWinner: 3,
  variationCooldownHours: 24,
  autoGenerateEnabled: true,
};

// Target metrics for normalization (100% score)
const TARGET_METRICS = {
  roas: 3.0,         // 3x ROAS = perfect score
  ctr: 3.0,          // 3% CTR = perfect score
  conversionRate: 5.0, // 5% CR = perfect score
  impressions: 10000,  // 10k impressions = full volume bonus
};

// ============================================================================
// Performance Scoring Engine
// ============================================================================

/**
 * Calculate performance score from raw metrics
 */
export function calculatePerformanceScore(
  metrics: PerformanceMetrics,
  config: WinningVariationsConfig = DEFAULT_CONFIG
): PerformanceScore {
  // Normalize each metric to 0-100 scale
  const roasScore = Math.min(100, (metrics.roas / TARGET_METRICS.roas) * 100);
  const ctrScore = Math.min(100, (metrics.ctr / TARGET_METRICS.ctr) * 100);
  const conversionRateScore = Math.min(100, (metrics.conversionRate / TARGET_METRICS.conversionRate) * 100);
  const impressionsScore = Math.min(100, (metrics.impressions / TARGET_METRICS.impressions) * 100);

  // Calculate weighted score
  const score =
    (roasScore * config.weightRoas / 100) +
    (ctrScore * config.weightCtr / 100) +
    (conversionRateScore * config.weightConversionRate / 100) +
    (impressionsScore * config.weightImpressions / 100);

  // Check statistical significance
  const hasStatisticalSignificance = metrics.impressions >= config.minImpressions;

  // Determine if ad is "winning"
  const isWinning =
    hasStatisticalSignificance &&
    score >= 60 &&
    metrics.roas >= config.minRoas;

  return {
    score: Math.round(score * 10) / 10, // Round to 1 decimal
    isWinning,
    hasStatisticalSignificance,
    metrics,
    componentScores: {
      roasScore: Math.round(roasScore * 10) / 10,
      ctrScore: Math.round(ctrScore * 10) / 10,
      conversionRateScore: Math.round(conversionRateScore * 10) / 10,
      impressionsScore: Math.round(impressionsScore * 10) / 10,
    },
  };
}

/**
 * Parse metrics from meta_ads table row
 */
export function parseMetricsFromMetaAd(metaAd: {
  impressions?: number;
  clicks?: number;
  spend?: number;
  conversions?: number;
  revenue?: number;
  ctr?: number;
  roas?: number;
}): PerformanceMetrics {
  const impressions = metaAd.impressions || 0;
  const clicks = metaAd.clicks || 0;
  const spend = metaAd.spend || 0;
  const conversions = metaAd.conversions || 0;
  const revenue = metaAd.revenue || 0;

  // Calculate derived metrics
  const ctr = metaAd.ctr || (impressions > 0 ? (clicks / impressions) * 100 : 0);
  const roas = metaAd.roas || (spend > 0 ? revenue / spend : 0);
  const conversionRate = clicks > 0 ? (conversions / clicks) * 100 : 0;

  return {
    roas,
    ctr,
    conversionRate,
    impressions,
    clicks,
    conversions,
    spend,
    revenue,
  };
}

// ============================================================================
// Metric Pattern Analysis
// ============================================================================

/**
 * Analyze metric patterns to determine WHY an ad is performing well/poorly
 */
export function analyzeMetricPattern(metrics: PerformanceMetrics): MetricPattern {
  const ctrStrong = metrics.ctr >= 2.0;
  const crStrong = metrics.conversionRate >= 3.0;
  const roasStrong = metrics.roas >= 2.5;
  const lowVolume = metrics.impressions < 500;

  // High overall - all metrics strong
  if (ctrStrong && crStrong && roasStrong) {
    return "high_overall";
  }

  // High CTR but low conversion - hooks work but conversion weak
  if (ctrStrong && !crStrong) {
    return "high_ctr_low_cr";
  }

  // Low CTR but high conversion - poor hooks but good conversion
  if (!ctrStrong && crStrong) {
    return "low_ctr_high_cr";
  }

  // High ROAS but low volume - efficient but needs scale
  if (roasStrong && lowVolume) {
    return "high_roas_low_volume";
  }

  // Balanced performer - moderate across the board
  return "balanced_performer";
}

/**
 * Get human-readable description of metric pattern
 */
export function getPatternDescription(pattern: MetricPattern): string {
  switch (pattern) {
    case "high_overall":
      return "Strong performance across all metrics";
    case "high_ctr_low_cr":
      return "Good engagement but low conversions - hooks are working, try different value props";
    case "low_ctr_high_cr":
      return "Low engagement but high conversions - need better scroll-stopping visuals";
    case "high_roas_low_volume":
      return "Efficient but limited reach - try expanding appeal";
    case "balanced_performer":
      return "Moderate performance - incremental optimization recommended";
  }
}

// ============================================================================
// Variation Strategy Selection
// ============================================================================

/**
 * Determine optimal variation strategy based on metric pattern
 */
export function selectVariationStrategy(
  pattern: MetricPattern,
  config: WinningVariationsConfig = DEFAULT_CONFIG
): VariationStrategy {
  switch (pattern) {
    case "high_overall":
      // All metrics strong - scale with full variations
      return {
        variationType: "full",
        count: Math.min(3, config.maxVariationsPerWinner),
        reason: "Strong performance - creating full variations to scale winning formula",
        pattern,
      };

    case "high_ctr_low_cr":
      // Good hooks, poor conversion - try copy/audience variations
      return {
        variationType: "copy_only",
        count: Math.min(2, config.maxVariationsPerWinner),
        reason: "High CTR but low conversion - testing different value propositions and CTAs",
        pattern,
      };

    case "low_ctr_high_cr":
      // Poor hooks, good conversion - try image variations
      return {
        variationType: "image_only",
        count: Math.min(2, config.maxVariationsPerWinner),
        reason: "Low CTR but high conversion - testing different visual hooks",
        pattern,
      };

    case "high_roas_low_volume":
      // Efficient but needs scale - try full variations
      return {
        variationType: "full",
        count: Math.min(2, config.maxVariationsPerWinner),
        reason: "High ROAS with limited reach - expanding appeal with new variations",
        pattern,
      };

    case "balanced_performer":
      // Moderate across board - incremental improvements
      return {
        variationType: "copy_only",
        count: 1,
        reason: "Balanced performance - testing incremental copy improvements",
        pattern,
      };
  }
}

// ============================================================================
// Database Helpers
// ============================================================================

/**
 * Get store's winning variations config, or create default
 */
export async function getOrCreateConfig(
  db: Database,
  storeId: string
): Promise<WinningVariationsConfig> {
  const result = await db.db
    .prepare("SELECT * FROM winning_variations_config WHERE store_id = ?")
    .bind(storeId)
    .first<{
      min_impressions: number;
      min_roas: number;
      min_ctr: number;
      min_conversion_rate: number;
      weight_roas: number;
      weight_ctr: number;
      weight_conversion_rate: number;
      weight_impressions: number;
      max_variations_per_winner: number;
      variation_cooldown_hours: number;
      auto_generate_enabled: number;
    }>();

  if (result) {
    return {
      minImpressions: result.min_impressions,
      minRoas: result.min_roas,
      minCtr: result.min_ctr,
      minConversionRate: result.min_conversion_rate,
      weightRoas: result.weight_roas,
      weightCtr: result.weight_ctr,
      weightConversionRate: result.weight_conversion_rate,
      weightImpressions: result.weight_impressions,
      maxVariationsPerWinner: result.max_variations_per_winner,
      variationCooldownHours: result.variation_cooldown_hours,
      autoGenerateEnabled: result.auto_generate_enabled === 1,
    };
  }

  // Create default config
  const id = crypto.randomUUID();
  await db.db
    .prepare(`
      INSERT INTO winning_variations_config (
        id, store_id, min_impressions, min_roas, min_ctr, min_conversion_rate,
        weight_roas, weight_ctr, weight_conversion_rate, weight_impressions,
        max_variations_per_winner, variation_cooldown_hours, auto_generate_enabled
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      id, storeId,
      DEFAULT_CONFIG.minImpressions, DEFAULT_CONFIG.minRoas,
      DEFAULT_CONFIG.minCtr, DEFAULT_CONFIG.minConversionRate,
      DEFAULT_CONFIG.weightRoas, DEFAULT_CONFIG.weightCtr,
      DEFAULT_CONFIG.weightConversionRate, DEFAULT_CONFIG.weightImpressions,
      DEFAULT_CONFIG.maxVariationsPerWinner, DEFAULT_CONFIG.variationCooldownHours,
      DEFAULT_CONFIG.autoGenerateEnabled ? 1 : 0
    )
    .run();

  return DEFAULT_CONFIG;
}

/**
 * Update ad with performance score and winning status
 */
export async function updateAdPerformance(
  db: Database,
  adId: string,
  performanceScore: PerformanceScore
): Promise<void> {
  const now = new Date().toISOString();
  const metricsJson = JSON.stringify(performanceScore.metrics);

  if (performanceScore.isWinning) {
    // Mark as winning with detection timestamp
    await db.db
      .prepare(`
        UPDATE generated_ads
        SET performance_score = ?,
            performance_metrics = ?,
            is_winning = 1,
            winning_detected_at = COALESCE(winning_detected_at, ?),
            last_metrics_sync_at = ?
        WHERE id = ?
      `)
      .bind(performanceScore.score, metricsJson, now, now, adId)
      .run();
  } else {
    // Update score but not winning status
    await db.db
      .prepare(`
        UPDATE generated_ads
        SET performance_score = ?,
            performance_metrics = ?,
            is_winning = 0,
            last_metrics_sync_at = ?
        WHERE id = ?
      `)
      .bind(performanceScore.score, metricsJson, now, adId)
      .run();
  }
}

/**
 * Get winning ads that need variations generated
 */
export async function getWinningAdsNeedingVariations(
  db: Database,
  storeId: string,
  config: WinningVariationsConfig
): Promise<GeneratedAd[]> {
  const cooldownTime = new Date(
    Date.now() - config.variationCooldownHours * 60 * 60 * 1000
  ).toISOString();

  // Find winning ads that:
  // 1. Are marked as winning
  // 2. Are in_campaign status
  // 3. Haven't had variations generated recently (cooldown)
  // 4. Haven't reached max variations
  const results = await db.db
    .prepare(`
      SELECT ga.*
      FROM generated_ads ga
      WHERE ga.store_id = ?
        AND ga.is_winning = 1
        AND ga.status = 'in_campaign'
        AND (
          ga.id NOT IN (
            SELECT parent_ad_id
            FROM winning_variation_log
            WHERE generated_at > ?
          )
        )
        AND (
          SELECT COUNT(*)
          FROM winning_variation_log
          WHERE parent_ad_id = ga.id
        ) < ?
      ORDER BY ga.performance_score DESC
      LIMIT 10
    `)
    .bind(storeId, cooldownTime, config.maxVariationsPerWinner)
    .all<GeneratedAd>();

  return results.results || [];
}

/**
 * Log variation generation
 */
export async function logVariationGeneration(
  db: Database,
  storeId: string,
  parentAdId: string,
  variationAdId: string,
  variationType: VariationType,
  triggerReason: MetricPattern | "manual",
  parentMetrics: PerformanceMetrics,
  parentScore: number
): Promise<void> {
  const id = crypto.randomUUID();

  await db.db
    .prepare(`
      INSERT INTO winning_variation_log (
        id, store_id, parent_ad_id, variation_ad_id,
        variation_type, trigger_reason, parent_metrics, parent_score
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      id, storeId, parentAdId, variationAdId,
      variationType, triggerReason,
      JSON.stringify(parentMetrics), parentScore
    )
    .run();
}

/**
 * Get variation count for a parent ad
 */
export async function getVariationCount(
  db: Database,
  parentAdId: string
): Promise<number> {
  const result = await db.db
    .prepare("SELECT COUNT(*) as count FROM winning_variation_log WHERE parent_ad_id = ?")
    .bind(parentAdId)
    .first<{ count: number }>();

  return result?.count || 0;
}

/**
 * Get all variations of an ad
 */
export async function getAdVariations(
  db: Database,
  parentAdId: string
): Promise<GeneratedAd[]> {
  const results = await db.db
    .prepare(`
      SELECT ga.*
      FROM generated_ads ga
      INNER JOIN winning_variation_log wvl ON ga.id = wvl.variation_ad_id
      WHERE wvl.parent_ad_id = ?
      ORDER BY wvl.generated_at DESC
    `)
    .bind(parentAdId)
    .all<GeneratedAd>();

  return results.results || [];
}
