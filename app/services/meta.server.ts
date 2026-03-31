/**
 * Meta (Facebook) Ads Integration
 * Handles OAuth, Campaign Management, and Ad Publishing
 */

// Meta Connection stored in database
export interface MetaConnection {
  id: string;
  store_id: string;
  meta_user_id?: string;
  access_token: string;
  token_expires_at?: string;
  ad_account_id: string;
  ad_account_name?: string;
  ad_account_currency?: string;
  page_id?: string;
  page_name?: string;
  page_access_token?: string;
  is_active?: number;
  last_sync_at?: string;
  created_at: string;
  updated_at: string;
}

/**
 * Get Meta connection for a store
 */
export async function getMetaConnectionByStore(
  env: { DB: D1Database },
  storeId: string
): Promise<MetaConnection | null> {
  const db = env.DB;
  const result = await db
    .prepare('SELECT * FROM meta_connections WHERE store_id = ?')
    .bind(storeId)
    .first<MetaConnection>();
  return result;
}

/**
 * Save or update Meta connection
 */
export async function saveMetaConnection(
  env: { DB: D1Database },
  data: {
    store_id: string;
    meta_user_id?: string;
    access_token: string;
    token_expires_at?: string;
    ad_account_id: string;
    ad_account_name?: string;
    ad_account_currency?: string;
    page_id?: string;
    page_name?: string;
    page_access_token?: string;
  }
): Promise<MetaConnection> {
  const db = env.DB;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  // Check if connection exists for this store
  const existing = await getMetaConnectionByStore(env, data.store_id);

  if (existing) {
    // Update existing connection
    await db
      .prepare(
        `UPDATE meta_connections
         SET meta_user_id = ?, access_token = ?, token_expires_at = ?, ad_account_id = ?, ad_account_name = ?, ad_account_currency = ?, page_id = ?, page_name = ?, page_access_token = ?, updated_at = ?
         WHERE store_id = ?`
      )
      .bind(
        data.meta_user_id || null,
        data.access_token,
        data.token_expires_at || null,
        data.ad_account_id,
        data.ad_account_name || null,
        data.ad_account_currency || 'USD',
        data.page_id || null,
        data.page_name || null,
        data.page_access_token || null,
        now,
        data.store_id
      )
      .run();

    return (await getMetaConnectionByStore(env, data.store_id))!;
  }

  // Create new connection
  await db
    .prepare(
      `INSERT INTO meta_connections (id, store_id, meta_user_id, access_token, token_expires_at, ad_account_id, ad_account_name, ad_account_currency, page_id, page_name, page_access_token, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      data.store_id,
      data.meta_user_id || null,
      data.access_token,
      data.token_expires_at || null,
      data.ad_account_id,
      data.ad_account_name || null,
      data.ad_account_currency || 'USD',
      data.page_id || null,
      data.page_name || null,
      data.page_access_token || null,
      now,
      now
    )
    .run();

  return (await getMetaConnectionByStore(env, data.store_id))!;
}

// Meta API Configuration
export interface MetaConfig {
  appId: string;
  appSecret: string;
  redirectUri: string;
}

// Campaign Structure Types
export interface MetaCampaign {
  id?: string;
  name: string;
  objective: CampaignObjective;
  status: "ACTIVE" | "PAUSED";
  special_ad_categories: string[];
}

export interface MetaAdSet {
  id?: string;
  campaign_id: string;
  name: string;
  billing_event: "IMPRESSIONS" | "LINK_CLICKS";
  optimization_goal: OptimizationGoal;
  daily_budget?: number; // in cents
  lifetime_budget?: number; // in cents
  bid_strategy: "LOWEST_COST_WITHOUT_CAP" | "COST_CAP" | "BID_CAP";
  targeting: MetaTargeting;
  start_time?: string;
  end_time?: string;
  status: "ACTIVE" | "PAUSED";
}

export interface MetaAd {
  id?: string;
  adset_id: string;
  name: string;
  creative: MetaAdCreative;
  status: "ACTIVE" | "PAUSED";
}

export interface MetaAdCreative {
  name: string;
  object_story_spec: {
    page_id: string;
    link_data?: {
      link: string;
      message: string; // Primary text
      name: string; // Headline
      description?: string;
      call_to_action: {
        type: CallToActionType;
        value: { link: string };
      };
      image_hash?: string;
    };
    video_data?: {
      video_id: string;
      title: string;
      message: string;
      call_to_action: {
        type: CallToActionType;
        value: { link: string };
      };
    };
  };
}

export interface MetaTargeting {
  geo_locations: {
    countries?: string[];
    regions?: { key: string }[];
    cities?: { key: string; radius?: number; distance_unit?: string }[];
  };
  age_min?: number;
  age_max?: number;
  genders?: (1 | 2)[]; // 1 = male, 2 = female
  interests?: { id: string; name: string }[];
  behaviors?: { id: string; name: string }[];
  custom_audiences?: { id: string }[];
  excluded_custom_audiences?: { id: string }[];
  publisher_platforms?: ("facebook" | "instagram" | "audience_network" | "messenger")[];
  facebook_positions?: ("feed" | "right_hand_column" | "instant_article" | "marketplace" | "video_feeds" | "story" | "search" | "reels")[];
  instagram_positions?: ("stream" | "story" | "explore" | "reels")[];
}

export type CampaignObjective =
  | "OUTCOME_AWARENESS"
  | "OUTCOME_ENGAGEMENT"
  | "OUTCOME_LEADS"
  | "OUTCOME_SALES"
  | "OUTCOME_TRAFFIC"
  | "OUTCOME_APP_PROMOTION";

export type OptimizationGoal =
  | "REACH"
  | "IMPRESSIONS"
  | "LINK_CLICKS"
  | "LANDING_PAGE_VIEWS"
  | "CONVERSIONS"
  | "VALUE";

export type CallToActionType =
  | "SHOP_NOW"
  | "LEARN_MORE"
  | "SIGN_UP"
  | "BUY_NOW"
  | "GET_OFFER"
  | "ORDER_NOW"
  | "BOOK_NOW"
  | "CONTACT_US"
  | "DOWNLOAD"
  | "WATCH_MORE";

// Creative Specs (Meta Best Practices)
export const CREATIVE_SPECS = {
  image: {
    feed: { width: 1080, height: 1080, aspectRatio: "1:1" },
    story: { width: 1080, height: 1920, aspectRatio: "9:16" },
    reels: { width: 1080, height: 1920, aspectRatio: "9:16" },
  },
  video: {
    feed: { width: 1080, height: 1080, aspectRatio: "1:1", maxDuration: 240 },
    story: { width: 1080, height: 1920, aspectRatio: "9:16", maxDuration: 15 },
    reels: { width: 1080, height: 1920, aspectRatio: "9:16", maxDuration: 90 },
  },
  text: {
    primaryText: { recommended: 125, max: 2200 },
    headline: { recommended: 27, max: 255 },
    description: { recommended: 27, max: 30 },
  },
};

// Best Practice Templates
export const AD_TEMPLATES = {
  ecommerce: {
    objectives: ["OUTCOME_SALES", "OUTCOME_TRAFFIC"],
    optimizationGoals: ["CONVERSIONS", "LANDING_PAGE_VIEWS"],
    bidStrategy: "LOWEST_COST_WITHOUT_CAP",
    placements: {
      facebook: ["feed", "reels", "story"],
      instagram: ["stream", "reels", "story", "explore"],
    },
  },
  awareness: {
    objectives: ["OUTCOME_AWARENESS"],
    optimizationGoals: ["REACH", "IMPRESSIONS"],
    bidStrategy: "LOWEST_COST_WITHOUT_CAP",
    placements: {
      facebook: ["feed", "video_feeds"],
      instagram: ["stream", "explore"],
    },
  },
  leadGen: {
    objectives: ["OUTCOME_LEADS"],
    optimizationGoals: ["CONVERSIONS"],
    bidStrategy: "COST_CAP",
    placements: {
      facebook: ["feed", "instant_article"],
      instagram: ["stream", "story"],
    },
  },
};

/**
 * Meta OAuth URL Generator
 */
export function getMetaAuthUrl(config: MetaConfig, state: string): string {
  const scopes = [
    "ads_management",
    "ads_read",
    "business_management",
    "pages_read_engagement",
    "pages_show_list",
  ].join(",");

  const params = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirectUri,
    scope: scopes,
    response_type: "code",
    state,
  });

  return `https://www.facebook.com/v18.0/dialog/oauth?${params}`;
}

/**
 * Exchange OAuth code for access token
 */
export async function exchangeCodeForToken(
  config: MetaConfig,
  code: string
): Promise<{ accessToken: string; expiresIn: number }> {
  const params = new URLSearchParams({
    client_id: config.appId,
    client_secret: config.appSecret,
    redirect_uri: config.redirectUri,
    code,
  });

  const response = await fetch(
    `https://graph.facebook.com/v18.0/oauth/access_token?${params}`
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to exchange code for token");
  }

  const data = await response.json() as { access_token: string; expires_in: number };
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in,
  };
}

