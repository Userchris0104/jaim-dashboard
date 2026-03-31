/**
 * Creative Director Agent
 *
 * Expert ecommerce ad creative director that defines exactly how an ad image
 * or banner should look — the visual concept, layout, focus, and design direction.
 *
 * This module analyzes products and context to output complete creative briefs
 * that can be executed by designers or AI image generation tools.
 */

import {
  calculateCreativeIntelligence,
  detectCategory,
  detectBrandTone,
  detectAudience,
  type ProductCreativeIntelligence,
  type ProductCategory,
  type BrandTone,
} from "./prompts.server";

// =============================================================================
// CREATIVE FORMAT TYPES
// =============================================================================

export type CreativeFormat =
  | "product_hero"      // Hero product on clean or lifestyle background
  | "model_lifestyle"   // Product worn, used, or experienced by model
  | "promotion_focused" // Price/discount/offer as visual hero
  | "ugc_style"         // Raw, authentic, lo-fi aesthetic
  | "before_after"      // Split layout or sequential storytelling
  | "social_proof";     // Review/rating/testimonial as centerpiece

export type CampaignObjective =
  | "awareness"         // Brand discovery, cold traffic
  | "consideration"     // Product education, comparison
  | "conversion"        // Direct purchase intent
  | "retention";        // Repeat purchase, loyalty

export type FunnelStage =
  | "cold"              // Never heard of brand
  | "warm"              // Some awareness, no purchase
  | "hot"               // High intent, cart abandoners
  | "customer";         // Past purchasers

// =============================================================================
// CREATIVE BRIEF OUTPUT
// =============================================================================

export interface CreativeBrief {
  // Core direction
  creativeFormat: CreativeFormat;
  formatReason: string;
  visualConcept: string;

  // Layout specification
  layout: LayoutSpec;

  // Model/lifestyle direction (when applicable)
  modelDirection?: ModelDirection;

  // Cross-product catalogue styling (when model-focused)
  crossProductStyling?: CrossProductStyling;

  // Product presentation
  productPresentation: ProductPresentation;

  // Text overlay guidance
  textOverlay: TextOverlaySpec;

  // Color and mood
  colorMood: ColorMoodSpec;

  // Platform-specific adjustments
  platformNotes: Record<string, string>;

  // Prompt fragments for AI generation
  promptFragments: {
    scene: string;
    subject: string;
    style: string;
    lighting: string;
    composition: string;
    styling?: string;  // Cross-product styling direction
    avoid: string[];
  };
}

export interface LayoutSpec {
  composition: "centered" | "rule_of_thirds" | "split" | "asymmetric" | "diagonal";
  productPlacement: "center" | "left_third" | "right_third" | "bottom" | "floating";
  productScale: "hero_80" | "prominent_60" | "contextual_40" | "subtle_25";
  negativeSpace: "minimal" | "balanced" | "generous";
  textZone: "top" | "bottom" | "left" | "right" | "center" | "overlay";
  safeZones: {
    top: number;    // percentage to keep clear
    bottom: number;
    left: number;
    right: number;
  };
}

export interface ModelDirection {
  demographic: {
    ageRange: string;
    gender: "female" | "male" | "unisex" | "any";
    ethnicity: "diverse" | "specific" | "any";
  };
  expression: string;
  pose: string;
  action: string;
  setting: string;
  wardrobe: string;
  props: string[];
  // Specific model persona for brand recognition (when assigned)
  modelDescription?: string;  // Full physical description for prompt
  modelName?: string;  // Internal reference name
}

export interface ProductPresentation {
  angle: "front" | "three_quarter" | "side" | "top_down" | "in_use" | "held";
  focus: "full_product" | "detail_feature" | "in_context" | "scale_reference";
  lighting: "studio_soft" | "studio_dramatic" | "natural_daylight" | "golden_hour" | "moody";
  background: BackgroundSpec;
  shadows: "none" | "soft_drop" | "hard_cast" | "natural";
}

export interface BackgroundSpec {
  type: "solid" | "gradient" | "lifestyle" | "abstract" | "contextual";
  description: string;
  colorSuggestion?: string;
}

export interface TextOverlaySpec {
  hasText: boolean;
  primaryText?: {
    content: string;
    placement: "top" | "bottom" | "center";
    style: "bold_sans" | "elegant_serif" | "casual_script" | "modern_minimal";
    maxWords: number;
  };
  secondaryText?: {
    content: string;
    placement: string;
  };
  ctaButton?: {
    text: string;
    style: "solid" | "outline" | "text_only";
    placement: string;
  };
  priceTag?: {
    format: "badge" | "inline" | "struck_through";
    placement: string;
  };
}

export interface ColorMoodSpec {
  dominantMood: string;
  colorPalette: {
    primary: string;
    secondary: string;
    accent: string;
    background: string;
  };
  contrast: "high" | "medium" | "low";
  saturation: "vibrant" | "muted" | "natural";
  temperature: "warm" | "cool" | "neutral";
}

// =============================================================================
// UNIQUE MODEL PERSONAS PER STORE - Each store has its own 3 models per gender
// =============================================================================

export interface ModelPersona {
  id: string;
  gender: "female" | "male";
  name: string;  // Internal reference name
  description: string;  // Full description for prompt
  ageRange: string;
  vibe: string;  // e.g., "sophisticated", "casual", "athletic"
  bestFor: string[];  // Product categories this model suits
}

/**
 * Model attribute pools for generating unique combinations per store
 * Each store gets a unique combination of these attributes
 */
const SKIN_TONES = [
  "warm olive skin",
  "rich dark skin with golden undertones",
  "fair porcelain skin",
  "warm caramel skin",
  "sun-kissed tan skin",
  "deep ebony skin",
  "peachy fair skin with light freckles",
  "warm bronze skin",
  "cool-toned medium skin",
  "golden brown skin",
  "ivory skin with rosy cheeks",
  "deep mahogany skin",
];

const FEMALE_HAIR = [
  "long dark wavy hair past shoulders",
  "short natural curls",
  "sleek straight black hair",
  "strawberry blonde waves",
  "rich auburn hair in loose curls",
  "platinum blonde bob",
  "dark brown hair in a high bun",
  "honey blonde beachy waves",
  "jet black hair with blunt bangs",
  "chestnut brown hair, shoulder length",
  "copper red hair in soft waves",
  "dark curly hair, voluminous",
];

const MALE_HAIR = [
  "close-cropped fade haircut",
  "tousled medium-length brown hair",
  "dark hair styled neatly",
  "short textured blonde hair",
  "natural black curls, short",
  "slicked back dark hair",
  "wavy chestnut hair, medium length",
  "buzz cut, clean",
  "salt and pepper short hair",
  "sandy brown hair, side-parted",
  "thick black hair, styled back",
  "auburn hair, slightly messy",
];

const FACIAL_FEATURES = [
  "elegant bone structure, defined cheekbones",
  "strong jawline, warm eyes",
  "soft features, bright eyes",
  "angular features, piercing gaze",
  "rounded features, friendly expression",
  "sharp features, model-like proportions",
  "classic features, symmetrical face",
  "unique features, memorable look",
  "delicate features, expressive eyes",
  "bold features, commanding presence",
  "youthful features, fresh-faced",
  "mature features, distinguished look",
];

const EXPRESSIONS = [
  "confident relaxed smile",
  "bright genuine smile showing teeth",
  "subtle sophisticated smile",
  "warm approachable expression",
  "playful knowing smirk",
  "serene peaceful expression",
  "energetic enthusiastic grin",
  "cool composed look",
  "friendly inviting smile",
  "thoughtful contemplative gaze",
  "radiant joyful expression",
  "casual easy-going smile",
];

const BUILDS = [
  "athletic yet graceful build",
  "lean fit build",
  "slim athletic build",
  "toned muscular build",
  "slender elegant frame",
  "average healthy build",
  "petite graceful frame",
  "tall statuesque figure",
  "athletic strong build",
  "lithe dancer's build",
  "naturally slim build",
  "fit active build",
];

