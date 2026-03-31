/**
 * Dev Login Route - Bypass Shopify auth for testing
 *
 * GET /dev-login - Creates a session for the first store in the database
 * GET /dev-login?store=cejf - Creates a session for a store matching "cejf"
 */

import type { Route } from "./+types/dev-login";
import { getDB } from "~/lib/db.server";
import { createSession } from "~/lib/session.server";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = getDB(context);
  const url = new URL(request.url);
  const storeSearch = url.searchParams.get("store") || "";

  // Find a store - either by search term or first available
  let store;

  if (storeSearch) {
    // Search for store by domain or name containing the search term
    const result = await db.db
      .prepare("SELECT * FROM stores WHERE shopify_domain LIKE ? OR shop_name LIKE ? LIMIT 1")
      .bind(`%${storeSearch}%`, `%${storeSearch}%`)
      .first();
    store = result;
  }

  if (!store) {
    // Fall back to first store
    const result = await db.db
      .prepare("SELECT * FROM stores LIMIT 1")
      .first();
    store = result;
  }

  if (!store) {
    return new Response(
      `<html>
        <head><title>Dev Login</title></head>
        <body style="font-family: system-ui; padding: 40px; background: #1a1a2e; color: white;">
          <h1>No stores found</h1>
          <p>Please connect a Shopify store first via the normal auth flow.</p>
          <a href="/auth/shopify" style="color: #818cf8;">Connect Shopify Store</a>
        </body>
      </html>`,
      {
        status: 404,
        headers: { "Content-Type": "text/html" },
      }
    );
  }

  // Create session for this store
  const { cookieHeader } = await createSession(db, (store as { id: string }).id);

  // Redirect to dashboard with session cookie
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/dashboard",
      "Set-Cookie": cookieHeader,
    },
  });
}
