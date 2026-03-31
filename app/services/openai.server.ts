/**
 * OpenAI Service
 *
 * Handles AI-powered script generation for video ads.
 * Uses trend data from Ad Library for better performance.
 * Works with Cloudflare Workers environment.
 */

import OpenAI from "openai";
import { getTrendsForNiche, type TrendAnalysis } from "./adlibrary.server";
import { getSeasonalContext, buildSeasonalPromptSection, getSeasonalUrgency, type SeasonalContext } from "./seasonal.server";

// Platform-specific character limits for ad copy
const PLATFORM_SPECS = {
  meta: { primaryText: 125, headline: 40, description: 30 },
  tiktok: { primaryText: 72, headline: 40, description: 20 },
  instagram: { primaryText: 100, headline: 40, description: 30 }
};

// Psychological triggers for high-converting ad copy
const PSYCHOLOGICAL_TRIGGERS = {
  urgency: ["Only 24 hours left", "Limited time offer", "Sale ends tonight"],
  scarcity: ["Only {quantity} left", "Limited edition", "Selling out fast"],
  socialProof: ["{number}+ customers", "Trusted by thousands", "Customer favorite"],
  lossAversion: ["Don't miss out", "Before it's gone", "Final chance"]
};

// Enhanced hooks categorized by type for maximum engagement
const ENHANCED_HOOKS = {
  curiosityGaps: [
    "Wait until you see...",
    "The one thing you didn't know about...",
    "Here's what nobody tells you about...",
    "You won't believe what happened when I...",
    "The secret to...",
    "What if I told you..."
  ],
  painPoints: [
    "Tired of [problem]?",
    "Stop dealing with...",
    "Struggling with [issue]?",
    "If you're frustrated by...",
    "Still wasting time on...?",
    "Done with [common problem]?"
  ],
  povRelatable: [
    "POV: You just discovered...",
    "If you've ever...",
    "POV: You finally found...",
    "When you realize...",
    "That moment when...",
    "POV: Your [item] arrives and..."
  ],
  scrollStoppers: [
    "Stop scrolling.",
    "You need to see this.",
    "Wait. Look at this.",
    "Hold up—",
    "Okay but hear me out.",
    "I need to show you something."
  ],
  socialValidation: [
    "Everyone's been asking about...",
    "This is why it went viral.",
    "The reason everyone's talking about...",
    "You've seen it everywhere and here's why."
  ],
  transformation: [
    "How I went from [A] to [B]...",
    "Before and after using...",
    "What [time] of using this did to my..."
  ]
};

// Strategic emoji placement for ad copy
const EMOJI_STRATEGY = {
  categories: {
    benefit: ["✅", "🎯", "💯", "⭐"],
    feeling: ["😍", "✨", "🔥", "🙌"],  // Removed 💕 (too romantic)
    urgency: ["⏰", "🚀", "⚡", "‼️"],   // Replaced 🔴 with ‼️
    action: ["👇", "🛒", "📦", "🛍️"],   // Changed 👆 to 👇, 💳 to 🛍️
    quality: ["💎", "👑", "🏆", "🌟"]
  },
  rules: {
    maxPerCopy: 3,
    placement: ["start", "middle", "end"],
    avoidDoubling: true
  }
};

// Helper function to get random items from an array
function getRandomItems<T>(arr: T[], count: number): T[] {
  const shuffled = [...arr].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, count);
}

// Helper to get random psychological triggers
function getRandomTriggers(count: number = 2): string[] {
  const allTriggers = Object.values(PSYCHOLOGICAL_TRIGGERS).flat();
  return getRandomItems(allTriggers, count);
}

// Helper to get random hooks by category
function getRandomHooksByCategory(categories: (keyof typeof ENHANCED_HOOKS)[], count: number = 3): string[] {
  const selectedHooks: string[] = [];
  for (const category of categories) {
    selectedHooks.push(...ENHANCED_HOOKS[category]);
  }
  return getRandomItems(selectedHooks, count);
}

// Helper to get strategic emojis
function getStrategicEmojis(categories: (keyof typeof EMOJI_STRATEGY.categories)[], count: number = 3): string[] {
  const selectedEmojis: string[] = [];
  for (const category of categories) {
    selectedEmojis.push(...EMOJI_STRATEGY.categories[category]);
  }
  return getRandomItems(selectedEmojis, Math.min(count, EMOJI_STRATEGY.rules.maxPerCopy));
}

export interface ProductInput {
  title: string;
  description?: string | null;
  price?: number | null;
  currency?: string;
  imageUrls?: string[];
  niche?: string; // e.g., "skincare", "fashion", "jewelry", "pets"
}

/**
 * Trend context from Ad Library analysis
 * Used to inject competitor insights and winning patterns into ad generation
 */