const VIBES = [
  "sophisticated-casual",
  "energetic-authentic",
  "approachable-natural",
  "polished-confident",
  "laid-back-friendly",
  "refined-professional",
  "edgy-modern",
  "warm-inviting",
  "cool-effortless",
  "classic-timeless",
  "youthful-vibrant",
  "mature-elegant",
];

const AGE_RANGES = ["22-26", "24-28", "26-30", "28-32", "30-34", "32-36"];

const FEMALE_NAMES = ["Sofia", "Maya", "Emma", "Ava", "Zara", "Luna", "Iris", "Nadia", "Leila", "Clara", "Mila", "Aisha"];
const MALE_NAMES = ["Marcus", "Jake", "David", "Kai", "Omar", "Leo", "Finn", "Andre", "Noah", "Ethan", "Malik", "James"];

/**
 * Generate a deterministic hash from a string (for consistent model generation)
 */
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash);
}

/**
 * Generate 3 unique models for a store (per gender)
 * Each store gets completely unique models - no overlap with other stores
 */
function generateStoreModels(storeId: string, gender: "female" | "male"): ModelPersona[] {
  const baseHash = hashString(storeId + gender);
  const hairPool = gender === "female" ? FEMALE_HAIR : MALE_HAIR;
  const namePool = gender === "female" ? FEMALE_NAMES : MALE_NAMES;

  const models: ModelPersona[] = [];

  for (let i = 0; i < 3; i++) {
    // Use different offsets for each model to ensure variety
    const modelHash = hashString(storeId + gender + i.toString());

    const skinIndex = (baseHash + i * 3) % SKIN_TONES.length;
    const hairIndex = (modelHash) % hairPool.length;
    const featuresIndex = (baseHash + modelHash + i) % FACIAL_FEATURES.length;
    const expressionIndex = (modelHash + i * 2) % EXPRESSIONS.length;
    const buildIndex = (baseHash + i) % BUILDS.length;
    const vibeIndex = (modelHash + i) % VIBES.length;
    const ageIndex = (baseHash + modelHash) % AGE_RANGES.length;
    const nameIndex = (baseHash + i * 4) % namePool.length;

    const ageRange = AGE_RANGES[ageIndex];
    const ageMid = parseInt(ageRange.split("-")[0]) + 2;

    const description = gender === "female"
      ? `Woman in her ${ageMid < 28 ? "mid" : ageMid < 32 ? "late" : "early"}-${Math.floor(ageMid / 10) * 10}s with ${SKIN_TONES[skinIndex]}, ${hairPool[hairIndex]}, ${FACIAL_FEATURES[featuresIndex]}, ${EXPRESSIONS[expressionIndex]}, ${BUILDS[buildIndex]}`
      : `Man in his ${ageMid < 28 ? "mid" : ageMid < 32 ? "late" : "early"}-${Math.floor(ageMid / 10) * 10}s with ${SKIN_TONES[skinIndex]}, ${hairPool[hairIndex]}, ${FACIAL_FEATURES[featuresIndex]}, ${EXPRESSIONS[expressionIndex]}, ${BUILDS[buildIndex]}`;

    models.push({
      id: `${storeId}-${gender}-${i}`,
      gender,
      name: namePool[nameIndex],
      description,
      ageRange,
      vibe: VIBES[vibeIndex],
      bestFor: ["fashion", "beauty", "lifestyle", "accessories"],
    });
  }

  return models;
}

// Cache generated models per store to avoid regenerating
const storeModelCache = new Map<string, { female: ModelPersona[]; male: ModelPersona[] }>();

/**
 * Get all model personas for a store (cached)
 *
 * IMPORTANT: Each store has its OWN UNIQUE 3 models per gender.
 * No two stores share the same models - this ensures brand uniqueness.
 */
export function getStoreModels(storeId: string): { female: ModelPersona[]; male: ModelPersona[] } {
  const cacheKey = storeId;

  if (!storeModelCache.has(cacheKey)) {
    const female = generateStoreModels(storeId, "female");
    const male = generateStoreModels(storeId, "male");

    storeModelCache.set(cacheKey, { female, male });

    console.log(`[CreativeDirector] Generated unique models for store ${storeId}:`);
    console.log(`  Female: ${female.map(m => m.name).join(", ")}`);
    console.log(`  Male: ${male.map(m => m.name).join(", ")}`);
  }

  return storeModelCache.get(cacheKey)!;
}

/**
 * Select a model persona for an ad
 *
 * Strategy:
 * 1. If a winning model is specified, use it (stick with what works)
 * 2. Otherwise, rotate through models for A/B testing
 *
 * @param gender - Target gender for the ad
 * @param storeId - Store ID (determines unique model pool)
 * @param adIndex - Ad number for rotation
 * @param winningModelId - Optional: ID of the current winning model to prioritize
 */
export function selectModelPersona(
  gender: "female" | "male",
  storeId: string,
  adIndex: number = 0,
  winningModelId?: string
): ModelPersona {
  const storeModels = getStoreModels(storeId);
  const models = gender === "female" ? storeModels.female : storeModels.male;

  // If we have a winning model, use it 70% of the time, A/B test 30%
  if (winningModelId) {
    const winningModel = models.find(m => m.id === winningModelId);
    if (winningModel) {
      // Use winning model 70% of the time
      const shouldUseWinner = (adIndex % 10) < 7;
      if (shouldUseWinner) {
        console.log(`[CreativeDirector] Using winning model: ${winningModel.name} (${winningModel.id})`);
        return winningModel;
      }
      // A/B test with other models 30% of the time
      const otherModels = models.filter(m => m.id !== winningModelId);
      const testIndex = Math.floor(adIndex / 10) % otherModels.length;
      const testModel = otherModels[testIndex];
      console.log(`[CreativeDirector] A/B testing model: ${testModel.name} vs winner ${winningModel.name}`);
      return testModel;
    }
  }

  // No winning model yet - rotate through all 3 for testing
  const modelIndex = adIndex % models.length;
  const selected = models[modelIndex];

  console.log(`[CreativeDirector] Selected model for store ${storeId}: ${selected.name} (${selected.gender}) - ad #${adIndex}`);

  return selected;
}

// =============================================================================
// CATALOGUE-AWARE CROSS-PRODUCT STYLING
// =============================================================================

export interface CatalogueProduct {
  id: string;
  title: string;
  category: ProductCategory;
  subcategory?: string;  // e.g., "jeans", "t-shirt", "sneakers"
  price?: number;
  imageUrl?: string;
  tags?: string[];
}

export interface CrossProductStyling {
  enabled: boolean;
  heroProduct: {
    id: string;
    title: string;
    category: ProductCategory;
  };
  styledWith: Array<{
    product: CatalogueProduct;
    role: "complementary" | "accessory" | "base_layer" | "outerwear" | "footwear";
    visibility: "prominent" | "subtle" | "background";
    stylingNote: string;
  }>;
  copySuggestions: {
    subtleReference?: string;  // "styled with our Slim Fit Jeans"
    fullOutfitCta?: string;    // "Shop the complete look"
    bundleValue?: string;      // "Complete outfit: $XXX"
  };
  catalogueGaps: string[];  // What's missing that could improve styling
}

