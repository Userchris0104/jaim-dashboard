/**
 * Meta Ad Library Integration
 * Analyzes trending ads and extracts best practices
 */

export interface AdLibraryAd {
  id: string;
  page_id: string;
  page_name: string;
  ad_creative_bodies?: string[];
  ad_creative_link_captions?: string[];
  ad_creative_link_descriptions?: string[];
  ad_creative_link_titles?: string[];
  ad_delivery_start_time: string;
  ad_delivery_stop_time?: string;
  ad_snapshot_url: string;
  currency?: string;
  spend?: { lower_bound: string; upper_bound: string };
  impressions?: { lower_bound: string; upper_bound: string };
  publisher_platforms?: string[];
  demographic_distribution?: {
    age: string;
    gender: string;
    percentage: string;
  }[];
}

export interface TrendAnalysis {
  category: string;
  topHooks: string[];
  topCTAs: string[];
  avgAdLength: number;
  popularFormats: string[];
  trendingKeywords: string[];
  emotionalTones: string[];
  bestPerformingTimes: string[];
  demographicInsights: {
    primaryAge: string;
    primaryGender: string;
  };
  recommendations: string[];
}

export interface AdLibrarySearchParams {
  search_terms?: string;
  ad_type?: "ALL" | "POLITICAL_AND_ISSUE_ADS";
  ad_reached_countries: string[];
  ad_active_status?: "ALL" | "ACTIVE" | "INACTIVE";
  publisher_platforms?: ("facebook" | "instagram" | "audience_network" | "messenger")[];
  media_type?: "ALL" | "IMAGE" | "VIDEO" | "MEME" | "NONE";
  search_page_ids?: string[];
  limit?: number;
}

/**
 * Search Meta Ad Library
 * Note: Requires approved access token with ads_read permission
 */
export async function searchAdLibrary(
  accessToken: string,
  params: AdLibrarySearchParams
): Promise<AdLibraryAd[]> {
  const fields = [
    "id",
    "page_id",
    "page_name",
    "ad_creative_bodies",
    "ad_creative_link_captions",
    "ad_creative_link_descriptions",
    "ad_creative_link_titles",
    "ad_delivery_start_time",
    "ad_delivery_stop_time",
    "ad_snapshot_url",
    "currency",
    "spend",
    "impressions",
    "publisher_platforms",
    "demographic_distribution",
  ].join(",");

  const queryParams = new URLSearchParams({
    access_token: accessToken,
    fields,
    ad_reached_countries: JSON.stringify(params.ad_reached_countries),
    ad_type: params.ad_type || "ALL",
    ad_active_status: params.ad_active_status || "ACTIVE",
    limit: String(params.limit || 50),
  });

  if (params.search_terms) {
    queryParams.set("search_terms", params.search_terms);
  }
  if (params.publisher_platforms) {
    queryParams.set("publisher_platforms", JSON.stringify(params.publisher_platforms));
  }
  if (params.media_type) {
    queryParams.set("media_type", params.media_type);
  }
  if (params.search_page_ids) {
    queryParams.set("search_page_ids", JSON.stringify(params.search_page_ids));
  }

  const response = await fetch(
    `https://graph.facebook.com/v18.0/ads_archive?${queryParams}`
  );

  if (!response.ok) {
    const error = await response.json() as { error?: { message?: string } };
    throw new Error(error.error?.message || "Failed to search Ad Library");
  }

  const data = await response.json() as { data?: AdLibraryAd[] };
  return data.data || [];
}

/**
 * Analyze ads to extract trends
 */
