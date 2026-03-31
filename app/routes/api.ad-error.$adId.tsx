/**
 * API Route: Get Ad Error Details
 *
 * GET /api/ad-error/:adId
 * Returns error details from AI generation for debugging
 */

import type { Route } from "./+types/api.ad-error.$adId";
import { data } from "react-router";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const db = getDB(context);
  const { adId } = params;

  // Require authentication
  const store = await requireAuth(db, request);

  // Get ad with error details
  const ad = await db.db
    .prepare(`
      SELECT
        generated_ads.id,
        generated_ads.status,
        generated_ads.thumbnail_url,
        generated_ads.error_message,
        generated_ads.created_at,
        products.title as product_title
      FROM generated_ads
      JOIN products ON generated_ads.product_id = products.id
      WHERE generated_ads.id = ? AND products.store_id = ?
    `)
    .bind(adId, store.id)
    .first();

  if (!ad) {
    return data({ error: "Ad not found" }, { status: 404 });
  }

  const isUsingProductImage = ad.thumbnail_url &&
    (ad.thumbnail_url as string).includes('cdn.shopify.com');

  return data({
    adId: ad.id,
    productTitle: ad.product_title,
    status: ad.status,
    thumbnailUrl: ad.thumbnail_url,
    isUsingProductImage,
    errorMessage: ad.error_message || null,
    createdAt: ad.created_at,
  });
}