export interface TrendContextInput {
  // Top performing hooks from competitor analysis
  competitorHooks?: string[];
  // Winning CTAs from trend analysis
  winningCTAs?: string[];
  // Trending keywords in the niche
  trendingKeywords?: string[];
  // Emotional tones that perform well
  effectiveTones?: string[];
  // Target demographic insights
  demographicInsights?: {
    primaryAge?: string;
    primaryGender?: string;
  };
  // Category-specific recommendations
  recommendations?: string[];
  // Full trend analysis (from adlibrary.server)
  fullTrendAnalysis?: TrendAnalysis;
  // Seasonal context (from seasonal.server)
  seasonalContext?: SeasonalContext;
  // Include seasonal modifiers
  includeSeasonal?: boolean;
  // Seasonal Days: Event-specific prompt injection (Valentine's, Mother's Day, etc.)
  // Injected when merchant has "Seasonal Days" feature enabled and event is within 45 days
  seasonalEventPrompt?: string;
}

export interface GeneratedScript {
  script: string;
  concept: string;
  tone: string;
  targetAudience: string;
  hookLine: string;
  callToAction: string;
  estimatedDuration: number; // seconds
  // Ad platform copy (Meta/TikTok)
  adCopy: {
    primaryText: string;      // Main ad copy (above creative)
    headline: string;         // Bold headline (below creative)
    description: string;      // Supporting description
    ctaButton: string;        // CTA button text (Shop Now, Learn More, etc.)
  };
  // Trend-based insights
  trendInsights?: {
    usedHookStyle: string;
    usedPsychTrigger?: string;
    targetDemographic: string;
    recommendedPlacements: string[];
  };
}

/**
 * Generate a mock script for development (no API cost)
 * Uses trend data when available for more realistic mocks
 * Incorporates product description for relevant ad copy
 */
