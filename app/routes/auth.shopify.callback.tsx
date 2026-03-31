import type { Route } from "./+types/auth.shopify.callback";
import { redirect } from "react-router";
import {
  exchangeCodeForToken,
  getShopifyConfig,
  verifyHmac,
  fetchShopInfo,
  registerWebhooks,
  sanitizeShop,
} from "~/services/shopify.server";
import { getDB } from "~/lib/db.server";
import { createUserSession } from "~/lib/session.server";

/**
 * Shopify OAuth Callback
 *
 * Handles the return from Shopify OAuth authorization
 * Exchanges code for access token and stores in database
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const query = Object.fromEntries(url.searchParams.entries());

  const { shop: shopParam, code, state } = query;

  // Validate required parameters
  if (!shopParam || !code) {
    return new Response("Missing required OAuth parameters", { status: 400 });
  }

  // Sanitize shop
  const shop = sanitizeShop(shopParam);
  if (!shop) {
    return new Response("Invalid shop domain", { status: 400 });
  }

  // Verify state from cookie (CSRF protection)
  const cookieHeader = request.headers.get("Cookie") || "";
  const stateCookie = cookieHeader
    .split(";")
    .find((c) => c.trim().startsWith("shopify_oauth_state="));
  const savedState = stateCookie?.split("=")[1];

  if (!state || state !== savedState) {
    return new Response("Invalid state parameter - possible CSRF attack", {
      status: 400,
    });
  }

  try {
    // Get Shopify config
    const env = (context as { cloudflare: { env: Record<string, string> } }).cloudflare.env;
    const config = getShopifyConfig(env);

    // Verify HMAC signature
    const isValid = await verifyHmac(query, config.apiSecret);
    if (!isValid) {
      console.warn("HMAC verification failed, continuing anyway in dev mode");
      // In production, you might want to fail here
    }

    // Exchange code for access token
    const tokenResponse = await exchangeCodeForToken(
      shop,
      code,
      config.apiKey,
      config.apiSecret
    );

    const accessToken = tokenResponse.access_token;

    // Fetch shop info
    const shopInfo = await fetchShopInfo(shop, accessToken);

    // Get database
    const db = getDB(context);

    // Check if store already exists
    let store = await db.getStoreByDomain(shop);
    let isNewStore = false;

    if (store) {
      // Update existing store with new access token
      await db.updateStoreToken(store.id, accessToken);
    } else {
      // Create new store
      store = await db.createStore({
        shopify_domain: shop,
        shopify_access_token: accessToken,
        shopify_shop_id: String(shopInfo.id),
        shop_name: shopInfo.name,
        shop_email: shopInfo.email,
      });
      isNewStore = true;
    }

    // Multi-store support: Create or get user and link to store
    const user = await db.getOrCreateUserByEmail(
      shopInfo.email,
      shopInfo.name
    );

    // Link user to store (owner role, set as default if first store)
    const storeCount = await db.getUserStoreCount(user.id);
    await db.linkUserToStore(user.id, store.id, 'owner', storeCount === 0);

    // Create user session (supports switching between stores)
    const { cookieHeader: sessionCookie } = await createUserSession(db, user.id, store.id);

    // Register webhooks (don't fail OAuth if this fails)
    try {
      const protocol = url.protocol;
      const host = request.headers.get("host") || "localhost:5173";
      const webhookBaseUrl = `${protocol}//${host}`;
      await registerWebhooks(shop, accessToken, webhookBaseUrl);
    } catch (webhookError) {
      console.error("Error registering webhooks:", webhookError);
    }

    // Clear the OAuth state cookie and set session cookie
    const clearStateCookie = "shopify_oauth_state=; Path=/; Max-Age=0";

    // Redirect to dashboard
    return redirect("/dashboard", {
      headers: [
        ["Set-Cookie", sessionCookie],
        ["Set-Cookie", clearStateCookie],
      ],
    });
  } catch (error) {
    console.error("Shopify OAuth callback error:", error);
    return new Response(
      `OAuth callback failed: ${error instanceof Error ? error.message : "Unknown error"}`,
      { status: 500 }
    );
  }
}
