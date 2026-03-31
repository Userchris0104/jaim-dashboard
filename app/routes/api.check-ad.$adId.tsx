/**
 * Check Ad Details
 *
 * GET /api/check-ad/:adId - Check if an ad uses AI-generated image
 */

import type { Route } from "./+types/api.check-ad.$adId";
import { getDB } from "~/lib/db.server";

export async function loader({ params, context }: Route.LoaderArgs) {
  const { adId } = params;

  if (!adId) {
    return Response.json({ error: "adId required" }, { status: 400 });
  }

  try {
    const db = getDB(context);
    const ad = await db.getAdById(adId);

    if (!ad) {
      return Response.json({ error: "Ad not found" }, { status: 404 });
    }

    const thumbnailUrl = ad.thumbnail_url || "";

    // Determine image source
    let imageSource = "unknown";
    if (thumbnailUrl.startsWith("https://pub-") && thumbnailUrl.includes("r2.dev")) {
      imageSource = "ai_generated_r2";
    } else if (thumbnailUrl.startsWith("data:image")) {
      imageSource = "ai_generated_base64";
    } else if (thumbnailUrl.includes("cdn.shopify.com")) {
      imageSource = "shopify_product_image";
    } else if (thumbnailUrl.includes("placehold")) {
      imageSource = "placeholder";
    }

    return Response.json({
      adId: ad.id,
      status: ad.status,
      title: ad.title,
      imageSource,
      thumbnailUrlPrefix: thumbnailUrl.substring(0, 100),
      isAiGenerated: imageSource.startsWith("ai_generated"),
      createdAt: ad.created_at,
      adCopy: {
        headline: ad.ad_headline,
        primaryText: ad.ad_primary_text?.substring(0, 100),
        hook: ad.hook,
        cta: ad.cta,
      },
    });
  } catch (error) {
    return Response.json({
      error: error instanceof Error ? error.message : "Unknown error",
    }, { status: 500 });
  }
}
