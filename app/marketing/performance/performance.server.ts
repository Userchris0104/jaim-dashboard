/**
 * Ad Performance + Fatigue Engine
 *
 * Pulls live metrics from Meta and TikTok, saves to D1, detects creative fatigue,
 * and queues A/B variant generation jobs.
 *
 * Key functions:
 * - pullMetaMetrics() - Calls Meta Marketing API v25.0 Insights endpoint
 * - pullTikTokMetrics() - Calls TikTok Ads API v1.3
 * - saveMetrics() - Upserts into D1 creative_metrics table
 * - detectFatigue() - Evaluates all thresholds and returns status + recommended action
 * - detectWinners() - Declares A/B winner when 1,000 impressions OR 72h elapsed
 * - updateStrategyPerformance() - Aggregates creative_metrics → strategy_performance
 * - getBestStrategy() - Queries strategy_performance to recommend highest-ROAS strategy
 */

// =============================================================================
// TYPES
// =============================================================================

export interface CreativeMetrics {
  creative_id: string;
  platform: "meta" | "tiktok";
  date: string; // YYYY-MM-DD

  // Core metrics
  impressions: number;
  link_clicks: number;
  conversions: number;
  spend: number;
  revenue: number;

  // Calculated metrics
  ctr: number; // link_clicks / impressions
  roas: number; // revenue / spend
  cpc: number; // spend / link_clicks
  cpm: number; // (spend / impressions) * 1000
  conversion_rate: number; // conversions / link_clicks

  // Fatigue indicators
  frequency: number;
  hook_rate?: number; // 3s views / impressions (Meta) or 2s views / impressions (TikTok)

  // Metadata
  updated_at: string;
}

export interface FatigueResult {
  creative_id: string;
  status: "healthy" | "warning" | "fatigued" | "critical";
  score: number; // 0-100, higher = more fatigued
  triggers: string[]; // Which thresholds were hit
  recommended_action: "none" | "monitor" | "generate_variants" | "pause" | "emergency_rotate";
  details: {
    ctr_trend: "stable" | "declining" | "critical";
    frequency_status: "normal" | "high" | "critical";
    roas_status: "profitable" | "marginal" | "unprofitable";
  };
}

export interface ABTestResult {
  test_id: string;
  winner_id: string | null;
  status: "running" | "winner_declared" | "inconclusive";
  confidence: number;
  metrics_comparison: {
    variant_a: { roas: number; ctr: number; conversions: number };
    variant_b: { roas: number; ctr: number; conversions: number };
  };
}

export interface StrategyPerformance {
  strategy: string;
  category: string;
  platform: string;
  avg_roas: number;
  avg_ctr: number;
  total_conversions: number;
  total_spend: number;
  sample_size: number;
  updated_at: string;
}

// =============================================================================
// CONFIGURABLE THRESHOLDS
// Never hardcode — all values should be adjustable
// =============================================================================

export const FATIGUE_THRESHOLDS = {
  // CTR decline thresholds
  CTR_DECLINE_PERCENT: 20, // Flag if CTR drops > 20% from 7-day baseline
  CTR_DECLINE_CONSECUTIVE_DAYS: 3, // Must decline for 3 consecutive days
  CTR_ABSOLUTE_MIN: 0.5, // Pause if CTR < 0.5% after 1,000+ impressions

  // ROAS thresholds
  ROAS_PROFITABLE: 1.0, // ROAS >= 1.0 is profitable
  ROAS_UNPROFITABLE_DAYS: 3, // Queue variants if ROAS < 1.0 for 3 days

  // Frequency thresholds
  FREQUENCY_HIGH: 3.0, // Flag at frequency > 3.0 on prospecting
  FREQUENCY_CRITICAL: 5.0, // Emergency rotate at frequency > 5.0

  // Minimum data requirements
  MIN_IMPRESSIONS_FOR_FATIGUE: 1000,
  MIN_CONVERSIONS_FOR_AUTOMATION: 50, // Per week

  // A/B test declaration
  AB_MIN_IMPRESSIONS: 1000,
  AB_MAX_HOURS: 72,
  AB_CONFIDENCE_THRESHOLD: 0.95,
};

export const BUDGET_SAFETY_RAILS = {
  MAX_REALLOCATION_PERCENT: 50, // Never reallocate > 50% of daily budget
  MAX_INCREASE_PERCENT: 20, // Cap budget increases at 20% per adjustment
  MIN_CONVERSIONS_FOR_AUTOMATION: 50, // Per week
};

