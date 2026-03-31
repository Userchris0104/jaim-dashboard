/**
 * JAIM v5.0 Prompt Chunk Library
 *
 * All raw prompt chunk strings used by prompts.server.ts
 * Never duplicate these strings — always import from this file.
 *
 * Chunks use {PLACEHOLDER} syntax for variable replacement:
 * - {PRODUCT_NAME} - Product title
 * - {PRIMARY_COLOR} - Brand primary color
 * - {SECONDARY_COLOR} - Brand secondary color
 * - {NEUTRAL_BASE} - Brand neutral base color
 * - {COLOR_ATMOSPHERE} - Color atmosphere description
 * - {BRAND_TONE_MODIFIER} - Brand tone modifier string
 */

// =============================================================================
// STRATEGY CHUNKS (9 creative strategies)
// =============================================================================

export const STRATEGY_CHUNKS = {
  /**
   * specs_focused
   * Use when: specsScore >= 75
   * Best for: tech, gadgets, tools, cables, equipment
   */
  specs_focused: `Scene: {PRODUCT_NAME} on clean {NEUTRAL_BASE} surface, angled to show key construction details. Macro-level detail visible — material quality, build construction, connectors, mechanisms. Bright even studio lighting revealing every detail precisely. No props except product itself. Style: Technical product photography. Sharp focus across entire product. Clean, clinical precision. Background solid or subtle brand gradient. Mood: Professional, trustworthy, "you can see the quality."`,

  /**
   * emotion_lifestyle
   * Use when: specsScore <= 24 AND humanScore >= 50
   * Best for: fashion, beauty, home decor, wellness
   */
  emotion_lifestyle: `Scene: Beautiful aspirational setting with {PRODUCT_NAME} present as part of a gorgeous moment, not sole focus. {COLOR_ATMOSPHERE} lighting creating mood and desire. Environment styled in brand palette. Style: Editorial lifestyle photography. Wide enough to feel environment. Dreamy, aspirational. {BRAND_TONE_MODIFIER}. Mood: Pure desire. "I want that life." Product is gateway to the feeling.`,

  /**
   * hands_only
   * Use when: humanScore 25-49
   * Best for: skincare, food, small accessories, packaging-focused
   */
  hands_only: `Scene: Close-up of hands interacting with {PRODUCT_NAME}. Only hands and product visible — no face, no body. Surface or environment subtly visible in {NEUTRAL_BASE} tones. {COLOR_ATMOSPHERE} natural lighting. Style: Close-up product interaction. Hands natural and real. Focus on moment of use. Mood: Intimate, tactile, "feel it in your hands."`,

  /**
   * clean_product
   * Use when: humanScore <= 24 AND sceneScore <= 24
   * Best for: simple products, packaging hero, tech accessories
   */
  clean_product: `Scene: {PRODUCT_NAME} on pure {NEUTRAL_BASE} background or gradient from {PRIMARY_COLOR} to white. Perfectly lit showing all details. No props, no environment. Style: Clean commercial product photography. Product fills 70% of frame. Sharp focus edge to edge. Mood: Clean, confident, "this is the product."`,

  /**
   * styled_product
   * Use when: humanScore <= 24 AND sceneScore >= 50
   * Best for: home decor, candles, kitchenware, gifts
   */
  styled_product: `Scene: {PRODUCT_NAME} styled in beautiful setting without people. Beautiful context with {SECONDARY_COLOR} accent props. {COLOR_ATMOSPHERE} natural lighting. Style: Interior/still-life product photography. Product is hero, scene adds aspiration. {BRAND_TONE_MODIFIER}. Mood: Beautiful object in beautiful setting. Desire through aesthetics.`,

  /**
   * ugc_discovery
   * Use when: ugcScore >= 75 AND platform is tiktok_reels
   * Best for: viral products, beauty, snacks, under $50
   */
  ugc_discovery: `Scene: Real person's hand holding {PRODUCT_NAME} toward camera with genuine excitement. Casual background — kitchen counter, bathroom shelf, desk. Nothing staged. Natural indoor lighting from window. Phone camera perspective. Style: Authentic TikTok content. Imperfect angle, natural warmth, real environment. Product packaging carries brand identity. Mood: Genuine discovery. "I found this and you need to know."`,

  /**
   * ugc_aspirational
   * Use when: UGC appropriate but more polished than discovery
   * Best for: beauty, fashion accessories, lifestyle products
   */
  ugc_aspirational: `Scene: Young attractive creator (20s-30s) excitedly showing {PRODUCT_NAME} to camera. Trendy aesthetic setting — stylish apartment, modern cafe, curated bedroom with fairy lights or plants. Creator has genuine excited energy, mid-unboxing or first-use moment. Ring light or window light creating flattering glow. Phone camera perspective, slight upward angle. Style: Influencer content aesthetic. Trendy, aspirational but achievable. Product as status symbol. Mood: "You NEED this." Excited discovery from someone you want to be like.`,

  /**
   * ugc_relatable
   * Use when: UGC appropriate but needs maximum authenticity
   * Best for: household products, practical items, value products
   */
  ugc_relatable: `Scene: Everyday relatable person genuinely using {PRODUCT_NAME} in real home environment. Not influencer-perfect — normal kitchen, bathroom mirror, messy desk in background. Person has authentic expression, not camera-ready. Natural indoor lighting, no ring light. Phone camera angle as if showing a friend. Style: True UGC authenticity. Unfiltered, honest, real-life context. Minor imperfections add credibility. Mood: "This actually works." Genuine recommendation from someone like you.`,

  /**
   * scroll_stopper
   * Use when: playful brand + price < $50
   * Best for: playful brands, low price point, viral potential
   */
  scroll_stopper: `Scene: {PRODUCT_NAME} in visually unexpected, high-contrast composition. Bold contrast between subject and background — dark product on bright background or vice versa. Unexpected visual element creates pattern interruption. Could be: dramatic angle, surprising scale, bold color clash, or "authentic imperfection" aesthetic with intentional grain or blur. Style: Disruptive visual that breaks scroll pattern. Bold, unexpected, impossible to ignore. High contrast, striking composition. Mood: "Wait, what?" Stop-scroll moment that demands attention.`
} as const;

