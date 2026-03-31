/**
 * API Route: Autopilot Status
 *
 * GET /api/autopilot/status
 * Returns the current autopilot status for the authenticated store.
 */

import type { Route } from "./+types/api.autopilot.status";
import { data } from "react-router";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";
import { getAutopilotStatus } from "~/services/autopilot.server";
import { generatePerformanceInsights } from "~/services/performance.server";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = getDB(context);

  // Require authentication
  const store = await requireAuth(db, request);

  const [autopilotStatus, insights] = await Promise.all([
    getAutopilotStatus(db, store.id),
    generatePerformanceInsights(db, store.id),
  ]);

  return data({
    storeId: store.id,
    storeDomain: store.shopify_domain,
    autopilot: autopilotStatus,
    insights,
  });
}