// =============================================================================
// META MARKETING API v25.0
// =============================================================================

interface MetaInsightsResponse {
  data: Array<{
    creative_id: string;
    impressions: string;
    inline_link_clicks: string; // NOT "clicks" — must use inline_link_clicks for CTR
    conversions: string;
    spend: string;
    purchase_roas?: Array<{ value: string }>;
    frequency: string;
    video_p25_watched_actions?: Array<{ value: string }>; // For hook rate
    date_start: string;
  }>;
}

/**
 * Pull metrics from Meta Marketing API v25.0
 *
 * IMPORTANT: Uses inline_link_click_ctr (NOT ctr) for accurate CTR
 */
export async function pullMetaMetrics(
  creativeIds: string[],
  accessToken: string,
  adAccountId: string
): Promise<CreativeMetrics[]> {
  const metrics: CreativeMetrics[] = [];
  const today = new Date().toISOString().split("T")[0];

  for (const creativeId of creativeIds) {
    try {
      const params = new URLSearchParams({
        access_token: accessToken,
        fields: [
          "impressions",
          "inline_link_clicks",
          "actions",
          "spend",
          "purchase_roas",
          "frequency",
          "video_p25_watched_actions",
        ].join(","),
        date_preset: "last_7d",
        level: "ad",
        filtering: JSON.stringify([
          { field: "ad.creative_id", operator: "EQUAL", value: creativeId },
        ]),
      });

      const response = await fetch(
        `https://graph.facebook.com/v25.0/act_${adAccountId}/insights?${params}`
      );

      if (!response.ok) {
        console.error(`[Performance] Meta API error for ${creativeId}:`, response.status);
        continue;
      }

      const data = (await response.json()) as MetaInsightsResponse;

      for (const row of data.data || []) {
        const impressions = parseInt(row.impressions) || 0;
        const linkClicks = parseInt(row.inline_link_clicks) || 0;
        const conversions = parseInt(row.conversions) || 0;
        const spend = parseFloat(row.spend) || 0;
        const revenue =
          row.purchase_roas?.[0]?.value
            ? spend * parseFloat(row.purchase_roas[0].value)
            : 0;

        // Calculate hook rate (3s video views / impressions)
        const videoViews = row.video_p25_watched_actions?.[0]?.value
          ? parseInt(row.video_p25_watched_actions[0].value)
          : 0;

        metrics.push({
          creative_id: creativeId,
          platform: "meta",
          date: row.date_start,
          impressions,
          link_clicks: linkClicks,
          conversions,
          spend,
          revenue,
          ctr: impressions > 0 ? (linkClicks / impressions) * 100 : 0,
          roas: spend > 0 ? revenue / spend : 0,
          cpc: linkClicks > 0 ? spend / linkClicks : 0,
          cpm: impressions > 0 ? (spend / impressions) * 1000 : 0,
          conversion_rate: linkClicks > 0 ? (conversions / linkClicks) * 100 : 0,
          frequency: parseFloat(row.frequency) || 0,
          hook_rate: impressions > 0 ? (videoViews / impressions) * 100 : undefined,
          updated_at: today,
        });
      }
    } catch (error) {
      console.error(`[Performance] Error pulling Meta metrics for ${creativeId}:`, error);
    }
  }

  return metrics;
}

// =============================================================================
// TIKTOK ADS API v1.3
// =============================================================================

interface TikTokInsightsResponse {
  data: {
    list: Array<{
      metrics: {
        impressions: string;
        clicks: string;
        conversions: string;
        spend: string;
        total_complete_payment_roas: string;
        frequency: string;
        video_watched_2s: string; // TikTok hook rate
      };
      dimensions: {
        stat_time_day: string;
      };
    }>;
  };
}

/**
 * Pull metrics from TikTok Ads API v1.3
 *
 * Hook rate = video_watched_2s / impressions
 */