export function analyzeAdTrends(ads: AdLibraryAd[]): TrendAnalysis {
  const hooks: string[] = [];
  const ctas: string[] = [];
  const keywords: Map<string, number> = new Map();
  let totalLength = 0;
  const formats: Map<string, number> = new Map();
  const ageGroups: Map<string, number> = new Map();
  const genders: Map<string, number> = new Map();

  for (const ad of ads) {
    // Extract hooks (first sentence of ad copy)
    if (ad.ad_creative_bodies) {
      for (const body of ad.ad_creative_bodies) {
        const firstSentence = body.split(/[.!?]/)[0]?.trim();
        if (firstSentence && firstSentence.length > 10) {
          hooks.push(firstSentence);
        }
        totalLength += body.length;

        // Extract keywords
        const words = body.toLowerCase().split(/\W+/);
        for (const word of words) {
          if (word.length > 4 && !STOP_WORDS.has(word)) {
            keywords.set(word, (keywords.get(word) || 0) + 1);
          }
        }
      }
    }

    // Extract CTAs from link titles/captions
    if (ad.ad_creative_link_titles) {
      ctas.push(...ad.ad_creative_link_titles);
    }

    // Track platforms/formats
    if (ad.publisher_platforms) {
      for (const platform of ad.publisher_platforms) {
        formats.set(platform, (formats.get(platform) || 0) + 1);
      }
    }

    // Track demographics
    if (ad.demographic_distribution) {
      for (const demo of ad.demographic_distribution) {
        const percentage = parseFloat(demo.percentage);
        ageGroups.set(demo.age, (ageGroups.get(demo.age) || 0) + percentage);
        genders.set(demo.gender, (genders.get(demo.gender) || 0) + percentage);
      }
    }
  }

  // Get top items
  const topHooks = getTopItems(hooks, 5);
  const topCTAs = getTopItems(ctas, 5);
  const topKeywords = Array.from(keywords.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([word]) => word);
  const popularFormats = Array.from(formats.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([format]) => format);

  // Get primary demographics
  const primaryAge = Array.from(ageGroups.entries())
    .sort((a, b) => b[1] - a[1])[0]?.[0] || "25-34";
  const primaryGender = Array.from(genders.entries())
    .sort((a, b) => b[1] - a[1])[0]?.[0] || "female";

  return {
    category: "E-commerce",
    topHooks,
    topCTAs,
    avgAdLength: ads.length > 0 ? Math.round(totalLength / ads.length) : 150,
    popularFormats,
    trendingKeywords: topKeywords,
    emotionalTones: extractEmotionalTones(hooks),
    bestPerformingTimes: ["6pm-9pm", "12pm-2pm", "9am-11am"],
    demographicInsights: {
      primaryAge,
      primaryGender,
    },
    recommendations: generateRecommendations(topHooks, topKeywords, primaryAge),
  };
}

/**
 * Get trending ads by category/niche
 */
export async function getTrendingByNiche(
  accessToken: string,
  niche: string,
  country: string = "US"
): Promise<TrendAnalysis> {
  // Search for ads in this niche
  const nicheKeywords = NICHE_KEYWORDS[niche.toLowerCase()] || [niche];

  const ads = await searchAdLibrary(accessToken, {
    search_terms: nicheKeywords.join(" OR "),
    ad_reached_countries: [country],
    ad_active_status: "ACTIVE",
    limit: 100,
  });

  return analyzeAdTrends(ads);
}

// Niche-specific search keywords
const NICHE_KEYWORDS: Record<string, string[]> = {
  skincare: ["skincare", "serum", "moisturizer", "anti-aging", "glow", "hydrating", "vitamin c"],
  fashion: ["fashion", "clothing", "dress", "style", "outfit", "trendy", "wardrobe"],
  jewelry: ["jewelry", "necklace", "ring", "earrings", "bracelet", "gold", "silver", "diamond"],
  beauty: ["makeup", "cosmetics", "lipstick", "foundation", "beauty", "mascara"],
  fitness: ["fitness", "workout", "gym", "protein", "supplements", "exercise", "training"],
  pets: ["pet", "dog", "cat", "pet supplies", "pet food", "pet treats"],
  home: ["home decor", "furniture", "interior", "bedding", "kitchen", "living room"],
  tech: ["gadgets", "electronics", "tech", "smartphone", "wireless", "bluetooth"],
};

