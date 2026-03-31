/**
 * New Campaign Wizard
 * 3-step flow: Campaign → Ad Set → Review & Launch
 * Styled to match the dashboard design system
 */

import { useState } from "react";
import type { Route } from "./+types/campaigns.new";
import { redirect, useLoaderData, Form, useNavigation, useActionData, Link } from "react-router";
import { getDB } from "~/lib/db.server";
import { getStoreFromSession } from "~/lib/session.server";
import { getMetaConnectionByStore } from "~/services/meta.server";

// Step indicators
const steps = [
  { id: 1, name: "Campaign" },
  { id: 2, name: "Ad Set" },
  { id: 3, name: "Review" },
];

// Campaign objectives
const objectives = [
  {
    id: "OUTCOME_SALES",
    name: "Sales & Conversions",
    description: "Optimize for purchases with pixel tracking",
    icon: "cart",
  },
  {
    id: "OUTCOME_TRAFFIC",
    name: "Website Traffic",
    description: "Drive visitors to your product pages",
    icon: "cursor",
  },
  {
    id: "OUTCOME_AWARENESS",
    name: "Brand Awareness",
    description: "Show ads to people most likely to remember them",
    icon: "eye",
  },
];

// Performance goals
const performanceGoals = [
  { id: "IMPRESSIONS", name: "Impressions" },
  { id: "REACH", name: "Reach" },
  { id: "LINK_CLICKS", name: "Link Clicks" },
  { id: "LANDING_PAGE_VIEWS", name: "Landing Page Views" },
  { id: "CONVERSIONS", name: "Conversions" },
];