export async function pullTikTokMetrics(
  creativeIds: string[],
  accessToken: string,
  advertiserId: string
): Promise<CreativeMetrics[]> {
  const metrics: CreativeMetrics[] = [];
  const today = new Date().toISOString().split("T")[0];

  // Calculate date range (last 7 days)
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 7);

  for (const creativeId of creativeIds) {
    try {
      const response = await fetch(
        `https://business-api.tiktok.com/open_api/v1.3/report/integrated/get/`,
        {
          method: "POST",
          headers: {
            "Access-Token": accessToken,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            advertiser_id: advertiserId,
            report_type: "BASIC",
            dimensions: ["creative_id", "stat_time_day"],
            metrics: [
              "impressions",
              "clicks",
              "conversions",
              "spend",
              "total_complete_payment_roas",
              "frequency",
              "video_watched_2s",
            ],
            data_level: "AUCTION_CREATIVE",
            start_date: startDate.toISOString().split("T")[0],
            end_date: endDate.toISOString().split("T")[0],
            filters: [
              {
                field_name: "creative_id",
                filter_type: "IN",
                filter_value: JSON.stringify([creativeId]),
              },
            ],
          }),
        }
      );

      if (!response.ok) {
        console.error(`[Performance] TikTok API error for ${creativeId}:`, response.status);
        continue;
      }

      const data = (await response.json()) as TikTokInsightsResponse;

      for (const row of data.data?.list || []) {
        const m = row.metrics;
        const impressions = parseInt(m.impressions) || 0;
        const clicks = parseInt(m.clicks) || 0;
        const conversions = parseInt(m.conversions) || 0;
        const spend = parseFloat(m.spend) || 0;
        const roas = parseFloat(m.total_complete_payment_roas) || 0;
        const video2s = parseInt(m.video_watched_2s) || 0;

        metrics.push({
          creative_id: creativeId,
          platform: "tiktok",
          date: row.dimensions.stat_time_day,
          impressions,
          link_clicks: clicks,
          conversions,
          spend,
          revenue: spend * roas,
          ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
          roas,
          cpc: clicks > 0 ? spend / clicks : 0,
          cpm: impressions > 0 ? (spend / impressions) * 1000 : 0,
          conversion_rate: clicks > 0 ? (conversions / clicks) * 100 : 0,
          frequency: parseFloat(m.frequency) || 0,
          hook_rate: impressions > 0 ? (video2s / impressions) * 100 : undefined,
          updated_at: today,
        });
      }
    } catch (error) {
      console.error(`[Performance] Error pulling TikTok metrics for ${creativeId}:`, error);
    }
  }

  return metrics;
}

// =============================================================================
// DATABASE OPERATIONS
// =============================================================================

/**
 * Save metrics to D1 database
 *
 * Upserts into creative_metrics table (unique on creative_id × platform × date)
 */
export async function saveMetrics(db: D1Database, metrics: CreativeMetrics[]): Promise<void> {
  for (const m of metrics) {
    await db
      .prepare(
        `INSERT INTO creative_metrics (
          creative_id, platform, date, impressions, link_clicks, conversions,
          spend, revenue, ctr, roas, cpc, cpm, conversion_rate, frequency, hook_rate, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(creative_id, platform, date) DO UPDATE SET
          impressions = excluded.impressions,
          link_clicks = excluded.link_clicks,
          conversions = excluded.conversions,
          spend = excluded.spend,
          revenue = excluded.revenue,
          ctr = excluded.ctr,
          roas = excluded.roas,
          cpc = excluded.cpc,
          cpm = excluded.cpm,
          conversion_rate = excluded.conversion_rate,
          frequency = excluded.frequency,
          hook_rate = excluded.hook_rate,
          updated_at = excluded.updated_at`
      )
      .bind(
        m.creative_id,
        m.platform,
        m.date,
        m.impressions,
        m.link_clicks,
        m.conversions,
        m.spend,
        m.revenue,
        m.ctr,
        m.roas,
        m.cpc,
        m.cpm,
        m.conversion_rate,
        m.frequency,
        m.hook_rate || null,
        m.updated_at
      )
      .run();
  }

  console.log(`[Performance] Saved ${metrics.length} metric records`);
}

/**
 * Get historical metrics for a creative
 */
export async function getCreativeHistory(
  db: D1Database,
  creativeId: string,
  platform: "meta" | "tiktok",
  days: number = 7
): Promise<CreativeMetrics[]> {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - days);

  const results = await db
    .prepare(
      `SELECT * FROM creative_metrics
       WHERE creative_id = ? AND platform = ? AND date >= ?
       ORDER BY date DESC`
    )
    .bind(creativeId, platform, cutoffDate.toISOString().split("T")[0])
    .all<CreativeMetrics>();

  return results.results || [];
}

// =============================================================================
// FATIGUE DETECTION
// =============================================================================

/**
 * Detect creative fatigue
 *
 * Evaluates all thresholds and returns status + recommended action
 */