function generateMockScript(product: ProductInput, trends?: TrendAnalysis | null): GeneratedScript {
  const priceDisplay = product.price ? `${product.currency || "USD"} ${product.price}` : "an amazing price";

  // Use trend data to create more relevant mocks
  const cta = trends?.topCTAs[Math.floor(Math.random() * trends.topCTAs.length)] || "Shop Now";
  const tone = trends?.emotionalTones[Math.floor(Math.random() * trends.emotionalTones.length)] || "casual";
  const demographic = trends?.demographicInsights
    ? `${trends.demographicInsights.primaryAge} ${trends.demographicInsights.primaryGender}`
    : "25-34 adults";

  // Extract key benefit/feature from product description
  const description = product.description || "";
  const descWords = description.toLowerCase();

  // Extract specific features/ingredients/materials from description
  const extractedFeatures: string[] = [];

  // Look for common feature patterns
  const featurePatterns = [
    /made with ([^,.]+)/gi,
    /contains ([^,.]+)/gi,
    /features ([^,.]+)/gi,
    /includes ([^,.]+)/gi,
    /(\d+)% ([a-z]+)/gi,
    /([a-z]+ leather)/gi,
    /([a-z]+ cotton)/gi,
    /([a-z]+ silk)/gi,
    /(vitamin [a-z0-9]+)/gi,
    /(hyaluronic acid)/gi,
    /(retinol)/gi,
    /(niacinamide)/gi,
  ];

  for (const pattern of featurePatterns) {
    const matches = description.match(pattern);
    if (matches) {
      extractedFeatures.push(...matches.slice(0, 2));
    }
  }

  // Detect product type and key benefits from description
  let productBenefit = "";
  let shortBenefit = "";
  let detailedBenefit = "";

  if (descWords.includes("comfort") || descWords.includes("soft") || descWords.includes("cozy")) {
    productBenefit = "incredibly comfortable";
    shortBenefit = "Comfort meets style";
    detailedBenefit = extractedFeatures.length > 0 ? `Made with ${extractedFeatures[0]} for ultimate comfort` : "Designed for all-day comfort";
  } else if (descWords.includes("premium") || descWords.includes("quality") || descWords.includes("luxury")) {
    productBenefit = "premium quality";
    shortBenefit = "Premium quality";
    detailedBenefit = extractedFeatures.length > 0 ? `Crafted with ${extractedFeatures[0]}` : "Luxury you can feel";
  } else if (descWords.includes("style") || descWords.includes("fashion") || descWords.includes("trendy")) {
    productBenefit = "stylish and on-trend";
    shortBenefit = "Effortlessly stylish";
    detailedBenefit = "The style everyone's talking about";
  } else if (descWords.includes("organic") || descWords.includes("natural") || descWords.includes("eco")) {
    productBenefit = "naturally made";
    shortBenefit = "Naturally crafted";
    detailedBenefit = extractedFeatures.length > 0 ? `${extractedFeatures[0]} - naturally sourced` : "100% natural ingredients";
  } else if (descWords.includes("hydrat") || descWords.includes("moistur") || descWords.includes("skin")) {
    productBenefit = "amazing for your skin";
    shortBenefit = "Skin-loving formula";
    detailedBenefit = extractedFeatures.length > 0 ? `Powered by ${extractedFeatures[0]}` : "Deep hydration that lasts";
  } else if (descWords.includes("fit") || descWords.includes("perfect fit") || descWords.includes("tailored")) {
    productBenefit = "fits perfectly";
    shortBenefit = "Perfect fit";
    detailedBenefit = "Designed to fit you perfectly";
  } else if (description) {
    // Use first meaningful phrase from description
    const firstSentence = description.split(/[.!?]/)[0].trim();
    productBenefit = firstSentence.length > 50 ? firstSentence.substring(0, 50) + "..." : firstSentence;
    shortBenefit = product.title.split(" ").slice(0, 3).join(" ");
    detailedBenefit = firstSentence.length > 80 ? firstSentence.substring(0, 80) : firstSentence;
  } else {
    productBenefit = "exactly what you need";
    shortBenefit = "Must-have";
    detailedBenefit = "Your new favorite find";
  }

  // Generate hook based on product - use description insights
  const hookOptions = [
    `Okay so I have to tell you about this ${product.title}`,
    `This ${product.title} is going viral and I get why`,
    `If you need a new ${product.title.split(" ").slice(-2).join(" ")}, this is the one`,
    `POV: You just found your new favorite ${product.title.split(" ").slice(-1)[0]}`,
    description ? `${shortBenefit}? Let me show you this ${product.title}` : `This ${product.title} changed everything`,
  ];
  const hook = hookOptions[Math.floor(Math.random() * hookOptions.length)];

  // Create description-aware ad copy - prioritize actual description content
  const descSnippet = description
    ? (detailedBenefit || description.substring(0, 80).trim() + (description.length > 80 ? "..." : ""))
    : `Premium ${product.title.toLowerCase()}`;

  const mockScripts = [
    {
      script: `${hook}. I was skeptical at first, but honestly? It's ${productBenefit} and the quality is insane for ${priceDisplay}. If you've been on the fence, just do it. Link in bio!`,
      concept: "Authentic testimonial style review",
      tone: tone,
      targetAudience: demographic,
      hookLine: hook,
      callToAction: "Link in bio!",
      estimatedDuration: 30,
      adCopy: {
        primaryText: `${descSnippet} - Now available for ${priceDisplay}. See why everyone's talking about it!`,
        headline: shortBenefit,
        description: `${product.title} - ${productBenefit}`,
        ctaButton: cta,
      },
      trendInsights: {
        usedHookStyle: "skeptic-to-believer transformation",
        targetDemographic: demographic,
        recommendedPlacements: ["reels", "stories", "feed"],
      },
    },
    {
      script: `Stop scrolling! You need to see this ${product.title}. It's ${productBenefit} and at ${priceDisplay}, it's honestly a steal. Don't sleep on this one!`,
      concept: "Urgent discovery share",
      tone: "urgency",
      targetAudience: demographic,
      hookLine: "Stop scrolling!",
      callToAction: "Don't sleep on this one!",
      estimatedDuration: 25,
      adCopy: {
        primaryText: `${descSnippet} - Limited stock at ${priceDisplay}!`,
        headline: `${shortBenefit} - Get Yours`,
        description: `${product.title} - Don't miss out`,
        ctaButton: "Get Yours",
      },
      trendInsights: {
        usedHookStyle: "scroll-stopper urgency",
        targetDemographic: demographic,
        recommendedPlacements: ["reels", "stories"],
      },
    },
    {
      script: `I finally found the perfect ${product.title} and I'm obsessed. It's ${productBenefit}. For only ${priceDisplay}? Yes please. You're gonna want one of these, trust me.`,
      concept: "Personal discovery story",
      tone: "desire",
      targetAudience: demographic,
      hookLine: `I finally found the perfect ${product.title}`,
      callToAction: "You're gonna want one of these, trust me.",
      estimatedDuration: 28,
      adCopy: {
        primaryText: `${descSnippet} - Worth every penny at ${priceDisplay}`,
        headline: `${shortBenefit}`,
        description: `Discover the ${product.title.toLowerCase()} everyone loves`,
        ctaButton: "Learn More",
      },
      trendInsights: {
        usedHookStyle: "discovery narrative",
        targetDemographic: demographic,
        recommendedPlacements: ["feed", "reels"],
      },
    },
  ];

  // Return a random mock script
  const randomIndex = Math.floor(Math.random() * mockScripts.length);
  return mockScripts[randomIndex];
}

/**
 * Create OpenAI client with API key from environment
 */
function getOpenAIClient(apiKey: string | undefined): OpenAI | null {
  if (!apiKey) {
    return null;
  }
  return new OpenAI({ apiKey });
}

/**
 * Generate a UGC-style ad script for a product
 * Uses trend data to create more effective ads
 *
 * @param product - Product information
 * @param apiKey - OpenAI API key
 * @param options - Generation options
 * @param trendContext - Optional trend context from Ad Library analysis
 */
