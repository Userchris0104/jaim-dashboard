/**
 * Creative Director Agent — Production-Quality Ad System
 *
 * Expert ecommerce ad creative director that defines exactly how an ad image
 * should look — matching production-quality standards across all categories.
 *
 * This system creates editorial-level, professional ad creatives adapted
 * per category (fashion, jewelry, skincare, pet, tech, home, etc.)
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
// PRODUCTION-QUALITY MODEL ARCHETYPES
// =============================================================================

export type ModelArchetype =
  | "EDITORIAL_FASHION"   // High-fashion editorial models (Vogue/GQ level)
  | "WELLNESS_BEAUTY"     // Natural wellness/beauty models (glowing skin, serene)
  | "ATHLETIC_FITNESS"    // Strong, fit, energetic models (sports/activewear)
  | "LIFESTYLE_CASUAL"    // Approachable but professional (home, food, everyday)
  | "HANDS_ONLY"          // Professional hand model (product demos)
  | "NO_MODEL";           // Product-only hero shots

/**
 * Category → Model Archetype mapping
 * Determines which model archetype fits each product category
 */
const CATEGORY_MODEL_ARCHETYPE: Record<ProductCategory, ModelArchetype> = {
  fashion: "EDITORIAL_FASHION",
  jewelry: "EDITORIAL_FASHION",
  accessories: "EDITORIAL_FASHION",
  beauty: "WELLNESS_BEAUTY",
  sports: "ATHLETIC_FITNESS",
  home: "NO_MODEL",           // Mostly styled product shots
  kitchen: "NO_MODEL",
  tech: "NO_MODEL",           // Clean product shots
  electronics: "NO_MODEL",
  pet: "NO_MODEL",            // Pet is the model
  toys: "LIFESTYLE_CASUAL",
  books: "NO_MODEL",
  food: "NO_MODEL",
  health: "WELLNESS_BEAUTY",
  baby: "LIFESTYLE_CASUAL",
  automotive: "NO_MODEL",
  garden: "NO_MODEL",
  office: "NO_MODEL",
  art: "NO_MODEL",
  music: "LIFESTYLE_CASUAL",
  other: "LIFESTYLE_CASUAL",
};

// =============================================================================
// EDITORIAL-QUALITY MODEL PERSONAS
// =============================================================================

export interface ModelPersona {
  id: string;
  archetype: ModelArchetype;
  gender: "female" | "male";
  name: string;
  description: string;  // Full editorial-quality description
  ageRange: string;
  vibe: string;
  bestFor: string[];
  photographyStyle: string;  // How to photograph this model
}

/**
 * Professional Editorial Fashion Models (for fashion/jewelry/accessories)
 * Real people with natural features - NOT overly polished AI-perfect models
 */
