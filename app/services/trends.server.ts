/**
 * Trend Intelligence Service
 *
 * Analyzes trending content, hooks, and styles based on:
 * - Product niche/category
 * - Target country/region
 * - Current social media trends
 * - Seasonal factors
 *
 * This feeds into the autonomous ad generation system to create
 * trend-aligned content without merchant involvement.
 */

import OpenAI from "openai";

const USE_MOCK = process.env.NODE_ENV === "development" && process.env.USE_REAL_OPENAI !== "true";

// Lazy initialize OpenAI client to avoid errors when API key is not set
function getOpenAIClient(apiKey?: string): OpenAI | null {
  if (USE_MOCK) return null;
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
}

export interface TrendContext {
  niche: string;
  country: string;
  productCategory?: string;
  priceRange?: "budget" | "mid" | "premium" | "luxury";
  targetDemographic?: string;
}

export interface TrendInsights {
  hooks: string[];
  tones: string[];
  themes: string[];
  hashtags: string[];
  contentStyles: string[];
  avoidTopics: string[];
  seasonalAngle?: string;
  viralFormats: string[];
  recommendedDuration: number;
  confidence: number;
}

export interface AdStrategy {
  primaryHook: string;
  tone: string;
  theme: string;
  contentStyle: string;
  hashtags: string[];
  duration: number;
  scriptGuidelines: string;
}

/**
 * Mock trend data for development
 */
function getMockTrendInsights(context: TrendContext): TrendInsights {
  const nicheData: Record<string, Partial<TrendInsights>> = {
    fashion: {
      hooks: [
        "POV: You finally found THE piece",
        "This is your sign to treat yourself",
        "Wait for it...",
        "Okay but why is no one talking about this",
      ],
      tones: ["aspirational", "relatable", "confident"],
      themes: ["self-expression", "confidence boost", "getting ready"],
      hashtags: ["#OOTD", "#FashionTok", "#StyleInspo", "#GetReadyWithMe"],
      contentStyles: ["try-on haul", "outfit transition", "get ready with me"],
      viralFormats: ["transformation reveal", "day in my life", "unboxing"],
    },
    beauty: {
      hooks: [
        "The viral product everyone's talking about",
        "My honest review after 30 days",
        "Game changer alert",
        "Why didn't I find this sooner",
      ],
      tones: ["honest", "enthusiastic", "educational"],
      themes: ["self-care", "glow up", "routine simplification"],
      hashtags: ["#BeautyTok", "#SkinCare", "#MakeupRoutine", "#GlowUp"],
      contentStyles: ["before/after", "routine", "honest review"],
      viralFormats: ["GRWM", "product demo", "transformation"],
    },
    tech: {
      hooks: [
        "This changed how I work",
        "Tech I can't live without",
        "Stop scrolling if you need this",
        "Best purchase I've made this year",
      ],
      tones: ["informative", "excited", "practical"],
      themes: ["productivity", "problem-solving", "upgrade"],
      hashtags: ["#TechTok", "#Gadgets", "#ProductivityHacks", "#TechReview"],
      contentStyles: ["demo", "comparison", "day in my life"],
      viralFormats: ["unboxing", "setup tour", "speed comparison"],
    },
    home: {
      hooks: [
        "The home upgrade you didn't know you needed",
        "This made my space feel so much better",
        "Small change, big impact",
        "Why is my home finally coming together",
      ],
      tones: ["cozy", "satisfying", "inspiring"],
      themes: ["comfort", "aesthetic upgrade", "organization"],
      hashtags: ["#HomeTok", "#HomeDecor", "#ApartmentTherapy", "#CozyVibes"],
      contentStyles: ["room tour", "before/after", "haul"],
      viralFormats: ["transformation", "organization", "cozy setup"],
    },
    fitness: {
      hooks: [
        "The product that actually worked",
        "Finally seeing results with this",
        "Game changer for my routine",
        "Why I wish I started sooner",
      ],
      tones: ["motivational", "authentic", "energetic"],
      themes: ["progress", "consistency", "wellness"],
      hashtags: ["#FitTok", "#WorkoutRoutine", "#FitnessJourney", "#GymTok"],
      contentStyles: ["workout demo", "progress update", "routine"],
      viralFormats: ["transformation", "day in my life", "what I eat"],
    },
  };

  const defaultData: TrendInsights = {
    hooks: [
      "Okay hear me out",
      "This is the one",
      "Stop scrolling you need to see this",
      "Best decision I've made",
    ],
    tones: ["authentic", "enthusiastic", "relatable"],
    themes: ["discovery", "recommendation", "life upgrade"],
    hashtags: ["#TikTokMadeMeBuyIt", "#MustHave", "#Viral", "#Recommendation"],
    contentStyles: ["testimonial", "unboxing", "demo"],
    avoidTopics: ["controversial topics", "competitor bashing", "false claims"],
    viralFormats: ["honest review", "day in my life", "POV"],
    recommendedDuration: 30,
    confidence: 0.85,
  };

  const nicheKey = context.niche.toLowerCase();
  const nicheInsights = nicheData[nicheKey] || {};

  return {
    ...defaultData,
    ...nicheInsights,
    avoidTopics: defaultData.avoidTopics,
    recommendedDuration: 30,
    confidence: 0.85,
  };
}

/**
 * Analyze trends for a specific niche and region
 */
