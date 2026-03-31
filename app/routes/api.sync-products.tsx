import type { Route } from "./+types/api.sync-products";
import { data } from "react-router";
import { getDB } from "~/lib/db.server";
import { getStoreFromSession } from "~/lib/session.server";
import { syncProductsFromShopify } from "~/models/product.server";

/**
 * Manual Product Sync API
 *
 * Triggers a manual sync of products from Shopify
 * POST /api/sync-products
 */
export async function action({ request, context }: Route.ActionArgs) {
  try {
    const db = getDB(context);
    const store = await getStoreFromSession(db, request);

    if (!store) {
      return data({ error: "Not authenticated" }, { status: 401 });
    }

    // Sync products from Shopify
    const result = await syncProductsFromShopify(db, store);

    return data({
      success: true,
      ...result,
      message: `Synced ${result.synced} products${
        result.skipped > 0 ? `, skipped ${result.skipped}` : ""
      }`,
    });
  } catch (error) {
    console.error("Product sync error:", error);
    return data(
      {
        error: "Failed to sync products",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

// Loader to check API status
export async function loader({ request }: Route.LoaderArgs) {
  return data({
    service: "sync-products",
    status: "ready",
    description: "POST to this endpoint to sync products from Shopify",
  });
}