const EDITORIAL_FASHION_MODELS: ModelPersona[] = [
  // Female Editorial Models
  {
    id: "editorial-f-1",
    archetype: "EDITORIAL_FASHION",
    gender: "female",
    name: "Aria",
    description: "Woman in her late 20s, natural olive complexion with real skin texture, dark brown eyes, dark hair in simple updo, casual confident expression, wearing the product naturally, real person not fashion model, authentic professional photo",
    ageRange: "26-30",
    vibe: "natural-confident",
    bestFor: ["fashion", "jewelry", "luxury"],
    photographyStyle: "Natural daylight photography, soft window light, authentic real person aesthetic, photorealistic with skin texture and natural imperfections"
  },
  {
    id: "editorial-f-2",
    archetype: "EDITORIAL_FASHION",
    gender: "female",
    name: "Sofia",
    description: "Woman in her mid-20s, fair skin with natural freckles and texture, warm brown eyes, wavy brown hair worn loose, friendly genuine smile, real person wearing the product, natural makeup, authentic and approachable",
    ageRange: "24-28",
    vibe: "approachable-genuine",
    bestFor: ["fashion", "jewelry", "accessories"],
    photographyStyle: "Soft natural lighting, outdoor or window light, real person photography with visible skin texture, photorealistic and unretouched aesthetic"
  },
  {
    id: "editorial-f-3",
    archetype: "EDITORIAL_FASHION",
    gender: "female",
    name: "Zara",
    description: "Woman in her early 30s, light skin with natural variations, green eyes, shoulder-length blonde hair, relaxed natural expression, real person not model, wearing product casually, authentic professional look",
    ageRange: "30-34",
    vibe: "relaxed-modern",
    bestFor: ["fashion", "jewelry", "contemporary"],
    photographyStyle: "Natural diffused light, real environment, photorealistic with pores and skin texture visible, authentic unpolished aesthetic"
  },

  // Male Editorial Models
  {
    id: "editorial-m-1",
    archetype: "EDITORIAL_FASHION",
    gender: "male",
    name: "Marcus",
    description: "Man in his late 20s, medium-tan skin with natural texture, dark eyes, short dark hair, light stubble, real person wearing the product naturally, casual confident look, authentic not posed",
    ageRange: "27-31",
    vibe: "natural-masculine",
    bestFor: ["fashion", "accessories", "menswear"],
    photographyStyle: "Natural daylight, soft shadows, real person photography with visible facial hair and skin texture, photorealistic unretouched"
  },
  {
    id: "editorial-m-2",
    archetype: "EDITORIAL_FASHION",
    gender: "male",
    name: "Kai",
    description: "Man in his mid-20s, olive skin with natural complexion, brown eyes, medium brown hair slightly tousled, friendly expression, real person not fashion model, wearing product casually, genuine natural look",
    ageRange: "25-29",
    vibe: "friendly-natural",
    bestFor: ["fashion", "casual", "accessories"],
    photographyStyle: "Soft natural window light, real environment, photorealistic with natural skin texture and imperfections, authentic everyday aesthetic"
  },
  {
    id: "editorial-m-3",
    archetype: "EDITORIAL_FASHION",
    gender: "male",
    name: "Andre",
    description: "Man in his early 30s, light skin with natural tone, blue-gray eyes, dark hair combed back, short beard, real person wearing product, mature confident expression, authentic professional look",
    ageRange: "31-35",
    vibe: "mature-professional",
    bestFor: ["professional", "watches", "premium"],
    photographyStyle: "Natural lighting with subtle shadows, real person photography, photorealistic with visible beard texture and skin detail, authentic unpolished"
  },
];

/**
 * Wellness & Beauty Models (for skincare/beauty/health)
 * Real people with natural skin - NOT perfect AI-generated faces
 */
const WELLNESS_BEAUTY_MODELS: ModelPersona[] = [
  // Female Wellness Models
  {
    id: "wellness-f-1",
    archetype: "WELLNESS_BEAUTY",
    gender: "female",
    name: "Luna",
    description: "Woman in her mid-20s with natural healthy skin texture, warm brown eyes, gentle relaxed expression, honey-blonde wavy hair, caramel skin tone with real texture and natural variations, minimal makeup, real person aesthetic",
    ageRange: "24-28",
    vibe: "natural-fresh",
    bestFor: ["skincare", "beauty", "wellness"],
    photographyStyle: "Soft natural window light, photorealistic with visible skin pores and texture, real person not retouched, authentic beauty"
  },
  {
    id: "wellness-f-2",
    archetype: "WELLNESS_BEAUTY",
    gender: "female",
    name: "Maya",
    description: "Woman in her late 20s with natural clear skin, peaceful calm expression, dark brown hair in soft waves, olive skin with natural undertones and real texture, very light natural makeup, authentic real person",
    ageRange: "27-31",
    vibe: "calm-natural",
    bestFor: ["skincare", "spa", "natural-beauty"],
    photographyStyle: "Warm natural daylight, photorealistic close-up with visible skin detail and pores, real unretouched person, authentic"
  },
  {
    id: "wellness-f-3",
    archetype: "WELLNESS_BEAUTY",
    gender: "female",
    name: "Iris",
    description: "Woman in her early 30s with mature natural skin, friendly warm smile, hazel eyes, shoulder-length auburn hair, fair skin with natural rosy tones and real texture, minimal makeup, genuine approachable look",
    ageRange: "30-34",
    vibe: "mature-natural",
    bestFor: ["mature-skin", "premium-skincare", "wellness"],
    photographyStyle: "Soft diffused natural light, photorealistic with visible fine lines and natural skin texture, real person unretouched"
  },

  // Male Wellness Models
  {
    id: "wellness-m-1",
    archetype: "WELLNESS_BEAUTY",
    gender: "male",
    name: "Leo",
    description: "Man in his late 20s with natural healthy skin, warm brown eyes, friendly expression, short neat hair, tan skin with real texture, light stubble, real person not model, genuine natural look",
    ageRange: "27-31",
    vibe: "natural-active",
    bestFor: ["men's-skincare", "grooming", "wellness"],
    photographyStyle: "Natural daylight, photorealistic with visible facial hair and skin texture, real person unretouched, authentic"
  },
];