// Category compatibility matrix for cross-product styling
const CATEGORY_COMPLEMENTS: Record<string, {
  needs: string[];        // What categories complement this
  pairs_with: string[];   // Specific subcategories that work well
  avoid: string[];        // What to avoid pairing
}> = {
  // Fashion - Tops
  "jacket": {
    needs: ["pants", "shirt", "footwear"],
    pairs_with: ["jeans", "pants", "shorts", "shirt", "t-shirt", "sweater", "sneakers", "boots", "chinos"],
    avoid: ["another_jacket", "coat"],
  },
  "coat": {
    needs: ["pants", "top", "footwear"],
    pairs_with: ["jeans", "pants", "sweater", "boots", "dress_pants"],
    avoid: ["jacket", "another_coat"],
  },
  "shirt": {
    needs: ["pants", "footwear"],
    pairs_with: ["jeans", "pants", "shorts", "jacket", "chinos", "dress_pants", "sneakers", "loafers"],
    avoid: ["another_shirt"],
  },
  "blouse": {
    needs: ["bottom", "footwear"],
    pairs_with: ["skirt", "pants", "dress_pants", "jeans", "heels", "flats"],
    avoid: ["another_blouse"],
  },
  "sweater": {
    needs: ["pants", "footwear"],
    pairs_with: ["jeans", "pants", "chinos", "sneakers", "boots"],
    avoid: ["another_sweater", "hoodie"],
  },
  "hoodie": {
    needs: ["pants", "footwear"],
    pairs_with: ["joggers", "jeans", "pants", "shorts", "sneakers"],
    avoid: ["sweater", "blazer"],
  },
  "t-shirt": {
    needs: ["pants", "footwear"],
    pairs_with: ["jeans", "pants", "shorts", "sneakers", "chinos"],
    avoid: ["another_t-shirt"],
  },

  // Fashion - Bottoms
  "shorts": {
    needs: ["top", "footwear"],
    pairs_with: ["t-shirt", "shirt", "jacket", "tank", "polo", "sneakers", "sandals"],
    avoid: ["another_shorts", "dress_pants"],
  },
  "jeans": {
    needs: ["top", "footwear"],
    pairs_with: ["t-shirt", "shirt", "jacket", "sweater", "hoodie", "sneakers", "boots"],
    avoid: ["another_jeans", "dress_pants"],
  },
  "pants": {
    needs: ["top", "footwear"],
    pairs_with: ["shirt", "jacket", "blouse", "t-shirt", "sweater", "loafers", "heels", "sneakers"],
    avoid: ["jeans", "joggers"],
  },
  "skirt": {
    needs: ["top", "footwear"],
    pairs_with: ["blouse", "sweater", "heels", "flats", "boots"],
    avoid: ["another_skirt"],
  },
  "dress": {
    needs: ["footwear", "accessory"],
    pairs_with: ["heels", "flats", "clutch", "jewelry"],
    avoid: ["pants", "skirt"],
  },

  // Fashion - Footwear
  "sneakers": {
    needs: ["pants", "top"],
    pairs_with: ["jeans", "joggers", "t-shirt", "hoodie"],
    avoid: ["heels", "dress_shoes"],
  },
  "boots": {
    needs: ["pants", "top"],
    pairs_with: ["jeans", "jacket", "coat", "dress"],
    avoid: ["sneakers", "sandals"],
  },
  "heels": {
    needs: ["bottom", "top"],
    pairs_with: ["dress", "skirt", "dress_pants", "blouse"],
    avoid: ["sneakers", "joggers"],
  },

  // Accessories
  "jewelry": {
    needs: [],
    pairs_with: ["dress", "blouse", "evening_wear"],
    avoid: [],
  },
  "bag": {
    needs: [],
    pairs_with: ["any_outfit"],
    avoid: [],
  },
  "watch": {
    needs: [],
    pairs_with: ["any_outfit"],
    avoid: [],
  },

  // Beauty
  "skincare": {
    needs: [],
    pairs_with: ["other_skincare", "makeup"],
    avoid: [],
  },
  "makeup": {
    needs: [],
    pairs_with: ["skincare", "other_makeup"],
    avoid: [],
  },
};

/**
 * Select complementary products from catalogue for model styling
 */
export function selectComplementaryProducts(
  heroProduct: { title: string; category: ProductCategory; subcategory?: string },
  catalogue: CatalogueProduct[],
  maxItems: number = 3
): CrossProductStyling["styledWith"] {
  const heroSubcategory = heroProduct.subcategory || detectSubcategory(heroProduct.title);
  const complements = CATEGORY_COMPLEMENTS[heroSubcategory] || CATEGORY_COMPLEMENTS[heroProduct.category];

  console.log("[SelectComplementary] Hero subcategory:", heroSubcategory);
  console.log("[SelectComplementary] Complements found:", complements ? `pairs_with: ${complements.pairs_with.join(", ")}` : "NONE");

  if (!complements) {
    console.log("[SelectComplementary] No complements for subcategory:", heroSubcategory);
    return [];
  }

  const selectedProducts: CrossProductStyling["styledWith"] = [];
  const usedCategories = new Set<string>();

  // Prioritize items from "pairs_with" list
  for (const pairCategory of complements.pairs_with) {
    if (selectedProducts.length >= maxItems) break;

    const match = catalogue.find(p => {
      const pSubcat = p.subcategory || detectSubcategory(p.title);
      return (
        pSubcat === pairCategory ||
        p.title.toLowerCase().includes(pairCategory.replace("_", " "))
      ) && !usedCategories.has(pSubcat);
    });

    if (match) {
      const role = determineProductRole(match, heroProduct);
      selectedProducts.push({
        product: match,
        role,
        visibility: role === "complementary" ? "subtle" : "background",
        stylingNote: generateStylingNote(match, role),
      });
      usedCategories.add(match.subcategory || detectSubcategory(match.title));
    }
  }

  return selectedProducts;
}

/**
 * Detect subcategory from product title
 */
function detectSubcategory(title: string): string {
  const lower = title.toLowerCase();

  // Tops
  if (/jacket|blazer|bomber|denim jacket/i.test(lower)) return "jacket";
  if (/coat|trench|overcoat|parka/i.test(lower)) return "coat";
  if (/hoodie|hoody/i.test(lower)) return "hoodie";
  if (/sweater|pullover|cardigan|knit/i.test(lower)) return "sweater";
  if (/shirt|button.?down|oxford/i.test(lower)) return "shirt";
  if (/blouse/i.test(lower)) return "blouse";
  if (/t-?shirt|tee/i.test(lower)) return "t-shirt";
  if (/top|tank|cami/i.test(lower)) return "top";

  // Bottoms
  if (/jeans|denim/i.test(lower)) return "jeans";
  if (/jogger|sweatpant|track/i.test(lower)) return "joggers";
  if (/chino|khaki/i.test(lower)) return "chinos";
  if (/pants?|trouser|slacks/i.test(lower)) return "pants";
  if (/skirt/i.test(lower)) return "skirt";
  if (/shorts/i.test(lower)) return "shorts";
  if (/dress(?!.*(shirt|pants))/i.test(lower)) return "dress";

  // Footwear
  if (/sneaker|trainer|running shoe/i.test(lower)) return "sneakers";
  if (/boot|bootie/i.test(lower)) return "boots";
  if (/heel|pump|stiletto/i.test(lower)) return "heels";
  if (/loafer|oxford|derby|brogue/i.test(lower)) return "dress_shoes";
  if (/sandal|slide|flip/i.test(lower)) return "sandals";
  if (/flat|ballet/i.test(lower)) return "flats";

  // Accessories
  if (/necklace|bracelet|ring|earring|jewelry/i.test(lower)) return "jewelry";
  if (/watch/i.test(lower)) return "watch";
  if (/bag|purse|tote|clutch|backpack/i.test(lower)) return "bag";
  if (/belt/i.test(lower)) return "belt";
  if (/hat|cap|beanie/i.test(lower)) return "hat";
  if (/scarf/i.test(lower)) return "scarf";
  if (/sunglasses|glasses/i.test(lower)) return "sunglasses";

  return "other";
}

/**
 * Determine the role of a complementary product
 */
function determineProductRole(
  product: CatalogueProduct,
  heroProduct: { title: string; category: ProductCategory }
): CrossProductStyling["styledWith"][0]["role"] {
  const subcat = product.subcategory || detectSubcategory(product.title);

  if (["sneakers", "boots", "heels", "flats", "sandals", "loafers"].includes(subcat)) {
    return "footwear";
  }
  if (["jacket", "coat", "blazer"].includes(subcat)) {
    return "outerwear";
  }
  if (["t-shirt", "tank", "cami"].includes(subcat)) {
    return "base_layer";
  }
  if (["jewelry", "watch", "bag", "belt", "hat", "scarf", "sunglasses"].includes(subcat)) {
    return "accessory";
  }

  return "complementary";
}

