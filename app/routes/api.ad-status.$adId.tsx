/**
 * API Route: Ad Status
 *
 * GET /api/ad-status/:adId
 * Returns the current status of an ad generation job.
 * Used for polling during ad generation.
 */

import type { Route } from "./+types/api.ad-status.$adId";
import { data } from "react-router";
import { getDB } from "~/lib/db.server";
import { getAdStatus } from "~/models/ad.server";
import { requireAuth } from "~/lib/session.server";

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const { adId } = params;

  if (!adId) {
    return data({ error: "adId is required" }, { status: 400 });
  }

  try {
    const db = getDB(context);

    // Require authentication
    const store = await requireAuth(db, request);

    // Verify the ad belongs to this store before returning status
    const ad = await db.db
      .prepare("SELECT store_id FROM generated_ads WHERE id = ?")
      .bind(adId)
      .first<{ store_id: string }>();

    if (!ad || ad.store_id !== store.id) {
      return data({ error: "Ad not found or unauthorized" }, { status: 403 });
    }

    const status = await getAdStatus(db, adId);

    if (!status) {
      return data({ error: "Ad not found" }, { status: 404 });
    }

    // Map status to progress percentage for UI
    const progressMap: Record<string, number> = {
      DRAFT: 0,
      GENERATING_SCRIPT: 25,
      SCRIPT_READY: 50,
      GENERATING_VIDEO: 75,
      VIDEO_READY: 100,
      PUBLISHED: 100,
      FAILED: 0,
    };

    return data({
      adId,
      status: status.status,
      progress: progressMap[status.status] || 0,
      videoUrl: status.videoUrl,
      thumbnailUrl: status.thumbnailUrl,
      script: status.script,
      concept: status.concept,
      tone: status.tone,
      error: status.error,
      isComplete: status.status === "VIDEO_READY" || status.status === "PUBLISHED",
      isFailed: status.status === "FAILED",
      isProcessing: ["DRAFT", "GENERATING_SCRIPT", "SCRIPT_READY", "GENERATING_VIDEO"].includes(
        status.status
      ),
    });
  } catch (error) {
    console.error("Error fetching ad status:", error);
    return data(
      {
        error: error instanceof Error ? error.message : "Failed to fetch ad status",
      },
      { status: 500 }
    );
  }
}