// Countries for targeting - comprehensive list
const countries = [
  // North America
  { code: "US", name: "United States", region: "North America" },
  { code: "CA", name: "Canada", region: "North America" },
  { code: "MX", name: "Mexico", region: "North America" },
  // Europe
  { code: "GB", name: "United Kingdom", region: "Europe" },
  { code: "DE", name: "Germany", region: "Europe" },
  { code: "FR", name: "France", region: "Europe" },
  { code: "IT", name: "Italy", region: "Europe" },
  { code: "ES", name: "Spain", region: "Europe" },
  { code: "NL", name: "Netherlands", region: "Europe" },
  { code: "BE", name: "Belgium", region: "Europe" },
  { code: "AT", name: "Austria", region: "Europe" },
  { code: "CH", name: "Switzerland", region: "Europe" },
  { code: "SE", name: "Sweden", region: "Europe" },
  { code: "NO", name: "Norway", region: "Europe" },
  { code: "DK", name: "Denmark", region: "Europe" },
  { code: "FI", name: "Finland", region: "Europe" },
  { code: "IE", name: "Ireland", region: "Europe" },
  { code: "PT", name: "Portugal", region: "Europe" },
  { code: "PL", name: "Poland", region: "Europe" },
  { code: "CZ", name: "Czech Republic", region: "Europe" },
  { code: "GR", name: "Greece", region: "Europe" },
  { code: "RO", name: "Romania", region: "Europe" },
  { code: "HU", name: "Hungary", region: "Europe" },
  { code: "SK", name: "Slovakia", region: "Europe" },
  { code: "BG", name: "Bulgaria", region: "Europe" },
  { code: "HR", name: "Croatia", region: "Europe" },
  { code: "SI", name: "Slovenia", region: "Europe" },
  { code: "LT", name: "Lithuania", region: "Europe" },
  { code: "LV", name: "Latvia", region: "Europe" },
  { code: "EE", name: "Estonia", region: "Europe" },
  { code: "LU", name: "Luxembourg", region: "Europe" },
  { code: "MT", name: "Malta", region: "Europe" },
  { code: "CY", name: "Cyprus", region: "Europe" },
  { code: "IS", name: "Iceland", region: "Europe" },
  // Asia Pacific
  { code: "AU", name: "Australia", region: "Asia Pacific" },
  { code: "NZ", name: "New Zealand", region: "Asia Pacific" },
  { code: "JP", name: "Japan", region: "Asia Pacific" },
  { code: "KR", name: "South Korea", region: "Asia Pacific" },
  { code: "CN", name: "China", region: "Asia Pacific" },
  { code: "HK", name: "Hong Kong", region: "Asia Pacific" },
  { code: "TW", name: "Taiwan", region: "Asia Pacific" },
  { code: "SG", name: "Singapore", region: "Asia Pacific" },
  { code: "MY", name: "Malaysia", region: "Asia Pacific" },
  { code: "TH", name: "Thailand", region: "Asia Pacific" },
  { code: "VN", name: "Vietnam", region: "Asia Pacific" },
  { code: "PH", name: "Philippines", region: "Asia Pacific" },
  { code: "ID", name: "Indonesia", region: "Asia Pacific" },
  { code: "IN", name: "India", region: "Asia Pacific" },
  { code: "PK", name: "Pakistan", region: "Asia Pacific" },
  { code: "BD", name: "Bangladesh", region: "Asia Pacific" },
  // Middle East
  { code: "AE", name: "United Arab Emirates", region: "Middle East" },
  { code: "SA", name: "Saudi Arabia", region: "Middle East" },
  { code: "IL", name: "Israel", region: "Middle East" },
  { code: "TR", name: "Turkey", region: "Middle East" },
  { code: "QA", name: "Qatar", region: "Middle East" },
  { code: "KW", name: "Kuwait", region: "Middle East" },
  { code: "BH", name: "Bahrain", region: "Middle East" },
  { code: "OM", name: "Oman", region: "Middle East" },
  { code: "JO", name: "Jordan", region: "Middle East" },
  { code: "LB", name: "Lebanon", region: "Middle East" },
  // Latin America
  { code: "BR", name: "Brazil", region: "Latin America" },
  { code: "AR", name: "Argentina", region: "Latin America" },
  { code: "CL", name: "Chile", region: "Latin America" },
  { code: "CO", name: "Colombia", region: "Latin America" },
  { code: "PE", name: "Peru", region: "Latin America" },
  { code: "VE", name: "Venezuela", region: "Latin America" },
  { code: "EC", name: "Ecuador", region: "Latin America" },
  { code: "UY", name: "Uruguay", region: "Latin America" },
  { code: "PY", name: "Paraguay", region: "Latin America" },
  { code: "BO", name: "Bolivia", region: "Latin America" },
  { code: "CR", name: "Costa Rica", region: "Latin America" },
  { code: "PA", name: "Panama", region: "Latin America" },
  { code: "GT", name: "Guatemala", region: "Latin America" },
  { code: "DO", name: "Dominican Republic", region: "Latin America" },
  { code: "PR", name: "Puerto Rico", region: "Latin America" },
  // Africa
  { code: "ZA", name: "South Africa", region: "Africa" },
  { code: "NG", name: "Nigeria", region: "Africa" },
  { code: "EG", name: "Egypt", region: "Africa" },
  { code: "KE", name: "Kenya", region: "Africa" },
  { code: "MA", name: "Morocco", region: "Africa" },
  { code: "GH", name: "Ghana", region: "Africa" },
  { code: "TN", name: "Tunisia", region: "Africa" },
  { code: "ET", name: "Ethiopia", region: "Africa" },
  { code: "TZ", name: "Tanzania", region: "Africa" },
  { code: "UG", name: "Uganda", region: "Africa" },
];

// Group countries by region
const regions = ["North America", "Europe", "Asia Pacific", "Middle East", "Latin America", "Africa"];

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = getDB(context);
  const store = await getStoreFromSession(db, request);

  if (!store) {
    return redirect("/dashboard");
  }

  const env = (context as { cloudflare: { env: { DB: D1Database } } }).cloudflare.env;
  const metaConnection = await getMetaConnectionByStore(env, store.id);

  if (!metaConnection) {
    return redirect("/dashboard?error=connect_meta_first");
  }

  return {
    store,
    metaConnection: {
      id: metaConnection.id,
      adAccountId: metaConnection.ad_account_id,
      adAccountName: metaConnection.ad_account_name,
    },
  };
}