/**
 * Athletic & Fitness Models (for sports/activewear/fitness)
 * Real active people - NOT overly muscular perfect fitness models
 */
const ATHLETIC_FITNESS_MODELS: ModelPersona[] = [
  // Female Athletic Models
  {
    id: "athletic-f-1",
    archetype: "ATHLETIC_FITNESS",
    gender: "female",
    name: "Ava",
    description: "Active woman in her mid-20s with natural fit build, dark hair in ponytail, bronze tan skin with real texture, determined expression, wearing workout clothes naturally, real athletic person not bodybuilder, authentic gym aesthetic",
    ageRange: "24-28",
    vibe: "active-natural",
    bestFor: ["activewear", "fitness", "sports"],
    photographyStyle: "Natural gym lighting or outdoor daylight, photorealistic with natural skin texture and sweat, real person working out, authentic unposed"
  },
  {
    id: "athletic-f-2",
    archetype: "ATHLETIC_FITNESS",
    gender: "female",
    name: "Mila",
    description: "Woman in her late 20s with lean natural build, long dark hair in braid, olive skin with healthy natural tone, focused calm expression, wearing athletic wear casually, real person doing yoga or light exercise, genuine natural look",
    ageRange: "26-30",
    vibe: "calm-active",
    bestFor: ["yoga", "athleisure", "wellness"],
    photographyStyle: "Soft natural outdoor light or studio daylight, photorealistic with natural skin and body, real person not perfect model, authentic"
  },

  // Male Athletic Models
  {
    id: "athletic-m-1",
    archetype: "ATHLETIC_FITNESS",
    gender: "male",
    name: "Jake",
    description: "Active man in his late 20s with natural athletic build, short dark hair, olive skin with real texture, focused expression, wearing sports clothes naturally, real gym-goer not professional athlete, authentic active lifestyle",
    ageRange: "27-31",
    vibe: "athletic-natural",
    bestFor: ["sports", "activewear", "fitness"],
    photographyStyle: "Natural gym or outdoor lighting, photorealistic with natural muscle tone and skin texture, real person exercising, authentic unretouched"
  },
  {
    id: "athletic-m-2",
    archetype: "ATHLETIC_FITNESS",
    gender: "male",
    name: "Ethan",
    description: "Man in his mid-20s with lean runner build, sandy blonde hair slightly messy, tan skin with natural tone, determined expression, wearing athletic gear casually, real active person not professional model, genuine natural athletic look",
    ageRange: "25-29",
    vibe: "runner-natural",
    bestFor: ["running", "outdoor-sports", "athleisure"],
    photographyStyle: "Natural outdoor daylight, photorealistic with natural body and skin texture, real person in motion, authentic unposed"
  },
];

/**
 * Lifestyle & Casual Models (for home, food, everyday products)
 * Real everyday people - NOT catalog models
 */
const LIFESTYLE_CASUAL_MODELS: ModelPersona[] = [
  // Female Lifestyle Models
  {
    id: "lifestyle-f-1",
    archetype: "LIFESTYLE_CASUAL",
    gender: "female",
    name: "Emma",
    description: "Woman in her late 20s with friendly natural features, warm genuine smile, brown eyes, shoulder-length wavy brown hair, fair skin with natural tone and texture, wearing product casually at home, real person not model, authentic everyday look",
    ageRange: "27-31",
    vibe: "friendly-natural",
    bestFor: ["home", "food", "lifestyle"],
    photographyStyle: "Natural home window light, photorealistic with real skin texture, casual unposed home setting, authentic everyday person"
  },
  {
    id: "lifestyle-f-2",
    archetype: "LIFESTYLE_CASUAL",
    gender: "female",
    name: "Nadia",
    description: "Woman in her mid-20s with cheerful expression, hazel eyes, curly dark hair, olive skin with natural texture, casual relaxed posture, using product naturally, real everyday person, genuine authentic vibe",
    ageRange: "24-28",
    vibe: "cheerful-casual",
    bestFor: ["everyday-products", "lifestyle", "home"],
    photographyStyle: "Bright natural daylight from window, photorealistic real person in home environment, natural skin and hair texture, authentic unposed"
  },

  // Male Lifestyle Models
  {
    id: "lifestyle-m-1",
    archetype: "LIFESTYLE_CASUAL",
    gender: "male",
    name: "Noah",
    description: "Man in his late 20s with friendly features, warm smile, brown eyes, casual medium-length hair, tan skin with natural tone, light stubble, wearing or using product casually, real everyday guy not model, genuine relatable look",
    ageRange: "27-31",
    vibe: "friendly-casual",
    bestFor: ["home", "tech", "everyday"],
    photographyStyle: "Natural home or casual setting lighting, photorealistic with natural facial hair and skin texture, real person unposed, authentic everyday"
  },
];

