/**
 * JAIM v5.0 Prompt Architecture
 * For Nano Banana Pro (Gemini 2.5 Flash Image Model)
 *
 * This is the AUTHORITATIVE prompt engine. All ad generation MUST use this file.
 *
 * Three-Layer Architecture:
 * - Layer 1: Static Base (chunks from this file)
 * - Layer 2: Merchant Context (brand colors, product details, audience)
 * - Layer 3: Trend Layer (seasonal modifiers, trending hooks)
 *
 * Key exports:
 * - buildJAIMPrompt() - Main prompt assembly function
 * - selectCreativeStrategy() - Picks one of 9 strategies based on CI scores
 * - calculateCreativeIntelligence() - Calculates 4 scores (0-100 each)
 * - detectAudience() - Auto-detects gender/age from product data
 * - detectBrandTone() - Detects brand tone from product text
 */

// =============================================================================
// TYPES
// =============================================================================

export type Platform = "meta_feed" | "stories" | "tiktok_reels";
export type PlatformFormat = "square" | "portrait" | "story" | "tiktok" | "landscape";
export type ProductCategory = "beauty" | "fashion" | "pet" | "home" | "food" | "health" | "tech" | "jewelry" | "baby" | "sports" | "universal";
export type BrandTone = "minimal" | "bold" | "luxury" | "warm_organic" | "playful" | "clinical";
export type CreativeStrategy = "specs_focused" | "emotion_lifestyle" | "hands_only" | "clean_product" | "styled_product" | "ugc_discovery" | "ugc_aspirational" | "ugc_relatable" | "scroll_stopper";
export type PriceColorTier = "dopamine" | "rich_warm" | "luxury_deep" | "health_eco";

export interface ProductCreativeIntelligence {
  humanScore: number;      // 0-100: Does product need a person?
  sceneScore: number;      // 0-100: Does product need environmental context?
  specsScore: number;      // 0-100: Specs-focused or emotion-focused?
  ugcScore: number;        // 0-100: UGC or polished?
}

export interface AudienceProfile {
  gender: "female" | "male" | "unisex";
  ageRange: "18-24" | "25-34" | "35-44" | "45-54" | "55+";
  confidence: number; // 0-100
}

export interface BrandIdentity {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  neutralBase: string;
  colorMood: "warm" | "cool" | "neutral" | "high_contrast" | "monochromatic";
  colorAtmosphere: string;
  brandTone: BrandTone;
}

export interface BrandGuidance {
  style_prompt: string;
  color_directive: string;
  mood_keywords: string[];
  avoid_keywords: string[];
  lighting_style: string;
  background_style: string;
}

export interface PromptInput {
  // Required
  productTitle: string;

  // Product details
  productDescription?: string;
  productImageUrl?: string;
  price?: number;
  currency?: string;
  category?: ProductCategory;

  // Platform targeting
  platform?: Platform;
  format?: PlatformFormat;

  // Brand context (from brand-profile.server.ts)
  brandIdentity?: Partial<BrandIdentity>;
  brandGuidance?: BrandGuidance;

  // Overrides
  forceCreativeStrategy?: CreativeStrategy;
  forceHumanPresence?: "none" | "hands" | "model"; // Force human presence for deck slots
  forceColorMood?: string;                         // Force color mood for deck slots
  forceAudience?: Partial<AudienceProfile>;

  // Shopify metadata for audience detection
  tags?: string[];
  productType?: string;
  variantSizes?: string[];

  // Store model images (from product images showing models)
  // Used to maintain visual consistency with store's existing model aesthetic
  storeModelImageUrls?: string[];
  hasExistingModels?: boolean; // True if store uses models in product photos
}

// =============================================================================
// PLATFORM SPECS - Exact dimensions, aspect ratios, and safe zones
// =============================================================================

export const PLATFORM_SPECS: Record<PlatformFormat, {
  width: number;
  height: number;
  aspectRatio: string;
  safeZone?: { top: number; bottom: number; left: number; right: number };
  description: string;
}> = {
  square: {
    width: 1080,
    height: 1080,
    aspectRatio: "1:1",
    description: "Meta/Instagram Feed square"
  },
  portrait: {
    width: 1080,
    height: 1350,
    aspectRatio: "4:5",
    description: "Meta/Instagram Feed portrait (recommended)"
  },
  story: {
    width: 1080,
    height: 1920,
    aspectRatio: "9:16",
    safeZone: { top: 250, bottom: 250, left: 0, right: 0 },
    description: "Instagram/Facebook Stories"
  },
  tiktok: {
    width: 1080,
    height: 1920,
    aspectRatio: "9:16",
    safeZone: { top: 150, bottom: 300, left: 0, right: 0 },
    description: "TikTok/Reels"
  },
  landscape: {
    width: 1920,
    height: 1080,
    aspectRatio: "16:9",
    description: "YouTube/Display landscape"
  }
};

// =============================================================================
// KEYWORD LIBRARIES
// =============================================================================

const WEARABLE_KEYWORDS = {
  high: ["dress", "shirt", "pants", "jacket", "shoes", "boots", "sneakers", "necklace", "bracelet", "ring", "earrings", "watch", "sunglasses", "hat", "scarf", "belt", "bikini", "leggings", "blouse", "skirt", "coat", "hoodie", "sweater", "cardigan"],
  medium: ["serum", "moisturizer", "foundation", "mascara", "lipstick", "shampoo", "body wash", "perfume", "sunscreen", "face mask", "concealer", "blush"],
  low: ["headphones", "earbuds", "fitness tracker", "yoga mat", "water bottle", "gym bag", "backpack", "tote"],
  none: ["candle", "plant", "vase", "pillow", "mug", "plate", "supplement", "cable", "charger", "dog bed", "cat toy", "wall art", "rug", "lamp", "spice", "diffuser"]
};

const OUTERWEAR_KEYWORDS = ["jacket", "coat", "parka", "windbreaker", "raincoat", "overcoat", "trench", "puffer", "bomber jacket", "denim jacket", "leather jacket", "down jacket", "winter coat", "rain jacket", "blazer"];
const OUTDOOR_ACTIVITY_KEYWORDS = ["hiking", "camping", "running", "cycling", "outdoor", "trail", "backpack", "tent", "climbing", "skiing", "snowboard"];

const SPEC_KEYWORDS = {
  high: ["mAh", "watts", "bluetooth", "USB-C", "resolution", "GHz", "GB", "TB", "RAM", "waterproof", "IP67", "IP68", "noise cancelling", "battery life", "fast charging", "lumens", "RPM", "megapixel", "Hz", "5G", "WiFi 6"],
  medium: ["organic", "vegan", "clinically tested", "SPF", "BPA-free", "mg", "IU", "thread count", "hypoallergenic", "dermatologist tested"],
  low: ["soft", "cozy", "luxurious", "handmade", "premium", "artisan"]
};