export async function analyzeTrends(context: TrendContext): Promise<TrendInsights> {
  if (USE_MOCK) {
    console.log("[MOCK] Analyzing trends for:", context.niche, context.country);
    await new Promise((resolve) => setTimeout(resolve, 500));
    return getMockTrendInsights(context);
  }

  const prompt = `You are a social media trend analyst specializing in e-commerce video ads. Analyze current trends for creating viral UGC-style video ads.

Context:
- Niche: ${context.niche}
- Country: ${context.country}
- Product Category: ${context.productCategory || "general"}
- Price Range: ${context.priceRange || "mid"}
- Target Demographic: ${context.targetDemographic || "general consumers"}

Based on current TikTok and Instagram Reels trends, provide insights in JSON format:
{
  "hooks": ["5 trending hook lines that grab attention in first 3 seconds"],
  "tones": ["3 effective tones for this niche"],
  "themes": ["3 themes that resonate with the audience"],
  "hashtags": ["8 relevant trending hashtags"],
  "contentStyles": ["3 content styles performing well"],
  "avoidTopics": ["topics to avoid"],
  "seasonalAngle": "any seasonal or timely angle to leverage",
  "viralFormats": ["3 video formats going viral"],
  "recommendedDuration": 30,
  "confidence": 0.85
}`;

  const response = await openai!.chat.completions.create({
    model: "gpt-4o",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    temperature: 0.7,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("No response from trend analysis");

  return JSON.parse(content) as TrendInsights;
}

/**
 * Generate an ad strategy based on trends and product
 */
export async function generateAdStrategy(
  product: {
    title: string;
    description: string | null;
    price: number;
    currency: string;
    category?: string;
  },
  context: TrendContext
): Promise<AdStrategy> {
  // Get trend insights first
  const trends = await analyzeTrends(context);

  if (USE_MOCK) {
    console.log("[MOCK] Generating ad strategy for:", product.title);
    await new Promise((resolve) => setTimeout(resolve, 300));

    return {
      primaryHook: trends.hooks[Math.floor(Math.random() * trends.hooks.length)],
      tone: trends.tones[Math.floor(Math.random() * trends.tones.length)],
      theme: trends.themes[Math.floor(Math.random() * trends.themes.length)],
      contentStyle: trends.contentStyles[Math.floor(Math.random() * trends.contentStyles.length)],
      hashtags: trends.hashtags.slice(0, 5),
      duration: trends.recommendedDuration,
      scriptGuidelines: `Create a ${trends.tones[0]} testimonial-style ad that opens with a strong hook, demonstrates the product benefit, and ends with urgency.`,
    };
  }

  const prompt = `You are a UGC ad strategist. Create a specific ad strategy for this product based on current trends.

Product: ${product.title}
Description: ${product.description || "N/A"}
Price: ${product.currency}${product.price}

Trend Insights:
- Popular hooks: ${trends.hooks.join(", ")}
- Effective tones: ${trends.tones.join(", ")}
- Trending themes: ${trends.themes.join(", ")}
- Content styles: ${trends.contentStyles.join(", ")}

Create a strategy in JSON format:
{
  "primaryHook": "the specific hook to use (personalized for this product)",
  "tone": "the tone to use",
  "theme": "the theme to follow",
  "contentStyle": "the content style",
  "hashtags": ["5 specific hashtags"],
  "duration": 30,
  "scriptGuidelines": "specific guidelines for the script writer"
}`;

  const response = await openai!.chat.completions.create({
    model: "gpt-4o",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    temperature: 0.8,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("No response from strategy generation");

  return JSON.parse(content) as AdStrategy;
}

/**
 * Detect niche from product data
 */
export function detectNiche(
  products: Array<{ title: string; description: string | null }>
): string {
  const keywords: Record<string, string[]> = {
    fashion: ["dress", "shirt", "pants", "shoes", "jewelry", "clothing", "wear", "style", "outfit"],
    beauty: ["skincare", "makeup", "serum", "cream", "lipstick", "mascara", "beauty", "skin", "face"],
    tech: ["phone", "laptop", "gadget", "electronic", "smart", "device", "wireless", "charger"],
    home: ["decor", "furniture", "kitchen", "bedroom", "living", "home", "house", "organize"],
    fitness: ["workout", "gym", "fitness", "exercise", "yoga", "sport", "athletic", "training"],
    food: ["food", "snack", "drink", "organic", "healthy", "gourmet", "kitchen", "cook"],
    pet: ["dog", "cat", "pet", "animal", "puppy", "kitten", "collar", "leash"],
    baby: ["baby", "infant", "toddler", "child", "kids", "nursery", "stroller"],
  };

  const scores: Record<string, number> = {};

  for (const product of products) {
    const text = `${product.title} ${product.description || ""}`.toLowerCase();

    for (const [niche, words] of Object.entries(keywords)) {
      if (!scores[niche]) scores[niche] = 0;
      for (const word of words) {
        if (text.includes(word)) {
          scores[niche]++;
        }
      }
    }
  }

  const topNiche = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return topNiche && topNiche[1] > 0 ? topNiche[0] : "general";
}

/**
 * Get country from store data or default
 */
export function detectCountry(storeDomain: string): string {
  // Could be enhanced with actual geolocation or store settings
  const tldMap: Record<string, string> = {
    ".co.uk": "UK",
    ".ca": "Canada",
    ".au": "Australia",
    ".de": "Germany",
    ".fr": "France",
    ".es": "Spain",
    ".it": "Italy",
    ".nl": "Netherlands",
    ".se": "Sweden",
    ".no": "Norway",
    ".dk": "Denmark",
    ".jp": "Japan",
    ".kr": "Korea",
  };

  for (const [tld, country] of Object.entries(tldMap)) {
    if (storeDomain.includes(tld)) {
      return country;
    }
  }

  return "US"; // Default
}