// =============================================================================
// CATEGORY CHUNKS (category-specific overrides)
// =============================================================================

export const CATEGORY_CHUNKS = {
  /**
   * fashion_lifestyle
   * Model wearing product in editorial setting
   */
  fashion_lifestyle: `Scene: Model wearing {PRODUCT_NAME} in confident pose, mid-movement. Full outfit visible with product as hero piece. {COLOR_ATMOSPHERE} lighting in stylish setting. Style: Editorial lifestyle fashion photography. {BRAND_TONE_MODIFIER}. Mood: Aspirational, "I need that outfit."`,

  /**
   * fashion_product
   * Garment on mannequin/hanger
   * CRITICAL: Preserve exact product color
   */
  fashion_product: `Scene: {PRODUCT_NAME} displayed on invisible mannequin or premium hanger against clean {NEUTRAL_BASE} background. Fabric texture clearly visible. Color-accurate studio lighting showing TRUE garment color. IMPORTANT: Preserve exact product color - do not warm or cool shift. Style: Garment fills 70% of frame. Sharp focus on fabric detail. Clean product photography. Mood: Clean, premium, shoppable, true-to-life colors.`,

  /**
   * fashion_outerwear
   * MUST be outdoors - jackets, coats, etc.
   * No indoor substitutes ever
   */
  fashion_outerwear: `Scene: Model wearing {PRODUCT_NAME} OUTDOORS in urban street setting, park, or city environment. CRITICAL: Must be an outdoor location - sidewalk, street corner, park path, or urban backdrop. Weather context: autumn/winter vibes, cool temperature implied. Model in natural walking pose or confident stance. Environment shows sky, buildings, trees, or street elements. {COLOR_ATMOSPHERE} natural daylight. Style: Street style fashion photography. Dynamic, real-world context. {BRAND_TONE_MODIFIER}. Mood: Confident, stylish, ready for the day ahead.`,

  /**
   * beauty_lifestyle
   * Model in skincare routine
   */
  beauty_lifestyle: `Scene: Model applying {PRODUCT_NAME} in bright modern bathroom. Product visible in hand or on counter. Natural morning light from window. Genuine relaxed expression, mid-routine. Bathroom in {NEUTRAL_BASE} tones with accent in {SECONDARY_COLOR}. Style: Authentic skincare routine. Shallow depth of field. {BRAND_TONE_MODIFIER}. Mood: Aspirational but relatable self-care.`,

  /**
   * beauty_product
   * Product hero with minimal props
   */
  beauty_product: `Scene: {PRODUCT_NAME} centered on clean {NEUTRAL_BASE} surface. Single prop in {SECONDARY_COLOR}: botanical sprig, stone, or fabric. Soft directional natural light from left. Style: Product fills 60%. Sharp focus, blurred background. High contrast. {BRAND_TONE_MODIFIER}. Mood: Clean, premium, scroll-stopping.`,

  /**
   * pet_lifestyle
   * Happy pet with product
   */
  pet_lifestyle: `Scene: Happy pet joyfully engaging with {PRODUCT_NAME} in cozy home setting. Joyful moment — tail wagging or relaxed. Product visible in use. {SECONDARY_COLOR} touches in decor. {COLOR_ATMOSPHERE}. Style: Authentic pet lifestyle photography. {BRAND_TONE_MODIFIER}. Mood: Heartwarming, "my pet needs this."`,

  /**
   * home_room
   * Product in interior setting
   */
  home_room: `Scene: {PRODUCT_NAME} styled in beautiful room with interior harmonizing with brand: {NEUTRAL_BASE} walls and textiles, {SECONDARY_COLOR} accents. Natural daylight. {COLOR_ATMOSPHERE}. Style: Interior design lifestyle photography. {BRAND_TONE_MODIFIER}. Mood: "I want that room."`,

  /**
   * food_lifestyle
   * Food/beverage in appetizing setting
   */
  food_lifestyle: `Scene: {PRODUCT_NAME} presented in appetizing context — on beautiful table, in kitchen setting, or being enjoyed. Steam, texture, freshness visible. {COLOR_ATMOSPHERE} lighting. Props in {SECONDARY_COLOR} complement. Style: Food photography with lifestyle context. Shallow depth of field on product. {BRAND_TONE_MODIFIER}. Mood: Delicious, craveable, "I want to taste that."`,

  /**
   * tech_product
   * Tech product with spec focus
   */
  tech_product: `Scene: {PRODUCT_NAME} on clean {NEUTRAL_BASE} surface with subtle tech-appropriate props (cables, devices). Angle shows key ports/buttons/features. Even studio lighting revealing material quality. Style: Technical product photography with premium feel. Sharp focus on details. {BRAND_TONE_MODIFIER}. Mood: Modern, capable, trustworthy technology.`,

  /**
   * jewelry_closeup
   * Luxury jewelry close-up
   */
  jewelry_closeup: `Scene: {PRODUCT_NAME} in dramatic close-up showing sparkle, craftsmanship, detail. Soft dark {NEUTRAL_BASE} background or draped fabric. Dramatic directional lighting creating highlights and depth. May include elegant hand/neck/ear showing scale. Style: Luxury jewelry photography. Macro detail visible. {BRAND_TONE_MODIFIER}. Mood: Precious, desirable, "treat yourself."`,

  /**
   * universal_product
   * Fallback for unknown categories
   */
  universal_product: `Scene: {PRODUCT_NAME} on clean {NEUTRAL_BASE} surface with simple styling. {COLOR_ATMOSPHERE} lighting. Style: Product fills 60%. Sharp focus. {BRAND_TONE_MODIFIER}. Mood: Clean, premium, shoppable.`,

  /**
   * universal_lifestyle
   * Fallback with person
   */
  universal_lifestyle: `Scene: Person naturally using {PRODUCT_NAME} in appropriate setting. Product visible in use. {SECONDARY_COLOR} accents in environment. {COLOR_ATMOSPHERE}. Style: Authentic lifestyle photography. {BRAND_TONE_MODIFIER}. Mood: Aspirational, product in real life.`
} as const;

