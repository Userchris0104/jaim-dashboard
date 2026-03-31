import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  createCampaign,
  getCampaignsByStore,
  getCampaignById,
  updateCampaign,
  deleteCampaign,
  createAdSet,
  getAdSetsByCampaign,
  createAd,
  getAdsByAdSet,
  publishCampaignToMeta,
  publishAdSetToMeta,
  publishAdToMeta,
} from "~/services/campaigns.server";
import { getMetaConnectionByStore } from "~/services/meta.server";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = (context as { cloudflare: { env: { DB: D1Database } } }).cloudflare.env;
  const db = getDB({ cloudflare: { env } });

  // Require authentication
  const store = await requireAuth(db, request);

  const url = new URL(request.url);
  const campaignId = url.searchParams.get("campaign_id");

  if (campaignId) {
    // Verify campaign belongs to store
    const campaign = await getCampaignById(env, campaignId);
    if (!campaign || campaign.store_id !== store.id) {
      return Response.json({ error: "Campaign not found" }, { status: 404 });
    }

    const adSets = await getAdSetsByCampaign(env, campaignId);

    // Get ads for each ad set
    const adSetsWithAds = await Promise.all(
      adSets.map(async (adSet) => ({
        ...adSet,
        ads: await getAdsByAdSet(env, adSet.id),
      }))
    );

    return Response.json({ campaign, adSets: adSetsWithAds });
  }

  // Return campaigns for authenticated store with ad sets
  const campaigns = await getCampaignsByStore(env, store.id);

  // Fetch ad sets for each campaign
  const campaignsWithAdSets = await Promise.all(
    campaigns.map(async (campaign) => {
      const adSets = await getAdSetsByCampaign(env, campaign.id);
      return {
        ...campaign,
        adSets,
        adsCount: adSets.reduce((acc, adSet) => acc + (adSet.ads_count || 0), 0),
      };
    })
  );

  return Response.json({ campaigns: campaignsWithAdSets });
}

export async function action({ request, context }: ActionFunctionArgs) {
  const env = (context as { cloudflare: { env: { DB: D1Database } } }).cloudflare.env;
  const db = getDB({ cloudflare: { env } });

  // Require authentication
  const store = await requireAuth(db, request);

  const formData = await request.formData();
  const action = formData.get("_action") as string;

  try {
    switch (action) {
      case "create_campaign": {
        // Use authenticated store.id instead of form data
        const metaConnectionId = formData.get("meta_connection_id") as string;
        const name = formData.get("name") as string;
        const objective = formData.get("objective") as string;
        const dailyBudget = formData.get("daily_budget");

        const campaign = await createCampaign(env, {
          store_id: store.id,
          meta_connection_id: metaConnectionId,
          name,
          objective,
          daily_budget: dailyBudget ? parseInt(dailyBudget as string) : undefined,
        });

        return Response.json({ success: true, campaign });
      }

      case "update_campaign": {
        const campaignId = formData.get("campaign_id") as string;
        const name = formData.get("name") as string | null;
        const status = formData.get("status") as string | null;
        const objective = formData.get("objective") as string | null;

        const updates: Record<string, string | number | null> = {};
        if (name) updates.name = name;
        if (status) updates.status = status;
        if (objective) updates.objective = objective;

        const campaign = await updateCampaign(env, campaignId, updates);
        return Response.json({ success: true, campaign });
      }

      case "delete_campaign": {
        const campaignId = formData.get("campaign_id") as string;
        await deleteCampaign(env, campaignId);
        return Response.json({ success: true });
      }

      case "create_adset": {
        const campaignId = formData.get("campaign_id") as string;
        const name = formData.get("name") as string;
        const dailyBudget = formData.get("daily_budget");
        const targetingJson = formData.get("targeting") as string | null;

        const adSet = await createAdSet(env, {
          campaign_id: campaignId,
          name,
          daily_budget: dailyBudget ? parseInt(dailyBudget as string) : undefined,
          targeting: targetingJson ? JSON.parse(targetingJson) : undefined,
        });

        return Response.json({ success: true, adSet });
      }

      case "create_ad": {
        const adSetId = formData.get("ad_set_id") as string;
        const generatedAdId = formData.get("generated_ad_id") as string | null;
        const name = formData.get("name") as string;
        const headline = formData.get("headline") as string | null;
        const primaryText = formData.get("primary_text") as string | null;
        const description = formData.get("description") as string | null;
        const callToAction = formData.get("call_to_action") as string | null;
        const linkUrl = formData.get("link_url") as string | null;
        const imageUrl = formData.get("image_url") as string | null;
        const videoUrl = formData.get("video_url") as string | null;

        const ad = await createAd(env, {
          ad_set_id: adSetId,
          generated_ad_id: generatedAdId || undefined,
          name,
          headline: headline || undefined,
          primary_text: primaryText || undefined,
          description: description || undefined,
          call_to_action: callToAction || undefined,
          link_url: linkUrl || undefined,
          image_url: imageUrl || undefined,
          video_url: videoUrl || undefined,
        });

        return Response.json({ success: true, ad });
      }

      case "publish_campaign": {
        const campaignId = formData.get("campaign_id") as string;

        // Verify campaign belongs to authenticated store
        const campaign = await getCampaignById(env, campaignId);
        if (!campaign || campaign.store_id !== store.id) {
          return Response.json({ success: false, error: "Campaign not found" }, { status: 404 });
        }

        console.log("Publishing campaign:", { campaignId, storeId: store.id });

        const metaConnection = await getMetaConnectionByStore(env, store.id);
        if (!metaConnection) {
          console.error("No Meta connection found for store:", store.id);
          return Response.json({ success: false, error: "No Meta connection found" }, { status: 400 });
        }

        console.log("Meta connection found:", {
          adAccountId: metaConnection.ad_account_id,
          hasToken: !!metaConnection.access_token
        });

        const result = await publishCampaignToMeta(
          env,
          campaignId,
          metaConnection.access_token,
          metaConnection.ad_account_id
        );

        console.log("Publish result:", result);
        return Response.json(result);
      }

      case "publish_adset": {
        const adSetId = formData.get("ad_set_id") as string;

        const metaConnection = await getMetaConnectionByStore(env, store.id);
        if (!metaConnection) {
          return Response.json({ success: false, error: "No Meta connection found" }, { status: 400 });
        }

        const result = await publishAdSetToMeta(
          env,
          adSetId,
          metaConnection.access_token,
          metaConnection.ad_account_id
        );

        return Response.json(result);
      }

      case "publish_ad": {
        const adId = formData.get("ad_id") as string;
        const pageId = formData.get("page_id") as string;

        const metaConnection = await getMetaConnectionByStore(env, store.id);
        if (!metaConnection) {
          return Response.json({ success: false, error: "No Meta connection found" }, { status: 400 });
        }

        const result = await publishAdToMeta(
          env,
          adId,
          metaConnection.access_token,
          metaConnection.ad_account_id,
          pageId
        );

        return Response.json(result);
      }

      default:
        return Response.json({ error: "Invalid action" }, { status: 400 });
    }
  } catch (error) {
    console.error("Campaign API error:", error);
    return Response.json({ success: false, error: String(error) }, { status: 500 });
  }
}
