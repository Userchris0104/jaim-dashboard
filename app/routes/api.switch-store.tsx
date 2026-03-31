/**
 * API Route: Switch Store
 *
 * POST /api/switch-store
 * Switches the current user's active store
 */

import type { Route } from "./+types/api.switch-store";
import { data } from "react-router";
import { getDB } from "~/lib/db.server";
import { switchStore, getSessionContext } from "~/lib/session.server";

export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") {
    return data({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const db = getDB(context);

    // Get current session context
    const sessionContext = await getSessionContext(db, request);
    if (!sessionContext) {
      return data({ error: "Not authenticated" }, { status: 401 });
    }

    // Get the store ID to switch to
    const formData = await request.formData();
    const storeId = formData.get("storeId") as string;

    if (!storeId) {
      return data({ error: "storeId is required" }, { status: 400 });
    }

    // Verify the user has access to this store
    const hasAccess = sessionContext.stores.some(s => s.id === storeId);
    if (!hasAccess) {
      return data({ error: "No access to this store" }, { status: 403 });
    }

    // Switch the store
    const result = await switchStore(db, request, storeId);

    if (!result.success) {
      return data({ error: result.error }, { status: 400 });
    }

    // Get the new store info
    const newStore = sessionContext.stores.find(s => s.id === storeId);

    return data({
      success: true,
      store: {
        id: newStore?.id,
        shopName: newStore?.shop_name || newStore?.shopify_domain?.split('.')[0],
        shopifyDomain: newStore?.shopify_domain,
      },
    });
  } catch (error) {
    console.error("Error switching store:", error);
    return data(
      { error: error instanceof Error ? error.message : "Failed to switch store" },
      { status: 500 }
    );
  }
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = getDB(context);
  const sessionContext = await getSessionContext(db, request);

  if (!sessionContext) {
    return data({ stores: [] });
  }

  return data({
    currentStoreId: sessionContext.store.id,
    stores: sessionContext.stores.map(s => ({
      id: s.id,
      shopName: s.shop_name || s.shopify_domain.split('.')[0],
      shopifyDomain: s.shopify_domain,
      role: s.role,
      isDefault: s.is_default === 1,
    })),
  });
}
