/**
 * JAIM v4.0 Prompt Architecture
 * For Nano Banana Pro (Gemini Image Model)
 *
 * Three-Layer Architecture:
 * - Layer 1: Static Base (chunks from this file)
 * - Layer 2: Merchant Context (brand colors, product details)
 * - Layer 3: Trend Layer (seasonal modifiers, trending hooks)
 */

// =============================================================================
// TYPES
// =============================================================================

export type Platform = "meta_feed" | "stories" | "tiktok_reels";
export type ProductCategory = "beauty" | "fashion" | "pet" | "home" | "food" | "health" | "tech" | "jewelry" | "baby" | "sports" | "universal";

export interface CreativeScores {
  humanScore: number;      // 0-100: Does product need a person?
  sceneScore: number;      // 0-100: Does product need environmental context?
  specsScore: number;      // 0-100: Specs-focused or emotion-focused?
  ugcScore: number;        // 0-100: UGC or polished?
}

export interface BrandIdentity {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  neutralBase: string;
  colorMood: "warm" | "cool" | "neutral" | "high_contrast" | "monochromatic";
  colorAtmosphere: string;
  brandTone: "minimal" | "bold" | "luxury" | "warm_organic" | "playful" | "clinical";
}

export interface ProductContext {
  name: string;
  visualDescription: string;
  packaging?: string;
  keyDetails?: string;
  color?: string;
  price?: number;
  currency?: string;
}

// =============================================================================
// PART 3: PRODUCT CREATIVE INTELLIGENCE
// =============================================================================

const WEARABLE_KEYWORDS = {
  high: ["dress", "shirt", "pants", "jacket", "shoes", "boots", "sneakers", "necklace", "bracelet", "ring", "earrings", "watch", "sunglasses", "hat", "scarf", "belt", "bikini", "leggings", "blouse", "skirt", "coat"],
  medium: ["serum", "moisturizer", "foundation", "mascara", "lipstick", "shampoo", "body wash", "perfume", "sunscreen", "face mask"],
  low: ["headphones", "earbuds", "fitness tracker", "yoga mat", "water bottle", "gym bag", "backpack"],
  none: ["candle", "plant", "vase", "pillow", "mug", "plate", "supplement", "cable", "charger", "dog bed", "cat toy", "wall art", "rug", "lamp", "spice"]
};

// Products that MUST be shown outdoors - contextual scene awareness
const OUTERWEAR_KEYWORDS = ["jacket", "coat", "parka", "windbreaker", "raincoat", "overcoat", "trench", "puffer", "bomber jacket", "denim jacket", "leather jacket", "down jacket", "winter coat", "rain jacket"];
const OUTDOOR_ACTIVITY_KEYWORDS = ["hiking", "camping", "running", "cycling", "outdoor", "trail", "backpack", "tent", "climbing"];

const SPEC_KEYWORDS = {
  high: ["mAh", "watts", "bluetooth", "USB-C", "resolution", "GHz", "GB", "TB", "RAM", "waterproof", "IP67", "noise cancelling", "battery life", "fast charging", "lumens", "RPM"],
  medium: ["organic", "vegan", "clinically tested", "SPF", "BPA-free", "mg", "IU", "thread count"],
  low: ["soft", "cozy", "luxurious", "handmade", "premium"]
};

const CATEGORY_KEYWORDS: Record<ProductCategory, string[]> = {
  fashion: ["dress", "shirt", "pants", "jacket", "clothing", "apparel", "jeans", "sweater", "swimwear", "blouse", "skirt", "coat", "outfit"],
  beauty: ["skincare", "serum", "moisturizer", "makeup", "foundation", "beauty", "cosmetic", "cream", "lotion", "cleanser"],
  jewelry: ["necklace", "ring", "bracelet", "earring", "jewelry", "watch", "gold", "silver", "diamond"],
  pet: ["dog", "cat", "pet", "puppy", "collar", "leash", "treat", "kitten"],
  home: ["furniture", "decor", "candle", "pillow", "blanket", "rug", "vase", "lamp", "chair", "table"],
  food: ["coffee", "tea", "snack", "chocolate", "spice", "sauce", "granola", "food"],
  health: ["supplement", "vitamin", "protein", "wellness", "fitness", "yoga"],
  tech: ["wireless", "bluetooth", "USB", "charger", "headphone", "speaker", "electronic", "phone", "cable"],
  baby: ["baby", "infant", "toddler", "nursery", "onesie", "stroller"],
  sports: ["hiking", "camping", "running", "cycling", "outdoor", "athletic", "gym"],
  universal: []
};