/**
 * Generate styling note for a complementary product
 */
function generateStylingNote(
  product: CatalogueProduct,
  role: CrossProductStyling["styledWith"][0]["role"]
): string {
  const notes: Record<typeof role, string> = {
    footwear: `Feet wearing ${product.title} - visible but not focal`,
    outerwear: `${product.title} worn open/unbuttoned to show hero product`,
    base_layer: `${product.title} visible underneath hero product`,
    accessory: `${product.title} as subtle accent, not competing with hero`,
    complementary: `${product.title} styled naturally with hero product`,
  };
  return notes[role];
}

/**
 * Generate copy suggestions that reference styled products
 */
function generateCopySuggestions(
  heroProduct: { title: string; price?: number },
  styledWith: CrossProductStyling["styledWith"]
): CrossProductStyling["copySuggestions"] {
  if (styledWith.length === 0) {
    return {};
  }

  // Pick the most prominent complementary item for subtle reference
  const prominentItem = styledWith.find(s => s.visibility === "subtle") || styledWith[0];

  // Calculate bundle value if prices available
  let bundleValue: string | undefined;
  const heroPrice = heroProduct.price || 0;
  const totalPrice = styledWith.reduce((sum, s) => sum + (s.product.price || 0), heroPrice);
  if (totalPrice > heroPrice) {
    bundleValue = `Complete the look: $${totalPrice.toFixed(0)}`;
  }

  return {
    subtleReference: `Styled with our ${prominentItem.product.title}`,
    fullOutfitCta: styledWith.length >= 2 ? "Shop the complete look →" : undefined,
    bundleValue,
  };
}

/**
 * Identify gaps in catalogue that would improve styling
 */
function identifyCatalogueGaps(
  heroProduct: { title: string; category: ProductCategory; subcategory?: string },
  catalogue: CatalogueProduct[],
  styledWith: CrossProductStyling["styledWith"]
): string[] {
  const gaps: string[] = [];
  const heroSubcategory = heroProduct.subcategory || detectSubcategory(heroProduct.title);
  const complements = CATEGORY_COMPLEMENTS[heroSubcategory] || CATEGORY_COMPLEMENTS[heroProduct.category];

  if (!complements) return gaps;

  const styledCategories = new Set(styledWith.map(s => s.product.subcategory || detectSubcategory(s.product.title)));

  // Check what's needed but missing
  for (const needed of complements.needs) {
    const hasCategory = catalogue.some(p => {
      const pSubcat = p.subcategory || detectSubcategory(p.title);
      return pSubcat === needed || complements.pairs_with.some(pw => pSubcat === pw);
    });

    if (!hasCategory) {
      gaps.push(`Missing ${needed} - would complete the outfit styling`);
    }
  }

  // If no footwear in catalogue for fashion items
  if (heroProduct.category === "fashion" && !catalogue.some(p =>
    ["sneakers", "boots", "heels", "flats", "sandals", "loafers"].includes(
      p.subcategory || detectSubcategory(p.title)
    )
  )) {
    gaps.push("No footwear in catalogue - model feet will use generic styling");
  }

  return gaps;
}

/**
 * Build complete cross-product styling specification
 */
export function buildCrossProductStyling(
  heroProduct: { id: string; title: string; category: ProductCategory; price?: number },
  catalogue: CatalogueProduct[] | undefined
): CrossProductStyling {
  console.log("[CrossProductStyling] Building for hero:", heroProduct.title);
  console.log("[CrossProductStyling] Catalogue provided:", catalogue?.length || 0, "items");
  if (catalogue && catalogue.length > 0) {
    console.log("[CrossProductStyling] Catalogue items:", catalogue.map(p => `${p.title} (${p.subcategory || 'unknown'})`).join(", "));
  }

  // If no catalogue provided
  if (!catalogue || catalogue.length === 0) {
    console.log("[CrossProductStyling] No catalogue - disabled");
    return {
      enabled: false,
      heroProduct: {
        id: heroProduct.id,
        title: heroProduct.title,
        category: heroProduct.category,
      },
      styledWith: [],
      copySuggestions: {},
      catalogueGaps: [
        "No product catalogue provided - using generic complementary styling",
        "Connect your full product catalogue to enable cross-product outfit styling",
      ],
    };
  }

  // Filter out the hero product from catalogue
  const availableCatalogue = catalogue.filter(p => p.id !== heroProduct.id);

  // Select complementary products
  const styledWith = selectComplementaryProducts(
    heroProduct,
    availableCatalogue,
    3 // Max 3 complementary items
  );

  // Generate copy suggestions
  const copySuggestions = generateCopySuggestions(heroProduct, styledWith);

  // Identify gaps
  const catalogueGaps = identifyCatalogueGaps(heroProduct, availableCatalogue, styledWith);

  return {
    enabled: styledWith.length > 0,
    heroProduct: {
      id: heroProduct.id,
      title: heroProduct.title,
      category: heroProduct.category,
    },
    styledWith,
    copySuggestions,
    catalogueGaps,
  };
}

// =============================================================================
// CREATIVE FORMAT DEFINITIONS
// =============================================================================

const FORMAT_DEFINITIONS: Record<CreativeFormat, {
  name: string;
  description: string;
  bestFor: string[];
  avoid: string[];
  defaultLayout: Partial<LayoutSpec>;
}> = {
  product_hero: {
    name: "Product Hero",
    description: "Hero product shot on clean or lifestyle background with product as clear star",
    bestFor: ["new_arrivals", "feature_highlights", "direct_response", "high_aov", "tech", "gadgets"],
    avoid: ["fashion_without_model", "experiential_products"],
    defaultLayout: {
      composition: "centered",
      productPlacement: "center",
      productScale: "hero_80",
      negativeSpace: "balanced",
      textZone: "bottom",
    },
  },
  model_lifestyle: {
    name: "Model/Lifestyle",
    description: "Product worn, used, or experienced by a model in aspirational setting",
    bestFor: ["fashion", "beauty", "fitness", "jewelry", "accessories", "aspirational_brands"],
    avoid: ["tech_specs", "complex_products", "b2b"],
    defaultLayout: {
      composition: "rule_of_thirds",
      productPlacement: "left_third",
      productScale: "contextual_40",
      negativeSpace: "minimal",
      textZone: "right",
    },
  },
  promotion_focused: {
    name: "Promotion Focused",
    description: "Price, discount, or offer as the visual hero with urgency elements",
    bestFor: ["black_friday", "flash_sales", "seasonal_events", "clearance", "limited_time"],
    avoid: ["luxury_brands", "brand_building", "awareness_campaigns"],
    defaultLayout: {
      composition: "asymmetric",
      productPlacement: "right_third",
      productScale: "prominent_60",
      negativeSpace: "minimal",
      textZone: "left",
    },
  },
  ugc_style: {
    name: "UGC Style",
    description: "Raw, authentic, lo-fi aesthetic with phone-shot feel",
    bestFor: ["trust_building", "cold_traffic", "tiktok", "instagram_reels", "relatable_products"],
    avoid: ["luxury", "premium_positioning", "formal_brands"],
    defaultLayout: {
      composition: "asymmetric",
      productPlacement: "center",
      productScale: "contextual_40",
      negativeSpace: "minimal",
      textZone: "overlay",
    },
  },
  before_after: {
    name: "Before/After",
    description: "Split layout or sequential visual storytelling showing transformation",
    bestFor: ["skincare", "fitness", "home_improvement", "cleaning", "organization"],
    avoid: ["fashion", "one_time_use", "non_transformational"],
    defaultLayout: {
      composition: "split",
      productPlacement: "center",
      productScale: "prominent_60",
      negativeSpace: "balanced",
      textZone: "top",
    },
  },
  social_proof: {
    name: "Social Proof",
    description: "Review, rating, or testimonial as visual centerpiece",
    bestFor: ["retargeting", "consideration_stage", "high_review_count", "trust_needed"],
    avoid: ["new_products", "no_reviews", "cold_traffic"],
    defaultLayout: {
      composition: "centered",
      productPlacement: "bottom",
      productScale: "subtle_25",
      negativeSpace: "generous",
      textZone: "center",
    },
  },
};