// =============================================================================
// BRAND TONE MODIFIERS
// =============================================================================

export const BRAND_TONE_MODIFIERS: Record<string, string> = {
  minimal: "clean minimal aesthetic, soft neutral tones, ample white space, sophisticated simplicity",
  bold: "bold vibrant colors, energetic dynamic composition, punchy saturated aesthetic, eye-catching contrast",
  luxury: "luxury premium aesthetic, dramatic moody lighting, rich dark tones, sophisticated elevated mood",
  warm_organic: "warm organic aesthetic, natural earthy tones, golden natural lighting, authentic handcrafted mood",
  playful: "playful fun aesthetic, bright cheerful tones, quirky whimsical composition, lighthearted joyful mood",
  clinical: "clinical clean aesthetic, bright even lighting, precise minimal composition, scientific trustworthy mood"
};

// =============================================================================
// COLOR ATMOSPHERES
// =============================================================================

export const COLOR_ATMOSPHERES: Record<string, string> = {
  warm: "warm golden lighting, earthy natural tones, cozy inviting atmosphere",
  cool: "cool crisp lighting, blue-gray tones, clean modern atmosphere",
  neutral: "soft even lighting, muted neutral tones, minimal clean atmosphere",
  high_contrast: "dramatic lighting, bold contrast between light and dark, striking visual impact",
  monochromatic: "tonal variations within single color family, sophisticated cohesive aesthetic"
};

// =============================================================================
// COLOR PSYCHOLOGY CHUNKS (price-tier colors)
// =============================================================================