export async function detectFatigue(
  db: D1Database,
  creativeId: string,
  platform: "meta" | "tiktok"
): Promise<FatigueResult> {
  const history = await getCreativeHistory(db, creativeId, platform, 7);

  const triggers: string[] = [];
  let fatigueScore = 0;

  // Default result
  const result: FatigueResult = {
    creative_id: creativeId,
    status: "healthy",
    score: 0,
    triggers: [],
    recommended_action: "none",
    details: {
      ctr_trend: "stable",
      frequency_status: "normal",
      roas_status: "profitable",
    },
  };

  if (history.length < 3) {
    // Not enough data
    return result;
  }

  // Calculate totals
  const totalImpressions = history.reduce((sum, m) => sum + m.impressions, 0);
  const latestMetrics = history[0];
  const oldestMetrics = history[history.length - 1];

  // Skip if not enough impressions
  if (totalImpressions < FATIGUE_THRESHOLDS.MIN_IMPRESSIONS_FOR_FATIGUE) {
    return result;
  }

  // 1. CTR decline check
  if (oldestMetrics.ctr > 0) {
    const ctrDecline = ((oldestMetrics.ctr - latestMetrics.ctr) / oldestMetrics.ctr) * 100;

    if (ctrDecline > FATIGUE_THRESHOLDS.CTR_DECLINE_PERCENT) {
      // Check if consecutive
      let consecutiveDeclines = 0;
      for (let i = 0; i < history.length - 1; i++) {
        if (history[i].ctr < history[i + 1].ctr) {
          consecutiveDeclines++;
        } else {
          break;
        }
      }

      if (consecutiveDeclines >= FATIGUE_THRESHOLDS.CTR_DECLINE_CONSECUTIVE_DAYS) {
        triggers.push(`CTR declined ${ctrDecline.toFixed(1)}% over ${consecutiveDeclines} days`);
        fatigueScore += 30;
        result.details.ctr_trend = "declining";
      }
    }
  }

  // 2. Absolute CTR check
  if (latestMetrics.ctr < FATIGUE_THRESHOLDS.CTR_ABSOLUTE_MIN) {
    triggers.push(`CTR ${latestMetrics.ctr.toFixed(2)}% below ${FATIGUE_THRESHOLDS.CTR_ABSOLUTE_MIN}% minimum`);
    fatigueScore += 40;
    result.details.ctr_trend = "critical";
  }

  // 3. Frequency check
  if (latestMetrics.frequency > FATIGUE_THRESHOLDS.FREQUENCY_CRITICAL) {
    triggers.push(`Frequency ${latestMetrics.frequency.toFixed(1)} exceeds critical threshold`);
    fatigueScore += 50;
    result.details.frequency_status = "critical";
  } else if (latestMetrics.frequency > FATIGUE_THRESHOLDS.FREQUENCY_HIGH) {
    triggers.push(`Frequency ${latestMetrics.frequency.toFixed(1)} is high`);
    fatigueScore += 20;
    result.details.frequency_status = "high";
  }

  // 4. ROAS check
  const avgRoas = history.reduce((sum, m) => sum + m.roas, 0) / history.length;
  const unprofitableDays = history.filter((m) => m.roas < FATIGUE_THRESHOLDS.ROAS_PROFITABLE).length;

  if (unprofitableDays >= FATIGUE_THRESHOLDS.ROAS_UNPROFITABLE_DAYS) {
    triggers.push(`ROAS < 1.0 for ${unprofitableDays} days`);
    fatigueScore += 25;
    result.details.roas_status = "unprofitable";
  } else if (avgRoas < 1.5) {
    result.details.roas_status = "marginal";
  }

  // 5. Death spiral check (frequency rising + CTR falling simultaneously)
  if (
    result.details.frequency_status !== "normal" &&
    result.details.ctr_trend !== "stable"
  ) {
    triggers.push("Fatigue death spiral: frequency rising while CTR falling");
    fatigueScore += 30;
  }

  // Calculate final score and status
  result.score = Math.min(100, fatigueScore);
  result.triggers = triggers;

  if (fatigueScore >= 80) {
    result.status = "critical";
    result.recommended_action = "emergency_rotate";
  } else if (fatigueScore >= 50) {
    result.status = "fatigued";
    result.recommended_action = "generate_variants";
  } else if (fatigueScore >= 25) {
    result.status = "warning";
    result.recommended_action = "monitor";
  }

  return result;
}

