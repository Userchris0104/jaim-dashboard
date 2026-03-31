/**
 * API Route: List Recent Ad Errors
 *
 * GET /api/list-errors
 * Lists recent ads with their error messages for debugging
 */

import type { Route } from "./+types/api.list-errors";
import { data } from "react-router";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = getDB(context);

  // Require authentication
  const store = await requireAuth(db, request);

  // Get recent ads with errors or using product images
  const ads = await db.db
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
      WHERE products.store_id = ?
      ORDER BY generated_ads.created_at DESC
      LIMIT 20
    `)
    .bind(store.id)
    .all();

  const results = (ads.results || []).map((ad: any) => {
    const isUsingProductImage = ad.thumbnail_url &&
      (ad.thumbnail_url as string).includes('cdn.shopify.com');

    return {
      adId: ad.id,
      productTitle: ad.product_title,
      status: ad.status,
      thumbnailUrl: (ad.thumbnail_url as string)?.substring(0, 80) + '...',
      isUsingProductImage,
      hasError: !!ad.error_message,
      errorMessage: ad.error_message || null,
      createdAt: ad.created_at,
    };
  });

  return data({
    totalAds: results.length,
    adsUsingProductImages: results.filter(r => r.isUsingProductImage).length,
    adsWithErrors: results.filter(r => r.hasError).length,
    ads: results,
  });
}