// AI-generated ad set names
const adSetNameTemplates = [
  { name: "Broad Interest Audience", description: "Wide reach targeting" },
  { name: "Lookalike Buyers", description: "Similar to existing customers" },
  { name: "Engaged Shoppers", description: "High purchase intent" },
  { name: "New Customer Acquisition", description: "First-time buyers" },
];

// Ad variant types
const adVariantTypes = [
  { type: "benefit", name: "Benefit-Focused", description: "Highlights how the product solves problems" },
  { type: "feature", name: "Feature-Focused", description: "Focuses on product specs and unique features" },
  { type: "emotion", name: "Emotion-Focused", description: "Creates emotional connection with buyers" },
];

export async function action({ request, context }: Route.ActionArgs) {
  const db = getDB(context);
  const store = await getStoreFromSession(db, request);

  if (!store) {
    return { error: "Not authenticated" };
  }

  const formData = await request.formData();

  // Campaign data
  const campaignName = formData.get("campaign_name") as string;
  const objective = formData.get("objective") as string;
  const campaignStatus = formData.get("campaign_status") as string;
  const metaConnectionId = formData.get("meta_connection_id") as string;
  const dailyBudgetCampaign = formData.get("daily_budget") as string;

  // Ad Set data (user preferences - used as base for AI generation)
  const targetingType = formData.get("targeting_type") as string;
  const selectedCountries = formData.get("selected_countries") as string;
  const ageMin = parseInt(formData.get("age_min") as string) || 18;
  const ageMax = parseInt(formData.get("age_max") as string) || 65;
  const gender = formData.get("gender") as string;
  const dailyBudget = parseFloat(formData.get("daily_budget") as string) || 1;

  try {
    const now = new Date().toISOString();
    const campaignId = crypto.randomUUID();
    const totalBudget = Math.round(parseFloat(dailyBudgetCampaign || dailyBudget.toString()) * 100);

    // Create campaign
    await db.db
      .prepare(
        `INSERT INTO campaigns (id, store_id, meta_connection_id, name, objective, status, daily_budget, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(campaignId, store.id, metaConnectionId, campaignName, objective, campaignStatus, totalBudget, now, now)
      .run();

    // === AI-GENERATED AD SETS (Conservative Growth Mode: 2 ad sets) ===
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
        countries: targetingType === "specific" ? selectedCountries.split(",").filter(Boolean) : ["US", "CA", "GB", "AU"],
        age_min: Math.min(ageMin + ageVariation, 55),
        age_max: Math.min(ageMax + ageVariation, 65),
        gender: gender,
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
          campaignStatus,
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
              "GENERATING_SCRIPT", // Queue status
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

    return {
      success: true,
      campaignId,
      campaignName,
      adSetsCreated: createdAdSets.length,
      adsQueued,
      productsSelected: products.results?.length || 0,
    };
  } catch (error) {
    console.error("Error creating campaign:", error);
    return { error: `Failed to create campaign: ${error instanceof Error ? error.message : 'Unknown error'}` };
  }
}

export default function NewCampaign() {
  const { metaConnection } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [currentStep, setCurrentStep] = useState(1);

  // Check if campaign was created successfully
  const campaignCreated = actionData?.success === true;

  // Step 1: Campaign
  const [campaignName, setCampaignName] = useState("");
  const [objective, setObjective] = useState("OUTCOME_TRAFFIC");
  const [campaignStatus, setCampaignStatus] = useState("PAUSED");
  const [platform, setPlatform] = useState("facebook");

  // Step 2: Ad Set
  const [adSetName, setAdSetName] = useState("");
  const [dailyBudget, setDailyBudget] = useState("1");
  const [performanceGoal, setPerformanceGoal] = useState("IMPRESSIONS");
  const [targetingType, setTargetingType] = useState("worldwide");
  const [selectedCountries, setSelectedCountries] = useState<string[]>([]);
  const [ageMin, setAgeMin] = useState("18");
  const [ageMax, setAgeMax] = useState("65");
  const [gender, setGender] = useState("All");
  const [adSetStatus, setAdSetStatus] = useState("PAUSED");
  const [countrySearch, setCountrySearch] = useState("");
  const [activeRegion, setActiveRegion] = useState<string | null>(null);

  // Filter countries based on search
  const filteredCountries = countries.filter(country =>
    country.name.toLowerCase().includes(countrySearch.toLowerCase()) ||
    country.code.toLowerCase().includes(countrySearch.toLowerCase())
  );

  // Group filtered countries by region
  const groupedCountries = regions.reduce((acc, region) => {
    const regionCountries = filteredCountries.filter(c => c.region === region);
    if (regionCountries.length > 0) {
      acc[region] = regionCountries;
    }
    return acc;
  }, {} as Record<string, typeof countries>);

  const toggleCountry = (code: string) => {
    setSelectedCountries((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const getObjectiveLabel = (id: string) => objectives.find((o) => o.id === id)?.name || id;
  const getPerformanceGoalLabel = (id: string) => performanceGoals.find((g) => g.id === id)?.name || id;

  const canProceedStep1 = campaignName.trim().length > 0;
  const canProceedStep2 = adSetName.trim().length > 0 && parseFloat(dailyBudget) > 0;

  // Success state - campaign created
  if (campaignCreated) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-gray-50 to-zinc-50 flex items-center justify-center px-6 py-12">
        <div className="max-w-lg w-full">
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center">
            {/* Success icon */}
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center mx-auto mb-6 shadow-lg shadow-emerald-500/30">
              <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>

            <h2 className="text-2xl font-bold text-gray-900 mb-2">Campaign Created!</h2>
            <p className="text-gray-500 mb-6">
              Your campaign "<span className="font-medium text-gray-700">{actionData?.campaignName}</span>" is now live.
            </p>

            {/* What was created */}
            <div className="bg-gradient-to-r from-violet-50 to-indigo-50 rounded-xl p-4 mb-6 text-left">
              <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
                <svg className="w-5 h-5 text-violet-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                AI Auto-Generated
              </h3>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">Ad Sets Created</span>
                  <span className="font-semibold text-gray-900">{actionData?.adSetsCreated || 2}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">Products Selected</span>
                  <span className="font-semibold text-gray-900">{actionData?.productsSelected || 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">Ad Variants Queued</span>
                  <span className="font-semibold text-gray-900">{actionData?.adsQueued || 0}</span>
                </div>
              </div>
              {(actionData?.adsQueued || 0) > 0 && (
                <p className="text-xs text-violet-600 mt-3 flex items-center gap-1">
                  <svg className="w-4 h-4 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  AI is generating ad creatives in the background...
                </p>
              )}
            </div>

            {/* Variant types info */}
            <div className="bg-gray-50 rounded-xl p-4 mb-6 text-left">
              <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Ad Variants Per Product</h4>
              <div className="space-y-1.5 text-sm">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  <span className="text-gray-700">Benefit-Focused</span>
                  <span className="text-gray-400 text-xs">- solves problems</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                  <span className="text-gray-700">Feature-Focused</span>
                  <span className="text-gray-400 text-xs">- specs & features</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-pink-500"></span>
                  <span className="text-gray-700">Emotion-Focused</span>
                  <span className="text-gray-400 text-xs">- emotional connection</span>
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="space-y-3">
              <Link
                to="/dashboard"
                className="block w-full px-6 py-3 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-xl hover:from-indigo-600 hover:via-violet-600 hover:to-purple-600 font-semibold shadow-lg shadow-violet-500/25 transition-all"
              >
                View Smart Ad Suggestions
              </Link>
              <Link
                to="/campaigns"
                className="block w-full px-6 py-3 bg-white border border-gray-200 text-gray-700 rounded-xl hover:bg-gray-50 font-medium transition-all"
              >
                View All Campaigns
              </Link>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="block w-full px-6 py-3 text-gray-500 hover:text-gray-700 font-medium transition-all"
              >
                Create Another Campaign
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-gray-50 to-zinc-50">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur-xl border-b border-gray-100 px-6 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link to="/campaigns" className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 hover:text-gray-700 transition-colors">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 19l-7-7 7-7" />
              </svg>
            </Link>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Create Campaign</h1>
              <p className="text-sm text-gray-500">Step {currentStep} of 3</p>
            </div>
          </div>

          {/* Step Indicators */}
          <div className="flex items-center gap-2">
            {steps.map((step, index) => (
              <div key={step.id} className="flex items-center">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold transition-all ${
                    currentStep >= step.id
                      ? "bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-lg shadow-violet-500/25"
                      : "bg-gray-100 text-gray-400"
                  }`}
                >
                  {currentStep > step.id ? (
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    step.id
                  )}
                </div>
                {index < steps.length - 1 && (
                  <div className={`w-8 h-0.5 mx-1 ${currentStep > step.id ? "bg-violet-500" : "bg-gray-200"}`} />
                )}
              </div>
            ))}
          </div>
        </div>
      </header>

      {/* Content */}
      <div className="max-w-2xl mx-auto px-6 py-8">
        {/* Step 1: Campaign */}
        {currentStep === 1 && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-500/25">
                  <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
                  </svg>
                </div>
                <div>
                  <h2 className="font-semibold text-gray-900">Campaign Details</h2>
                  <p className="text-xs text-gray-500">Set up your campaign basics</p>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Campaign Name */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Campaign Name</label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g., Summer Sale 2026"
                  className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all hover:border-gray-300"
                />
              </div>

              {/* Campaign Objective */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-3">Campaign Objective</label>
                <div className="space-y-2">
                  {objectives.map((obj) => (
                    <button
                      key={obj.id}
                      type="button"
                      onClick={() => setObjective(obj.id)}
                      className={`w-full flex items-center gap-4 p-4 rounded-xl border transition-all ${
                        objective === obj.id
                          ? "border-violet-200 bg-gradient-to-r from-violet-50 to-indigo-50"
                          : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50"
                      }`}
                    >
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                        objective === obj.id
                          ? "bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-lg shadow-violet-500/25"
                          : "bg-gray-100 text-gray-500"
                      }`}>
                        {obj.icon === "cart" && (
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                          </svg>
                        )}
                        {obj.icon === "cursor" && (
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5M7.188 2.239l.777 2.897M5.136 7.965l-2.898-.777M13.95 4.05l-2.122 2.122m-5.657 5.656l-2.12 2.122" />
                          </svg>
                        )}
                        {obj.icon === "eye" && (
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                        )}
                      </div>
                      <div className="flex-1 text-left">
                        <p className={`font-medium ${objective === obj.id ? "text-violet-700" : "text-gray-700"}`}>
                          {obj.name}
                        </p>
                        <p className="text-sm text-gray-500">{obj.description}</p>
                      </div>
                      {objective === obj.id && (
                        <svg className="w-5 h-5 text-violet-600" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                        </svg>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Status & Platform */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Status</label>
                  <div className="relative">
                    <select
                      value={campaignStatus}
                      onChange={(e) => setCampaignStatus(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 appearance-none focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all cursor-pointer hover:border-gray-300"
                    >
                      <option value="PAUSED">Paused</option>
                      <option value="ACTIVE">Active</option>
                    </select>
                    <svg className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Platform</label>
                  <div className="relative">
                    <select
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 appearance-none focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all cursor-pointer hover:border-gray-300"
                    >
                      <option value="facebook">Facebook / Meta</option>
                      <option value="instagram">Instagram</option>
                      <option value="both">Both</option>
                    </select>
                    <svg className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Step 2: Ad Set */}
        {currentStep === 2 && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/25">
                  <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                </div>
                <div>
                  <h2 className="font-semibold text-gray-900">Ad Set Configuration</h2>
                  <p className="text-xs text-gray-500">Define your budget and audience</p>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Ad Set Name */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Ad Set Name</label>
                <input
                  type="text"
                  value={adSetName}
                  onChange={(e) => setAdSetName(e.target.value)}
                  placeholder="e.g., US Women 25-45"
                  className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all hover:border-gray-300"
                />
              </div>

              {/* Budget & Performance Goal */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Daily Budget (USD)</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-medium">$</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={dailyBudget}
                      onChange={(e) => setDailyBudget(e.target.value)}
                      className="w-full pl-8 pr-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all hover:border-gray-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Performance Goal</label>
                  <div className="relative">
                    <select
                      value={performanceGoal}
                      onChange={(e) => setPerformanceGoal(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 appearance-none focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all cursor-pointer hover:border-gray-300"
                    >
                      {performanceGoals.map((goal) => (
                        <option key={goal.id} value={goal.id}>{goal.name}</option>
                      ))}
                    </select>
                    <svg className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>
              </div>

              {/* Location Targeting */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-3">Location Targeting</label>
                <div className="flex gap-3 mb-3">
                  <button
                    type="button"
                    onClick={() => setTargetingType("worldwide")}
                    className={`flex-1 py-3 px-4 rounded-xl border flex items-center justify-center gap-2 transition-all font-medium ${
                      targetingType === "worldwide"
                        ? "border-violet-200 bg-gradient-to-r from-violet-50 to-indigo-50 text-violet-700"
                        : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50"
                    }`}
                  >
                    🌍 Worldwide
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetingType("specific")}
                    className={`flex-1 py-3 px-4 rounded-xl border flex items-center justify-center gap-2 transition-all font-medium ${
                      targetingType === "specific"
                        ? "border-violet-200 bg-gradient-to-r from-violet-50 to-indigo-50 text-violet-700"
                        : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50"
                    }`}
                  >
                    📍 Specific Countries
                  </button>
                </div>

                {targetingType === "specific" && (
                  <div className="border border-gray-200 rounded-xl overflow-hidden">
                    {/* Search input */}
                    <div className="p-3 border-b border-gray-200 bg-gray-50">
                      <div className="relative">
                        <svg className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                        </svg>
                        <input
                          type="text"
                          value={countrySearch}
                          onChange={(e) => setCountrySearch(e.target.value)}
                          placeholder="Search countries..."
                          className="w-full pl-9 pr-4 py-2 rounded-lg bg-white border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                        />
                      </div>
                    </div>

                    {/* Selected countries */}
                    {selectedCountries.length > 0 && (
                      <div className="p-3 border-b border-gray-200 bg-violet-50">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-medium text-violet-700">{selectedCountries.length} selected</span>
                          <button
                            type="button"
                            onClick={() => setSelectedCountries([])}
                            className="text-xs text-violet-600 hover:text-violet-800 font-medium"
                          >
                            Clear all
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedCountries.map((code) => {
                            const country = countries.find((c) => c.code === code);
                            return (
                              <span
                                key={code}
                                className="inline-flex items-center gap-1 px-2 py-1 bg-violet-100 text-violet-700 rounded text-xs font-medium"
                              >
                                {country?.name || code}
                                <button
                                  type="button"
                                  onClick={() => toggleCountry(code)}
                                  className="hover:text-violet-900"
                                >
                                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Quick select buttons */}
                    <div className="p-3 border-b border-gray-200 bg-gray-50 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCountries(countries.filter(c => c.region === "North America").map(c => c.code))}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-gray-700"
                      >
                        + North America
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedCountries(countries.filter(c => c.region === "Europe").map(c => c.code))}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-gray-700"
                      >
                        + Europe
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedCountries(countries.filter(c => c.region === "Asia Pacific").map(c => c.code))}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-gray-700"
                      >
                        + Asia Pacific
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedCountries(["US", "CA", "GB", "AU"])}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-gray-700"
                      >
                        + English Speaking
                      </button>
                    </div>

                    {/* Country list by region */}
                    <div className="max-h-64 overflow-y-auto">
                      {Object.entries(groupedCountries).map(([region, regionCountries]) => (
                        <div key={region}>
                          <button
                            type="button"
                            onClick={() => setActiveRegion(activeRegion === region ? null : region)}
                            className="w-full px-4 py-2.5 flex items-center justify-between bg-gray-100 hover:bg-gray-200 border-b border-gray-200"
                          >
                            <span className="text-sm font-semibold text-gray-700">{region}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-gray-500">{regionCountries.length} countries</span>
                              <svg className={`w-4 h-4 text-gray-400 transition-transform ${activeRegion === region ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                              </svg>
                            </div>
                          </button>
                          {(activeRegion === region || countrySearch) && (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-3 bg-white">
                              {regionCountries.map((country) => (
                                <button
                                  key={country.code}
                                  type="button"
                                  onClick={() => toggleCountry(country.code)}
                                  className={`px-3 py-2 text-sm rounded-lg transition-all font-medium text-left ${
                                    selectedCountries.includes(country.code)
                                      ? "bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-md"
                                      : "bg-gray-50 text-gray-700 hover:bg-gray-100 border border-gray-200"
                                  }`}
                                >
                                  <span className="truncate block">{country.name}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                      {Object.keys(groupedCountries).length === 0 && (
                        <div className="p-8 text-center text-gray-500 text-sm">
                          No countries found matching "{countrySearch}"
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Age & Gender */}
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Age Min</label>
                  <input
                    type="number"
                    min="13"
                    max="65"
                    value={ageMin}
                    onChange={(e) => setAgeMin(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all hover:border-gray-300"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Age Max</label>
                  <input
                    type="number"
                    min="13"
                    max="65"
                    value={ageMax}
                    onChange={(e) => setAgeMax(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all hover:border-gray-300"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Gender</label>
                  <div className="relative">
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 appearance-none focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all cursor-pointer hover:border-gray-300"
                    >
                      <option value="All">All</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                    </select>
                    <svg className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>
              </div>

              {/* Ad Set Status */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Ad Set Status</label>
                <div className="relative">
                  <select
                    value={adSetStatus}
                    onChange={(e) => setAdSetStatus(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 appearance-none focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all cursor-pointer hover:border-gray-300"
                  >
                    <option value="PAUSED">Paused</option>
                    <option value="ACTIVE">Active</option>
                  </select>
                  <svg className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Review */}
        {currentStep === 3 && (
          <div className="space-y-6">
            {/* Ready message */}
            <div className="text-center py-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-violet-500/25">
                <svg className="w-7 h-7 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h2 className="text-xl font-bold text-gray-900">Ready to Launch</h2>
              <p className="text-gray-500 text-sm mt-1">Review your campaign configuration</p>
            </div>

            {/* Campaign Summary */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-gray-100">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-500/25">
                    <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
                    </svg>
                  </div>
                  <h3 className="font-semibold text-gray-900">Campaign</h3>
                </div>
              </div>
              <div className="p-5 grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Name</p>
                  <p className="font-medium text-gray-900">{campaignName}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Objective</p>
                  <p className="font-medium text-gray-900">{getObjectiveLabel(objective)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Status</p>
                  <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    campaignStatus === "ACTIVE"
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-amber-100 text-amber-700"
                  }`}>
                    {campaignStatus}
                  </span>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Platform</p>
                  <p className="font-medium text-gray-900 capitalize">{platform}</p>
                </div>
              </div>
            </div>

            {/* Ad Set Summary */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="p-5 border-b border-gray-100">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/25">
                    <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                  </div>
                  <h3 className="font-semibold text-gray-900">Ad Set</h3>
                </div>
              </div>
              <div className="p-5 grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Name</p>
                  <p className="font-medium text-gray-900">{adSetName}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Daily Budget</p>
                  <p className="font-medium text-gray-900">${dailyBudget}/day</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Location</p>
                  <p className="font-medium text-gray-900">
                    {targetingType === "worldwide" ? "Worldwide" : selectedCountries.join(", ")}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Audience</p>
                  <p className="font-medium text-gray-900">{ageMin}-{ageMax} years, {gender}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Performance Goal</p>
                  <p className="font-medium text-gray-900">{getPerformanceGoalLabel(performanceGoal)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Status</p>
                  <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    adSetStatus === "ACTIVE"
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-amber-100 text-amber-700"
                  }`}>
                    {adSetStatus}
                  </span>
                </div>
              </div>
            </div>

            {/* AI Note */}
            <div className="bg-gradient-to-r from-violet-50 to-indigo-50 border border-violet-100 rounded-2xl p-4 flex items-start gap-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center flex-shrink-0 shadow-lg shadow-violet-500/25">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
              </div>
              <div>
                <p className="font-semibold text-violet-900 text-sm">AI-Powered Optimization</p>
                <p className="text-sm text-violet-700 mt-0.5">
                  JAIM will auto-generate campaign images and ad copy optimized for your target audience.
                </p>
              </div>
            </div>

            {actionData?.error && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-red-700 text-sm flex items-center gap-3">
                <svg className="w-5 h-5 text-red-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {actionData.error}
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-8 flex items-center justify-between">
          {currentStep > 1 ? (
            <button
              type="button"
              onClick={() => setCurrentStep(currentStep - 1)}
              className="flex items-center gap-2 px-4 py-2.5 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-all font-medium"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
              Back
            </button>
          ) : (
            <Link
              to="/campaigns"
              className="flex items-center gap-2 px-4 py-2.5 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-all font-medium"
            >
              Cancel
            </Link>
          )}

          {currentStep < 3 ? (
            <button
              type="button"
              onClick={() => setCurrentStep(currentStep + 1)}
              disabled={currentStep === 1 ? !canProceedStep1 : !canProceedStep2}
              className="flex items-center gap-2 px-6 py-2.5 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-xl hover:from-indigo-600 hover:via-violet-600 hover:to-purple-600 disabled:opacity-50 disabled:cursor-not-allowed font-semibold shadow-lg shadow-violet-500/25 transition-all"
            >
              Continue
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          ) : (
            <Form method="post">
              <input type="hidden" name="campaign_name" value={campaignName} />
              <input type="hidden" name="objective" value={objective} />
              <input type="hidden" name="campaign_status" value={campaignStatus} />
              <input type="hidden" name="meta_connection_id" value={metaConnection.id} />
              <input type="hidden" name="adset_name" value={adSetName} />
              <input type="hidden" name="daily_budget" value={dailyBudget} />
              <input type="hidden" name="performance_goal" value={performanceGoal} />
              <input type="hidden" name="targeting_type" value={targetingType} />
              <input type="hidden" name="selected_countries" value={selectedCountries.join(",")} />
              <input type="hidden" name="age_min" value={ageMin} />
              <input type="hidden" name="age_max" value={ageMax} />
              <input type="hidden" name="gender" value={gender} />
              <input type="hidden" name="adset_status" value={adSetStatus} />

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex items-center gap-2 px-6 py-2.5 bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 text-white rounded-xl hover:from-indigo-600 hover:via-violet-600 hover:to-purple-600 disabled:opacity-50 font-semibold shadow-lg shadow-violet-500/25 transition-all"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                {isSubmitting ? "Launching..." : "Launch Campaign"}
              </button>
            </Form>
          )}
        </div>
      </div>
    </div>
  );
}