/**
 * Get long-lived access token (60 days)
 */
export async function getLongLivedToken(
  config: MetaConfig,
  shortLivedToken: string
): Promise<{ accessToken: string; expiresIn: number }> {
  const params = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: config.appId,
    client_secret: config.appSecret,
    fb_exchange_token: shortLivedToken,
  });

  const response = await fetch(
    `https://graph.facebook.com/v18.0/oauth/access_token?${params}`
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to get long-lived token");
  }

  const data = await response.json() as { access_token: string; expires_in: number };
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in,
  };
}

/**
 * Get user's ad accounts
 */
export async function getAdAccounts(
  accessToken: string
): Promise<{ id: string; name: string; account_id: string; currency: string; account_status: number; amount_spent: string }[]> {
  const response = await fetch(
    `https://graph.facebook.com/v18.0/me/adaccounts?fields=id,name,account_id,currency,account_status,amount_spent&access_token=${accessToken}`
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to get ad accounts");
  }

  const data = await response.json() as { data?: { id: string; name: string; account_id: string; currency: string; account_status: number; amount_spent: string }[] };
  return data.data || [];
}

/**
 * Get user's Facebook pages (needed for ad creative)
 */
export async function getPages(
  accessToken: string
): Promise<{ id: string; name: string; access_token: string }[]> {
  const response = await fetch(
    `https://graph.facebook.com/v18.0/me/accounts?fields=id,name,access_token&access_token=${accessToken}`
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to get pages");
  }

  const data = await response.json() as { data?: { id: string; name: string; access_token: string }[] };
  return data.data || [];
}