// =============================================================================
// MODEL DIRECTION PRESETS
// =============================================================================

const MODEL_PRESETS: Record<string, Partial<ModelDirection>> = {
  fashion_editorial: {
    expression: "confident, editorial gaze, slight smile",
    pose: "dynamic fashion pose, weight on one hip",
    setting: "urban street, studio, or architectural background",
    wardrobe: "styled outfit featuring the product as hero piece",
  },
  beauty_glow: {
    expression: "serene, glowing skin, natural smile",
    pose: "close-up or three-quarter, hand near face",
    setting: "bright bathroom, vanity, or soft studio light",
    wardrobe: "minimal, hair pulled back to show face",
  },
  fitness_active: {
    expression: "determined, energized, mid-action",
    pose: "dynamic movement, athletic stance",
    setting: "gym, outdoor trail, yoga studio",
    wardrobe: "athletic wear, product visible in use",
  },
  lifestyle_casual: {
    expression: "relaxed, genuine smile, approachable",
    pose: "natural, candid moment",
    setting: "home, cafe, park, everyday environment",
    wardrobe: "casual, relatable, styled but not overdone",
  },
  luxury_aspirational: {
    expression: "sophisticated, subtle confidence",
    pose: "elegant, refined posture",
    setting: "high-end interior, travel destination, architectural",
    wardrobe: "polished, premium materials visible",
  },
  ugc_authentic: {
    expression: "genuine reaction, excitement or satisfaction",
    pose: "holding product toward camera, selfie angle",
    setting: "real home, bedroom, bathroom mirror",
    wardrobe: "everyday clothes, relatable",
  },
};

// =============================================================================
// CORE FUNCTIONS
// =============================================================================

/**
 * Generate a complete creative brief for a product ad
 */
export function generateCreativeBrief(input: {
  // Product info
  productId?: string;
  productTitle: string;
  productDescription?: string;
  productCategory?: ProductCategory;
  price?: number;
  currency?: string;
  productImageUrl?: string;

  // Brand context
  brandTone?: BrandTone;
  brandColors?: { primary: string; secondary: string; accent: string; background?: string };

  // Campaign context
  objective?: CampaignObjective;
  funnelStage?: FunnelStage;
  platform?: "meta_feed" | "meta_stories" | "tiktok" | "instagram_reels";

  // Promotion context (if applicable)
  promotion?: {
    type: "percentage" | "fixed" | "bogo" | "free_shipping";
    value: string;
    deadline?: string;
  };

  // Seasonal context
  seasonalEvent?: string;

  // Override format
  forceFormat?: CreativeFormat;

  // Ad copy (for text overlay)
  headline?: string;
  cta?: string;

  // Cross-product styling (catalogue-aware)
  catalogue?: CatalogueProduct[];

  // Model selection (each store has unique models)
  storeId?: string;
  adIndex?: number;  // Used to rotate through models
  winningModelId?: string;  // Prioritize winning model if known (deprecated, use winningModels)
  winningModels?: { female: string | null; male: string | null }; // Both winning models
}): CreativeBrief {
  const {
    productId,
    productTitle,
    productDescription = "",
    price,
    currency = "USD",
    platform = "meta_feed",
    objective = "conversion",
    funnelStage = "cold",
    promotion,
    seasonalEvent,
    forceFormat,
    headline,
    cta,
    catalogue,
    storeId = "default",
    adIndex = 0,
    winningModelId,
    winningModels,
  } = input;

  // Calculate Creative Intelligence scores
  const ciScores = calculateCreativeIntelligence(productTitle, productDescription, price);

  // Detect product category
  const category = input.productCategory || detectCategory(productTitle, productDescription);

  // Detect brand tone
  const brandTone = input.brandTone || detectBrandTone(productTitle, productDescription);

  // Detect target audience
  const audience = detectAudience({ title: productTitle, description: productDescription });

  // Select creative format
  const creativeFormat = forceFormat || selectCreativeFormat({
    ciScores,
    category,
    brandTone,
    objective,
    funnelStage,
    platform,
    hasPromotion: !!promotion,
    seasonalEvent,
  });

  const formatDef = FORMAT_DEFINITIONS[creativeFormat];

  // Generate visual concept
  const visualConcept = generateVisualConcept({
    format: creativeFormat,
    category,
    brandTone,
    productTitle,
    ciScores,
  });

  // Build layout spec
  const layout = buildLayoutSpec({
    format: creativeFormat,
    platform,
    hasPromotion: !!promotion,
  });

  // Generate model direction if applicable
  // Select a specific model persona for brand recognition consistency
  let modelPersona: ModelPersona | undefined;
  if (needsModel(creativeFormat, category, ciScores)) {
    // Determine target gender from audience detection or product context
    const targetGender = audience.gender === "female" || audience.gender === "male"
      ? audience.gender
      : "female"; // Default to female if unisex/any

    // Get the appropriate winning model based on gender
    const effectiveWinningModelId = winningModelId ||
      (winningModels ? (targetGender === "female" ? winningModels.female : winningModels.male) : null) ||
      undefined;

    // Select from the store's unique set of 3 models
    modelPersona = selectModelPersona(targetGender, storeId, adIndex, effectiveWinningModelId || undefined);
  }

  const modelDirection = needsModel(creativeFormat, category, ciScores)
    ? generateModelDirection({ category, brandTone, audience, ciScores, modelPersona })
    : undefined;

  // Build cross-product styling if catalogue is provided
  // (used whenever we have a model, regardless of creative format)
  let crossProductStyling: CrossProductStyling | undefined;
  if (catalogue && catalogue.length > 0) {
    crossProductStyling = buildCrossProductStyling(
      {
        id: productId || "hero",
        title: productTitle,
        category,
        price,
      },
      catalogue
    );

    if (crossProductStyling.enabled) {
      console.log(`[CreativeDirector] Cross-product styling enabled with ${crossProductStyling.styledWith.length} items`);
      crossProductStyling.styledWith.forEach(s => {
        console.log(`  - ${s.role}: ${s.product.title} (${s.visibility})`);
      });
    } else if (crossProductStyling.catalogueGaps.length > 0) {
      console.log(`[CreativeDirector] Cross-product styling gaps: ${crossProductStyling.catalogueGaps.join(", ")}`);
    }
  }

  // Build product presentation
  const productPresentation = buildProductPresentation({
    format: creativeFormat,
    category,
    brandTone,
    ciScores,
  });

  // Build text overlay spec
  const textOverlay = buildTextOverlay({
    headline,
    cta,
    promotion,
    format: creativeFormat,
    platform,
  });

  // Build color mood
  const colorMood = buildColorMood({
    brandTone,
    brandColors: input.brandColors,
    category,
    price,
    seasonalEvent,
  });

  // Platform-specific notes
  const platformNotes = generatePlatformNotes(platform, creativeFormat);

  // Generate prompt fragments for AI (including styling direction)
  const promptFragments = generatePromptFragments({
    format: creativeFormat,
    visualConcept,
    productTitle,
    category,
    brandTone,
    modelDirection,
    productPresentation,
    colorMood,
    crossProductStyling,
  });

  return {
    creativeFormat,
    formatReason: `Selected ${formatDef.name} because: ${getFormatReason(creativeFormat, { category, objective, funnelStage, ciScores })}`,
    visualConcept,
    layout,
    modelDirection,
    crossProductStyling,
    productPresentation,
    textOverlay,
    colorMood,
    platformNotes,
    promptFragments,
  };
}

