/**
 * Test Product Sync
 * GET /api/test-sync - Sync products from Shopify for the test store
 */

import type { Route } from "./+types/api.test-sync";
import { getDB } from "~/lib/db.server";
import { syncProductsFromShopify } from "~/models/product.server";

export async function loader({ context }: Route.LoaderArgs) {
  const db = getDB(context);

  // Get the test store
  const storeResult = await db.db
    .prepare("SELECT * FROM stores WHERE shopify_domain = 'jaim-test.myshopify.com' LIMIT 1")
    .first();

  if (!storeResult) {
    return Response.json({ error: "Store not found" }, { status: 404 });
  }

  const store = storeResult as {
    id: string;
    shopify_domain: string;
    shopify_access_token: string;
  };

  console.log("[TestSync] Starting sync for store:", store.shopify_domain);

  try {
    const result = await syncProductsFromShopify(db, store as any);

    // Get a sample of synced products with their image URLs
    const products = await db.db
      .prepare("SELECT id, title, SUBSTR(image_urls, 1, 200) as images FROM products WHERE store_id = ? LIMIT 5")
      .bind(store.id)
      .all();

    return Response.json({
      success: true,
      synced: result.synced,
      skipped: result.skipped,
      sampleProducts: products.results,
    });
  } catch (error) {
    console.error("[TestSync] Error:", error);
    return Response.json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }, { status: 500 });
  }
}