/**
 * Get campaigns from an ad account
 */
export async function getCampaigns(
  adAccountId: string,
  accessToken: string
): Promise<{ id: string; name: string; status: string; objective: string }[]> {
  const response = await fetch(
    `https://graph.facebook.com/v18.0/${adAccountId}/campaigns?fields=id,name,status,objective&access_token=${accessToken}`
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to get campaigns");
  }

  const data = await response.json() as { data?: { id: string; name: string; status: string; objective: string }[] };
  return data.data || [];
}

/**
 * Create a Campaign
 */
export async function createCampaign(
  adAccountId: string,
  accessToken: string,
  campaign: MetaCampaign
): Promise<string> {
  const response = await fetch(
    `https://graph.facebook.com/v18.0/${adAccountId}/campaigns`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...campaign,
        access_token: accessToken,
      }),
    }
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to create campaign");
  }

  const data = await response.json() as { id: string };
  return data.id;
}

/**
 * Create an Ad Set
 */
export async function createAdSet(
  adAccountId: string,
  accessToken: string,
  adSet: MetaAdSet
): Promise<string> {
  const response = await fetch(
    `https://graph.facebook.com/v18.0/${adAccountId}/adsets`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...adSet,
        access_token: accessToken,
      }),
    }
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to create ad set");
  }

  const data = await response.json() as { id: string };
  return data.id;
}

/**
 * Upload image and get image hash
 */
export async function uploadAdImage(
  adAccountId: string,
  accessToken: string,
  imageUrl: string
): Promise<string> {
  // First, fetch the image
  const imageResponse = await fetch(imageUrl);
  const imageBuffer = await imageResponse.arrayBuffer();
  const base64Image = Buffer.from(imageBuffer).toString("base64");

  const formData = new FormData();
  formData.append("access_token", accessToken);
  formData.append("bytes", base64Image);

  const response = await fetch(
    `https://graph.facebook.com/v18.0/${adAccountId}/adimages`,
    {
      method: "POST",
      body: formData,
    }
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to upload image");
  }

  const data = await response.json() as { images: Record<string, { hash: string }> };
  const images = data.images;
  const hash = Object.values(images)[0] as { hash: string };
  return hash.hash;
}

/**
 * Create Ad Creative
 */