// =============================================================================
// FORMAT SELECTION
// =============================================================================

function selectCreativeFormat(context: {
  ciScores: ProductCreativeIntelligence;
  category: ProductCategory;
  brandTone: BrandTone;
  objective: CampaignObjective;
  funnelStage: FunnelStage;
  platform: string;
  hasPromotion: boolean;
  seasonalEvent?: string;
}): CreativeFormat {
  const { ciScores, category, brandTone, objective, funnelStage, platform, hasPromotion, seasonalEvent } = context;

  // Promotion override - if there's a sale, often best to lead with it
  if (hasPromotion && (seasonalEvent === "black_friday" || seasonalEvent === "cyber_monday")) {
    return "promotion_focused";
  }

  // TikTok strongly favors UGC
  if (platform === "tiktok" || platform === "instagram_reels") {
    if (brandTone !== "luxury" && ciScores.ugcScore >= 50) {
      return "ugc_style";
    }
  }

  // Social proof for retargeting
  if (funnelStage === "warm" || funnelStage === "hot") {
    if (objective === "conversion") {
      return "social_proof";
    }
  }

  // Fashion/beauty/sports strongly favor model shots
  const modelCategories: ProductCategory[] = ["fashion", "beauty", "sports", "jewelry"];
  if (modelCategories.includes(category) && ciScores.humanScore >= 50) {
    return "model_lifestyle";
  }

  // Transformational products
  const transformationCategories: ProductCategory[] = ["beauty", "sports", "home"];
  if (transformationCategories.includes(category) && ciScores.sceneScore >= 60) {
    // Check if product has transformation potential
    const transformKeywords = /before|after|transform|results|change|improve|fix|solution/i;
    if (transformKeywords.test(context.category)) {
      return "before_after";
    }
  }

  // Specs-heavy products get clean product hero
  if (ciScores.specsScore >= 70) {
    return "product_hero";
  }

  // High UGC score + cold traffic = UGC style
  if (ciScores.ugcScore >= 65 && funnelStage === "cold") {
    return "ugc_style";
  }

  // Default based on human score
  if (ciScores.humanScore >= 60) {
    return "model_lifestyle";
  }

  return "product_hero";
}

function getFormatReason(
  format: CreativeFormat,
  context: { category: ProductCategory; objective: CampaignObjective; funnelStage: FunnelStage; ciScores: ProductCreativeIntelligence }
): string {
  const reasons: Record<CreativeFormat, string> = {
    product_hero: `High specs score (${context.ciScores.specsScore}) suggests product features should be the hero`,
    model_lifestyle: `${context.category} category with human score ${context.ciScores.humanScore} benefits from lifestyle context`,
    promotion_focused: "Active promotion should be the visual centerpiece to drive urgency",
    ugc_style: `UGC score ${context.ciScores.ugcScore} + ${context.funnelStage} traffic = authentic content performs better`,
    before_after: "Transformational product benefits from showing results",
    social_proof: `${context.funnelStage} funnel stage + ${context.objective} objective = social proof builds trust`,
  };
  return reasons[format];
}

// =============================================================================
// VISUAL CONCEPT GENERATION
// =============================================================================

function generateVisualConcept(context: {
  format: CreativeFormat;
  category: ProductCategory;
  brandTone: BrandTone;
  productTitle: string;
  ciScores: ProductCreativeIntelligence;
}): string {
  const { format, category, brandTone, productTitle } = context;

  const conceptTemplates: Record<CreativeFormat, (cat: ProductCategory, tone: BrandTone, title: string) => string> = {
    product_hero: (cat, tone, title) => {
      if (tone === "luxury") return `Elegant ${title} floating against deep, rich background with dramatic studio lighting`;
      if (tone === "minimal") return `Clean, minimalist ${title} centered on pure white with soft shadows`;
      if (cat === "tech") return `Modern ${title} at dynamic angle showing key features, gradient tech background`;
      return `${title} as hero with lifestyle-contextual background suggesting its natural environment`;
    },
    model_lifestyle: (cat, tone, title) => {
      if (cat === "fashion") return `Confident model wearing ${title} in urban setting, editorial fashion photography style`;
      if (cat === "beauty") return `Close-up of model with radiant skin using ${title}, soft natural lighting`;
      if (cat === "sports") return `Athletic model mid-workout with ${title}, energetic and aspirational`;
      return `Real person naturally using ${title} in authentic everyday moment`;
    },
    promotion_focused: (cat, tone, title) => {
      return `Bold sale graphic with ${title} product shot, prominent discount badge, urgency-driving design`;
    },
    ugc_style: (cat, tone, title) => {
      return `Authentic phone-shot of real person discovering ${title}, genuine reaction, relatable setting`;
    },
    before_after: (cat, tone, title) => {
      return `Split-screen transformation showing dramatic results from using ${title}`;
    },
    social_proof: (cat, tone, title) => {
      return `5-star review highlight with ${title} product subtly featured, trust-building testimonial focus`;
    },
  };

  return conceptTemplates[format](category, brandTone, productTitle);
}

// =============================================================================
// LAYOUT SPECIFICATION
// =============================================================================

function buildLayoutSpec(context: {
  format: CreativeFormat;
  platform: string;
  hasPromotion: boolean;
}): LayoutSpec {
  const { format, platform, hasPromotion } = context;
  const baseLayout = FORMAT_DEFINITIONS[format].defaultLayout;

  // Platform-specific safe zones
  const safeZones = platform === "meta_stories" || platform === "tiktok"
    ? { top: 15, bottom: 20, left: 5, right: 5 }  // Stories have UI overlays
    : { top: 5, bottom: 15, left: 5, right: 5 };   // Feed has less overlay

  return {
    composition: baseLayout.composition || "rule_of_thirds",
    productPlacement: baseLayout.productPlacement || "center",
    productScale: hasPromotion ? "prominent_60" : (baseLayout.productScale || "hero_80"),
    negativeSpace: baseLayout.negativeSpace || "balanced",
    textZone: baseLayout.textZone || "bottom",
    safeZones,
  };
}

// =============================================================================
// MODEL DIRECTION
// =============================================================================

function needsModel(format: CreativeFormat, category: ProductCategory, ciScores: ProductCreativeIntelligence): boolean {
  if (format === "model_lifestyle" || format === "ugc_style") return true;
  if (format === "before_after" && category === "sports") return true;

  const modelCategories: ProductCategory[] = ["fashion", "beauty", "sports", "jewelry"];
  return modelCategories.includes(category) && ciScores.humanScore >= 40;
}

function generateModelDirection(context: {
  category: ProductCategory;
  brandTone: BrandTone;
  audience: ReturnType<typeof detectAudience>;
  ciScores: ProductCreativeIntelligence;
  modelPersona?: ModelPersona;  // Selected model for brand consistency
}): ModelDirection {
  const { category, brandTone, audience, ciScores, modelPersona } = context;

  // Select preset based on category and tone
  let presetKey = "lifestyle_casual";
  if (category === "fashion" && brandTone === "luxury") presetKey = "luxury_aspirational";
  else if (category === "fashion") presetKey = "fashion_editorial";
  else if (category === "beauty") presetKey = "beauty_glow";
  else if (category === "sports") presetKey = "fitness_active";
  else if (ciScores.ugcScore >= 70) presetKey = "ugc_authentic";

  const preset = MODEL_PRESETS[presetKey];

  // If a specific model persona is provided, use their details
  // This ensures brand recognition through consistent model use
  const modelDescription = modelPersona?.description;
  const modelGender = modelPersona?.gender || audience.gender || "any";
  const modelAgeRange = modelPersona?.ageRange || audience.ageRange || "25-35";

  return {
    demographic: {
      ageRange: modelAgeRange,
      gender: modelGender,
      ethnicity: "diverse",
    },
    expression: preset.expression || "natural, approachable smile",
    pose: preset.pose || "relaxed, natural stance",
    action: preset.action || "using or wearing product naturally",
    setting: preset.setting || "lifestyle environment",
    wardrobe: preset.wardrobe || "styled but relatable",
    props: preset.props || [],
    // Store the full model description for prompt generation
    modelDescription,
    modelName: modelPersona?.name,
  };
}