// Combine all model personas
const ALL_MODEL_PERSONAS = [
  ...EDITORIAL_FASHION_MODELS,
  ...WELLNESS_BEAUTY_MODELS,
  ...ATHLETIC_FITNESS_MODELS,
  ...LIFESTYLE_CASUAL_MODELS,
];

// =============================================================================
// STORE-SPECIFIC MODEL SELECTION
// =============================================================================

/**
 * Generate a deterministic hash from a string (for consistent model selection per store)
 */
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash);
}

/**
 * Get models for a store based on category and brand tone
 * Each store gets 3 consistent models per archetype
 */
export function getStoreModels(
  storeId: string,
  archetype: ModelArchetype,
  gender: "female" | "male"
): ModelPersona[] {
  // Filter models by archetype and gender
  const archetypeModels = ALL_MODEL_PERSONAS.filter(
    m => m.archetype === archetype && m.gender === gender
  );

  if (archetypeModels.length === 0) {
    // Fallback to lifestyle models if archetype not found
    return ALL_MODEL_PERSONAS.filter(
      m => m.archetype === "LIFESTYLE_CASUAL" && m.gender === gender
    ).slice(0, 3);
  }

  // Use hash to select consistent models for this store
  const hash = hashString(storeId + archetype + gender);
  const startIndex = hash % archetypeModels.length;

  // Rotate through available models for this archetype
  const selectedModels: ModelPersona[] = [];
  for (let i = 0; i < 3 && i < archetypeModels.length; i++) {
    const index = (startIndex + i) % archetypeModels.length;
    selectedModels.push(archetypeModels[index]);
  }

  return selectedModels;
}

/**
 * Select a specific model persona for an ad
 * Rotates through store's 3 models for A/B testing
 */
export function selectModelPersona(
  storeId: string,
  category: ProductCategory,
  gender: "female" | "male",
  adIndex: number = 0,
  winningModelId?: string
): ModelPersona | null {
  // Determine model archetype from category
  const archetype = CATEGORY_MODEL_ARCHETYPE[category] || "LIFESTYLE_CASUAL";

  // If category doesn't need models, return null
  if (archetype === "NO_MODEL" || archetype === "HANDS_ONLY") {
    return null;
  }

  // Get store's models for this archetype
  const storeModels = getStoreModels(storeId, archetype, gender);

  if (storeModels.length === 0) return null;

  // If we have a winning model, use it 70% of the time
  if (winningModelId) {
    const winningModel = storeModels.find(m => m.id === winningModelId);
    if (winningModel) {
      const shouldUseWinner = (adIndex % 10) < 7;
      if (shouldUseWinner) {
        console.log(`[CreativeDirector] Using winning model: ${winningModel.name} (${archetype})`);
        return winningModel;
      }
      // A/B test with other models 30% of the time
      const otherModels = storeModels.filter(m => m.id !== winningModelId);
      if (otherModels.length > 0) {
        const testIndex = Math.floor(adIndex / 10) % otherModels.length;
        const testModel = otherModels[testIndex];
        console.log(`[CreativeDirector] A/B testing model: ${testModel.name} vs winner ${winningModel.name}`);
        return testModel;
      }
    }
  }

  // No winning model yet - rotate through all 3 for testing
  const modelIndex = adIndex % storeModels.length;
  const selected = storeModels[modelIndex];

  console.log(`[CreativeDirector] Selected ${archetype} model for store ${storeId}: ${selected.name} (${selected.gender}) - ad #${adIndex}`);

  return selected;
}

// =============================================================================
// CREATIVE BRIEF OUTPUT
// =============================================================================

