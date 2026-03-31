/**
 * API: Create Campaign with AI Auto-Generation
 * POST /api/campaigns/create
 *
 * Creates campaign + 2 AI-targeted ad sets + selects products + queues ad variants
 * Used by the inline dashboard campaign wizard
 */

import type { ActionFunctionArgs } from "react-router";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";

// AI-generated ad set names
const adSetNameTemplates = [
  { name: "Broad Interest Audience", description: "Wide reach targeting" },
  { name: "Lookalike Buyers", description: "Similar to existing customers" },
];

// Ad variant types - 3 per product
const adVariantTypes = [
  { type: "benefit", name: "Benefit-Focused", description: "Highlights how the product solves problems" },
  { type: "feature", name: "Feature-Focused", description: "Focuses on product specs and unique features" },
  { type: "emotion", name: "Emotion-Focused", description: "Creates emotional connection with buyers" },
];

export async function action({ request, context }: ActionFunctionArgs) {
  const env = (context as { cloudflare: { env: { DB: D1Database } } }).cloudflare.env;
  const db = getDB({ cloudflare: { env } });

  // Require authentication
  const store = await requireAuth(db, request);

  const formData = await request.formData();

  // Campaign data from inline wizard
  const campaignName = formData.get("campaign_name") as string;
  const objective = formData.get("objective") as string;
  const metaConnectionId = formData.get("meta_connection_id") as string;
  const dailyBudgetStr = formData.get("daily_budget") as string;

  // Targeting data
  const targetingType = formData.get("targeting_type") as string;
  const selectedCountries = formData.get("selected_countries") as string;
  const ageMin = parseInt(formData.get("age_min") as string) || 18;
  const ageMax = parseInt(formData.get("age_max") as string) || 65;
  const gender = formData.get("gender") as string;

  // Validation
  if (!campaignName?.trim()) {
    return Response.json({ success: false, error: "Campaign name is required" }, { status: 400 });
  }

  if (!metaConnectionId) {
    return Response.json({ success: false, error: "Meta connection is required" }, { status: 400 });
  }

  try {
    const now = new Date().toISOString();
    const campaignId = crypto.randomUUID();
    const dailyBudget = parseFloat(dailyBudgetStr) || 10;
    const totalBudget = Math.round(dailyBudget * 100); // Store in cents

    // Create campaign
    await db.db
      .prepare(
        `INSERT INTO campaigns (id, store_id, meta_connection_id, name, objective, status, daily_budget, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(campaignId, store.id, metaConnectionId, campaignName, objective, "PAUSED", totalBudget, now, now)
      .run();

    // === AI-GENERATED AD SETS (2 ad sets per campaign) ===
    const adSetCount = 2;
    const budgetPerAdSet = Math.round(totalBudget / adSetCount);
    const createdAdSets: string[] = [];

    for (let i = 0; i < adSetCount; i++) {
      const adSetId = crypto.randomUUID();
      const template = adSetNameTemplates[i];

      // AI-configured targeting with slight variations per ad set
      const ageVariation = i * 5; // Slightly different age ranges
      const targeting = JSON.stringify({
        type: targetingType,
        countries: targetingType === "specific" && selectedCountries
          ? selectedCountries.split(",").filter(Boolean)
          : ["US", "CA", "GB", "AU"], // Default English-speaking countries
        age_min: Math.min(ageMin + ageVariation, 55),
        age_max: Math.min(ageMax + ageVariation, 65),
        gender: gender || "All",
        interests: i === 0 ? ["shopping", "online shopping"] : ["fashion", "lifestyle"],
        audience_type: template.name,
      });

      await db.db
        .prepare(
          `INSERT INTO ad_sets (id, campaign_id, name, daily_budget, optimization_goal, targeting, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          adSetId,
          campaignId,
          `${campaignName} - ${template.name}`,
          budgetPerAdSet,
          objective === "OUTCOME_SALES" ? "OFFSITE_CONVERSIONS" : "LINK_CLICKS",
          targeting,
          "PAUSED",
          now,
          now
        )
        .run();

      createdAdSets.push(adSetId);
    }

    // === SMART AD GENERATION: Select up to 4 products and queue ad variants ===
    const products = await db.db
      .prepare(
        `SELECT id, title, description, image_urls, price, currency, product_type
         FROM products
         WHERE store_id = ? AND title IS NOT NULL AND image_urls IS NOT NULL
         LIMIT 4`
      )
      .bind(store.id)
      .all();

    let adsQueued = 0;

    if (products.results && products.results.length > 0) {
      for (const product of products.results) {
        // For each product, create 3 ad variants (Benefit, Feature, Emotion)
        for (const variant of adVariantTypes) {
          const adId = crypto.randomUUID();
          // Assign to ad sets in round-robin fashion
          const adSetId = createdAdSets[adsQueued % createdAdSets.length];

          // Create placeholder ad record (will be filled by background AI generation)
          const placeholderScript = `[AI Generating ${variant.name} ad for ${product.title}...]`;

          await db.db
            .prepare(
              `INSERT INTO generated_ads (id, store_id, product_id, status, video_style, script, concept, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              adId,
              store.id,
              product.id,
              "GENERATING_SCRIPT", // Queue status - picked up by background job
              variant.type.toUpperCase(), // BENEFIT, FEATURE, EMOTION
              placeholderScript,
              JSON.stringify({
                variant_type: variant.type,
                variant_name: variant.name,
                campaign_id: campaignId,
                ad_set_id: adSetId,
                product_title: product.title,
              }),
              now,
              now
            )
            .run();

          adsQueued++;
        }
      }
    }

    return Response.json({
      success: true,
      campaignId,
      campaignName,
      adSetsCreated: createdAdSets.length,
      adsQueued,
      productsSelected: products.results?.length || 0,
    });
  } catch (error) {
    console.error("Error creating campaign:", error);
    return Response.json(
      { success: false, error: `Failed to create campaign: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}

// Reject GET requests
export async function loader() {
  return Response.json({ error: "Method not allowed" }, { status: 405 });
}
