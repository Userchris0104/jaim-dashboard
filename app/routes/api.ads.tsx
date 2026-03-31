import type { ActionFunctionArgs } from "react-router";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";

export async function action({ request, context }: ActionFunctionArgs) {
  const env = (context as { cloudflare: { env: { DB: D1Database; OPENAI_API_KEY?: string } } }).cloudflare.env;
  const db = getDB({ cloudflare: { env } });

  // Require authentication
  const store = await requireAuth(db, request);

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;
  const adId = formData.get("ad_id") as string;

  console.log('[API/Ads] Action:', actionType, 'Ad ID:', adId, 'Store:', store.id);

  // Handle bulk actions separately
  if (actionType === 'bulk_action') {
    const bulkActionType = formData.get("action_type") as string;
    const adIdsStr = formData.get("ad_ids") as string;

    if (!adIdsStr || !bulkActionType) {
      return Response.json({ success: false, error: "ad_ids and action_type required for bulk actions" }, { status: 400 });
    }

    const adIds = adIdsStr.split(',').filter(Boolean);
    console.log('[API/Ads] Bulk action:', bulkActionType, 'Ad IDs:', adIds.length);

    if (adIds.length === 0) {
      return Response.json({ success: false, error: "No ad IDs provided" }, { status: 400 });
    }

    try {
      // Verify all ads belong to this store
      const placeholders = adIds.map(() => '?').join(',');
      const adsCheck = await db.db
        .prepare(`SELECT id, store_id FROM generated_ads WHERE id IN (${placeholders})`)
        .bind(...adIds)
        .all<{ id: string; store_id: string }>();

      const validAdIds = adsCheck.results
        ?.filter(a => a.store_id === store.id)
        .map(a => a.id) || [];

      if (validAdIds.length === 0) {
        return Response.json({ success: false, error: "No valid ads found" }, { status: 403 });
      }

      const now = new Date().toISOString();
      let processed = 0;

      // Process each ad
      for (const id of validAdIds) {
        switch (bulkActionType) {
          case 'archive':
            await db.db
              .prepare("UPDATE generated_ads SET status = 'archived', updated_at = ? WHERE id = ?")
              .bind(now, id)
              .run();
            processed++;
            break;
          case 'trash':
            await db.db
              .prepare("UPDATE generated_ads SET status = 'trash', updated_at = ? WHERE id = ?")
              .bind(now, id)
              .run();
            processed++;
            break;
          case 'restore':
            await db.db
              .prepare("UPDATE generated_ads SET status = 'READY', updated_at = ? WHERE id = ?")
              .bind(now, id)
              .run();
            processed++;
            break;
          case 'delete_permanent':
            await db.db
              .prepare("DELETE FROM generated_ads WHERE id = ?")
              .bind(id)
              .run();
            processed++;
            break;
          case 'approve':
            await db.db
              .prepare("UPDATE generated_ads SET status = 'APPROVED', updated_at = ? WHERE id = ?")
              .bind(now, id)
              .run();
            processed++;
            break;
        }
      }

      console.log('[API/Ads] Bulk action completed:', bulkActionType, 'processed:', processed);
      return Response.json({
        success: true,
        action: bulkActionType,
        processed,
        total: adIds.length,
        skipped: adIds.length - validAdIds.length
      });
    } catch (error) {
      console.error("Bulk action error:", error);
      return Response.json({ success: false, error: String(error) }, { status: 500 });
    }
  }

  if (!adId) {
    return Response.json({ success: false, error: "ad_id required" }, { status: 400 });
  }

  // Verify the ad belongs to this store
  const ad = await db.db
    .prepare("SELECT store_id FROM generated_ads WHERE id = ?")
    .bind(adId)
    .first<{ store_id: string }>();

  if (!ad || ad.store_id !== store.id) {
    return Response.json({ success: false, error: "Ad not found or unauthorized" }, { status: 403 });
  }

  try {
    switch (actionType) {
      case "approve":
        await db.approveAd(adId);
        return Response.json({ success: true, action: "approved" });

      case "archive":
        await db.archiveAd(adId);
        return Response.json({ success: true, action: "archived" });

      case "trash":
        await db.trashAd(adId);
        return Response.json({ success: true, action: "trashed" });

      case "restore":
        await db.restoreAd(adId);
        return Response.json({ success: true, action: "restored" });

      case "delete_permanent":
        // Permanently delete the ad from database
        await db.db
          .prepare("DELETE FROM generated_ads WHERE id = ?")
          .bind(adId)
          .run();
        console.log('[API/Ads] Permanently deleted ad:', adId);
        return Response.json({ success: true, action: "deleted_permanently" });

      case "mark_in_campaign":
        await db.markAdInCampaign(adId);
        return Response.json({ success: true, action: "marked_in_campaign" });

      case "update_ad_copy": {
        const headline = formData.get("headline") as string || '';
        const primaryText = formData.get("primary_text") as string || '';
        const description = formData.get("description") as string || '';
        const ctaButton = formData.get("cta_button") as string || 'Shop Now';
        const customImage = formData.get("custom_image") as string | null;

        const now = new Date().toISOString();

        // Update both individual columns and JSON ad_copy
        const adCopyJson = JSON.stringify({
          headline,
          primaryText,
          description,
          ctaButton,
        });

        if (customImage && customImage.startsWith('data:')) {
          await db.db
            .prepare(`UPDATE generated_ads SET
              ad_headline = ?,
              ad_primary_text = ?,
              ad_description = ?,
              ad_cta_button = ?,
              ad_copy = ?,
              thumbnail_url = ?,
              updated_at = ?
              WHERE id = ?`)
            .bind(headline, primaryText, description, ctaButton, adCopyJson, customImage, now, adId)
            .run();
        } else {
          await db.db
            .prepare(`UPDATE generated_ads SET
              ad_headline = ?,
              ad_primary_text = ?,
              ad_description = ?,
              ad_cta_button = ?,
              ad_copy = ?,
              updated_at = ?
              WHERE id = ?`)
            .bind(headline, primaryText, description, ctaButton, adCopyJson, now, adId)
            .run();
        }

        console.log('[API/Ads] Updated ad copy for:', adId);
        return Response.json({ success: true, action: "updated" });
      }

      case "publish": {
        // Mark ad as published/approved
        await db.db
          .prepare("UPDATE generated_ads SET status = 'PUBLISHED', updated_at = ? WHERE id = ?")
          .bind(new Date().toISOString(), adId)
          .run();
        console.log('[API/Ads] Published ad:', adId);
        return Response.json({ success: true, action: "published" });
      }

      case "regenerate_copy": {
        // Regenerate ad copy for existing ad
        const adRecord = await db.db
          .prepare("SELECT product_id FROM generated_ads WHERE id = ?")
          .bind(adId)
          .first<{ product_id: string }>();

        if (!adRecord?.product_id) {
          return Response.json({ success: false, error: "No product linked to this ad" }, { status: 400 });
        }

        const product = await db.getProductById(adRecord.product_id);
        if (!product) {
          return Response.json({ success: false, error: "Product not found" }, { status: 404 });
        }

        // Import the required functions from correct modules
        const { generateAdScript } = await import("~/services/openai.server");
        const { getTrendsForNiche } = await import("~/services/adlibrary.server");
        const { getSeasonalContext } = await import("~/services/seasonal.server");

        // Clean description
        const cleanDescription = product.description
          ? product.description.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
          : undefined;

        // Detect niche based on product title/description
        const detectNiche = (title: string, description?: string): string => {
          const text = `${title} ${description || ""}`.toLowerCase();
          const nicheKeywords: Record<string, string[]> = {
            skincare: ["serum", "moisturizer", "cream", "cleanser", "skin", "face", "glow", "acne", "wrinkle", "hydrat"],
            fashion: ["dress", "shirt", "pants", "jacket", "clothing", "wear", "style", "outfit", "fashion"],
            jewelry: ["ring", "necklace", "earring", "bracelet", "gold", "silver", "diamond", "jewel", "pendant"],
            beauty: ["makeup", "lipstick", "mascara", "foundation", "cosmetic", "beauty", "eyeshadow"],
            fitness: ["workout", "gym", "protein", "supplement", "fitness", "exercise", "training", "weight"],
            pets: ["dog", "cat", "pet", "puppy", "kitten", "treat", "collar", "leash"],
            home: ["decor", "furniture", "kitchen", "bedroom", "living room", "home", "interior"],
            tech: ["phone", "wireless", "bluetooth", "gadget", "electronic", "tech", "smart"],
          };
          for (const [niche, keywords] of Object.entries(nicheKeywords)) {
            if (keywords.some(keyword => text.includes(keyword))) {
              return niche;
            }
          }
          return "general";
        };

        const productNiche = detectNiche(product.title, cleanDescription);
        const trends = getTrendsForNiche(productNiche);
        const seasonalContext = getSeasonalContext();

        // Generate new ad copy
        const scriptResult = await generateAdScript(
          {
            title: product.title,
            description: cleanDescription,
            price: product.price || undefined,
            currency: product.currency,
            imageUrls: product.image_urls ? JSON.parse(product.image_urls) : [],
            niche: productNiche,
          },
          env.OPENAI_API_KEY,
          { useTrends: true, niche: productNiche },
          {
            competitorHooks: trends.topHooks,
            winningCTAs: trends.topCTAs,
            trendingKeywords: trends.trendingKeywords,
            effectiveTones: trends.emotionalTones,
            demographicInsights: trends.demographicInsights,
            recommendations: trends.recommendations,
            fullTrendAnalysis: trends,
            seasonalContext: seasonalContext,
            includeSeasonal: true,
          }
        );

        // Update the ad with new copy
        const now = new Date().toISOString();
        await db.db
          .prepare(`UPDATE generated_ads SET
            script = ?, concept = ?, tone = ?,
            ad_primary_text = ?, ad_headline = ?, ad_description = ?, ad_cta_button = ?,
            updated_at = ?
            WHERE id = ?`)
          .bind(
            scriptResult.script,
            scriptResult.concept,
            scriptResult.tone,
            scriptResult.adCopy?.primaryText || null,
            scriptResult.adCopy?.headline || null,
            scriptResult.adCopy?.description || null,
            scriptResult.adCopy?.ctaButton || null,
            now,
            adId
          )
          .run();

        console.log('[API/Ads] Regenerated ad copy for:', adId);
        return Response.json({
          success: true,
          action: "regenerated",
          adCopy: scriptResult.adCopy
        });
      }

      default:
        return Response.json({ success: false, error: "Invalid action" }, { status: 400 });
    }
  } catch (error) {
    console.error("Ad API error:", error);
    return Response.json({ success: false, error: String(error) }, { status: 500 });
  }
}