export async function generateAdScript(
  product: ProductInput,
  apiKey: string | undefined,
  options?: {
    useTrends?: boolean;
    niche?: string;
  },
  trendContext?: TrendContextInput
): Promise<GeneratedScript> {
  const openai = getOpenAIClient(apiKey);

  // Get trend data for the product's niche
  const niche = options?.niche || product.niche || detectNiche(product.title, product.description);

  // Use provided trend context or fetch from Ad Library
  let trends: TrendAnalysis | null = null;
  if (trendContext?.fullTrendAnalysis) {
    trends = trendContext.fullTrendAnalysis;
  } else if (options?.useTrends !== false) {
    trends = getTrendsForNiche(niche);
  }

  // Get seasonal context if not provided
  const seasonalCtx = trendContext?.seasonalContext ||
    (trendContext?.includeSeasonal !== false ? getSeasonalContext() : null);
  const seasonalUrgency = seasonalCtx ? getSeasonalUrgency() : "low";

  // Use mock if no API key
  if (!openai) {
    console.log("[MOCK] Generating script for:", product.title);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return generateMockScript(product, trends);
  }

  // Build trend context section for prompt
  const competitorHooks = trendContext?.competitorHooks || trends?.topHooks.slice(0, 5) || [];
  const winningCTAs = trendContext?.winningCTAs || trends?.topCTAs.slice(0, 5) || [];
  const trendingKeywords = trendContext?.trendingKeywords || trends?.trendingKeywords || [];
  const effectiveTones = trendContext?.effectiveTones || trends?.emotionalTones || [];
  const demographic = trendContext?.demographicInsights || trends?.demographicInsights || { primaryAge: "25-34", primaryGender: "all" };
  const recommendations = trendContext?.recommendations || trends?.recommendations?.slice(0, 3) || [];

  const trendContextPrompt = `
CURRENT TRENDS IN ${niche.toUpperCase()} ADS (from Ad Library Analysis):
- Top performing competitor hooks: ${competitorHooks.map(h => `"${h}"`).join("; ")}
- Trending keywords: ${trendingKeywords.join(", ")}
- Winning CTAs: ${winningCTAs.join(", ")}
- Emotional tones that work: ${effectiveTones.join(", ")}
- Primary demographic: ${demographic.primaryAge} ${demographic.primaryGender}
- Category recommendations: ${recommendations.join("; ")}
`;

  // Build seasonal context section
  const seasonalPrompt = seasonalCtx ? buildSeasonalPromptSection() : "";
  const seasonalUrgencyNote = seasonalUrgency === "high"
    ? "\nNOTE: This is a peak shopping period - incorporate urgency and seasonal relevance naturally."
    : seasonalUrgency === "medium"
    ? "\nNOTE: Consider incorporating seasonal themes where relevant."
    : "";

  // Seasonal Days: Event-specific prompt (Valentine's Day, Mother's Day, etc.)
  // This is injected when merchant has the feature enabled and an event is within 45 days
  const seasonalEventPrompt = trendContext?.seasonalEventPrompt || "";

  // Select random psychological triggers for this generation
  const selectedTriggers = getRandomTriggers(2);

  // Select enhanced hooks based on niche-appropriate categories
  const hookCategories: (keyof typeof ENHANCED_HOOKS)[] = ['scrollStoppers', 'curiosityGaps', 'povRelatable'];
  const selectedHooks = getRandomHooksByCategory(hookCategories, 4);

  // Select strategic emojis for ad copy
  const emojiCategories: (keyof typeof EMOJI_STRATEGY.categories)[] = ['benefit', 'feeling', 'urgency'];
  const selectedEmojis = getStrategicEmojis(emojiCategories, 3);

  const systemPrompt = `You are an expert UGC (User Generated Content) ad scriptwriter specializing in ${niche} products. You create authentic, conversational scripts that feel like real people sharing their genuine experiences. Your scripts are designed for TikTok and Instagram Reels - short, punchy, and engaging.

IMPORTANT: Today's date is ${new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}.
- All content must feel current and fresh for ${new Date().getFullYear()}
- Do NOT reference past years like 2023, 2024, or 2025
- Avoid dated language, trends, or cultural references from previous years

Key principles:
- Start with a STRONG hook in the first 3 seconds (this is critical!)
- Sound natural, not salesy - like you're telling a friend
- Focus on benefits and transformation, not features
- Use emotional triggers that resonate with the target audience
- Include a clear, compelling call to action
- Keep scripts under 100 words for 30-second videos
- Use current ${new Date().getFullYear()} trending language and formats

AD COPY STRUCTURE (Hook -> Benefit -> Proof -> CTA):
1. HOOK: Grab attention immediately with a scroll-stopping opener
2. BENEFIT: State the key transformation/benefit clearly
3. PROOF: Add social proof or credibility element
4. CTA: End with a compelling call to action

PSYCHOLOGICAL TRIGGERS TO USE (incorporate 1-2 naturally):
${selectedTriggers.map(t => `- "${t}"`).join('\n')}

ENHANCED HOOK TEMPLATES (choose/adapt one):
${selectedHooks.map(h => `- "${h}"`).join('\n')}

EMOJI STRATEGY:
- Use 2-3 of these emojis strategically in ad copy: ${selectedEmojis.join(' ')}
- Place at start, middle, or end of sentences for visual breaks
- Never use more than 3 emojis total per ad copy field
- Match emojis to product type: use ✨🔥🚀 for fashion/lifestyle, avoid romantic emojis (💕❤️) for men's products
- For urgency, prefer ⏰⚡🚀 over abstract symbols

PLATFORM CHARACTER LIMITS (MUST RESPECT):
- Meta: Primary Text ${PLATFORM_SPECS.meta.primaryText} chars, Headline ${PLATFORM_SPECS.meta.headline} chars, Description ${PLATFORM_SPECS.meta.description} chars
- TikTok: Primary Text ${PLATFORM_SPECS.tiktok.primaryText} chars, Headline ${PLATFORM_SPECS.tiktok.headline} chars, Description ${PLATFORM_SPECS.tiktok.description} chars
- Instagram: Primary Text ${PLATFORM_SPECS.instagram.primaryText} chars, Headline ${PLATFORM_SPECS.instagram.headline} chars, Description ${PLATFORM_SPECS.instagram.description} chars

${trendContextPrompt}
${seasonalPrompt}
${seasonalEventPrompt}
${seasonalUrgencyNote}`;

  const priceInfo = product.price
    ? `${product.currency || "USD"} ${product.price}`
    : "Price not specified";

  const userPrompt = `Create a high-converting 30-second UGC-style video ad script AND the ad platform copy for Meta/TikTok for this ${niche} product:

Product: ${product.title}
Price: ${priceInfo}
Category: ${niche}

PRODUCT DESCRIPTION (IMPORTANT - Extract key benefits, features, and unique selling points from this):
${product.description || "No description provided - focus on the product title and category"}

CRITICAL REQUIREMENTS:
1. Use the Hook -> Benefit -> Proof -> CTA structure
2. **EXTRACT AND HIGHLIGHT key benefits mentioned in the product description** - don't ignore it!
3. Incorporate 1-2 psychological triggers naturally
4. Use one of the enhanced hook templates (adapt to product)
5. Include 2-3 emojis in primaryText strategically placed
6. RESPECT character limits: primaryText max ${PLATFORM_SPECS.meta.primaryText} chars, headline max ${PLATFORM_SPECS.meta.headline} chars, description max ${PLATFORM_SPECS.meta.description} chars
7. If the description mentions specific ingredients, materials, or features - INCLUDE them in the ad copy
8. **NEVER write "2024", "2025", or any past year** - current year is ${new Date().getFullYear()}. Do NOT include any year numbers in the ad copy.

Use the current trends data AND the product description to make this ad as effective as possible. The hook is THE MOST IMPORTANT part.

Respond in JSON format:
{
  "script": "The full script the spokesperson will say (natural, conversational)",
  "concept": "Brief 1-sentence description of the ad angle/concept",
  "tone": "The emotional tone (${trends?.emotionalTones.slice(0, 3).join(", ") || "casual, energetic, trustworthy"})",
  "targetAudience": "Specific target audience based on trends",
  "hookLine": "The attention-grabbing first line (CRITICAL - make it scroll-stopping)",
  "callToAction": "The closing call to action",
  "estimatedDuration": 30,
  "adCopy": {
    "primaryText": "Main ad copy with 2-3 emojis, following Hook->Benefit->Proof->CTA structure (max ${PLATFORM_SPECS.meta.primaryText} chars)",
    "headline": "Punchy headline with optional emoji (max ${PLATFORM_SPECS.meta.headline} chars)",
    "description": "Supporting description (max ${PLATFORM_SPECS.meta.description} chars)",
    "ctaButton": "CTA button (${trends?.topCTAs.slice(0, 3).join(" or ") || "Shop Now, Learn More, Get Yours"})"
  },
  "trendInsights": {
    "usedHookStyle": "What hook style/pattern you used from the templates",
    "usedPsychTrigger": "Which psychological trigger(s) you incorporated",
    "targetDemographic": "The demographic this ad targets",
    "recommendedPlacements": ["reels", "stories", "feed"]
  }
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-4o",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    temperature: 0.8,
    max_tokens: 1200,
  });

  const content = response.choices[0]?.message?.content;

  if (!content) {
    throw new Error("No response from OpenAI");
  }

  const parsed = JSON.parse(content) as GeneratedScript;

  // Validate required fields
  if (!parsed.script || !parsed.concept) {
    throw new Error("Invalid script response from OpenAI");
  }

  return {
    script: parsed.script,
    concept: parsed.concept,
    tone: parsed.tone || "casual",
    targetAudience: parsed.targetAudience || trends?.demographicInsights.primaryAge + " " + trends?.demographicInsights.primaryGender || "general consumers",
    hookLine: parsed.hookLine || parsed.script.split(".")[0],
    callToAction: parsed.callToAction || "Check it out now!",
    estimatedDuration: parsed.estimatedDuration || 30,
    adCopy: parsed.adCopy || {
      primaryText: parsed.script.substring(0, 125),
      headline: parsed.hookLine?.substring(0, 27) || "Check This Out",
      description: parsed.concept || "You'll love this!",
      ctaButton: "Shop Now",
    },
    trendInsights: parsed.trendInsights || {
      usedHookStyle: "authentic testimonial",
      usedPsychTrigger: selectedTriggers[0] || "social proof",
      targetDemographic: trends?.demographicInsights.primaryAge || "25-34",
      recommendedPlacements: ["reels", "stories"],
    },
  };
}

/**
 * Detect product niche from title and description
 */
function detectNiche(title: string, description?: string | null): string {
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
}

/**
 * Generate multiple script variations for A/B testing
 */
export async function generateScriptVariations(
  product: ProductInput,
  count: number = 3,
  apiKey: string | undefined
): Promise<GeneratedScript[]> {
  const openai = getOpenAIClient(apiKey);

  // Use mock if no API key
  if (!openai) {
    console.log("[MOCK] Generating", count, "script variations for:", product.title);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const variations: GeneratedScript[] = [];
    for (let i = 0; i < count; i++) {
      variations.push(generateMockScript(product));
    }
    return variations;
  }

  const variations: GeneratedScript[] = [];
  const tones = ["casual and relatable", "energetic and excited", "calm and trustworthy"];

  for (let i = 0; i < Math.min(count, tones.length); i++) {
    const currentDate = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const currentYear = new Date().getFullYear();
    const systemPrompt = `You are an expert UGC ad scriptwriter creating a ${tones[i]} ad. Your scripts feel authentic and real, designed for TikTok and Instagram Reels.

IMPORTANT: Today is ${currentDate}. All content must feel current for ${currentYear}. Do NOT reference past years (2023, 2024, 2025).

Key principles:
- Start with a strong hook in the first 3 seconds
- Sound natural, not salesy
- Focus on benefits and transformation
- Include a clear call to action
- Keep scripts under 100 words`;

    const variationPriceInfo = product.price
      ? `${product.currency || "USD"} ${product.price}`
      : "Price not specified";

    const userPrompt = `Create a 30-second video ad script with a ${tones[i]} tone for:

Product: ${product.title}
Description: ${product.description || "No description provided"}
Price: ${variationPriceInfo}

Respond in JSON format:
{
  "script": "The full script",
  "concept": "1-sentence concept",
  "tone": "${tones[i]}",
  "targetAudience": "Target audience",
  "hookLine": "Opening hook",
  "callToAction": "Closing CTA",
  "estimatedDuration": 30
}`;

    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      response_format: { type: "json_object" },
      temperature: 0.9,
      max_tokens: 1000,
    });

    const content = response.choices[0]?.message?.content;
    if (content) {
      variations.push(JSON.parse(content) as GeneratedScript);
    }
  }

  return variations;
}

/**
 * Check if we have a real OpenAI API key
 */
export function hasOpenAIKey(apiKey: string | undefined): boolean {
  return !!apiKey && apiKey.startsWith("sk-");
}

/**
 * Check if we're using mock mode (no API key)
 */
export function isUsingMockOpenAI(apiKey: string | undefined): boolean {
  return !hasOpenAIKey(apiKey);
}

// ============================================================
// 3-VARIANT AD STRATEGY: Benefit / Feature / Emotion Focused
// ============================================================

export type AdFocusType = "benefit" | "feature" | "emotion";

export interface AdVariant {
  focusType: AdFocusType;
  primaryText: string;
  headline: string;
  description: string;
  ctaButton: string;
  hookLine: string;
  reasoning: string;
}

export interface ThreeVariantResult {
  variants: AdVariant[];
  suggestedOrder: AdFocusType[];
  productAnalysis: {
    keyBenefits: string[];
    keyFeatures: string[];
    emotionalTriggers: string[];
  };
}

/**
 * Generate 3 ad variants with different focus angles:
 * - Benefit-Focused: Emphasizes transformation and outcomes
 * - Feature-Focused: Highlights specs, ingredients, materials
 * - Emotion-Focused: Triggers feelings and desires
 *
 * AI determines optimal testing order based on product type.
 */
export async function generateThreeVariants(
  product: ProductInput,
  apiKey: string | undefined,
  platform: "meta" | "tiktok" = "meta"
): Promise<ThreeVariantResult> {
  const openai = getOpenAIClient(apiKey);
  const niche = detectNiche(product.title, product.description);
  const specs = PLATFORM_SPECS[platform] || PLATFORM_SPECS.meta;

  // Mock response for development
  if (!openai) {
    console.log("[MOCK] Generating 3 variants for:", product.title);
    return generateMockThreeVariants(product, specs);
  }

  const systemPrompt = `You are an expert performance marketer who creates A/B testable ad variants.
You specialize in creating 3 distinct ad angles for the same product:

1. BENEFIT-FOCUSED: Emphasizes transformation, outcomes, and "what's in it for me"
   - Focus on the end result the customer gets
   - Use phrases like "Finally get...", "Transform your...", "Achieve..."

2. FEATURE-FOCUSED: Highlights specs, ingredients, materials, and technical details
   - Focus on what makes the product special/different
   - Use specific numbers, materials, ingredients
   - Great for informed buyers who research before purchasing

3. EMOTION-FOCUSED: Triggers feelings, desires, and aspirational messaging
   - Focus on how it makes them feel
   - Use sensory language, lifestyle imagery
   - Create desire and FOMO

Each variant must be distinctly different in approach while selling the same product.

CHARACTER LIMITS (MUST RESPECT):
- Primary Text: ${specs.primaryText} chars max
- Headline: ${specs.headline} chars max
- Description: ${specs.description} chars max`;

  const userPrompt = `Create 3 ad variants for this ${niche} product:

PRODUCT: ${product.title}
PRICE: ${product.price ? `${product.currency || "USD"} ${product.price}` : "Not specified"}
DESCRIPTION: ${product.description || "No description provided"}

Analyze the product and create:
1. One BENEFIT-FOCUSED variant
2. One FEATURE-FOCUSED variant
3. One EMOTION-FOCUSED variant

Also suggest which order to test them based on this product type.

Respond in JSON:
{
  "productAnalysis": {
    "keyBenefits": ["benefit1", "benefit2", "benefit3"],
    "keyFeatures": ["feature1", "feature2", "feature3"],
    "emotionalTriggers": ["emotion1", "emotion2", "emotion3"]
  },
  "suggestedOrder": ["benefit" | "feature" | "emotion", ...],
  "orderReasoning": "Why this order for this product type",
  "variants": [
    {
      "focusType": "benefit",
      "primaryText": "Ad copy emphasizing benefits (max ${specs.primaryText} chars)",
      "headline": "Benefit-focused headline (max ${specs.headline} chars)",
      "description": "Supporting text (max ${specs.description} chars)",
      "ctaButton": "Shop Now",
      "hookLine": "Opening hook for this angle",
      "reasoning": "Why this angle works for this product"
    },
    {
      "focusType": "feature",
      "primaryText": "Ad copy emphasizing features/specs (max ${specs.primaryText} chars)",
      "headline": "Feature-focused headline (max ${specs.headline} chars)",
      "description": "Supporting text (max ${specs.description} chars)",
      "ctaButton": "Learn More",
      "hookLine": "Opening hook for this angle",
      "reasoning": "Why this angle works for this product"
    },
    {
      "focusType": "emotion",
      "primaryText": "Ad copy emphasizing emotion/desire (max ${specs.primaryText} chars)",
      "headline": "Emotion-focused headline (max ${specs.headline} chars)",
      "description": "Supporting text (max ${specs.description} chars)",
      "ctaButton": "Get Yours",
      "hookLine": "Opening hook for this angle",
      "reasoning": "Why this angle works for this product"
    }
  ]
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    temperature: 0.7,
    max_tokens: 2000,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error("No response from OpenAI for 3-variant generation");
  }

  const parsed = JSON.parse(content);

  return {
    variants: parsed.variants,
    suggestedOrder: parsed.suggestedOrder,
    productAnalysis: parsed.productAnalysis,
  };
}