const CATEGORY_KEYWORDS: Record<ProductCategory, string[]> = {
  fashion: ["dress", "shirt", "pants", "jacket", "clothing", "apparel", "jeans", "sweater", "swimwear", "blouse", "skirt", "coat", "outfit", "hoodie", "cardigan", "blazer"],
  beauty: ["skincare", "serum", "moisturizer", "makeup", "foundation", "beauty", "cosmetic", "cream", "lotion", "cleanser", "mascara", "lipstick", "concealer"],
  jewelry: ["necklace", "ring", "bracelet", "earring", "jewelry", "watch", "gold", "silver", "diamond", "pendant", "chain"],
  pet: ["dog", "cat", "pet", "puppy", "collar", "leash", "treat", "kitten", "pet food", "pet toy"],
  home: ["furniture", "decor", "candle", "pillow", "blanket", "rug", "vase", "lamp", "chair", "table", "bedding", "curtain"],
  food: ["coffee", "tea", "snack", "chocolate", "spice", "sauce", "granola", "food", "gourmet", "organic"],
  health: ["supplement", "vitamin", "protein", "wellness", "fitness", "yoga", "probiotic", "collagen"],
  tech: ["wireless", "bluetooth", "USB", "charger", "headphone", "speaker", "electronic", "phone", "cable", "smart", "gadget"],
  baby: ["baby", "infant", "toddler", "nursery", "onesie", "stroller", "diaper", "pacifier"],
  sports: ["hiking", "camping", "running", "cycling", "outdoor", "athletic", "gym", "workout", "fitness"],
  universal: []
};

// Gender detection keywords
const GENDER_KEYWORDS = {
  female: ["women", "woman", "womens", "women's", "ladies", "her", "feminine", "girl", "girls", "female", "maternity", "mom", "mother"],
  male: ["men", "man", "mens", "men's", "guys", "him", "masculine", "boy", "boys", "male", "dad", "father"],
  unisex: ["unisex", "gender neutral", "anyone", "everyone", "all"]
};

// Age detection keywords
const AGE_KEYWORDS = {
  "18-24": ["teen", "young", "student", "college", "gen z", "trendy", "viral", "tiktok"],
  "25-34": ["millennial", "professional", "career", "modern", "lifestyle"],
  "35-44": ["parent", "family", "established", "quality", "investment"],
  "45-54": ["mature", "experienced", "refined", "classic", "timeless"],
  "55+": ["senior", "retirement", "comfort", "heritage", "traditional"]
};

// =============================================================================
// CREATIVE INTELLIGENCE CALCULATIONS
// =============================================================================

/**
 * Calculate Human Presence Score (0-100)
 * Determines if the product needs a person in the image
 */
function calculateHumanScore(title: string, description: string = ""): number {
  const text = `${title} ${description}`.toLowerCase();
  let score = 0;

  // Worn on body? (+40)
  if (WEARABLE_KEYWORDS.high.some(k => text.includes(k))) score += 40;
  else if (WEARABLE_KEYWORDS.medium.some(k => text.includes(k))) score += 30;
  else if (WEARABLE_KEYWORDS.low.some(k => text.includes(k))) score += 15;

  // Used with hands/body? (+25)
  if (text.match(/food|drink|eat|coffee|tea|snack/)) score += 20;
  else if (text.match(/phone|tablet|laptop|earbuds|headphones/)) score += 15;
  else if (text.match(/tool|knife|scissors/)) score += 10;

  // Emotional value when shown on person? (+20)
  if (text.match(/luxury|designer|premium|gold|diamond/)) score += 20;
  else if (text.match(/beauty|skincare|makeup|glow/)) score += 18;
  else if (text.match(/wellness|health|fitness/)) score += 15;
  else if (text.match(/pet|dog|cat/)) score += 12;

  // Designed for specific demographic? (+15)
  if (text.match(/women|woman|men|man|ladies|mens/)) score += 15;
  else if (text.match(/kids|children|baby|teen/)) score += 12;
  else if (text.match(/athletic|gym|yoga|running/)) score += 10;

  return Math.min(100, score);
}

/**
 * Calculate Scene Requirement Score (0-100)
 * Determines if the product needs environmental context
 */
function calculateSceneScore(title: string, description: string = ""): number {
  const text = `${title} ${description}`.toLowerCase();
  let score = 0;

  // Value depends on WHERE it is? (+35)
  if (text.match(/furniture|sofa|chair|table|bed|desk/)) score += 35;
  else if (text.match(/outdoor|camping|hiking|tent/)) score += 30;
  else if (text.match(/dress|jacket|coat|outfit/)) score += 25;
  else if (text.match(/food|coffee|kitchen/)) score += 20;
  else if (text.match(/cable|charger|adapter/)) score += 0;

  // Tells a story in context? (+30)
  if (text.match(/skincare|routine|morning|night|ritual/)) score += 30;
  else if (text.match(/before|after|transform/)) score += 25;
  else if (text.match(/party|dinner|event/)) score += 20;

  // Size/scale matters? (+20)
  if (text.match(/furniture|equipment|large/)) score += 20;
  else if (text.match(/bag|shoes|boot/)) score += 15;

  // Setting adds emotion? (+15)
  if (text.match(/home|cozy|living|bedroom/)) score += 15;
  else if (text.match(/adventure|outdoor|nature/)) score += 15;
  else if (text.match(/office|professional|work/)) score += 12;

  return Math.min(100, score);
}

/**
 * Calculate Specs/Feature Focus Score (0-100)
 * Determines if product should be marketed on specs vs emotion
 */
function calculateSpecsScore(title: string, description: string = ""): number {
  const text = `${title} ${description}`.toLowerCase();
  let score = 0;

  // Measurable specs? (+35)
  if (SPEC_KEYWORDS.high.some(k => text.includes(k.toLowerCase()))) score += 35;
  else if (SPEC_KEYWORDS.medium.some(k => text.includes(k.toLowerCase()))) score += 20;
  else if (SPEC_KEYWORDS.low.some(k => text.includes(k.toLowerCase()))) score += 5;

  // Buyers compare on features? (+25)
  if (text.match(/specs|specification|technical/)) score += 25;
  else if (text.match(/durable|power|capacity|speed/)) score += 20;
  else if (text.match(/ingredient|formula/)) score += 15;

  // Functional vs emotional? (+25)
  if (text.match(/cable|charger|adapter|tool/)) score += 25;
  else if (text.match(/equipment|device|gadget/)) score += 20;

  // Description emphasizes features? (+15)
  if (text.match(/features|includes|comes with/)) score += 15;
  else if (text.match(/benefits|results|feel/)) score += 0;

  return Math.min(100, score);
}

