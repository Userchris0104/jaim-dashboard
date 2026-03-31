import type { Route } from "./+types/auth.shopify";
import { redirect } from "react-router";
import {
  sanitizeShop,
  getAuthUrl,
  getShopifyConfig,
  generateState,
} from "~/services/shopify.server";

/**
 * Shopify OAuth Entry Point
 *
 * This route initiates the Shopify OAuth flow
 * URL: /auth/shopify?shop=store.myshopify.com
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const shopParam = url.searchParams.get("shop");

  // Validate shop parameter
  if (!shopParam) {
    return new Response("Missing shop parameter. Please provide your Shopify store domain.", {
      status: 400,
    });
  }

  // Sanitize and validate shop domain
  const shop = sanitizeShop(shopParam);
  if (!shop) {
    return new Response("Invalid shop domain. Please use your .myshopify.com domain.", {
      status: 400,
    });
  }

  try {
    // Get Shopify config from environment
    const env = (context as { cloudflare: { env: Record<string, string> } }).cloudflare.env;
    const config = getShopifyConfig(env);

    // Generate callback URL - use https for ngrok/production
    const forwardedProto = request.headers.get("x-forwarded-proto");
    const host = request.headers.get("host") || "localhost:5173";
    const isSecure = forwardedProto === "https" || host.includes("ngrok") || host.includes(".pages.dev");
    const protocol = isSecure ? "https:" : url.protocol;
    const redirectUri = `${protocol}//${host}/auth/shopify/callback`;

    // Generate state for CSRF protection
    const state = generateState();

    // Generate OAuth URL
    const authUrl = getAuthUrl(
      shop,
      config.apiKey,
      config.scopes,
      redirectUri,
      state
    );

    // Store state in cookie for verification in callback
    const stateHeader = `shopify_oauth_state=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600`;

    // Redirect to Shopify authorization page
    return redirect(authUrl, {
      headers: {
        "Set-Cookie": stateHeader,
      },
    });
  } catch (error) {
    console.error("Shopify OAuth error:", error);
    return new Response("OAuth initialization failed. Please try again.", {
      status: 500,
    });
  }
}