// =============================================================================
// PRODUCT PRESENTATION
// =============================================================================

function buildProductPresentation(context: {
  format: CreativeFormat;
  category: ProductCategory;
  brandTone: BrandTone;
  ciScores: ProductCreativeIntelligence;
}): ProductPresentation {
  const { format, category, brandTone, ciScores } = context;

  // Determine angle
  let angle: ProductPresentation["angle"] = "three_quarter";
  if (format === "model_lifestyle") angle = "in_use";
  if (format === "ugc_style") angle = "held";
  if (ciScores.specsScore >= 70) angle = "front";

  // Determine lighting
  let lighting: ProductPresentation["lighting"] = "natural_daylight";
  if (brandTone === "luxury") lighting = "studio_dramatic";
  if (brandTone === "minimal") lighting = "studio_soft";
  if (format === "ugc_style") lighting = "natural_daylight";

  // Determine background
  let background: BackgroundSpec = {
    type: "contextual",
    description: "Lifestyle setting that naturally contextualizes the product",
  };

  if (format === "product_hero") {
    if (brandTone === "minimal") {
      background = { type: "solid", description: "Pure white or light gray", colorSuggestion: "#FFFFFF" };
    } else if (brandTone === "luxury") {
      background = { type: "solid", description: "Deep, rich color", colorSuggestion: "#1a1a2e" };
    } else {
      background = { type: "gradient", description: "Subtle gradient complementing product colors" };
    }
  }

  if (format === "ugc_style") {
    background = { type: "contextual", description: "Real home environment - bedroom, bathroom, kitchen" };
  }

  return {
    angle,
    focus: format === "product_hero" ? "full_product" : "in_context",
    lighting,
    background,
    shadows: brandTone === "minimal" ? "soft_drop" : "natural",
  };
}

// =============================================================================
// TEXT OVERLAY
// =============================================================================

function buildTextOverlay(context: {
  headline?: string;
  cta?: string;
  promotion?: { type: string; value: string; deadline?: string };
  format: CreativeFormat;
  platform: string;
}): TextOverlaySpec {
  const { headline, cta, promotion, format, platform } = context;

  // UGC style typically has minimal text
  if (format === "ugc_style") {
    return {
      hasText: false,
    };
  }

  const hasText = !!(headline || cta || promotion);

  return {
    hasText,
    primaryText: headline ? {
      content: headline,
      placement: format === "promotion_focused" ? "center" : "bottom",
      style: format === "promotion_focused" ? "bold_sans" : "modern_minimal",
      maxWords: platform.includes("stories") || platform === "tiktok" ? 5 : 8,
    } : undefined,
    ctaButton: cta ? {
      text: cta,
      style: "solid",
      placement: "bottom_center",
    } : undefined,
    priceTag: promotion ? {
      format: promotion.type === "percentage" ? "badge" : "inline",
      placement: "top_right",
    } : undefined,
  };
}

// =============================================================================
// COLOR & MOOD
// =============================================================================

function buildColorMood(context: {
  brandTone: BrandTone;
  brandColors?: { primary: string; secondary: string; accent: string };
  category: ProductCategory;
  price?: number;
  seasonalEvent?: string;
}): ColorMoodSpec {
  const { brandTone, brandColors, category, price, seasonalEvent } = context;

  // Seasonal color overrides
  if (seasonalEvent === "black_friday" || seasonalEvent === "cyber_monday") {
    return {
      dominantMood: "urgent, bold, high-energy sale",
      colorPalette: {
        primary: "#000000",
        secondary: "#FFD700",
        accent: "#FF0000",
        background: "#000000",
      },
      contrast: "high",
      saturation: "vibrant",
      temperature: "warm",
    };
  }

  if (seasonalEvent === "holiday" || seasonalEvent === "christmas") {
    return {
      dominantMood: "festive, warm, gift-giving",
      colorPalette: {
        primary: "#C41E3A",
        secondary: "#228B22",
        accent: "#FFD700",
        background: "#FFFAF0",
      },
      contrast: "medium",
      saturation: "vibrant",
      temperature: "warm",
    };
  }

  // Ensure brandColors has background if provided
  const fullBrandColors = brandColors ? {
    primary: brandColors.primary,
    secondary: brandColors.secondary,
    accent: brandColors.accent,
    background: (brandColors as { background?: string }).background || "#ffffff",
  } : undefined;

  // Brand tone based defaults
  const toneColors: Record<BrandTone, ColorMoodSpec> = {
    luxury: {
      dominantMood: "sophisticated, premium, aspirational",
      colorPalette: fullBrandColors || { primary: "#1a1a2e", secondary: "#c9b037", accent: "#ffffff", background: "#0f0f1a" },
      contrast: "high",
      saturation: "muted",
      temperature: "cool",
    },
    minimal: {
      dominantMood: "clean, modern, refined",
      colorPalette: fullBrandColors || { primary: "#000000", secondary: "#666666", accent: "#000000", background: "#ffffff" },
      contrast: "medium",
      saturation: "muted",
      temperature: "neutral",
    },
    bold: {
      dominantMood: "energetic, confident, attention-grabbing",
      colorPalette: fullBrandColors || { primary: "#FF4500", secondary: "#1a1a1a", accent: "#FFD700", background: "#ffffff" },
      contrast: "high",
      saturation: "vibrant",
      temperature: "warm",
    },
    warm_organic: {
      dominantMood: "natural, earthy, trustworthy",
      colorPalette: fullBrandColors || { primary: "#8B7355", secondary: "#D4A574", accent: "#2D5016", background: "#FDF5E6" },
      contrast: "low",
      saturation: "natural",
      temperature: "warm",
    },
    playful: {
      dominantMood: "fun, youthful, approachable",
      colorPalette: fullBrandColors || { primary: "#FF69B4", secondary: "#00CED1", accent: "#FFD700", background: "#FFF0F5" },
      contrast: "medium",
      saturation: "vibrant",
      temperature: "warm",
    },
    clinical: {
      dominantMood: "professional, scientific, trustworthy",
      colorPalette: fullBrandColors || { primary: "#0066CC", secondary: "#00A86B", accent: "#ffffff", background: "#F0F8FF" },
      contrast: "medium",
      saturation: "muted",
      temperature: "cool",
    },
  };

  return toneColors[brandTone] || toneColors.warm_organic;
}

// =============================================================================
// PLATFORM NOTES
// =============================================================================

function generatePlatformNotes(platform: string, format: CreativeFormat): Record<string, string> {
  const notes: Record<string, string> = {};

  if (platform === "meta_feed") {
    notes.aspectRatio = "1:1 square or 4:5 portrait";
    notes.textLimit = "Keep text under 20% of image for best delivery";
    notes.attention = "First 0.5s crucial - lead with strongest visual element";
  }

  if (platform === "meta_stories") {
    notes.aspectRatio = "9:16 vertical full screen";
    notes.safeZone = "Keep key elements away from top 15% and bottom 20%";
    notes.duration = "If animated, 5-15 seconds optimal";
  }

  if (platform === "tiktok" || platform === "instagram_reels") {
    notes.aspectRatio = "9:16 vertical";
    notes.aesthetic = "Native, authentic feel - avoid over-polished";
    notes.sound = "Consider how visual works with trending audio";
    notes.hook = "First frame must stop the scroll";
  }

  if (format === "ugc_style") {
    notes.authenticity = "Imperfection is a feature - avoid too-perfect lighting";
    notes.camera = "Phone-quality aesthetic, not DSLR";
  }

  return notes;
}

// =============================================================================
// PROMPT FRAGMENTS FOR AI GENERATION
// =============================================================================