/**
 * Calculate UGC/Authenticity Score (0-100)
 * Determines if product suits UGC-style vs polished creative
 */
function calculateUGCScore(title: string, description: string = "", price?: number): number {
  const text = `${title} ${description}`.toLowerCase();
  let score = 0;

  // Discovery/impulse product? (+30)
  if (price && price < 30) score += 30;
  else if (price && price < 75) score += 20;
  else if (price && price < 150) score += 10;
  else if (price && price >= 150) score += 0;
  else score += 15; // Unknown price, neutral

  // Category UGC culture? (+25)
  if (text.match(/skincare|beauty|makeup/)) score += 25;
  else if (text.match(/food|snack|drink/)) score += 22;
  else if (text.match(/pet|dog|cat/)) score += 22;
  else if (text.match(/fashion|outfit|dress/)) score += 20;
  else if (text.match(/tech|gadget|phone/)) score += 18;
  else if (text.match(/home|decor/)) score += 15;
  else if (text.match(/luxury|designer|premium/)) score += 5;

  // Social proof potential (+25)
  if (text.match(/viral|trending|tiktok|popular/)) score += 25;
  else if (text.match(/bestseller|favorite|loved/)) score += 20;

  return Math.min(100, score);
}

/**
 * Get all creative intelligence scores for a product
 */
export function calculateCreativeIntelligence(
  title: string,
  description: string = "",
  price?: number
): ProductCreativeIntelligence {
  return {
    humanScore: calculateHumanScore(title, description),
    sceneScore: calculateSceneScore(title, description),
    specsScore: calculateSpecsScore(title, description),
    ugcScore: calculateUGCScore(title, description, price)
  };
}

// =============================================================================
// AUDIENCE DETECTION
// =============================================================================

/**
 * Auto-detect target audience from product data
 * Uses: tags, product_type, title, description, variant sizes
 */
export function detectAudience(input: {
  title: string;
  description?: string;
  tags?: string[];
  productType?: string;
  variantSizes?: string[];
}): AudienceProfile {
  const text = `${input.title} ${input.description || ""} ${input.tags?.join(" ") || ""} ${input.productType || ""}`.toLowerCase();

  // Gender detection
  let gender: AudienceProfile["gender"] = "unisex";
  let genderConfidence = 0;

  for (const keyword of GENDER_KEYWORDS.female) {
    if (text.includes(keyword)) {
      gender = "female";
      genderConfidence = 80;
      break;
    }
  }
  if (gender === "unisex") {
    for (const keyword of GENDER_KEYWORDS.male) {
      if (text.includes(keyword)) {
        gender = "male";
        genderConfidence = 80;
        break;
      }
    }
  }

  // Size-based gender detection (if still unisex)
  if (gender === "unisex" && input.variantSizes) {
    const sizes = input.variantSizes.join(" ").toLowerCase();
    if (sizes.match(/xs|xxs|petite/)) {
      gender = "female";
      genderConfidence = 60;
    } else if (sizes.match(/xxl|xxxl|tall/)) {
      gender = "male";
      genderConfidence = 50;
    }
  }

  // Age detection
  let ageRange: AudienceProfile["ageRange"] = "25-34"; // Default
  let ageConfidence = 40;

  for (const [range, keywords] of Object.entries(AGE_KEYWORDS)) {
    for (const keyword of keywords) {
      if (text.includes(keyword)) {
        ageRange = range as AudienceProfile["ageRange"];
        ageConfidence = 70;
        break;
      }
    }
    if (ageConfidence > 40) break;
  }

  return {
    gender,
    ageRange,
    confidence: Math.round((genderConfidence + ageConfidence) / 2)
  };
}

// =============================================================================
// BRAND TONE DETECTION
// =============================================================================

/**
 * Detect brand tone from product text
 */
export function detectBrandTone(title: string, description: string = ""): BrandTone {
  const text = `${title} ${description}`.toLowerCase();

  if (text.match(/luxury|premium|designer|gold|diamond|exclusive|haute|bespoke/)) {
    return "luxury";
  }
  if (text.match(/clinical|scientific|formula|lab|dermatologist|tested|certified/)) {
    return "clinical";
  }
  if (text.match(/fun|playful|kids|colorful|bright|whimsical|quirky/)) {
    return "playful";
  }
  if (text.match(/minimal|clean|simple|modern|sleek|scandinavian/)) {
    return "minimal";
  }
  if (text.match(/bold|vibrant|energetic|dynamic|loud|statement/)) {
    return "bold";
  }

  // Default
  return "warm_organic";
}

/**
 * Detect product category from title and description
 */
export function detectCategory(title: string, description: string = ""): ProductCategory {
  const text = `${title} ${description}`.toLowerCase();

  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (category === "universal") continue;
    if (keywords.some(k => text.includes(k))) {
      return category as ProductCategory;
    }
  }
  return "universal";
}

/**
 * Check if product is outerwear (must be shown outdoors)
 */
export function isOuterwear(title: string, description: string = ""): boolean {
  const text = `${title} ${description}`.toLowerCase();
  return OUTERWEAR_KEYWORDS.some(k => text.includes(k));
}

/**
 * Check if product is for outdoor activities
 */
export function isOutdoorActivity(title: string, description: string = ""): boolean {
  const text = `${title} ${description}`.toLowerCase();
  return OUTDOOR_ACTIVITY_KEYWORDS.some(k => text.includes(k));
}

// =============================================================================
// COLOR PSYCHOLOGY
// =============================================================================

/**
 * Get color psychology tier based on price and category
 */
export function getColorPsychologyTier(price?: number, category?: ProductCategory): PriceColorTier {
  // Health/eco products always get green tones
  if (category === "health") {
    return "health_eco";
  }

  if (!price) {
    return "rich_warm"; // Default middle tier
  }

  if (price < 50) {
    return "dopamine";
  } else if (price <= 150) {
    return "rich_warm";
  } else {
    return "luxury_deep";
  }
}

