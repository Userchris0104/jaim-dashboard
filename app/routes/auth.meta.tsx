/**
 * Meta OAuth - Start the OAuth flow
 * Redirects user to Facebook to authorize our app
 */

import type { Route } from "./+types/auth.meta";
import { redirect } from "react-router";
import { getMetaAuthUrl } from "~/services/meta.server";
import { getDB } from "~/lib/db.server";
import { getStoreFromSession } from "~/lib/session.server";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = getDB(context);
  const url = new URL(request.url);
  const isDev = url.searchParams.get("dev") === "true";

  // Get current store from session
  let store = await getStoreFromSession(db, request);

  if (!store && isDev) {
    const result = await db.db.prepare("SELECT * FROM stores LIMIT 1").first();
    if (result) {
      store = result as any;
    }
  }

  if (!store) {
    // Not logged in, redirect to dashboard
    return redirect("/dashboard");
  }

  // Get Meta app credentials from environment
  const env = (context as { cloudflare: { env: Record<string, string> } }).cloudflare.env;

  if (!env.META_APP_ID || !env.META_APP_SECRET) {
    // Meta not configured
    return redirect("/dashboard?error=meta_not_configured");
  }

  const appUrl = (env as { APP_URL?: string }).APP_URL || "http://localhost:5173";

  // Generate state for CSRF protection (include store ID)
  const state = btoa(JSON.stringify({
    storeId: store.id,
    timestamp: Date.now(),
    random: Math.random().toString(36).substring(7),
  }));

  // Store state in cookie for verification
  const authUrl = getMetaAuthUrl(
    {
      appId: env.META_APP_ID,
      appSecret: env.META_APP_SECRET,
      redirectUri: `${appUrl}/auth/meta/callback`,
    },
    state
  );

  // Set state cookie and redirect to Meta
  // Use SameSite=None with Secure for cross-site OAuth flow
  return redirect(authUrl, {
    headers: {
      "Set-Cookie": `meta_oauth_state=${state}; Path=/; HttpOnly; SameSite=None; Secure; Max-Age=600`,
    },
  });
}

export default function AuthMeta() {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin w-8 h-8 border-4 border-violet-500 border-t-transparent rounded-full mx-auto mb-4" />
        <p className="text-gray-600">Redirecting to Meta...</p>
      </div>
    </div>
  );
}
