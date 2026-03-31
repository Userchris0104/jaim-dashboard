/**
 * API Route: Run Autopilot
 *
 * POST /api/autopilot/run
 * Triggers the autopilot system for a store.
 *
 * Modes:
 * - mode: "legacy" - Original 10 ads per product batch generation
 * - mode: "hybrid" - New inbox workflow with guardrails
 * - mode: "scoring" - Just run performance scoring
 */

import type { Route } from "./+types/api.autopilot.run";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";
import {
  runAutopilotForStore,
  runHybridAutopilot,
  runPerformanceScoring,
} from "~/services/autopilot.server";

export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const db = getDB(context as { cloudflare: { env: { DB: D1Database } } });

    // Require authentication
    const store = await requireAuth(db, request);
    const storeId = store.id;

    const body = await request.json();
    const { mode = "hybrid", maxProducts = 5 } = body;

    // Handle different modes
    switch (mode) {
      case "scoring": {
        // Just run performance scoring
        const result = await runPerformanceScoring(db, storeId);
        return Response.json({
          success: true,
          mode: "scoring",
          ...result,
          message: `Scored ${result.productsScored} products, ${result.topPerformers.length} top performers`,
        });
      }

      case "hybrid": {
        // New hybrid autopilot with inbox workflow
        const env = (context as { cloudflare: { env: { OPENAI_API_KEY?: string; GEMINI_API_KEY?: string; CLAID_API_KEY?: string } } }).cloudflare.env;
        const result = await runHybridAutopilot(db, storeId, "scheduled_autopilot", env.OPENAI_API_KEY, env.GEMINI_API_KEY, env.CLAID_API_KEY, context);
        return Response.json({
          success: true,
          mode: "hybrid",
          ...result,
          message: result.adsGenerated > 0
            ? `Queued ${result.adsGenerated} ads for ${result.productIds.length} products (will appear in inbox)`
            : `No ads generated. ${result.skipped.length} products skipped.`,
        });
      }

      case "legacy":
      default: {
        // Original batch generation
        const result = await runAutopilotForStore(db, storeId, context, maxProducts);
        return Response.json({
          success: true,
          mode: "legacy",
          ...result,
          message: result.adsGenerated > 0
            ? `Generated ${result.adsGenerated} ads for ${result.productsProcessed} products`
            : "No eligible products found for ad generation",
        });
      }
    }
  } catch (error) {
    console.error("Error running autopilot:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to run autopilot" },
      { status: 500 }
    );
  }
}

// GET to check autopilot status
export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const storeId = url.searchParams.get("store_id");

  if (storeId) {
    try {
      const db = getDB(context as { cloudflare: { env: { DB: D1Database } } });
      const settings = await db.getAutopilotSettings(storeId);
      const weeklyCount = await db.getWeeklyGenerationCount(storeId);

      return Response.json({
        service: "autopilot-run",
        status: "ready",
        storeSettings: settings || { generation_mode: "manual" },
        weeklyGenerationCount: weeklyCount,
      });
    } catch {
      // Fall through to default response
    }
  }

  return Response.json({
    service: "autopilot-run",
    status: "ready",
    modes: ["hybrid", "legacy", "scoring"],
    description: "POST with { storeId, mode } to trigger autopilot",
  });
}