export const COLOR_PSYCHOLOGY: Record<PriceColorTier, {
  colors: string[];
  lighting: string;
  mood: string;
  promptChunk: string;
}> = {
  dopamine: {
    colors: ["electric pink", "vibrant blue", "sunny yellow", "coral orange"],
    lighting: "bright, punchy, playful warmth",
    mood: "energizing, fun, attention-grabbing",
    promptChunk: `Color strategy: Use dopamine-inducing saturated colors — electric pinks, vibrant blues, sunny yellows, coral oranges. High saturation creates impulse appeal and youthful energy. Background pops with bold color blocking. Accent lighting adds playful warmth. Colors should feel energizing, fun, and attention-grabbing.`
  },
  rich_warm: {
    colors: ["burnished gold", "warm brown", "terracotta", "amber", "deep caramel"],
    lighting: "golden-hour warmth",
    mood: "premium but accessible, artisanal, trustworthy",
    promptChunk: `Color strategy: Use rich warm tones — burnished golds, warm browns, terracotta, amber, deep caramels, warm creams. Colors convey quality and craftsmanship without excess. Lighting has golden-hour warmth. Background uses earthy neutrals with warm metallic accents. Colors should feel premium but accessible, artisanal and trustworthy.`
  },
  luxury_deep: {
    colors: ["rich burgundy", "deep forest green", "midnight blue", "charcoal black", "deep plum"],
    lighting: "dramatic shadows, moody",
    mood: "exclusive, elevated, worth the investment",
    promptChunk: `Color strategy: Use luxury deep colors with color drenching technique — rich burgundies, deep forest greens, midnight blues, charcoal blacks, deep plums. Apply single color family across entire scene for sophisticated monochromatic effect. Dramatic shadows and moody lighting. Colors should feel exclusive, elevated, and worth the investment.`
  },
  health_eco: {
    colors: ["sage green", "eucalyptus", "mint", "olive", "forest green"],
    lighting: "bright, clean, natural warmth",
    mood: "healthy, natural, pure, trustworthy",
    promptChunk: `Color strategy: Use natural wellness green tones — sage greens, eucalyptus, mint, olive, forest green accents. Complement with natural wood, cream, and soft earth tones. Lighting is bright and clean with natural warmth. Colors should feel healthy, natural, pure, and trustworthy. Avoid artificial-looking saturated colors.`
  }
};

// =============================================================================
// MODEL DESCRIPTIONS LIBRARY
// =============================================================================

export const MODEL_DESCRIPTIONS: Record<string, {
  appearance: string;
  pose: string;
  expression: string;
}> = {
  // Female models
  female_young_diverse: {
    appearance: "Young woman (20s), naturally beautiful, diverse ethnicity, glowing healthy skin",
    pose: "Relaxed, confident, natural posture",
    expression: "Genuine warm smile, approachable"
  },
  female_professional: {
    appearance: "Professional woman (30s), polished appearance, sophisticated",
    pose: "Confident, poised stance",
    expression: "Assured, competent, friendly"
  },
  female_lifestyle: {
    appearance: "Lifestyle-focused woman, relatable beauty, authentic look",
    pose: "Candid, mid-action, natural",
    expression: "Joyful, genuine moment captured"
  },

  // Male models
  male_young_diverse: {
    appearance: "Young man (20s), naturally handsome, diverse ethnicity, healthy appearance",
    pose: "Relaxed, confident, casual",
    expression: "Genuine smile, approachable"
  },
  male_professional: {
    appearance: "Professional man (30s-40s), well-groomed, sophisticated",
    pose: "Confident, authoritative stance",
    expression: "Assured, trustworthy"
  },
  male_lifestyle: {
    appearance: "Lifestyle-focused man, relatable appearance, authentic look",
    pose: "Candid, mid-action, natural",
    expression: "Genuine moment captured, relaxed"
  },

  // Diverse/Unisex models (for gender-neutral products)
  diverse_young: {
    appearance: "Young person (20s), naturally attractive, diverse ethnicity, healthy appearance, gender-neutral styling",
    pose: "Relaxed, confident, natural posture",
    expression: "Genuine smile, approachable and relatable"
  },
  diverse_lifestyle: {
    appearance: "Person with authentic, relatable appearance, casual everyday styling",
    pose: "Candid, natural, mid-action",
    expression: "Genuine moment captured, natural emotion"
  },

  // Hands only
  hands_only: {
    appearance: "Natural, well-groomed hands with healthy nails",
    pose: "Naturally holding or interacting with product",
    expression: "N/A - hands only"
  }
};

/**
 * Select the appropriate model type based on category, tags, price, and title/description
 *
 * Logic priority:
 * 1. Explicit gender tags (men/women/etc) → use that gender
 * 2. Category-specific defaults (beauty→female, sports→male, etc)
 * 3. Detected audience from product text
 * 4. Default to diverse/unisex if no clear signal
 */