function generatePromptFragments(context: {
  format: CreativeFormat;
  visualConcept: string;
  productTitle: string;
  category: ProductCategory;
  brandTone: BrandTone;
  modelDirection?: ModelDirection;
  productPresentation: ProductPresentation;
  colorMood: ColorMoodSpec;
  crossProductStyling?: CrossProductStyling;
}): CreativeBrief["promptFragments"] {
  const { format, visualConcept, productTitle, category, brandTone, modelDirection, productPresentation, colorMood, crossProductStyling } = context;

  // Scene description
  let scene = "";
  if (format === "product_hero") {
    scene = `Professional product photography studio, ${productPresentation.background.description}`;
  } else if (format === "model_lifestyle" && modelDirection) {
    scene = `${modelDirection.setting}, ${colorMood.dominantMood} atmosphere`;
  } else if (format === "ugc_style") {
    scene = "Authentic home environment, natural daylight from window, lived-in real space";
  } else {
    scene = `${category} product context, ${colorMood.dominantMood}`;
  }

  // Subject description
  let subject = productTitle;
  if (modelDirection) {
    // Use specific model persona description for brand recognition consistency
    // Each store uses the same 3 models per gender across all their ads
    if (modelDirection.modelDescription) {
      subject = `${modelDirection.modelDescription}, ${modelDirection.expression}, ${modelDirection.pose}, wearing/featuring ${productTitle}`;
      console.log(`[CreativeDirector] Using model persona: ${modelDirection.modelName || 'unnamed'}`);
    } else {
      // Fallback to generic description
      subject = `${modelDirection.demographic.ageRange} ${modelDirection.demographic.gender} model, ${modelDirection.expression}, ${modelDirection.pose}, featuring ${productTitle}`;
    }
  }

  // Style
  const styleMap: Record<BrandTone, string> = {
    luxury: "high-end commercial photography, editorial quality, dramatic lighting",
    minimal: "minimalist photography, clean lines, ample white space, Scandinavian aesthetic",
    bold: "vibrant commercial photography, high saturation, dynamic composition",
    warm_organic: "natural lifestyle photography, warm tones, organic textures",
    playful: "bright colorful photography, fun energetic, youthful vibes",
    clinical: "clean professional photography, medical/scientific aesthetic, trustworthy",
  };

  // Lighting
  const lightingDesc: Record<ProductPresentation["lighting"], string> = {
    studio_soft: "soft diffused studio lighting, gentle shadows",
    studio_dramatic: "dramatic studio lighting, strong contrast, defined shadows",
    natural_daylight: "natural window light, soft and flattering",
    golden_hour: "warm golden hour sunlight, romantic glow",
    moody: "moody atmospheric lighting, cinematic",
  };

  // Composition
  const compositionDesc = `${productPresentation.angle} angle, product fills ${getScalePercent()} of frame, ${productPresentation.focus}`;

  function getScalePercent(): string {
    const scales = { hero_80: "80%", prominent_60: "60%", contextual_40: "40%", subtle_25: "25%" };
    return scales[productPresentation.focus === "full_product" ? "hero_80" : "contextual_40"] || "60%";
  }

  // Things to avoid
  const avoid = [
    "text overlays in the image",
    "watermarks or logos",
    "cluttered backgrounds",
    "poor lighting",
    "unrealistic proportions",
  ];

  if (brandTone === "luxury") {
    avoid.push("cheap-looking materials", "cluttered compositions", "overly casual settings");
  }

  if (format === "ugc_style") {
    avoid.push("overly polished studio lighting", "perfect compositions", "professional models");
  }

  // Build cross-product styling direction for model shots
  // NOTE: We use category-level generic styling, not specific product reproduction
  // Gemini cannot reliably reproduce multiple products from images with accurate colors
  let styling: string | undefined;
  if (crossProductStyling?.enabled && crossProductStyling.styledWith.length > 0) {
    const stylingParts: string[] = [
      `CROSS-PRODUCT STYLING APPROACH:`,
      `- HERO PRODUCT (focal point): ${crossProductStyling.heroProduct.title} - MUST be reproduced exactly from reference image`,
      `- Complementary items: Use GENERIC category-appropriate basics (not specific products)`,
      ``,
      `The model's complete outfit should include:`,
    ];

    // List the ROLES of complementary items (not specific products)
    const roleDescriptions: Record<string, string> = {
      base_layer: "Simple base layer (plain t-shirt or basic top in neutral color)",
      complementary: "Classic neutral bottoms (tailored pants or dark jeans in black/navy/gray)",
      footwear: "Minimalist footwear (simple sneakers or dress shoes in neutral tones)",
      accessory: "Subtle accessories if appropriate (minimal, not distracting)",
      outerwear: "Additional layer if the hero is base/mid-layer (neutral, unobtrusive)",
    };

    for (const item of crossProductStyling.styledWith) {
      const roleDesc = roleDescriptions[item.role] || "Generic complementary item";
      stylingParts.push(`- ${item.role.toUpperCase()}: ${roleDesc}`);
    }

    stylingParts.push(``);
    stylingParts.push(`CRITICAL STYLING RULES:`);
    stylingParts.push(`1. The hero product (${crossProductStyling.heroProduct.title}) from reference image is the ONLY product that must be exact`);
    stylingParts.push(`2. All complementary items are GENERIC wardrobe basics in neutral colors`);
    stylingParts.push(`3. Complementary items exist to complete the look but should NOT draw attention`);
    stylingParts.push(`4. Use neutral colors only: white, black, gray, navy, beige - no patterns or logos`);
    stylingParts.push(`5. The complete outfit should look professionally styled but hero product is the star`);

    styling = stylingParts.join('\n');

    // Log what we're actually doing
    console.log(`[CreativeDirector] Cross-product styling: Hero product exact, ${crossProductStyling.styledWith.length} generic complementary items`);
  } else if (crossProductStyling && !crossProductStyling.enabled && modelDirection) {
    // No catalogue - suggest generic styling
    styling = `MODEL STYLING (no catalogue provided):
- Style the model with generic complementary items appropriate for the ${category} category
- Keep styling simple and neutral so hero product (${productTitle}) remains focal point
- Use neutral wardrobe basics: simple pants, basic tops, minimal footwear
- All complementary items in neutral colors (white, black, gray, navy, beige)
- NOTE: This approach uses generic basics. For cross-product upselling, connect your product catalogue`;
  }

  return {
    scene,
    subject,
    style: styleMap[brandTone] || styleMap.warm_organic,
    lighting: lightingDesc[productPresentation.lighting],
    composition: compositionDesc,
    styling,
    avoid,
  };
}

// =============================================================================
// QUICK BRIEF GENERATOR (Simplified output)
// =============================================================================

/**
 * Generate a quick, simplified creative brief for fast iteration
 */
export function generateQuickBrief(
  productTitle: string,
  productDescription: string = "",
  options: {
    platform?: string;
    objective?: CampaignObjective;
    promotion?: { value: string };
  } = {}
): {
  format: CreativeFormat;
  concept: string;
  prompt: string;
  tips: string[];
} {
  const brief = generateCreativeBrief({
    productTitle,
    productDescription,
    platform: options.platform as any || "meta_feed",
    objective: options.objective || "conversion",
    promotion: options.promotion ? { type: "percentage", value: options.promotion.value } : undefined,
  });

  const promptParts = [
    brief.promptFragments.scene,
    brief.promptFragments.subject,
    brief.promptFragments.style,
    brief.promptFragments.lighting,
    brief.promptFragments.composition,
  ];
  if (brief.promptFragments.styling) {
    promptParts.push(brief.promptFragments.styling);
  }
  const prompt = promptParts.join(". ");

  return {
    format: brief.creativeFormat,
    concept: brief.visualConcept,
    prompt,
    tips: [
      `Use ${brief.layout.composition} composition`,
      `Product at ${brief.layout.productScale.replace("_", " ")} scale`,
      brief.modelDirection ? `Model: ${brief.modelDirection.expression}` : "No model needed",
      `Mood: ${brief.colorMood.dominantMood}`,
    ],
  };
}