/**
 * Calculate Human Presence Score (0-100)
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
 * Get all creative scores for a product
 */
export function getCreativeScores(title: string, description: string = "", price?: number): CreativeScores {
  return {
    humanScore: calculateHumanScore(title, description),
    sceneScore: calculateSceneScore(title, description),
    specsScore: calculateSpecsScore(title, description),
    ugcScore: calculateUGCScore(title, description, price)
  };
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
 * Check if product is outerwear that should be shown OUTDOORS
 * Jackets, coats, etc. make no sense shown indoors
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
// PART 5: BASE CHUNKS (Always Included)
// =============================================================================

export const NANO_BANANA_BASE = `Generate a photorealistic advertising image for e-commerce. Output aspect ratio {ASPECT_RATIO}, resolution {RESOLUTION}. Do not include any text, words, letters, watermarks, or logos in the image unless explicitly requested. Do not add brand names to the image. The image must look like a professional photograph, not AI-generated. Avoid: plastic skin, overly symmetrical faces, unrealistic lighting, extra fingers, distorted objects, floating elements. Prioritize: natural skin texture, realistic fabric draping, accurate product proportions, physically correct lighting and shadows, natural depth of field.`;

export const BRAND_IDENTITY_TEMPLATE = `Brand visual identity: Color palette uses {PRIMARY_COLOR} as dominant tone, {SECONDARY_COLOR} as accents, {ACCENT_COLOR} for highlights. Neutral areas in {NEUTRAL_BASE} tones. Atmosphere: {COLOR_ATMOSPHERE}. Aesthetic: {BRAND_TONE_MODIFIER}.`;

export const PRODUCT_CONTEXT_TEMPLATE = `Product: {PRODUCT_NAME}. Appearance: {PRODUCT_VISUAL}. Key visual details: {KEY_DETAILS}.`;

// =============================================================================
// PART 6: PLATFORM RULES
// =============================================================================

export const PLATFORM_RULES: Record<Platform, string> = {
  meta_feed: `Composition: 4:5 vertical (1080x1350). Product must be immediately identifiable within 1 second of viewing. Use a single strong focal point — avoid cluttered scenes. Background clean and uncluttered, complementing but not competing with product. High contrast between product and background for scroll-stopping impact. Do not place any text in the image. Apply brand color palette fully to backgrounds, props, and lighting warmth.`,

  stories: `Composition: 9:16 vertical (1080x1920). Keep key content centered in middle 1080x1420 safe zone — top and bottom edges covered by UI. Product or subject fills 50-60% of center frame. Leave clean open space at top center for text overlay. Leave clean space at bottom for CTA button. Image must be bright and punchy. Apply brand colors boldly — primary and accent colors prominent in backgrounds and gradients for fast brand recognition.`,

  tiktok_reels: `Composition: 9:16 vertical (1080x1920). This image must look like authentic creator content, NOT a brand advertisement. Use natural indoor or outdoor lighting with warm tones and slight imperfection — as if captured on a smartphone by a real person. Avoid: studio lighting, marble surfaces, perfectly arranged scenes, editorial fashion poses, brand-colored backgrounds, gradient backgrounds. Brand identity comes through product packaging and natural environmental warmth or coolness — NOT staged branding. Leave large clean space at top for text hook overlay. Subject in center-lower portion.`
};

// =============================================================================
// PART 7: CREATIVE TYPE CHUNKS
// =============================================================================

// 7.1 Strategy-Driven Chunks (based on scores)
export const STRATEGY_CHUNKS = {
  // Specs-focused (specsScore >= 75)
  specs_focused: `Scene: {PRODUCT_NAME} on clean {NEUTRAL_BASE} surface, angled to show key construction details. Macro-level detail visible — material quality, build construction, connectors, mechanisms. Bright even studio lighting revealing every detail precisely. No props except product itself. Style: Technical product photography. Sharp focus across entire product. Clean, clinical precision. Background solid or subtle brand gradient. Mood: Professional, trustworthy, "you can see the quality."`,

  // Emotion-led (specsScore <= 24)
  emotion_lifestyle: `Scene: Beautiful aspirational setting with {PRODUCT_NAME} present as part of a gorgeous moment, not sole focus. {COLOR_ATMOSPHERE} lighting creating mood and desire. Environment styled in brand palette. Style: Editorial lifestyle photography. Wide enough to feel environment. Dreamy, aspirational. {BRAND_TONE_MODIFIER}. Mood: Pure desire. "I want that life." Product is gateway to the feeling.`,

  // Hands-only (humanScore 25-49)
  hands_only: `Scene: Close-up of hands interacting with {PRODUCT_NAME}. Only hands and product visible — no face, no body. Surface or environment subtly visible in {NEUTRAL_BASE} tones. {COLOR_ATMOSPHERE} natural lighting. Style: Close-up product interaction. Hands natural and real. Focus on moment of use. Mood: Intimate, tactile, "feel it in your hands."`,

  // Clean product no human (humanScore <= 24, sceneScore <= 24)
  clean_product: `Scene: {PRODUCT_NAME} on pure {NEUTRAL_BASE} background or gradient from {PRIMARY_COLOR} to white. Perfectly lit showing all details. No props, no environment. Style: Clean commercial product photography. Product fills 70% of frame. Sharp focus edge to edge. Mood: Clean, confident, "this is the product."`,

  // Styled product no human (humanScore <= 24, sceneScore >= 50)
  styled_product: `Scene: {PRODUCT_NAME} styled in beautiful setting without people. Beautiful context with {SECONDARY_COLOR} accent props. {COLOR_ATMOSPHERE} natural lighting. Style: Interior/still-life product photography. Product is hero, scene adds aspiration. {BRAND_TONE_MODIFIER}. Mood: Beautiful object in beautiful setting. Desire through aesthetics.`,

  // UGC Discovery (ugcScore >= 75)
  ugc_discovery: `Scene: Real person's hand holding {PRODUCT_NAME} toward camera with genuine excitement. Casual background — kitchen counter, bathroom shelf, desk. Nothing staged. Natural indoor lighting from window. Phone camera perspective. Style: Authentic TikTok content. Imperfect angle, natural warmth, real environment. Product packaging carries brand identity. Mood: Genuine discovery. "I found this and you need to know."`,

  // UGC Aspirational - Young creator, trendy setting
  ugc_aspirational: `Scene: Young attractive creator (20s-30s) excitedly showing {PRODUCT_NAME} to camera. Trendy aesthetic setting — stylish apartment, modern cafe, curated bedroom with fairy lights or plants. Creator has genuine excited energy, mid-unboxing or first-use moment. Ring light or window light creating flattering glow. Phone camera perspective, slight upward angle. Style: Influencer content aesthetic. Trendy, aspirational but achievable. Product as status symbol. Mood: "You NEED this." Excited discovery from someone you want to be like.`,

  // UGC Relatable - Everyday person, real environment
  ugc_relatable: `Scene: Everyday relatable person genuinely using {PRODUCT_NAME} in real home environment. Not influencer-perfect — normal kitchen, bathroom mirror, messy desk in background. Person has authentic expression, not camera-ready. Natural indoor lighting, no ring light. Phone camera angle as if showing a friend. Style: True UGC authenticity. Unfiltered, honest, real-life context. Minor imperfections add credibility. Mood: "This actually works." Genuine recommendation from someone like you.`,

  // Scroll Stopper - Maximum pattern interruption
  scroll_stopper: `Scene: {PRODUCT_NAME} in visually unexpected, high-contrast composition. Bold contrast between subject and background — dark product on bright background or vice versa. Unexpected visual element creates pattern interruption. Could be: dramatic angle, surprising scale, bold color clash, or "authentic imperfection" aesthetic with intentional grain or blur. Style: Disruptive visual that breaks scroll pattern. Bold, unexpected, impossible to ignore. High contrast, striking composition. Mood: "Wait, what?" Stop-scroll moment that demands attention.`
};

// 7.2 Category-Specific Chunks
export const CATEGORY_CHUNKS = {
  // Fashion
  fashion_lifestyle: `Scene: Model wearing {PRODUCT_NAME} in confident pose, mid-movement. Full outfit visible with product as hero piece. {COLOR_ATMOSPHERE} lighting in stylish setting. Style: Editorial lifestyle fashion photography. {BRAND_TONE_MODIFIER}. Mood: Aspirational, "I need that outfit."`,

  fashion_product: `Scene: {PRODUCT_NAME} displayed on invisible mannequin or premium hanger against clean {NEUTRAL_BASE} background. Fabric texture clearly visible. Color-accurate studio lighting showing TRUE garment color. IMPORTANT: Preserve exact product color - do not warm or cool shift. Style: Garment fills 70% of frame. Sharp focus on fabric detail. Clean product photography. Mood: Clean, premium, shoppable, true-to-life colors.`,

  // Outerwear - MUST be outdoors (jackets, coats, etc.)
  fashion_outerwear: `Scene: Model wearing {PRODUCT_NAME} OUTDOORS in urban street setting, park, or city environment. CRITICAL: Must be an outdoor location - sidewalk, street corner, park path, or urban backdrop. Weather context: autumn/winter vibes, cool temperature implied. Model in natural walking pose or confident stance. Environment shows sky, buildings, trees, or street elements. {COLOR_ATMOSPHERE} natural daylight. Style: Street style fashion photography. Dynamic, real-world context. {BRAND_TONE_MODIFIER}. Mood: Confident, stylish, ready for the day ahead.`,

  // Beauty
  beauty_lifestyle: `Scene: Model applying {PRODUCT_NAME} in bright modern bathroom. Product visible in hand or on counter. Natural morning light from window. Genuine relaxed expression, mid-routine. Bathroom in {NEUTRAL_BASE} tones with accent in {SECONDARY_COLOR}. Style: Authentic skincare routine. Shallow depth of field. {BRAND_TONE_MODIFIER}. Mood: Aspirational but relatable self-care.`,

  beauty_product: `Scene: {PRODUCT_NAME} centered on clean {NEUTRAL_BASE} surface. Single prop in {SECONDARY_COLOR}: botanical sprig, stone, or fabric. Soft directional natural light from left. Style: Product fills 60%. Sharp focus, blurred background. High contrast. {BRAND_TONE_MODIFIER}. Mood: Clean, premium, scroll-stopping.`,

  // Pet
  pet_lifestyle: `Scene: Happy pet joyfully engaging with {PRODUCT_NAME} in cozy home setting. Joyful moment — tail wagging or relaxed. Product visible in use. {SECONDARY_COLOR} touches in decor. {COLOR_ATMOSPHERE}. Style: Authentic pet lifestyle photography. {BRAND_TONE_MODIFIER}. Mood: Heartwarming, "my pet needs this."`,

  // Home
  home_room: `Scene: {PRODUCT_NAME} styled in beautiful room with interior harmonizing with brand: {NEUTRAL_BASE} walls and textiles, {SECONDARY_COLOR} accents. Natural daylight. {COLOR_ATMOSPHERE}. Style: Interior design lifestyle photography. {BRAND_TONE_MODIFIER}. Mood: "I want that room."`,

  // Universal fallbacks
  universal_product: `Scene: {PRODUCT_NAME} on clean {NEUTRAL_BASE} surface with simple styling. {COLOR_ATMOSPHERE} lighting. Style: Product fills 60%. Sharp focus. {BRAND_TONE_MODIFIER}. Mood: Clean, premium, shoppable.`,

  universal_lifestyle: `Scene: Person naturally using {PRODUCT_NAME} in appropriate setting. Product visible in use. {SECONDARY_COLOR} accents in environment. {COLOR_ATMOSPHERE}. Style: Authentic lifestyle photography. {BRAND_TONE_MODIFIER}. Mood: Aspirational, product in real life.`
};

// =============================================================================
// PART 2: BRAND TONE MODIFIERS
// =============================================================================

export const BRAND_TONE_MODIFIERS: Record<string, string> = {
  minimal: "clean minimal aesthetic, soft neutral tones, ample white space, sophisticated simplicity",
  bold: "bold vibrant colors, energetic dynamic composition, punchy saturated aesthetic, eye-catching contrast",
  luxury: "luxury premium aesthetic, dramatic moody lighting, rich dark tones, sophisticated elevated mood",
  warm_organic: "warm organic aesthetic, natural earthy tones, golden natural lighting, authentic handcrafted mood",
  playful: "playful fun aesthetic, bright cheerful tones, quirky whimsical composition, lighthearted joyful mood",
  clinical: "clinical clean aesthetic, bright even lighting, precise minimal composition, scientific trustworthy mood"
};

export const COLOR_ATMOSPHERES: Record<string, string> = {
  warm: "warm golden lighting, earthy natural tones, cozy inviting atmosphere",
  cool: "cool crisp lighting, blue-gray tones, clean modern atmosphere",
  neutral: "soft even lighting, muted neutral tones, minimal clean atmosphere",
  high_contrast: "dramatic lighting, bold contrast between light and dark, striking visual impact",
  monochromatic: "tonal variations within single color family, sophisticated cohesive aesthetic"
};

// =============================================================================
// PART 8: COLOR PSYCHOLOGY CHUNK (Price-Based Color Strategy)
// =============================================================================

export type PriceColorTier = "dopamine" | "rich_warm" | "luxury_deep" | "health_eco";

/**
 * Get color psychology tier based on price and product category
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

export const COLOR_PSYCHOLOGY_CHUNKS: Record<PriceColorTier, string> = {
  // Products <$50: Dopamine colors for impulse appeal
  dopamine: `Color strategy: Use dopamine-inducing saturated colors — electric pinks, vibrant blues, sunny yellows, coral oranges. High saturation creates impulse appeal and youthful energy. Background pops with bold color blocking. Accent lighting adds playful warmth. Colors should feel energizing, fun, and attention-grabbing.`,

  // Products $50-150: Rich warm tones for considered purchases
  rich_warm: `Color strategy: Use rich warm tones — burnished golds, warm browns, terracotta, amber, deep caramels, warm creams. Colors convey quality and craftsmanship without excess. Lighting has golden-hour warmth. Background uses earthy neutrals with warm metallic accents. Colors should feel premium but accessible, artisanal and trustworthy.`,

  // Products >$150: Luxury deep colors with color drenching
  luxury_deep: `Color strategy: Use luxury deep colors with color drenching technique — rich burgundies, deep forest greens, midnight blues, charcoal blacks, deep plums. Apply single color family across entire scene for sophisticated monochromatic effect. Dramatic shadows and moody lighting. Colors should feel exclusive, elevated, and worth the investment.`,

  // Health/eco products: Green wellness tones
  health_eco: `Color strategy: Use natural wellness green tones — sage greens, eucalyptus, mint, olive, forest green accents. Complement with natural wood, cream, and soft earth tones. Lighting is bright and clean with natural warmth. Colors should feel healthy, natural, pure, and trustworthy. Avoid artificial-looking saturated colors.`
};

// =============================================================================
// PART 9: COMPOSITION RULES CHUNK (Applied to All Creatives)
// =============================================================================

export const COMPOSITION_RULES_CHUNK = `Composition rules: Product fills 60-70% of frame as clear hero. Apply Rule of Thirds — position product at intersection points, not dead center. Default camera angle: 45-degree downward angle for dimensional depth. Reserve 15-20% negative space (top or sides) for text overlay zone — keep this area clean and uncluttered. Use selective focus: sharp foreground on product, softly blurred background for depth separation. Ensure clear visual hierarchy with single dominant focal point.`;

// =============================================================================
// PART 15: PROMPT ASSEMBLY ENGINE
// =============================================================================

// Valid creative strategy keys for forceCreativeStrategy
export type CreativeStrategy = "specs_focused" | "emotion_lifestyle" | "hands_only" | "clean_product" | "styled_product" | "ugc_discovery" | "ugc_aspirational" | "ugc_relatable" | "scroll_stopper";

export interface PromptParams {
  productTitle: string;
  productDescription?: string;
  productImageUrl?: string;
  price?: number;
  currency?: string;
  platform?: Platform;
  brandIdentity?: Partial<BrandIdentity>;
  forceCreativeStrategy?: CreativeStrategy; // Override auto-detection for variations
}

/**
 * Select the best creative chunk based on scores and category
 * Can be overridden with forceCreativeStrategy for variations
 * Now includes contextual scene awareness (outerwear → outdoor)
 */
function selectCreativeChunk(
  scores: CreativeScores,
  category: ProductCategory,
  platform: Platform,
  forceStrategy?: CreativeStrategy,
  productTitle?: string,
  productDescription?: string
): string {
  // If force strategy is provided, use it directly
  if (forceStrategy && STRATEGY_CHUNKS[forceStrategy]) {
    return STRATEGY_CHUNKS[forceStrategy];
  }

  // CONTEXTUAL SCENE AWARENESS: Outerwear MUST be shown outdoors
  // This takes priority over other strategies because indoor jacket scenes make no sense
  if (productTitle && isOuterwear(productTitle, productDescription || "")) {
    return CATEGORY_CHUNKS.fashion_outerwear;
  }

  // Strategy-driven selection first
  if (scores.specsScore >= 75) {
    return STRATEGY_CHUNKS.specs_focused;
  }

  if (scores.specsScore <= 24 && scores.humanScore >= 50) {
    return STRATEGY_CHUNKS.emotion_lifestyle;
  }

  if (scores.ugcScore >= 75 && platform === "tiktok_reels") {
    return STRATEGY_CHUNKS.ugc_discovery;
  }

  if (scores.humanScore <= 24) {
    if (scores.sceneScore >= 50) {
      return STRATEGY_CHUNKS.styled_product;
    }
    return STRATEGY_CHUNKS.clean_product;
  }

  if (scores.humanScore >= 25 && scores.humanScore <= 49) {
    return STRATEGY_CHUNKS.hands_only;
  }

  // Category-specific fallbacks
  switch (category) {
    case "fashion":
      return scores.humanScore >= 50 ? CATEGORY_CHUNKS.fashion_lifestyle : CATEGORY_CHUNKS.fashion_product;
    case "beauty":
      return scores.humanScore >= 50 ? CATEGORY_CHUNKS.beauty_lifestyle : CATEGORY_CHUNKS.beauty_product;
    case "pet":
      return CATEGORY_CHUNKS.pet_lifestyle;
    case "home":
      return CATEGORY_CHUNKS.home_room;
    default:
      return scores.humanScore >= 50 ? CATEGORY_CHUNKS.universal_lifestyle : CATEGORY_CHUNKS.universal_product;
  }
}

/**
 * Infer brand identity from product if not provided
 */
function inferBrandIdentity(title: string, description: string = ""): BrandIdentity {
  const text = `${title} ${description}`.toLowerCase();

  // Default warm/organic for most products
  let brandTone: BrandIdentity["brandTone"] = "warm_organic";
  let colorMood: BrandIdentity["colorMood"] = "warm";

  if (text.match(/luxury|premium|designer|gold|diamond/)) {
    brandTone = "luxury";
    colorMood = "high_contrast";
  } else if (text.match(/clinical|scientific|formula|lab/)) {
    brandTone = "clinical";
    colorMood = "neutral";
  } else if (text.match(/fun|playful|kids|colorful|bright/)) {
    brandTone = "playful";
    colorMood = "warm";
  } else if (text.match(/minimal|clean|simple|modern/)) {
    brandTone = "minimal";
    colorMood = "neutral";
  } else if (text.match(/bold|vibrant|energetic|dynamic/)) {
    brandTone = "bold";
    colorMood = "high_contrast";
  }

  return {
    primaryColor: "soft neutral tones",
    secondaryColor: "warm accent tones",
    accentColor: "subtle highlight",
    neutralBase: "clean off-white",
    colorMood,
    colorAtmosphere: COLOR_ATMOSPHERES[colorMood] || COLOR_ATMOSPHERES.warm,
    brandTone
  };
}

/**
 * Generate the visual description from product details
 */
function generateVisualDescription(title: string, description: string = ""): string {
  // Extract key visual details from title and description
  const text = `${title} ${description}`;

  // Try to extract color, material, style
  const colorMatch = text.match(/\b(white|black|blue|red|green|pink|gold|silver|brown|beige|cream|navy|gray|grey)\b/i);
  const materialMatch = text.match(/\b(cotton|silk|leather|linen|wool|denim|velvet|satin|cashmere|organic)\b/i);

  let visual = title;
  if (colorMatch) visual += ` in ${colorMatch[1]}`;
  if (materialMatch) visual += `, ${materialMatch[1]} material`;

  return visual;
}

/**
 * Main prompt assembly function - generates ~300 word focused prompt
 */
export function generateAdPrompt(params: PromptParams): string {
  const {
    productTitle,
    productDescription = "",
    price,
    platform = "meta_feed",
    forceCreativeStrategy
  } = params;

  // Step 1: Get creative scores
  const scores = getCreativeScores(productTitle, productDescription, price);

  // Step 2: Detect category
  const category = detectCategory(productTitle, productDescription);

  // Step 3: Get or infer brand identity
  const brand = {
    ...inferBrandIdentity(productTitle, productDescription),
    ...params.brandIdentity
  };

  // Step 4: Select creative chunk (can be forced for variations)
  // Now includes contextual scene awareness - outerwear will get outdoor scenes
  const creativeChunk = selectCreativeChunk(scores, category, platform, forceCreativeStrategy, productTitle, productDescription);

  // Step 5: Get aspect ratio for platform
  const aspectRatio = platform === "meta_feed" ? "4:5" : "9:16";
  const resolution = platform === "meta_feed" ? "1080x1350" : "1080x1920";

  // Step 6: Get color psychology tier based on price and category
  const colorTier = getColorPsychologyTier(price, category);
  const colorPsychologyChunk = COLOR_PSYCHOLOGY_CHUNKS[colorTier];

  // Step 7: Assemble prompt chunks
  const chunks: string[] = [];

  // Base rules
  chunks.push(
    NANO_BANANA_BASE
      .replace("{ASPECT_RATIO}", aspectRatio)
      .replace("{RESOLUTION}", resolution)
  );

  // Composition rules (applied to all creatives)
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

  // Color psychology based on price tier
  chunks.push(colorPsychologyChunk);

  // Product context
  const visualDescription = generateVisualDescription(productTitle, productDescription);
  chunks.push(
    PRODUCT_CONTEXT_TEMPLATE
      .replace("{PRODUCT_NAME}", productTitle)
      .replace("{PRODUCT_VISUAL}", visualDescription)
      .replace("{KEY_DETAILS}", "product details clearly visible, accurate colors")
  );

  // Creative scene chunk with variable replacement
  const filledCreativeChunk = creativeChunk
    .replace(/{PRODUCT_NAME}/g, productTitle)
    .replace(/{PRIMARY_COLOR}/g, brand.primaryColor)
    .replace(/{SECONDARY_COLOR}/g, brand.secondaryColor)
    .replace(/{NEUTRAL_BASE}/g, brand.neutralBase)
    .replace(/{COLOR_ATMOSPHERE}/g, brand.colorAtmosphere)
    .replace(/{BRAND_TONE_MODIFIER}/g, BRAND_TONE_MODIFIERS[brand.brandTone] || BRAND_TONE_MODIFIERS.warm_organic);

  chunks.push(filledCreativeChunk);

  // Combine all chunks
  return chunks.join("\n\n");
}

// =============================================================================
// SIMPLIFIED API for ad.server.ts
// =============================================================================

export interface SimpleAdPromptParams {
  productTitle: string;
  productDescription?: string;
  productImageUrl?: string;
  price?: number;
  currency?: string;
  platform?: Platform;
}

/**
 * Simple function for generating ad prompts - used by ad.server.ts
 */
export function generateSimpleAdPrompt(params: SimpleAdPromptParams): string {
  return generateAdPrompt(params);
}
