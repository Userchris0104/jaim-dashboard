/**
 * API Route: Autopilot Settings
 *
 * GET /api/autopilot/settings?store_id=xxx
 * POST /api/autopilot/settings
 */

import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { getDB } from "~/lib/db.server";
import { getStoreFromSession } from "~/lib/session.server";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const storeId = url.searchParams.get("store_id");

  if (!storeId) {
    return Response.json({ error: "store_id required" }, { status: 400 });
  }

  try {
    const db = getDB(context as { cloudflare: { env: { DB: D1Database } } });
    const settings = await db.getAutopilotSettings(storeId);

    if (!settings) {
      // Return default settings (static image ads only)
      return Response.json({
        settings: {
          generation_mode: "manual",
          max_ads_per_week: 10,
          max_ads_per_product_per_week: 2,
          min_days_between_same_product: 3,
          approval_required: true,
          platforms_enabled: ["META"],
          creative_types_enabled: ["STATIC_IMAGE"],
          schedule_days: ["monday", "wednesday", "friday"],
          schedule_time: "09:00",
        },
        isDefault: true,
      });
    }

    return Response.json({
      settings: {
        ...settings,
        platforms_enabled: JSON.parse(settings.platforms_enabled),
        creative_types_enabled: JSON.parse(settings.creative_types_enabled),
        schedule_days: JSON.parse(settings.schedule_days),
        approval_required: settings.approval_required === 1,
      },
      isDefault: false,
    });
  } catch (error) {
    console.error("Error fetching autopilot settings:", error);
    return Response.json({ error: String(error) }, { status: 500 });
  }
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const db = getDB(context as { cloudflare: { env: { DB: D1Database } } });
    const formData = await request.formData();
    const actionType = formData.get("action");

    // Handle seasonal days toggle (uses session for auth)
    if (actionType === "update-seasonal-days") {
      const store = await getStoreFromSession(db, request);
      if (!store) {
        return Response.json({ error: "Not authenticated" }, { status: 401 });
      }

      const enabled = formData.get("enabled") === "true";
      await db.updateSeasonalDays(store.id, enabled);

      return Response.json({ success: true, seasonalDays: enabled });
    }

    // Handle regular autopilot settings
    const storeId = formData.get("store_id") as string;
    if (!storeId) {
      return Response.json({ error: "store_id required" }, { status: 400 });
    }

    const updates: Record<string, any> = {};

    // Parse form data
    const generationMode = formData.get("generation_mode");
    if (generationMode) updates.generation_mode = generationMode;

    const maxAdsPerWeek = formData.get("max_ads_per_week");
    if (maxAdsPerWeek) updates.max_ads_per_week = parseInt(maxAdsPerWeek as string);

    const maxAdsPerProductPerWeek = formData.get("max_ads_per_product_per_week");
    if (maxAdsPerProductPerWeek) updates.max_ads_per_product_per_week = parseInt(maxAdsPerProductPerWeek as string);

    const minDaysBetween = formData.get("min_days_between_same_product");
    if (minDaysBetween) updates.min_days_between_same_product = parseInt(minDaysBetween as string);

    const approvalRequired = formData.get("approval_required");
    if (approvalRequired !== null) updates.approval_required = approvalRequired === "1" ? 1 : 0;

    const platformsEnabled = formData.get("platforms_enabled");
    if (platformsEnabled) updates.platforms_enabled = platformsEnabled;

    const creativeTypesEnabled = formData.get("creative_types_enabled");
    if (creativeTypesEnabled) updates.creative_types_enabled = creativeTypesEnabled;

    const scheduleDays = formData.get("schedule_days");
    if (scheduleDays) updates.schedule_days = scheduleDays;

    const scheduleTime = formData.get("schedule_time");
    if (scheduleTime) updates.schedule_time = scheduleTime;

    const settings = await db.upsertAutopilotSettings(storeId, updates);

    return Response.json({
      success: true,
      settings: {
        ...settings,
        platforms_enabled: JSON.parse(settings.platforms_enabled),
        creative_types_enabled: JSON.parse(settings.creative_types_enabled),
        schedule_days: JSON.parse(settings.schedule_days),
        approval_required: settings.approval_required === 1,
      },
    });
  } catch (error) {
    console.error("Error updating autopilot settings:", error);
    return Response.json({ error: String(error) }, { status: 500 });
  }
}