function selectModelType(
  category: ProductCategory,
  tags?: string[],
  price?: number,
  title?: string,
  description?: string
): keyof typeof MODEL_DESCRIPTIONS {
  const tagString = (tags || []).join(" ").toLowerCase();
  const productText = `${title || ""} ${description || ""} ${tagString}`.toLowerCase();

  // Check for explicit gender signals in text
  const hasMaleSignal = productText.match(/\b(men|mens|men's|man|male|him|his|boyfriend|husband|dad|father|guy|guys|boys|boy|masculine|gentlemen|gents)\b/);
  const hasFemaleSignal = productText.match(/\b(women|womens|women's|woman|female|her|hers|girlfriend|wife|mom|mother|girl|girls|feminine|ladies|lady)\b/);

  // Check for product-specific gender signals
  const femaleProductKeywords = productText.match(/\b(dress|skirt|bra|lingerie|heels|high heels|purse|handbag|clutch|lipstick|mascara|foundation|eyeshadow|blush|maternity|nursing)\b/);
  const maleProductKeywords = productText.match(/\b(suit|tie|necktie|beard|shaving|razor|cufflinks|boxer|briefs|tuxedo)\b/);

  // Category-based gender tendencies
  const strongFemaleCategories: ProductCategory[] = ["beauty", "jewelry"];
  const strongMaleCategories: ProductCategory[] = ["sports"];

  // Determine gender - priority order:
  // 1. Explicit text signals (men/women/etc)
  // 2. Product-specific keywords (dress→female, suit→male)
  // 3. Category defaults
  // 4. Diverse/unisex as fallback
  let gender: "female" | "male" | "diverse" = "diverse";

  // Priority 1: Explicit gender text signals
  if (hasMaleSignal && !hasFemaleSignal) {
    gender = "male";
  } else if (hasFemaleSignal && !hasMaleSignal) {
    gender = "female";
  } else if (hasMaleSignal && hasFemaleSignal) {
    gender = "diverse"; // Both signals = unisex product
  }
  // Priority 2: Product-specific keywords (if no explicit signal)
  else if (femaleProductKeywords) {
    gender = "female";
  } else if (maleProductKeywords) {
    gender = "male";
  }
  // Priority 3: Category defaults
  else if (strongFemaleCategories.includes(category)) {
    gender = "female";
  } else if (strongMaleCategories.includes(category)) {
    gender = "male";
  }
  // Priority 4: Fashion category - be more specific
  else if (category === "fashion") {
    // Generic fashion without gender signal → diverse
    gender = "diverse";
  }
  // Default: diverse/unisex
  else {
    gender = "diverse";
  }

  // Determine style based on price and category
  const isLuxury = price && price > 150;
  const isLifestyle = category === "home" || category === "food" || category === "pet";

  // Return appropriate model
  if (gender === "female") {
    if (isLuxury) return "female_professional";
    if (isLifestyle) return "female_lifestyle";
    return "female_young_diverse";
  } else if (gender === "male") {
    if (isLuxury) return "male_professional";
    if (isLifestyle) return "male_lifestyle";
    return "male_young_diverse";
  } else {
    // Diverse/unisex
    if (isLifestyle) return "diverse_lifestyle";
    return "diverse_young";
  }
}

// =============================================================================
// CREATIVE STRATEGIES
// =============================================================================

export const CREATIVE_STRATEGIES: Record<CreativeStrategy, {
  description: string;
  visualLanguage: string;
  bestFor: string[];
  avoid: string[];
}> = {
  specs_focused: {
    description: "Technical product photography emphasizing construction details and quality",
    visualLanguage: "Clean surface, macro detail, studio lighting, clinical precision, no props",
    bestFor: ["tech", "gadgets", "tools", "cables", "equipment"],
    avoid: ["fashion", "beauty", "lifestyle products"]
  },
  emotion_lifestyle: {
    description: "Aspirational lifestyle setting where product is gateway to desired feeling",
    visualLanguage: "Beautiful setting, editorial photography, dreamy, product as part of moment",
    bestFor: ["fashion", "beauty", "home decor", "wellness"],
    avoid: ["tech specs", "tools", "functional items"]
  },
  hands_only: {
    description: "Intimate close-up of hands interacting with product",
    visualLanguage: "Hands + product only, no face, tactile moment, natural lighting",
    bestFor: ["skincare", "food", "small accessories", "packaging-focused"],
    avoid: ["large items", "wearables needing full body"]
  },
  clean_product: {
    description: "Pure product photography on clean background",
    visualLanguage: "Product fills 70%, no props, no environment, sharp focus edge to edge",
    bestFor: ["simple products", "packaging hero", "tech accessories"],
    avoid: ["lifestyle products", "fashion", "experiential items"]
  },
  styled_product: {
    description: "Product in beautiful styled setting without people",
    visualLanguage: "Interior/still-life photography, beautiful context, product is hero",
    bestFor: ["home decor", "candles", "kitchenware", "gifts"],
    avoid: ["wearables", "personal care mid-use"]
  },
  ugc_discovery: {
    description: "Authentic TikTok-style content with genuine excitement",
    visualLanguage: "Hand holding toward camera, casual background, phone perspective, imperfect",
    bestFor: ["viral products", "beauty", "snacks", "under $50"],
    avoid: ["luxury", "premium", "formal"]
  },
  ugc_aspirational: {
    description: "Influencer-style content in trendy setting",
    visualLanguage: "Young creator, ring light, trendy aesthetic, excited energy",
    bestFor: ["beauty", "fashion accessories", "lifestyle products"],
    avoid: ["luxury", "technical", "mature audience"]
  },
  ugc_relatable: {
    description: "True UGC authenticity from everyday person",
    visualLanguage: "Real home environment, no ring light, unfiltered, credible",
    bestFor: ["household products", "practical items", "value products"],
    avoid: ["luxury", "aspirational", "premium"]
  },
  scroll_stopper: {
    description: "Maximum pattern interruption, disruptive visual",
    visualLanguage: "High contrast, unexpected composition, bold, impossible to ignore",
    bestFor: ["playful brands", "low price point", "viral potential"],
    avoid: ["luxury", "clinical", "conservative brands"]
  }
};

// =============================================================================
// STRATEGY SELECTION
// =============================================================================

/**
 * Select the best creative strategy based on CI scores, price, brand tone, and platform
 *
 * Rules:
 * - Wearables (fashion, jewelry) → emotion_lifestyle (need person)
 * - TikTok always leans UGC unless brand tone is luxury
 * - Luxury brand tone always uses polished strategies
 * - specsScore >= 75 → specs_focused
 * - humanScore >= 70 → emotion_lifestyle
 * - sceneScore >= 60 → styled_product
 */
export function selectCreativeStrategy(
  ci: ProductCreativeIntelligence,
  price: number | undefined,
  brandTone: BrandTone,
  platform: Platform,
  productTitle?: string,
  productDescription?: string
): CreativeStrategy {
  const productText = `${productTitle || ""} ${productDescription || ""}`.toLowerCase();

  // RULE: Explicit wearables MUST use emotion_lifestyle (need a model)
  const isExplicitWearable = productText.match(/\b(dress|shirt|pants|jeans|jacket|coat|shoes|boots|sneakers|heels|necklace|bracelet|ring|earrings|bikini|leggings|blouse|skirt|hoodie|sweater|cardigan|top|shorts|blazer|suit)\b/);
  if (isExplicitWearable && ci.humanScore >= 35) {
    return "emotion_lifestyle";
  }

  // CONTEXTUAL: Outerwear MUST be shown outdoors (special case)
  if (productTitle && isOuterwear(productTitle, productDescription || "")) {
    return "emotion_lifestyle";
  }

  // Rule: specsScore >= 75 → specs_focused (tech products, cables, etc)
  if (ci.specsScore >= 75) {
    return "specs_focused";
  }

  // Rule: Luxury brand tone always uses polished strategies
  if (brandTone === "luxury") {
    if (ci.humanScore >= 50) {
      return "emotion_lifestyle";
    }
    if (ci.sceneScore >= 50) {
      return "styled_product";
    }
    return "clean_product";
  }

  // Rule: TikTok always leans UGC (unless luxury, handled above)
  if (platform === "tiktok_reels") {
    if (ci.ugcScore >= 75) {
      return "ugc_discovery";
    }
    if (ci.ugcScore >= 50) {
      return "ugc_relatable";
    }
    return "ugc_aspirational";
  }

  // Rule: playful + price < $50 → scroll_stopper
  if (brandTone === "playful" && price && price < 50) {
    return "scroll_stopper";
  }

  // Rule: humanScore >= 75 → emotion_lifestyle (clear wearable/personal product)
  if (ci.humanScore >= 75) {
    return "emotion_lifestyle";
  }

  // Rule: sceneScore >= 60 → styled_product (product benefits from context)
  if (ci.sceneScore >= 60) {
    return "styled_product";
  }

  // Rule: specsScore >= 50 → clean_product (product should be hero)
  if (ci.specsScore >= 50) {
    return "clean_product";
  }

  // Standard selection based on scores - be conservative with person strategies
  if (ci.humanScore >= 65 && ci.specsScore <= 30) {
    return "emotion_lifestyle";
  }

  // Low humanScore → product-focused strategies
  if (ci.humanScore <= 40) {
    if (ci.sceneScore >= 40) {
      return "styled_product";
    }
    return "clean_product";
  }

  // Medium humanScore (41-64) → hands_only or styled_product
  if (ci.humanScore >= 41 && ci.humanScore <= 64) {
    if (ci.sceneScore >= 50) {
      return "styled_product";
    }
    return "hands_only";
  }

  // Default to styled_product (no person, but with context)
  return "styled_product";
}

// =============================================================================
// PROMPT CHUNKS - Import from prompts-chunks.server.ts compatibility
// =============================================================================

// Re-export chunk libraries for backward compatibility
export { STRATEGY_CHUNKS, CATEGORY_CHUNKS, BRAND_TONE_MODIFIERS, COLOR_ATMOSPHERES } from "./prompts-chunks.server";

// Base prompt chunk
export const NANO_BANANA_BASE = `Generate a photorealistic advertising image for e-commerce. Output aspect ratio {ASPECT_RATIO}, resolution {RESOLUTION}. Do not include any text, words, letters, watermarks, or logos in the image unless explicitly requested. Do not add brand names to the image. The image must look like a professional photograph, not AI-generated. Avoid: plastic skin, overly symmetrical faces, unrealistic lighting, extra fingers, distorted objects, floating elements. Prioritize: natural skin texture, realistic fabric draping, accurate product proportions, physically correct lighting and shadows, natural depth of field.`;

export const BRAND_IDENTITY_TEMPLATE = `Brand visual identity: Color palette uses {PRIMARY_COLOR} as dominant tone, {SECONDARY_COLOR} as accents, {ACCENT_COLOR} for highlights. Neutral areas in {NEUTRAL_BASE} tones. Atmosphere: {COLOR_ATMOSPHERE}. Aesthetic: {BRAND_TONE_MODIFIER}.`;

export const PRODUCT_CONTEXT_TEMPLATE = `Product: {PRODUCT_NAME}. Appearance: {PRODUCT_VISUAL}. Key visual details: {KEY_DETAILS}.`;

export const COMPOSITION_RULES_CHUNK = `Composition rules: Product fills 60-70% of frame as clear hero. Apply Rule of Thirds — position product at intersection points, not dead center. Default camera angle: 45-degree downward angle for dimensional depth. Reserve 15-20% negative space (top or sides) for text overlay zone — keep this area clean and uncluttered. Use selective focus: sharp foreground on product, softly blurred background for depth separation. Ensure clear visual hierarchy with single dominant focal point.`;

export const PLATFORM_RULES: Record<Platform, string> = {
  meta_feed: `Composition: 4:5 vertical (1080x1350). Product must be immediately identifiable within 1 second of viewing. Use a single strong focal point — avoid cluttered scenes. Background clean and uncluttered, complementing but not competing with product. High contrast between product and background for scroll-stopping impact. Do not place any text in the image. Apply brand color palette fully to backgrounds, props, and lighting warmth.`,

  stories: `Composition: 9:16 vertical (1080x1920). Keep key content centered in middle 1080x1420 safe zone — top and bottom edges covered by UI. Product or subject fills 50-60% of center frame. Leave clean open space at top center for text overlay. Leave clean space at bottom for CTA button. Image must be bright and punchy. Apply brand colors boldly — primary and accent colors prominent in backgrounds and gradients for fast brand recognition.`,

  tiktok_reels: `Composition: 9:16 vertical (1080x1920). This image must look like authentic creator content, NOT a brand advertisement. Use natural indoor or outdoor lighting with warm tones and slight imperfection — as if captured on a smartphone by a real person. Avoid: studio lighting, marble surfaces, perfectly arranged scenes, editorial fashion poses, brand-colored backgrounds, gradient backgrounds. Brand identity comes through product packaging and natural environmental warmth or coolness — NOT staged branding. Leave large clean space at top for text hook overlay. Subject in center-lower portion.`
};

// =============================================================================
// MAIN PROMPT ASSEMBLY
// =============================================================================

/**
 * Infer brand identity from product if not provided
 */
function inferBrandIdentity(title: string, description: string = "", brandTone?: BrandTone): BrandIdentity {
  const tone = brandTone || detectBrandTone(title, description);

  const colorMoodMap: Record<BrandTone, BrandIdentity["colorMood"]> = {
    luxury: "high_contrast",
    clinical: "neutral",
    playful: "warm",
    minimal: "neutral",
    bold: "high_contrast",
    warm_organic: "warm"
  };

  const colorAtmosphereMap: Record<BrandIdentity["colorMood"], string> = {
    warm: "warm golden lighting, earthy natural tones, cozy inviting atmosphere",
    cool: "cool crisp lighting, blue-gray tones, clean modern atmosphere",
    neutral: "soft even lighting, muted neutral tones, minimal clean atmosphere",
    high_contrast: "dramatic lighting, bold contrast between light and dark, striking visual impact",
    monochromatic: "tonal variations within single color family, sophisticated cohesive aesthetic"
  };

  const colorMood = colorMoodMap[tone];

  return {
    primaryColor: "soft neutral tones",
    secondaryColor: "warm accent tones",
    accentColor: "subtle highlight",
    neutralBase: "clean off-white",
    colorMood,
    colorAtmosphere: colorAtmosphereMap[colorMood],
    brandTone: tone
  };
}

/**
 * Generate visual description from product details
 */
function generateVisualDescription(title: string, description: string = ""): string {
  const text = `${title} ${description}`;
  const colorMatch = text.match(/\b(white|black|blue|red|green|pink|gold|silver|brown|beige|cream|navy|gray|grey|purple|orange|yellow)\b/i);
  const materialMatch = text.match(/\b(cotton|silk|leather|linen|wool|denim|velvet|satin|cashmere|organic|metal|wood|glass|ceramic)\b/i);

  let visual = title;
  if (colorMatch) visual += ` in ${colorMatch[1]}`;
  if (materialMatch) visual += `, ${materialMatch[1]} material`;

  return visual;
}

/**
 * Get platform format from platform type
 */
function getPlatformFormat(platform: Platform): PlatformFormat {
  switch (platform) {
    case "meta_feed":
      return "portrait";
    case "stories":
      return "story";
    case "tiktok_reels":
      return "tiktok";
    default:
      return "portrait";
  }
}

/**
 * Main prompt assembly function - JAIM v5.0
 *
 * Assembles the final Gemini image prompt from all layers:
 * 1. Base rules (photorealism, no text, quality)
 * 2. Composition rules (framing, focus, space)
 * 3. Platform rules (dimensions, safe zones)
 * 4. Brand identity (colors, tone, atmosphere)
 * 5. Color psychology (price-tier colors)
 * 6. Product context (name, visual, details)
 * 7. Creative strategy chunk (scene, style, mood)
 * 8. Brand guidance (if provided from brand-profile.server.ts)
 */
export function buildJAIMPrompt(input: PromptInput): string {
  const {
    productTitle,
    productDescription = "",
    price,
    platform = "meta_feed",
    forceCreativeStrategy,
    forceHumanPresence,
    forceColorMood,
    brandGuidance
  } = input;

  // Step 1: Calculate creative intelligence
  const ci = calculateCreativeIntelligence(productTitle, productDescription, price);

  // Step 2: Detect category
  const category = input.category || detectCategory(productTitle, productDescription);

  // Step 3: Detect brand tone
  const brandTone = input.brandIdentity?.brandTone || detectBrandTone(productTitle, productDescription);

  // Step 4: Get or infer brand identity
  const brand = {
    ...inferBrandIdentity(productTitle, productDescription, brandTone),
    ...input.brandIdentity
  };

  // Step 5: Select creative strategy
  const strategy = forceCreativeStrategy || selectCreativeStrategy(
    ci,
    price,
    brandTone,
    platform,
    productTitle,
    productDescription
  );

  // Step 6: Get platform specs
  const format = input.format || getPlatformFormat(platform);
  const specs = PLATFORM_SPECS[format];

  // Step 7: Get color psychology
  const colorTier = getColorPsychologyTier(price, category);
  const colorPsychology = COLOR_PSYCHOLOGY[colorTier];

  // Step 8: Import chunk library dynamically to avoid circular dependency
  // For now, inline the critical chunks
  const BRAND_TONE_MODIFIERS: Record<string, string> = {
    minimal: "clean minimal aesthetic, soft neutral tones, ample white space, sophisticated simplicity",
    bold: "bold vibrant colors, energetic dynamic composition, punchy saturated aesthetic, eye-catching contrast",
    luxury: "luxury premium aesthetic, dramatic moody lighting, rich dark tones, sophisticated elevated mood",
    warm_organic: "warm organic aesthetic, natural earthy tones, golden natural lighting, authentic handcrafted mood",
    playful: "playful fun aesthetic, bright cheerful tones, quirky whimsical composition, lighthearted joyful mood",
    clinical: "clinical clean aesthetic, bright even lighting, precise minimal composition, scientific trustworthy mood"
  };

  // Step 9: Assemble prompt chunks
  const chunks: string[] = [];

  // Base rules
  chunks.push(
    NANO_BANANA_BASE
      .replace("{ASPECT_RATIO}", specs.aspectRatio)
      .replace("{RESOLUTION}", `${specs.width}x${specs.height}`)
  );

  // Composition rules
  chunks.push(COMPOSITION_RULES_CHUNK);

  // Platform rules
  chunks.push(PLATFORM_RULES[platform]);

  // Brand identity
  chunks.push(
    BRAND_IDENTITY_TEMPLATE
      .replace("{PRIMARY_COLOR}", brand.primaryColor)
      .replace("{SECONDARY_COLOR}", brand.secondaryColor)
      .replace("{ACCENT_COLOR}", brand.accentColor)
      .replace("{NEUTRAL_BASE}", brand.neutralBase)
      .replace("{COLOR_ATMOSPHERE}", brand.colorAtmosphere)
      .replace("{BRAND_TONE_MODIFIER}", BRAND_TONE_MODIFIERS[brand.brandTone] || BRAND_TONE_MODIFIERS.warm_organic)
  );

  // Color psychology
  chunks.push(colorPsychology.promptChunk);

  // Product context
  const visualDescription = generateVisualDescription(productTitle, productDescription);
  chunks.push(
    PRODUCT_CONTEXT_TEMPLATE
      .replace("{PRODUCT_NAME}", productTitle)
      .replace("{PRODUCT_VISUAL}", visualDescription)
      .replace("{KEY_DETAILS}", "product details clearly visible, accurate colors")
  );

  // Creative strategy chunk
  const strategyDef = CREATIVE_STRATEGIES[strategy];
  chunks.push(`Creative direction: ${strategyDef.description}. Visual language: ${strategyDef.visualLanguage}.`);

  // ==========================================================================
  // HUMAN PRESENCE DECISION (based on humanScore, strategy, and category)
  // Supports forceHumanPresence override for Ad Tinder deck slots
  // ==========================================================================

  // If forceHumanPresence is set, use it directly (for Ad Tinder deck generation)
  if (forceHumanPresence === "model") {
    // Forced to show model
    const modelType = selectModelType(category, input.tags, price, productTitle, productDescription);
    const modelDesc = MODEL_DESCRIPTIONS[modelType];
    chunks.push(`
HUMAN MODEL REQUIRED: This ad MUST feature a person.
Model: ${modelDesc.appearance}.
Pose: ${modelDesc.pose}.
Expression: ${modelDesc.expression}.
The model should be naturally interacting with or wearing the product.
Show the model's face clearly - close-up or medium shot preferred.
`);
  } else if (forceHumanPresence === "hands") {
    // Forced to show hands only
    chunks.push(`
HANDS ONLY: Show only hands interacting with the product.
No face visible. Focus on the tactile moment of using/holding the product.
Hands should look natural, well-groomed, and appropriate for the target audience.
Close-up shot emphasizing the product and the intimate interaction.
`);
  } else if (forceHumanPresence === "none") {
    // Forced to show no humans
    chunks.push(`
PRODUCT FOCUSED: No people in this ad.
The product is the sole hero - it must command all attention.
Use styling, lighting, and composition to create visual interest without humans.
`);
  } else {
    // Normal logic when forceHumanPresence is not set
    const isPersonStrategy = ["emotion_lifestyle", "ugc_discovery", "ugc_aspirational", "ugc_relatable"].includes(strategy);
    const isHandsOnlyStrategy = strategy === "hands_only";
    const isProductOnlyStrategy = ["specs_focused", "clean_product", "styled_product", "scroll_stopper"].includes(strategy);

    // Categories that ALWAYS need a person when they're wearables
    const wearableCategories: ProductCategory[] = ["fashion", "jewelry", "beauty"];
    const isWearableCategory = wearableCategories.includes(category);

    // Check for explicit wearable keywords that REQUIRE a model
    const productText = `${productTitle} ${productDescription || ""}`.toLowerCase();
    const isExplicitWearable = productText.match(/\b(dress|shirt|pants|jeans|jacket|coat|shoes|boots|sneakers|heels|necklace|bracelet|ring|earrings|watch|bikini|leggings|blouse|skirt|hoodie|sweater|top|shorts)\b/);

    // Determine if we MUST show a person:
    // - Wearable category + humanScore >= 40 → must have person
    // - Explicit wearable keyword → must have person
    // - humanScore >= 65 with person strategy → have person
    const mustHavePerson = (isWearableCategory && ci.humanScore >= 40) ||
                           (isExplicitWearable && ci.humanScore >= 35) ||
                           (isPersonStrategy && ci.humanScore >= 65);

    if (mustHavePerson) {
    // Select appropriate model based on category, tags, price, and product text
    const modelType = selectModelType(category, input.tags, price, productTitle, productDescription);
    const modelDesc = MODEL_DESCRIPTIONS[modelType];

    // Check if store has existing model images to reference
    const hasStoreModels = input.hasExistingModels || (input.storeModelImageUrls && input.storeModelImageUrls.length > 0);

    if (hasStoreModels) {
      chunks.push(`
HUMAN MODEL REQUIRED: This ad MUST feature a person.
IMPORTANT: Match the model aesthetic from the store's existing product photos.
Use a model with similar appearance, styling, and energy to maintain brand consistency.
The model should be naturally interacting with or wearing the product.
Show the model's face clearly - close-up or medium shot preferred.
Pose: Natural, confident, authentic to the brand's visual identity.
Expression: Genuine and relatable, matching the store's existing imagery style.
`);
    } else {
      chunks.push(`
HUMAN MODEL REQUIRED: This ad MUST feature a person.
Model: ${modelDesc.appearance}.
Pose: ${modelDesc.pose}.
Expression: ${modelDesc.expression}.
The model should be naturally interacting with or wearing the product.
Show the model's face clearly - close-up or medium shot preferred.
The person should look authentic and relatable, not overly posed or artificial.
`);
    }
  } else if (isHandsOnlyStrategy) {
    chunks.push(`
HANDS ONLY: Show only hands interacting with the product.
No face visible. Focus on the tactile moment of using/holding the product.
Hands should look natural, well-groomed, and appropriate for the target audience.
Close-up shot emphasizing the product and the intimate interaction.
`);
  } else if (isProductOnlyStrategy) {
    chunks.push(`
PRODUCT FOCUSED: No people in this ad.
The product is the sole hero - it must command all attention.
Use styling, lighting, and composition to create visual interest without humans.
`);

    // Add banner/text overlay zone for product-only ads
    if (strategy === "clean_product" || strategy === "specs_focused") {
      chunks.push(`
BANNER ZONE: Reserve a clean area (top 20% or bottom 20% of frame) for text overlay.
This zone should have a solid or gradient background that complements the product.
Keep this zone completely free of product or props - it's for promotional text/pricing.
Suggested banner colors: Use brand primary color or a contrasting accent color.
`);
    }
  }
  } // Close the else block for non-forced human presence

  // Brand guidance injection (from brand-profile.server.ts via prompts-patch.ts)
  if (brandGuidance) {
    const guidanceChunk = [
      brandGuidance.style_prompt,
      `Color directive: ${brandGuidance.color_directive}`,
      `Mood: ${brandGuidance.mood_keywords.join(", ")}`,
      `Lighting: ${brandGuidance.lighting_style}`,
      `Background: ${brandGuidance.background_style}`,
      brandGuidance.avoid_keywords.length > 0 ? `Avoid: ${brandGuidance.avoid_keywords.join(", ")}` : ""
    ].filter(Boolean).join(". ");

    chunks.push(`Brand-specific guidance: ${guidanceChunk}`);
  }

  // CRITICAL: Product fidelity instruction (MUST BE LAST - LLMs weight final instructions heavily)
  chunks.push(`
=== CRITICAL PRODUCT FIDELITY ===
If a reference product image was provided, the EXACT product must appear in the output.
DO NOT reimagine, redesign, or alter the product in any way.
The product's exact colors, patterns, design details, and shape MUST be preserved 100%.
Only change the BACKGROUND, LIGHTING, and SCENE around the product.
The product itself is SACRED - it must look identical to the reference.
If the product is a shirt, generate that EXACT shirt. If it's a jacket, that EXACT jacket.
Never substitute a different product. Never change the color. Never alter the design.
`);

  // Combine all chunks
  return chunks.join("\n\n");
}

// =============================================================================
// LEGACY COMPATIBILITY
// =============================================================================

/**
 * Legacy function for backward compatibility with existing code
 * @deprecated Use buildJAIMPrompt() instead
 */
export function generateAdPrompt(params: {
  productTitle: string;
  productDescription?: string;
  productImageUrl?: string;
  price?: number;
  currency?: string;
  platform?: Platform;
  brandIdentity?: Partial<BrandIdentity>;
  forceCreativeStrategy?: CreativeStrategy;
  forceHumanPresence?: "none" | "hands" | "model";
  forceColorMood?: string;
}): string {
  return buildJAIMPrompt({
    productTitle: params.productTitle,
    productDescription: params.productDescription,
    productImageUrl: params.productImageUrl,
    price: params.price,
    currency: params.currency,
    platform: params.platform,
    brandIdentity: params.brandIdentity,
    forceCreativeStrategy: params.forceCreativeStrategy,
    forceHumanPresence: params.forceHumanPresence,
    forceColorMood: params.forceColorMood,
  });
}

/**
 * Simple function for backward compatibility
 * @deprecated Use buildJAIMPrompt() instead
 */
export function generateSimpleAdPrompt(params: {
  productTitle: string;
  productDescription?: string;
  productImageUrl?: string;
  price?: number;
  currency?: string;
  platform?: Platform;
}): string {
  return buildJAIMPrompt(params);
}

/**
 * Legacy function name
 * @deprecated Use calculateCreativeIntelligence() instead
 */
export function getCreativeScores(title: string, description: string = "", price?: number): ProductCreativeIntelligence {
  return calculateCreativeIntelligence(title, description, price);
}