/**
 * Mock 3-variant generation for development
 */
function generateMockThreeVariants(
  product: ProductInput,
  specs: typeof PLATFORM_SPECS.meta
): ThreeVariantResult {
  const price = product.price ? `$${product.price}` : "";

  return {
    productAnalysis: {
      keyBenefits: ["Saves time", "Better results", "Easy to use"],
      keyFeatures: ["Premium materials", "Innovative design", "Durable"],
      emotionalTriggers: ["Confidence", "Joy", "Pride"],
    },
    suggestedOrder: ["benefit", "emotion", "feature"],
    variants: [
      {
        focusType: "benefit",
        primaryText: `Finally get the results you deserve ✨ ${product.title} transforms your routine. ${price}`.substring(0, specs.primaryText),
        headline: `Get Results Fast`.substring(0, specs.headline),
        description: `See the difference`.substring(0, specs.description),
        ctaButton: "Shop Now",
        hookLine: "Finally get the results you deserve",
        reasoning: "Benefits resonate with solution-seeking buyers",
      },
      {
        focusType: "feature",
        primaryText: `Premium quality ${product.title} - crafted with the finest materials 🔥 ${price}`.substring(0, specs.primaryText),
        headline: `Premium Quality`.substring(0, specs.headline),
        description: `Built to last`.substring(0, specs.description),
        ctaButton: "Learn More",
        hookLine: "Crafted with the finest materials",
        reasoning: "Features appeal to informed, research-driven buyers",
      },
      {
        focusType: "emotion",
        primaryText: `Imagine feeling this confident every day 💫 ${product.title} makes it possible. ${price}`.substring(0, specs.primaryText),
        headline: `Feel Amazing`.substring(0, specs.headline),
        description: `You deserve this`.substring(0, specs.description),
        ctaButton: "Get Yours",
        hookLine: "Imagine feeling this confident",
        reasoning: "Emotion creates desire and urgency",
      },
    ],
  };
}