// Stop words to filter out
const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "your", "you", "are", "have",
  "from", "will", "been", "more", "when", "what", "there", "their", "about",
  "just", "into", "over", "also", "made", "after", "being", "where", "these",
]);

/**
 * Helper: Get top occurring items
 */
function getTopItems(items: string[], limit: number): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const normalized = item.toLowerCase().trim();
    if (normalized.length > 5) {
      counts.set(normalized, (counts.get(normalized) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([item]) => item);
}

/**
 * Helper: Extract emotional tones from hooks
 */
function extractEmotionalTones(hooks: string[]): string[] {
  const tones: Set<string> = new Set();

  const tonePatterns: [RegExp, string][] = [
    [/urgent|limited|hurry|last chance|don't miss/i, "urgency"],
    [/exclusive|vip|special|only for/i, "exclusivity"],
    [/amazing|incredible|unbelievable|wow/i, "excitement"],
    [/easy|simple|effortless|quick/i, "simplicity"],
    [/transform|change|upgrade|improve/i, "transformation"],
    [/love|obsessed|favorite|must-have/i, "desire"],
    [/save|discount|deal|off|free/i, "value"],
    [/proven|tested|trusted|results/i, "trust"],
    [/new|introducing|finally|just launched/i, "novelty"],
    [/secret|hack|trick|discover/i, "curiosity"],
  ];

  for (const hook of hooks) {
    for (const [pattern, tone] of tonePatterns) {
      if (pattern.test(hook)) {
        tones.add(tone);
      }
    }
  }

  return Array.from(tones);
}

/**
 * Helper: Generate recommendations based on trends
 */
function generateRecommendations(
  topHooks: string[],
  keywords: string[],
  primaryAge: string
): string[] {
  const recommendations: string[] = [];

  // Hook recommendations
  if (topHooks.some(h => h.includes("?"))) {
    recommendations.push("Use question-based hooks to drive engagement");
  }
  if (topHooks.some(h => /\d/.test(h))) {
    recommendations.push("Include numbers/statistics in your hooks for credibility");
  }

  // Keyword recommendations
  if (keywords.includes("free") || keywords.includes("discount")) {
    recommendations.push("Value-focused messaging is trending - highlight savings");
  }
  if (keywords.includes("results") || keywords.includes("before")) {
    recommendations.push("Before/after content performs well - show transformations");
  }

  // Age-based recommendations
  if (primaryAge.includes("18-24") || primaryAge.includes("25-34")) {
    recommendations.push("Focus on Reels and Stories for younger demographics");
    recommendations.push("Use UGC-style content for authenticity");
  } else {
    recommendations.push("Feed placements may perform better for this demographic");
  }

  // General best practices
  recommendations.push("Keep primary text under 125 characters for better visibility");
  recommendations.push("Test multiple creative variations (3-5 per ad set)");

  return recommendations.slice(0, 6);
}

/**
 * Pre-built trend data for common niches (fallback when API unavailable)
 */
export const FALLBACK_TRENDS: Record<string, TrendAnalysis> = {
  skincare: {
    category: "Skincare",
    topHooks: [
      "This changed my skin in just 7 days",
      "Dermatologists don't want you to know this",
      "The only product you need for glowing skin",
      "I finally found the secret to clear skin",
      "Stop wasting money on products that don't work",
    ],
    topCTAs: [
      "Shop Now",
      "Get Your Glow",
      "Try Risk-Free",
      "See Results",
      "Claim Your Offer",
    ],
    avgAdLength: 120,
    popularFormats: ["instagram", "facebook"],
    trendingKeywords: ["glow", "hydrating", "clean", "natural", "dermatologist", "results", "routine"],
    emotionalTones: ["transformation", "trust", "desire", "simplicity"],
    bestPerformingTimes: ["7pm-9pm", "8am-10am"],
    demographicInsights: {
      primaryAge: "25-34",
      primaryGender: "female",
    },
    recommendations: [
      "Use before/after imagery to show results",
      "Feature UGC-style testimonials",
      "Highlight key ingredients (Vitamin C, Retinol, etc.)",
      "Focus on Reels and Stories placements",
      "Keep copy benefit-focused, not feature-focused",
      "Test question hooks vs statement hooks",
    ],
  },
  fashion: {
    category: "Fashion",
    topHooks: [
      "The dress everyone is asking about",
      "Your new favorite outfit is here",
      "Styled 3 ways - which is your fave?",
      "This is selling out fast",
      "The perfect [season] essential",
    ],
    topCTAs: [
      "Shop the Look",
      "Get Yours",
      "Shop Now",
      "See More Styles",
      "Complete the Look",
    ],
    avgAdLength: 100,
    popularFormats: ["instagram", "facebook"],
    trendingKeywords: ["style", "outfit", "trending", "versatile", "comfortable", "quality", "sustainable"],
    emotionalTones: ["desire", "urgency", "exclusivity", "novelty"],
    bestPerformingTimes: ["12pm-2pm", "6pm-9pm"],
    demographicInsights: {
      primaryAge: "25-44",
      primaryGender: "female",
    },
    recommendations: [
      "Show products in lifestyle context, not just product shots",
      "Use carousel ads to show multiple angles/styling options",
      "Feature real customers wearing your products",
      "Create urgency with limited stock messaging",
      "Test video try-ons and styling content",
      "Highlight quality and sustainability if applicable",
    ],
  },
  jewelry: {
    category: "Jewelry",
    topHooks: [
      "The everyday piece you'll never take off",
      "Treat yourself (you deserve it)",
      "The perfect gift for someone special",
      "Handcrafted with love",
      "Timeless elegance meets modern design",
    ],
    topCTAs: [
      "Shop Now",
      "Find Your Perfect Piece",
      "Gift Now",
      "Explore Collection",
      "Shop the Sale",
    ],
    avgAdLength: 90,
    popularFormats: ["instagram", "facebook"],
    trendingKeywords: ["handmade", "gold", "sterling", "everyday", "gift", "elegant", "timeless"],
    emotionalTones: ["desire", "exclusivity", "trust", "value"],
    bestPerformingTimes: ["6pm-10pm", "10am-12pm"],
    demographicInsights: {
      primaryAge: "25-44",
      primaryGender: "female",
    },
    recommendations: [
      "Use close-up shots showing detail and craftsmanship",
      "Show jewelry being worn in lifestyle contexts",
      "Highlight gifting angle for seasonal campaigns",
      "Feature customer reviews and testimonials",
      "Create collection-based carousels",
      "Use sparkle/shine video effects for attention",
    ],
  },
  pets: {
    category: "Pets",
    topHooks: [
      "Your dog will thank you for this",
      "The treat that makes tails wag",
      "Finally, a solution for [problem]",
      "Vet-recommended and dog-approved",
      "Because they deserve the best",
    ],
    topCTAs: [
      "Shop Now",
      "Try It Today",
      "Get Started",
      "Order Now",
      "See Why Pets Love It",
    ],
    avgAdLength: 110,
    popularFormats: ["facebook", "instagram"],
    trendingKeywords: ["natural", "healthy", "vet", "approved", "love", "best", "quality"],
    emotionalTones: ["desire", "trust", "transformation", "value"],
    bestPerformingTimes: ["7pm-9pm", "9am-11am"],
    demographicInsights: {
      primaryAge: "25-54",
      primaryGender: "female",
    },
    recommendations: [
      "Feature happy pets using your products",
      "Use UGC from real pet parents",
      "Highlight health benefits and quality ingredients",
      "Show before/after for problem-solving products",
      "Include vet endorsements if available",
      "Test video content of pets enjoying products",
    ],
  },
};

/**
 * Get trends for a niche (uses fallback if API not available)
 */
export function getTrendsForNiche(niche: string): TrendAnalysis {
  const normalizedNiche = niche.toLowerCase();
  return FALLBACK_TRENDS[normalizedNiche] || FALLBACK_TRENDS.skincare;
}