// =============================================================================
// A/B TEST WINNER DETECTION
// =============================================================================

/**
 * Detect A/B test winners
 *
 * Declares winner when 1,000 impressions OR 72h elapsed
 */
export async function detectWinners(
  db: D1Database,
  testId: string
): Promise<ABTestResult> {
  // Get test details
  const test = await db
    .prepare("SELECT * FROM ab_tests WHERE id = ?")
    .bind(testId)
    .first<{
      id: string;
      variant_a_id: string;
      variant_b_id: string;
      created_at: string;
      status: string;
    }>();

  if (!test) {
    throw new Error(`A/B test ${testId} not found`);
  }

  // Get metrics for both variants
  const variantAMetrics = await getCreativeHistory(db, test.variant_a_id, "meta", 7);
  const variantBMetrics = await getCreativeHistory(db, test.variant_b_id, "meta", 7);

  // Aggregate metrics
  const aggregateMetrics = (metrics: CreativeMetrics[]) => ({
    impressions: metrics.reduce((sum, m) => sum + m.impressions, 0),
    conversions: metrics.reduce((sum, m) => sum + m.conversions, 0),
    spend: metrics.reduce((sum, m) => sum + m.spend, 0),
    revenue: metrics.reduce((sum, m) => sum + m.revenue, 0),
    ctr: metrics.length > 0 ? metrics.reduce((sum, m) => sum + m.ctr, 0) / metrics.length : 0,
    roas: metrics.length > 0 ? metrics.reduce((sum, m) => sum + m.roas, 0) / metrics.length : 0,
  });

  const a = aggregateMetrics(variantAMetrics);
  const b = aggregateMetrics(variantBMetrics);

  // Check if we have enough data
  const totalImpressions = a.impressions + b.impressions;
  const hoursElapsed =
    (Date.now() - new Date(test.created_at).getTime()) / (1000 * 60 * 60);

  const result: ABTestResult = {
    test_id: testId,
    winner_id: null,
    status: "running",
    confidence: 0,
    metrics_comparison: {
      variant_a: { roas: a.roas, ctr: a.ctr, conversions: a.conversions },
      variant_b: { roas: b.roas, ctr: b.ctr, conversions: b.conversions },
    },
  };

  // Check if ready to declare winner
  if (
    totalImpressions < FATIGUE_THRESHOLDS.AB_MIN_IMPRESSIONS &&
    hoursElapsed < FATIGUE_THRESHOLDS.AB_MAX_HOURS
  ) {
    return result;
  }

  // Calculate statistical significance (simplified)
  // In production, use proper statistical tests
  const roasDiff = Math.abs(a.roas - b.roas);
  const avgRoas = (a.roas + b.roas) / 2;
  const relativeEffect = avgRoas > 0 ? roasDiff / avgRoas : 0;

  // Simple confidence estimate based on sample size and effect size
  const confidence = Math.min(
    0.99,
    0.5 + (totalImpressions / 5000) * 0.3 + relativeEffect * 0.2
  );

  result.confidence = confidence;

  if (confidence >= FATIGUE_THRESHOLDS.AB_CONFIDENCE_THRESHOLD) {
    result.status = "winner_declared";
    result.winner_id = a.roas > b.roas ? test.variant_a_id : test.variant_b_id;

    // Update test in database
    await db
      .prepare("UPDATE ab_tests SET status = 'completed', winner_id = ? WHERE id = ?")
      .bind(result.winner_id, testId)
      .run();
  } else if (hoursElapsed >= FATIGUE_THRESHOLDS.AB_MAX_HOURS) {
    result.status = "inconclusive";
  }

  return result;
}

// =============================================================================
// STRATEGY PERFORMANCE LEARNING
// =============================================================================

/**
 * Update strategy performance table
 *
 * Aggregates creative_metrics → strategy_performance for the learning system
 */
