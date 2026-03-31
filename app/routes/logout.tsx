/**
 * Logout Route
 *
 * POST /logout - Destroys the session and redirects to home
 */

import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { getDB } from "~/lib/db.server";
import { destroySession } from "~/lib/session.server";

export async function action({ request, context }: ActionFunctionArgs) {
  const env = (context as { cloudflare: { env: { DB: D1Database } } }).cloudflare.env;
  const db = getDB({ cloudflare: { env } });

  // Destroy session and get cookie header to clear it
  const cookieHeader = await destroySession(db, request);

  // Redirect to home with session cleared
  return redirect("/", {
    headers: {
      "Set-Cookie": cookieHeader,
    },
  });
}

// Also support GET requests for simple logout links
export async function loader({ request, context }: ActionFunctionArgs) {
  const env = (context as { cloudflare: { env: { DB: D1Database } } }).cloudflare.env;
  const db = getDB({ cloudflare: { env } });

  const cookieHeader = await destroySession(db, request);

  return redirect("/", {
    headers: {
      "Set-Cookie": cookieHeader,
    },
  });
}
