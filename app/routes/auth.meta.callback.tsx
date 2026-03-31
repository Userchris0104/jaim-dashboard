/**
 * Meta OAuth Callback
 * Handles the redirect from Facebook after user authorizes
 */

import type { Route } from "./+types/auth.meta.callback";
import { redirect } from "react-router";
import {
  exchangeCodeForToken,
  getLongLivedToken,
  getAdAccounts,
  getPages,
} from "~/services/meta.server";
import { getDB } from "~/lib/db.server";

export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");

  // Handle OAuth errors
  if (error) {
    console.error("Meta OAuth error:", error, errorDescription);
    return redirect(`/dashboard?error=meta_auth_failed&message=${encodeURIComponent(errorDescription || error)}`);
  }

  if (!code || !state) {
    return redirect("/dashboard?error=invalid_callback");
  }

  // Verify state from cookie
  const cookieHeader = request.headers.get("Cookie") || "";
  const stateCookie = cookieHeader
    .split(";")
    .find((c) => c.trim().startsWith("meta_oauth_state="))
    ?.split("=")[1];

  if (!stateCookie || stateCookie !== state) {
    console.error("State mismatch:", { cookie: stateCookie, param: state });
    return redirect("/dashboard?error=state_mismatch");
  }

  // Parse state to get store ID
  let storeId: string;
  try {
    const stateData = JSON.parse(atob(state));
    storeId = stateData.storeId;

    // Check if state is expired (10 minutes)
    if (Date.now() - stateData.timestamp > 600000) {
      return redirect("/dashboard?error=state_expired");
    }
  } catch {
    return redirect("/dashboard?error=invalid_state");
  }

  // Get Meta app credentials
  const env = (context as { cloudflare: { env: Record<string, string> } }).cloudflare.env;

  if (!env.META_APP_ID || !env.META_APP_SECRET) {
    return redirect("/dashboard?error=meta_not_configured");
  }

  const appUrl = (env as { APP_URL?: string }).APP_URL || "http://localhost:5173";
  const db = getDB(context);

  try {
    // Exchange code for access token
    const { accessToken: shortLivedToken } = await exchangeCodeForToken(
      {
        appId: env.META_APP_ID,
        appSecret: env.META_APP_SECRET,
        redirectUri: `${appUrl}/auth/meta/callback`,
      },
      code
    );

    // Get long-lived token (60 days)
    const { accessToken, expiresIn } = await getLongLivedToken(
      {
        appId: env.META_APP_ID,
        appSecret: env.META_APP_SECRET,
        redirectUri: `${appUrl}/auth/meta/callback`,
      },
      shortLivedToken
    );

    // Redirect to ad account selection page with token
    // Token is passed via URL (short-lived, will be exchanged for long-lived on selection)
    const selectUrl = `/auth/meta/select-account?token=${encodeURIComponent(accessToken)}&store_id=${encodeURIComponent(storeId)}`;

    return redirect(selectUrl, {
      headers: {
        "Set-Cookie": "meta_oauth_state=; Path=/; HttpOnly; Max-Age=0",
      },
    });
  } catch (err) {
    console.error("Meta OAuth callback error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return redirect(`/dashboard?error=meta_callback_failed&message=${encodeURIComponent(message)}`);
  }
}

export default function AuthMetaCallback() {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin w-8 h-8 border-4 border-violet-500 border-t-transparent rounded-full mx-auto mb-4" />
        <p className="text-gray-600">Connecting your Meta account...</p>
      </div>
    </div>
  );
}