export async function updateStrategyPerformance(db: D1Database): Promise<void> {
  const now = new Date().toISOString();

  // Aggregate metrics by strategy, category, platform
  await db
    .prepare(
      `INSERT INTO strategy_performance (strategy, category, platform, avg_roas, avg_ctr, total_conversions, total_spend, sample_size, updated_at)
       SELECT
         ct.creative_strategy as strategy,
         ct.product_category as category,
         cm.platform,
         AVG(cm.roas) as avg_roas,
         AVG(cm.ctr) as avg_ctr,
         SUM(cm.conversions) as total_conversions,
         SUM(cm.spend) as total_spend,
         COUNT(DISTINCT cm.creative_id) as sample_size,
         ? as updated_at
       FROM creative_metrics cm
       JOIN creative_tags ct ON cm.creative_id = ct.creative_id
       WHERE cm.date >= date('now', '-30 days')
       GROUP BY ct.creative_strategy, ct.product_category, cm.platform
       ON CONFLICT(strategy, category, platform) DO UPDATE SET
         avg_roas = excluded.avg_roas,
         avg_ctr = excluded.avg_ctr,
         total_conversions = excluded.total_conversions,
         total_spend = excluded.total_spend,
         sample_size = excluded.sample_size,
         updated_at = excluded.updated_at`
    )
    .bind(now)
    .run();

  console.log("[Performance] Updated strategy performance table");
}

/**
 * Get best performing strategy for a category/platform
 *
 * Queries strategy_performance to recommend highest-ROAS strategy
 */
export async function getBestStrategy(
  db: D1Database,
  category: string,
  platform: string
): Promise<{ strategy: string; avg_roas: number; confidence: number } | null> {
  const result = await db
    .prepare(
      `SELECT strategy, avg_roas, sample_size
       FROM strategy_performance
       WHERE category = ? AND platform = ?
       ORDER BY avg_roas DESC
       LIMIT 1`
    )
    .bind(category, platform)
    .first<{ strategy: string; avg_roas: number; sample_size: number }>();

  if (!result) {
    return null;
  }

  // Calculate confidence based on sample size
  const confidence = Math.min(0.95, 0.5 + (result.sample_size / 100) * 0.45);

  return {
    strategy: result.strategy,
    avg_roas: result.avg_roas,
    confidence,
  };
}

// =============================================================================
// BATCH OPERATIONS
// =============================================================================

/**
 * Pull and save metrics for all active creatives
 */
export async function syncAllMetrics(
  db: D1Database,
  metaAccessToken: string,
  metaAdAccountId: string,
  tiktokAccessToken: string,
  tiktokAdvertiserId: string
): Promise<{ meta: number; tiktok: number }> {
  // Get active creative IDs
  const activeCreatives = await db
    .prepare(
      `SELECT DISTINCT cm.creative_id, cm.platform
       FROM creative_metrics cm
       WHERE cm.date >= date('now', '-7 days')
       UNION
       SELECT id as creative_id, 'meta' as platform
       FROM generated_ads
       WHERE status = 'published' AND created_at >= date('now', '-30 days')`
    )
    .all<{ creative_id: string; platform: string }>();

  const metaIds = activeCreatives.results
    ?.filter((c) => c.platform === "meta")
    .map((c) => c.creative_id) || [];
  const tiktokIds = activeCreatives.results
    ?.filter((c) => c.platform === "tiktok")
    .map((c) => c.creative_id) || [];

  // Pull and save Meta metrics
  let metaCount = 0;
  if (metaIds.length > 0 && metaAccessToken) {
    const metaMetrics = await pullMetaMetrics(metaIds, metaAccessToken, metaAdAccountId);
    await saveMetrics(db, metaMetrics);
    metaCount = metaMetrics.length;
  }

  // Pull and save TikTok metrics
  let tiktokCount = 0;
  if (tiktokIds.length > 0 && tiktokAccessToken) {
    const tiktokMetrics = await pullTikTokMetrics(tiktokIds, tiktokAccessToken, tiktokAdvertiserId);
    await saveMetrics(db, tiktokMetrics);
    tiktokCount = tiktokMetrics.length;
  }

  return { meta: metaCount, tiktok: tiktokCount };
}

/**
 * Evaluate fatigue for all active creatives and queue actions
 */
export async function evaluateAllFatigue(
  db: D1Database
): Promise<{ fatigued: string[]; critical: string[] }> {
  const fatigued: string[] = [];
  const critical: string[] = [];

  // Get active creatives
  const activeCreatives = await db
    .prepare(
      `SELECT DISTINCT creative_id, platform
       FROM creative_metrics
       WHERE date >= date('now', '-7 days')`
    )
    .all<{ creative_id: string; platform: "meta" | "tiktok" }>();

  for (const creative of activeCreatives.results || []) {
    const result = await detectFatigue(db, creative.creative_id, creative.platform);

    if (result.status === "critical") {
      critical.push(creative.creative_id);
    } else if (result.status === "fatigued") {
      fatigued.push(creative.creative_id);
    }
  }

  return { fatigued, critical };
}
