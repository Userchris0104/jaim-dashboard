/**
 * API Route: Cron Autopilot Trigger
 *
 * POST /api/cron/autopilot
 * Manually triggers the autopilot cron job (for testing or manual runs)
 *
 * Also handles processing of queued ads from the scheduled cron
 */

import type { Route } from "./+types/api.cron.autopilot";
import { getDB } from "~/lib/db.server";
import { runHybridAutopilot } from "~/services/autopilot.server";

interface CloudflareEnv {
  DB: D1Database;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
}

/**
 * POST: Manually trigger autopilot for all enabled stores
 * Can also be called by external cron services (e.g., cron-job.org)
 */
export async function action({ request, context }: Route.ActionArgs) {
  // Allow POST only
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  // Optional: Add a secret key for external cron services
  const url = new URL(request.url);
  const cronSecret = url.searchParams.get("secret");
  const expectedSecret = "jaim-cron-2024"; // In production, use env variable

  // Check for authorization (either session or cron secret)
  const authHeader = request.headers.get("Authorization");
  const isInternalCall = authHeader?.startsWith("Bearer ");

  if (!isInternalCall && cronSecret !== expectedSecret) {
    // Try session auth as fallback
    try {
      const db = getDB(context);
      const sessionCookie = request.headers.get("Cookie");
      if (!sessionCookie?.includes("jaim_session")) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
    } catch {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const env = (context as unknown as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;
  const db = getDB(context as { cloudflare: { env: { DB: D1Database } } });

  console.log(`[CronAPI] Manual autopilot trigger at ${new Date().toISOString()}`);

  try {
    // Get all stores with autopilot enabled
    const storesResult = await env.DB
      .prepare(`
        SELECT s.id, s.shop_name, s.shopify_domain, a.generation_mode, a.weekly_ad_limit
        FROM stores s
        LEFT JOIN autopilot_settings a ON s.id = a.store_id
        WHERE a.generation_mode IN ('autopilot', 'hybrid')
      `)
      .all();

    const stores = storesResult.results || [];
    console.log(`[CronAPI] Found ${stores.length} stores with autopilot enabled`);

    const results: Array<{
      storeId: string;
      shopName: string;
      success: boolean;
      adsGenerated?: number;
      error?: string;
    }> = [];

    // Process each store
    for (const store of stores) {
      const storeId = store.id as string;
      const shopName = (store.shop_name || store.shopify_domain) as string;

      try {
        const result = await runHybridAutopilot(
          db,
          storeId,
          "scheduled_autopilot",
          env.OPENAI_API_KEY,
          env.GEMINI_API_KEY,
          context
        );

        results.push({
          storeId,
          shopName,
          success: true,
          adsGenerated: result.adsGenerated,
        });

        console.log(`[CronAPI] Store ${shopName}: Generated ${result.adsGenerated} ads`);

      } catch (storeError) {
        console.error(`[CronAPI] Store ${storeId} error:`, storeError);
        results.push({
          storeId,
          shopName,
          success: false,
          error: storeError instanceof Error ? storeError.message : "Unknown error",
        });
      }
    }

    const totalAds = results.reduce((sum, r) => sum + (r.adsGenerated || 0), 0);
    const successCount = results.filter(r => r.success).length;

    return Response.json({
      success: true,
      message: `Processed ${stores.length} stores, generated ${totalAds} ads`,
      summary: {
        storesProcessed: stores.length,
        storesSuccessful: successCount,
        totalAdsGenerated: totalAds,
      },
      results,
    });

  } catch (error) {
    console.error("[CronAPI] Autopilot cron failed:", error);
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : "Cron failed" },
      { status: 500 }
    );
  }
}

/**
 * GET: Check cron status and next scheduled runs
 */
export async function loader({ context }: Route.LoaderArgs) {
  const env = (context as { cloudflare: { env: CloudflareEnv } }).cloudflare.env;

  try {
    // Get count of stores with autopilot enabled
    const storesResult = await env.DB
      .prepare(`
        SELECT COUNT(*) as count FROM stores s
        LEFT JOIN autopilot_settings a ON s.id = a.store_id
        WHERE a.generation_mode IN ('autopilot', 'hybrid')
      `)
      .first<{ count: number }>();

    // Get recent autopilot activity
    const recentActivity = await env.DB
      .prepare(`
        SELECT COUNT(*) as count FROM autopilot_generation_log
        WHERE created_at > datetime('now', '-24 hours')
      `)
      .first<{ count: number }>();

    return Response.json({
      service: "cron-autopilot",
      status: "ready",
      schedule: {
        crons: ["0 6 * * *", "0 18 * * *"],
        description: "Runs at 6 AM and 6 PM UTC daily",
        nextRunApprox: getNextCronRun(),
      },
      stats: {
        autopilotEnabledStores: storesResult?.count || 0,
        adsGeneratedLast24h: recentActivity?.count || 0,
      },
      manualTrigger: "POST /api/cron/autopilot?secret=jaim-cron-2024",
    });

  } catch {
    return Response.json({
      service: "cron-autopilot",
      status: "ready",
      schedule: {
        crons: ["0 6 * * *", "0 18 * * *"],
        description: "Runs at 6 AM and 6 PM UTC daily",
      },
    });
  }
}

function getNextCronRun(): string {
  const now = new Date();
  const utcHour = now.getUTCHours();

  // Next run is either 6 AM or 6 PM UTC
  let nextRun = new Date(now);
  nextRun.setUTCMinutes(0, 0, 0);

  if (utcHour < 6) {
    nextRun.setUTCHours(6);
  } else if (utcHour < 18) {
    nextRun.setUTCHours(18);
  } else {
    // Next day at 6 AM
    nextRun.setUTCDate(nextRun.getUTCDate() + 1);
    nextRun.setUTCHours(6);
  }

  return nextRun.toISOString();
}