export const COLOR_PSYCHOLOGY_CHUNKS = {
  /**
   * dopamine (< $50)
   * Impulse/scroll-stop appeal
   */
  dopamine: `Color strategy: Use dopamine-inducing saturated colors — electric pinks, vibrant blues, sunny yellows, coral oranges. High saturation creates impulse appeal and youthful energy. Background pops with bold color blocking. Accent lighting adds playful warmth. Colors should feel energizing, fun, and attention-grabbing.`,

  /**
   * rich_warm ($50-$150)
   * Craft quality appeal
   */
  rich_warm: `Color strategy: Use rich warm tones — burnished golds, warm browns, terracotta, amber, deep caramels, warm creams. Colors convey quality and craftsmanship without excess. Lighting has golden-hour warmth. Background uses earthy neutrals with warm metallic accents. Colors should feel premium but accessible, artisanal and trustworthy.`,

  /**
   * luxury_deep (> $150)
   * Color drenching for luxury
   */
  luxury_deep: `Color strategy: Use luxury deep colors with color drenching technique — rich burgundies, deep forest greens, midnight blues, charcoal blacks, deep plums. Apply single color family across entire scene for sophisticated monochromatic effect. Dramatic shadows and moody lighting. Colors should feel exclusive, elevated, and worth the investment.`,

  /**
   * health_eco (health category, any price)
   * Wellness green tones
   */
  health_eco: `Color strategy: Use natural wellness green tones — sage greens, eucalyptus, mint, olive, forest green accents. Complement with natural wood, cream, and soft earth tones. Lighting is bright and clean with natural warmth. Colors should feel healthy, natural, pure, and trustworthy. Avoid artificial-looking saturated colors.`
} as const;

// =============================================================================
// COMPOSITION RULES (applied to all creatives)
// =============================================================================

export const COMPOSITION_RULES_CHUNK = `Composition rules: Product fills 60-70% of frame as clear hero. Apply Rule of Thirds — position product at intersection points, not dead center. Default camera angle: 45-degree downward angle for dimensional depth. Reserve 15-20% negative space (top or sides) for text overlay zone — keep this area clean and uncluttered. Use selective focus: sharp foreground on product, softly blurred background for depth separation. Ensure clear visual hierarchy with single dominant focal point.`;

// =============================================================================
// HELPER: Select creative chunk based on strategy and category
// =============================================================================

import type { ProductCreativeIntelligence, Platform, ProductCategory, CreativeStrategy, BrandTone } from "./prompts.server";

/**
 * Select the appropriate chunk based on strategy, category, and context
 *
 * Selection order:
 * 1. forceStrategy param provided → use STRATEGY_CHUNKS directly
 * 2. Outerwear keywords detected → always fashion_outerwear
 * 3. Strategy-based selection from STRATEGY_CHUNKS
 * 4. Category-specific fallbacks from CATEGORY_CHUNKS
 */
export function selectCreativeChunk(
  strategy: CreativeStrategy,
  category: ProductCategory,
  ci: ProductCreativeIntelligence,
  productTitle?: string,
  productDescription?: string
): string {
  // Check for outerwear (must be outdoors)
  if (productTitle) {
    const text = `${productTitle} ${productDescription || ""}`.toLowerCase();
    const outerwearKeywords = ["jacket", "coat", "parka", "windbreaker", "raincoat", "overcoat", "trench", "puffer", "bomber jacket", "denim jacket", "leather jacket", "down jacket", "winter coat", "rain jacket", "blazer"];
    if (outerwearKeywords.some(k => text.includes(k))) {
      return CATEGORY_CHUNKS.fashion_outerwear;
    }
  }

  // Use strategy chunk if available
  if (STRATEGY_CHUNKS[strategy]) {
    return STRATEGY_CHUNKS[strategy];
  }

  // Category-specific fallbacks
  switch (category) {
    case "fashion":
      return ci.humanScore >= 50 ? CATEGORY_CHUNKS.fashion_lifestyle : CATEGORY_CHUNKS.fashion_product;
    case "beauty":
      return ci.humanScore >= 50 ? CATEGORY_CHUNKS.beauty_lifestyle : CATEGORY_CHUNKS.beauty_product;
    case "jewelry":
      return CATEGORY_CHUNKS.jewelry_closeup;
    case "pet":
      return CATEGORY_CHUNKS.pet_lifestyle;
    case "home":
      return CATEGORY_CHUNKS.home_room;
    case "food":
      return CATEGORY_CHUNKS.food_lifestyle;
    case "tech":
      return CATEGORY_CHUNKS.tech_product;
    default:
      return ci.humanScore >= 50 ? CATEGORY_CHUNKS.universal_lifestyle : CATEGORY_CHUNKS.universal_product;
  }
}

// =============================================================================
// TYPE EXPORTS
// =============================================================================

export type StrategyChunkKey = keyof typeof STRATEGY_CHUNKS;
export type CategoryChunkKey = keyof typeof CATEGORY_CHUNKS;
export type ColorPsychologyKey = keyof typeof COLOR_PSYCHOLOGY_CHUNKS;