export async function createAdCreative(
  adAccountId: string,
  accessToken: string,
  creative: MetaAdCreative
): Promise<string> {
  const response = await fetch(
    `https://graph.facebook.com/v18.0/${adAccountId}/adcreatives`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...creative,
        access_token: accessToken,
      }),
    }
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to create ad creative");
  }

  const data = await response.json() as { id: string };
  return data.id;
}

/**
 * Create an Ad
 */
export async function createAd(
  adAccountId: string,
  accessToken: string,
  adSetId: string,
  creativeId: string,
  name: string,
  status: "ACTIVE" | "PAUSED" = "PAUSED"
): Promise<string> {
  const response = await fetch(
    `https://graph.facebook.com/v18.0/${adAccountId}/ads`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        adset_id: adSetId,
        creative: { creative_id: creativeId },
        status,
        access_token: accessToken,
      }),
    }
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to create ad");
  }

  const data = await response.json() as { id: string };
  return data.id;
}

// Type for Meta insights data
interface MetaInsightData {
  impressions?: string;
  clicks?: string;
  spend?: string;
  ctr?: string;
  cpc?: string;
  actions?: Array<{ action_type: string; value: string }>;
  action_values?: Array<{ action_type: string; value: string }>;
  purchase_roas?: Array<{ value: string }>;
}

/**
 * Get Ad Insights (Performance Data)
 */
export async function getAdInsights(
  adId: string,
  accessToken: string,
  datePreset: "today" | "yesterday" | "this_week" | "last_7d" | "last_30d" = "last_7d"
): Promise<{
  impressions: number;
  clicks: number;
  spend: number;
  ctr: number;
  cpc: number;
  conversions: number;
  roas: number;
}> {
  const fields = [
    "impressions",
    "clicks",
    "spend",
    "ctr",
    "cpc",
    "actions",
    "action_values",
    "purchase_roas",
  ].join(",");

  const response = await fetch(
    `https://graph.facebook.com/v18.0/${adId}/insights?fields=${fields}&date_preset=${datePreset}&access_token=${accessToken}`
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to get ad insights");
  }

  const data = await response.json() as { data?: MetaInsightData[] };
  const insight: MetaInsightData = data.data?.[0] || {};

  // Extract purchase conversions and ROAS
  const purchases = insight.actions?.find((a) => a.action_type === "purchase")?.value || "0";
  const purchaseValue = insight.action_values?.find((a) => a.action_type === "purchase")?.value || "0";
  const spendValue = parseFloat(insight.spend || "0");
  const purchaseValueNum = parseFloat(purchaseValue);
  const roas = insight.purchase_roas?.[0]?.value || (spendValue > 0 ? String(purchaseValueNum / spendValue) : "0");

  return {
    impressions: parseInt(insight.impressions || "0"),
    clicks: parseInt(insight.clicks || "0"),
    spend: spendValue,
    ctr: parseFloat(insight.ctr || "0"),
    cpc: parseFloat(insight.cpc || "0"),
    conversions: parseInt(purchases),
    roas: parseFloat(roas),
  };
}

/**
 * Helper: Build a complete ad from JAIM generated content
 */
export function buildMetaAdFromJAIM(params: {
  productTitle: string;
  productUrl: string;
  productImageUrl?: string;
  primaryText: string;
  headline: string;
  description?: string;
  cta: CallToActionType;
  pageId: string;
  imageHash?: string;
}): MetaAdCreative {
  return {
    name: `JAIM - ${params.productTitle}`,
    object_story_spec: {
      page_id: params.pageId,
      link_data: {
        link: params.productUrl,
        message: params.primaryText,
        name: params.headline,
        description: params.description,
        call_to_action: {
          type: params.cta,
          value: { link: params.productUrl },
        },
        image_hash: params.imageHash,
      },
    },
  };
}

/**
 * Helper: Create a default targeting for e-commerce
 */
export function getDefaultEcommerceTargeting(options?: {
  countries?: string[];
  ageMin?: number;
  ageMax?: number;
  interests?: { id: string; name: string }[];
}): MetaTargeting {
  return {
    geo_locations: {
      countries: options?.countries || ["US"],
    },
    age_min: options?.ageMin || 18,
    age_max: options?.ageMax || 65,
    interests: options?.interests || [],
    publisher_platforms: ["facebook", "instagram"],
    facebook_positions: ["feed", "reels", "story"],
    instagram_positions: ["stream", "reels", "story", "explore"],
  };
}