export interface CreativeBrief {
  creativeFormat: CreativeFormat;
  formatReason: string;
  visualConcept: string;
  layout: LayoutSpec;
  modelDirection?: ModelDirection;
  crossProductStyling?: CrossProductStyling;
  productPresentation: ProductPresentation;
  textOverlay: TextOverlaySpec;
  colorMood: ColorMoodSpec;
  platformNotes: Record<string, string>;
  promptFragments: {
    scene: string;
    subject: string;
    style: string;
    lighting: string;
    composition: string;
    styling?: string;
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
    top: number;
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
  modelDescription?: string;
  modelName?: string;
  photographyStyle?: string;  // Professional photography direction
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
// CATALOGUE-AWARE CROSS-PRODUCT STYLING
// =============================================================================

export interface CatalogueProduct {
  id: string;
  title: string;
  category: ProductCategory;
  subcategory?: string;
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
    subtleReference?: string;
    fullOutfitCta?: string;
    bundleValue?: string;
  };
  catalogueGaps: string[];
}

// Category compatibility matrix for cross-product styling
const CATEGORY_COMPLEMENTS: Record<string, {
  needs: string[];
  pairs_with: string[];
  avoid: string[];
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
 * Build complete cross-product styling specification
 */
export function buildCrossProductStyling(
  heroProduct: { id: string; title: string; category: ProductCategory; price?: number },
  catalogue: CatalogueProduct[] | undefined
): CrossProductStyling {
  console.log("[CrossProductStyling] Building for hero:", heroProduct.title);
  console.log("[CrossProductStyling] Catalogue provided:", catalogue?.length || 0, "items");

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

  const availableCatalogue = catalogue.filter(p => p.id !== heroProduct.id);
  const styledWith = selectComplementaryProducts(heroProduct, availableCatalogue, 3);

  return {
    enabled: styledWith.length > 0,
    heroProduct: {
      id: heroProduct.id,
      title: heroProduct.title,
      category: heroProduct.category,
    },
    styledWith,
    copySuggestions: {},
    catalogueGaps: [],
  };
}

// =============================================================================
// CREATIVE FORMAT SELECTION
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

  // Promotion override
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

  if (format === "product_hero") {
    if (brandTone === "luxury") return `Elegant ${productTitle} floating against deep, rich background with dramatic studio lighting`;
    if (brandTone === "minimal") return `Clean, minimalist ${productTitle} centered on pure white with soft shadows`;
    if (category === "tech") return `Modern ${productTitle} at dynamic angle showing key features, gradient tech background`;
    return `${productTitle} as hero with lifestyle-contextual background suggesting its natural environment`;
  }

  if (format === "model_lifestyle") {
    if (category === "fashion") return `Professional editorial model wearing ${productTitle} in studio setting, high-fashion photography style`;
    if (category === "beauty") return `Close-up of model with radiant skin using ${productTitle}, soft natural lighting`;
    if (category === "sports") return `Athletic model mid-workout with ${productTitle}, energetic and aspirational`;
    return `Real person naturally using ${productTitle} in authentic everyday moment`;
  }

  if (format === "promotion_focused") {
    return `Bold sale graphic with ${productTitle} product shot, prominent discount badge, urgency-driving design`;
  }

  if (format === "ugc_style") {
    return `Authentic phone-shot of real person discovering ${productTitle}, genuine reaction, relatable setting`;
  }

  if (format === "before_after") {
    return `Split-screen transformation showing dramatic results from using ${productTitle}`;
  }

  return `5-star review highlight with ${productTitle} product subtly featured, trust-building testimonial focus`;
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

  const safeZones = platform === "meta_stories" || platform === "tiktok"
    ? { top: 15, bottom: 20, left: 5, right: 5 }
    : { top: 5, bottom: 15, left: 5, right: 5 };

  if (format === "product_hero") {
    return {
      composition: "centered",
      productPlacement: "center",
      productScale: "hero_80",
      negativeSpace: "balanced",
      textZone: "bottom",
      safeZones,
    };
  }

  if (format === "model_lifestyle") {
    return {
      composition: "rule_of_thirds",
      productPlacement: "left_third",
      productScale: "contextual_40",
      negativeSpace: "minimal",
      textZone: "right",
      safeZones,
    };
  }

  return {
    composition: "rule_of_thirds",
    productPlacement: "center",
    productScale: hasPromotion ? "prominent_60" : "hero_80",
    negativeSpace: "balanced",
    textZone: "bottom",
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
  modelPersona?: ModelPersona | null;
}): ModelDirection {
  const { category, brandTone, audience, ciScores, modelPersona } = context;

  // If we have a model persona, use it
  if (modelPersona) {
    return {
      demographic: {
        ageRange: modelPersona.ageRange,
        gender: modelPersona.gender,
        ethnicity: "diverse",
      },
      expression: modelPersona.description.includes("editorial") ? "Confident editorial gaze" : "Natural warm expression",
      pose: modelPersona.archetype === "EDITORIAL_FASHION" ? "Editorial fashion pose, dynamic stance" : "Relaxed natural pose",
      action: category === "fashion" ? "Wearing product with confidence" : "Using product naturally",
      setting: modelPersona.archetype === "EDITORIAL_FASHION" ? "Professional studio or urban editorial setting" : "Natural lifestyle setting",
      wardrobe: "Styled to complement hero product",
      props: [],
      modelDescription: modelPersona.description,
      modelName: modelPersona.name,
      photographyStyle: modelPersona.photographyStyle,
    };
  }

  // Fallback if no persona
  return {
    demographic: {
      ageRange: audience.ageRange || "25-35",
      gender: audience.gender || "any",
      ethnicity: "diverse",
    },
    expression: "Natural, approachable",
    pose: "Relaxed, confident",
    action: "Using product naturally",
    setting: "Lifestyle environment",
    wardrobe: "Styled but relatable",
    props: [],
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

  let angle: ProductPresentation["angle"] = "three_quarter";
  if (format === "model_lifestyle") angle = "in_use";
  if (format === "ugc_style") angle = "held";
  if (ciScores.specsScore >= 70) angle = "front";

  let lighting: ProductPresentation["lighting"] = "natural_daylight";
  if (brandTone === "luxury") lighting = "studio_dramatic";
  if (brandTone === "minimal") lighting = "studio_soft";
  if (format === "ugc_style") lighting = "natural_daylight";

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

  if (format === "ugc_style") {
    return { hasText: false };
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

  const fullBrandColors = brandColors ? {
    primary: brandColors.primary,
    secondary: brandColors.secondary,
    accent: brandColors.accent,
    background: (brandColors as { background?: string }).background || "#ffffff",
  } : undefined;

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

  // Subject description - use professional model persona if available
  let subject = productTitle;
  if (modelDirection && modelDirection.modelDescription) {
    subject = `${modelDirection.modelDescription}, ${modelDirection.expression}, ${modelDirection.pose}, wearing the exact ${productTitle} shown in the reference image.

⚠️ CRITICAL ANTI-HALLUCINATION RULES (MUST OBEY):
The AI MUST NOT hallucinate or change ANY product details. This is legally required for advertising.

PRODUCT FIDELITY REQUIREMENTS:
1. COLOR ACCURACY: Preserve exact color from reference image
   - Brown stays brown (not tan, beige, khaki, or olive)
   - Black stays black (not charcoal or dark gray)
   - If it's burgundy, show burgundy (not red, wine, or maroon)

2. PATTERN & TEXTURE ACCURACY: Match reference exactly
   - If solid color, keep it solid (no invented patterns)
   - If plaid, replicate the exact plaid pattern shown
   - If striped, match stripe width and direction
   - If textured (canvas, denim, knit), show that exact texture

3. HARDWARE & DETAILS: Count and placement must match
   - Buttons: exact number, size, color, and placement
   - Zippers: length, color, placement from reference
   - Pockets: number, style, and position as shown
   - Snaps/clasps/buckles: exactly as reference shows

4. BRANDING & LOGOS: Preserve exactly or omit entirely
   - If logo visible in reference, show it accurately
   - If no logo in reference, don't add one
   - Brand tags, labels as shown or none

5. CONSTRUCTION & FIT: Match the reference garment
   - Collar style (crew, v-neck, button-down) exactly as shown
   - Sleeve length and cuff style from reference
   - Hem style and length as reference shows
   - Overall silhouette matching reference fit

VIOLATION EXAMPLES (DO NOT DO):
❌ Changing brown canvas jacket to tan or olive
❌ Adding decorative buttons where there are none
❌ Changing 4-button placket to 3 or 5 buttons
❌ Switching solid fabric to a pattern
❌ Warm-shifting burgundy to red or cool-shifting to wine

The product on the model must be INDISTINGUISHABLE from the reference product image.`;
    console.log(`[CreativeDirector] Using professional model persona with STRICT product fidelity rules: ${modelDirection.modelName || 'unnamed'}`);
  } else if (modelDirection) {
    subject = `${modelDirection.demographic.ageRange} ${modelDirection.demographic.gender} model, ${modelDirection.expression}, ${modelDirection.pose}, wearing the exact ${productTitle} from the reference image.

CRITICAL: The product MUST match the reference image exactly - same color, same pattern, same buttons/zippers, same texture. No hallucinations or creative changes allowed.`;
  }

  // Professional photography style
  const styleMap: Record<BrandTone, string> = {
    luxury: "High-end commercial photography, editorial quality, dramatic studio lighting, luxury brand aesthetic",
    minimal: "Minimalist photography, clean lines, ample white space, Scandinavian aesthetic, professional product photography",
    bold: "Vibrant commercial photography, high saturation, dynamic composition, attention-grabbing",
    warm_organic: "Natural lifestyle photography, warm tones, organic textures, authentic feel",
    playful: "Bright colorful photography, fun energetic, youthful vibes, contemporary",
    clinical: "Clean professional photography, medical/scientific aesthetic, trustworthy and precise",
  };

  // Add model-specific photography style if available
  let style = styleMap[brandTone] || styleMap.warm_organic;
  if (modelDirection?.photographyStyle) {
    style = `${modelDirection.photographyStyle}, ${style}`;
  }

  // Lighting
  const lightingDesc: Record<ProductPresentation["lighting"], string> = {
    studio_soft: "Soft diffused studio lighting, three-point setup, gentle shadows, professional",
    studio_dramatic: "Dramatic studio lighting, strong contrast, defined shadows, editorial quality",
    natural_daylight: "Natural window light, soft and flattering, golden hour quality",
    golden_hour: "Warm golden hour sunlight, romantic glow, professional outdoor photography",
    moody: "Moody atmospheric lighting, cinematic quality, professional color grading",
  };

  // Composition
  const compositionDesc = `${productPresentation.angle} angle, professional framing, ${productPresentation.focus}`;

  // Things to avoid
  const avoid = [
    "text overlays in the image",
    "watermarks or logos",
    "cluttered backgrounds",
    "poor lighting",
    "unrealistic proportions",
    "amateur photography",
    "low quality",
  ];

  // CRITICAL: Anti-hallucination rules for product accuracy
  if (modelDirection) {
    avoid.push(
      "changing the product color from the reference image",
      "altering product patterns or textures",
      "adding or removing buttons, zippers, or hardware",
      "modifying logos or branding on the product",
      "changing fabric type or material finish",
      "creative reinterpretation of the product design",
      "warm/cool color shifts from the original product",
      "pattern hallucinations or invented details",
      "wrong number of buttons, pockets, or closures"
    );
  }

  if (brandTone === "luxury") {
    avoid.push("cheap-looking materials", "cluttered compositions", "overly casual settings");
  }

  if (format === "ugc_style") {
    avoid.push("overly polished studio lighting", "perfect compositions", "professional models");
  }

  // Cross-product styling (for fashion categories)
  let styling: string | undefined;
  if (crossProductStyling?.enabled && crossProductStyling.styledWith.length > 0) {
    const stylingParts: string[] = [
      `PROFESSIONAL STYLING DIRECTION:`,
      `- HERO PRODUCT: ${crossProductStyling.heroProduct.title} - must be exact from reference image`,
      `- Model styled with generic complementary basics (neutral, non-distracting)`,
      ``,
      `Complete outfit includes:`,
    ];

    const roleDescriptions: Record<string, string> = {
      base_layer: "Simple neutral base layer (plain t-shirt or basic top in white/black/gray)",
      complementary: "Classic neutral bottoms (tailored pants or dark jeans in black/navy/gray)",
      footwear: "Minimalist footwear (simple sneakers or shoes in neutral tones)",
      accessory: "Subtle accessories if appropriate (minimal, not distracting)",
      outerwear: "Additional layer if needed (neutral, unobtrusive)",
    };

    for (const item of crossProductStyling.styledWith) {
      const roleDesc = roleDescriptions[item.role] || "Generic complementary item";
      stylingParts.push(`- ${item.role.toUpperCase()}: ${roleDesc}`);
    }

    stylingParts.push(``);
    stylingParts.push(`CRITICAL: Hero product is the star, complementary items complete the look but don't compete`);

    styling = stylingParts.join('\n');
  } else if (crossProductStyling && !crossProductStyling.enabled && modelDirection) {
    styling = `Professional styling with generic neutral complementary items appropriate for ${category} category. Hero product (${productTitle}) remains focal point.`;
  }

  return {
    scene,
    subject,
    style,
    lighting: lightingDesc[productPresentation.lighting],
    composition: compositionDesc,
    styling,
    avoid,
  };
}

// =============================================================================
// MAIN CREATIVE BRIEF GENERATOR
// =============================================================================

export function generateCreativeBrief(input: {
  productId?: string;
  productTitle: string;
  productDescription?: string;
  productCategory?: ProductCategory;
  price?: number;
  currency?: string;
  productImageUrl?: string;
  brandTone?: BrandTone;
  brandColors?: { primary: string; secondary: string; accent: string; background?: string };
  objective?: CampaignObjective;
  funnelStage?: FunnelStage;
  platform?: "meta_feed" | "meta_stories" | "tiktok" | "instagram_reels";
  promotion?: {
    type: "percentage" | "fixed" | "bogo" | "free_shipping";
    value: string;
    deadline?: string;
  };
  seasonalEvent?: string;
  forceFormat?: CreativeFormat;
  headline?: string;
  cta?: string;
  catalogue?: CatalogueProduct[];
  storeId?: string;
  adIndex?: number;
  winningModelId?: string;
  winningModels?: { female: string | null; male: string | null };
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

  // A/B TESTING: 50/50 split between product-focused and model-focused
  // Even adIndex (0,2,4,6...) → Product-only hero shot (no model)
  // Odd adIndex (1,3,5,7...) → Model/lifestyle shot (with person)
  // This tests both approaches for EVERY product to find what converts best
  const isProductFocusedVariant = adIndex % 2 === 0;

  // Select creative format
  let creativeFormat: CreativeFormat;
  if (forceFormat) {
    creativeFormat = forceFormat;
  } else if (isProductFocusedVariant) {
    // A/B Variant A: Clean product hero (no model, specs/features focused)
    creativeFormat = "product_hero";
    console.log(`[CreativeDirector] A/B Test Variant A: Product-only (adIndex ${adIndex})`);
  } else {
    // A/B Variant B: Model/lifestyle shot (person wearing/using product)
    // Force model_lifestyle for true A/B testing (unless promotion/UGC exceptions)
    if (promotion && (seasonalEvent === "black_friday" || seasonalEvent === "cyber_monday")) {
      creativeFormat = "promotion_focused";
    } else if ((platform === "tiktok" || platform === "instagram_reels") && brandTone !== "luxury" && ciScores.ugcScore >= 50) {
      creativeFormat = "ugc_style";
    } else {
      // Default to model_lifestyle for the model-focused variant
      creativeFormat = "model_lifestyle";
    }
    console.log(`[CreativeDirector] A/B Test Variant B: Model-focused (adIndex ${adIndex}, format: ${creativeFormat})`);
  }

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

  // Generate model direction if needed
  let modelPersona: ModelPersona | null = null;
  if (needsModel(creativeFormat, category, ciScores)) {
    const targetGender = audience.gender === "female" || audience.gender === "male"
      ? audience.gender
      : "female";

    const effectiveWinningModelId = winningModelId ||
      (winningModels ? (targetGender === "female" ? winningModels.female : winningModels.male) : null) ||
      undefined;

    modelPersona = selectModelPersona(storeId, category, targetGender, adIndex, effectiveWinningModelId || undefined);
  }

  const modelDirection = modelPersona
    ? generateModelDirection({ category, brandTone, audience, ciScores, modelPersona })
    : undefined;

  // Build cross-product styling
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
  const platformNotes: Record<string, string> = {};
  if (platform === "meta_feed") {
    platformNotes.aspectRatio = "1:1 square or 4:5 portrait";
    platformNotes.textLimit = "Keep text under 20% of image for best delivery";
  }

  // Generate prompt fragments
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
    formatReason: `Selected ${creativeFormat} format based on category ${category}, CI scores, and ${objective} objective`,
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
// QUICK BRIEF GENERATOR
// =============================================================================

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