/**
 * Get AI-suggested focus order for a product
 * Determines whether to lead with benefit, feature, or emotion based on product type
 */
export async function getSuggestedFocusOrder(
  product: ProductInput,
  apiKey: string | undefined
): Promise<{ order: AdFocusType[]; reasoning: string }> {
  const openai = getOpenAIClient(apiKey);
  const niche = detectNiche(product.title, product.description);

  // Mock for development
  if (!openai) {
    // Default ordering based on niche
    const nicheOrders: Record<string, AdFocusType[]> = {
      skincare: ["benefit", "feature", "emotion"], // Benefits first (results)
      fashion: ["emotion", "benefit", "feature"],  // Emotion first (style)
      jewelry: ["emotion", "benefit", "feature"],  // Emotion first (luxury)
      tech: ["feature", "benefit", "emotion"],     // Features first (specs)
      fitness: ["benefit", "emotion", "feature"],  // Benefits first (results)
      default: ["benefit", "emotion", "feature"],
    };

    return {
      order: nicheOrders[niche] || nicheOrders.default,
      reasoning: `${niche} products typically perform best with this order`,
    };
  }

  const prompt = `Based on this product, suggest the optimal order to test ad angles (benefit, feature, emotion).

Product: ${product.title}
Category: ${niche}
Description: ${product.description || "No description"}

Consider:
- Product complexity (simple vs technical)
- Purchase motivation (emotional vs rational)
- Price point (impulse vs considered)
- Category norms

Respond in JSON:
{
  "order": ["benefit" | "feature" | "emotion", ...all 3],
  "reasoning": "1-2 sentence explanation"
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    temperature: 0.3,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    return { order: ["benefit", "emotion", "feature"], reasoning: "Default order" };
  }

  const parsed = JSON.parse(content);
  return {
    order: parsed.order,
    reasoning: parsed.reasoning,
  };
}

// ============================================================
// AI-SUGGESTED AD TYPE: Video vs Image
// ============================================================

export type SuggestedAdType = "video" | "image";

export interface AdTypeSuggestion {
  adType: SuggestedAdType;
  confidence: "high" | "medium" | "low";
  reasoning: string;
  considerations: string[];
}

/**
 * AI analyzes product and suggests whether video or image ads would perform better
 *
 * Factors considered:
 * - Product complexity (needs demonstration?)
 * - Visual appeal (motion enhances it?)
 * - Category norms (what works in this niche?)
 * - Price point (high-ticket benefits from video)
 */
export async function suggestAdType(
  product: ProductInput,
  apiKey: string | undefined,
  platform: "meta" | "tiktok" = "meta"
): Promise<AdTypeSuggestion> {
  const openai = getOpenAIClient(apiKey);
  const niche = detectNiche(product.title, product.description);

  // Mock for development - use heuristics
  if (!openai) {
    return suggestAdTypeHeuristic(product, niche, platform);
  }

  const prompt = `Analyze this product and recommend whether VIDEO or IMAGE ads would perform better on ${platform === "tiktok" ? "TikTok" : "Meta (Facebook/Instagram)"}.

Product: ${product.title}
Price: ${product.price ? `$${product.price}` : "Not specified"}
Category: ${niche}
Description: ${product.description || "No description"}

Consider:
1. Does this product need demonstration to show value?
2. Would motion/video enhance the visual appeal?
3. What ad format typically works for this category?
4. Is this a considered purchase that benefits from more info (video) or impulse buy (image)?
5. Platform context: ${platform === "tiktok" ? "TikTok is video-native" : "Meta works well with both"}

Respond in JSON:
{
  "adType": "video" or "image",
  "confidence": "high" | "medium" | "low",
  "reasoning": "2-3 sentence explanation",
  "considerations": ["factor1", "factor2", "factor3"]
}`;

  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    temperature: 0.5,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    return suggestAdTypeHeuristic(product, niche, platform);
  }

  return JSON.parse(content) as AdTypeSuggestion;
}

/**
 * Heuristic-based ad type suggestion (no API call)
 */
function suggestAdTypeHeuristic(
  product: ProductInput,
  niche: string,
  platform: "meta" | "tiktok"
): AdTypeSuggestion {
  const desc = (product.description || "").toLowerCase();
  const title = product.title.toLowerCase();
  const price = product.price || 0;

  // TikTok strongly favors video
  if (platform === "tiktok") {
    return {
      adType: "video",
      confidence: "high",
      reasoning: "TikTok is a video-native platform where video ads significantly outperform static images.",
      considerations: ["Platform is video-first", "Users expect motion content", "Algorithm favors video"],
    };
  }

  // Categories that benefit from video (demonstration, before/after, etc.)
  const videoCategories = ["skincare", "beauty", "fitness", "tech"];
  if (videoCategories.includes(niche)) {
    return {
      adType: "video",
      confidence: "medium",
      reasoning: `${niche} products typically benefit from video to demonstrate results and build trust.`,
      considerations: ["Shows product in action", "Demonstrates results", "Builds credibility"],
    };
  }

  // High-ticket items benefit from video (more info, trust-building)
  if (price > 100) {
    return {
      adType: "video",
      confidence: "medium",
      reasoning: "Higher-priced items benefit from video to build trust and provide more product information.",
      considerations: ["Builds trust for purchase", "Shows quality/details", "Reduces purchase anxiety"],
    };
  }

  // Products with complex features/ingredients benefit from video
  const complexIndicators = ["how to", "steps", "ingredients", "technology", "innovation", "patent"];
  if (complexIndicators.some(ind => desc.includes(ind) || title.includes(ind))) {
    return {
      adType: "video",
      confidence: "medium",
      reasoning: "Product has features that benefit from demonstration or explanation.",
      considerations: ["Complex features to explain", "Benefits from demonstration", "Educational content works"],
    };
  }

  // Default to image for simpler products
  return {
    adType: "image",
    confidence: "medium",
    reasoning: "This product can be effectively showcased with high-quality static images. Simple, visual appeal.",
    considerations: ["Visually straightforward", "Impulse-friendly", "Cost-effective to produce"],
  };
}
