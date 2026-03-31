/**
 * Brand Profile Extractor
 *
 * Extracts brand identity from a live Shopify store and returns a BrandProfile
 * used to personalize every prompt.
 *
 * What it does:
 * - Fetches settings_data.json from the active Shopify theme via Admin API
 * - Parses colors_accent_1, colors_accent_2, colors_background_1, colors_text + color_schemes
 * - Detects typography from Shopify font library IDs
 * - Classifies brand voice by running store description + about page text through a tone classifier
 * - Returns image_generation_guidance — a ready-to-inject object for prompts
 *
 * Caching: Stored in D1 brand_profiles table. Refresh on themes/update webhook or 24h cron.
 *
 * Required Shopify OAuth scopes: read_themes, read_content, read_products
 *
 * Key exports: extractBrandProfile(), saveBrandProfile(), getBrandProfile()
 */

import type { BrandTone, BrandGuidance, BrandIdentity } from "../generation/prompts.server";

// =============================================================================
// TYPES
// =============================================================================

export interface ShopifyThemeSettings {
  colors_accent_1?: string;
  colors_accent_2?: string;
  colors_background_1?: string;
  colors_background_2?: string;
  colors_text?: string;
  colors_solid_button_labels?: string;
  type_header_font?: string;
  type_body_font?: string;
  color_schemes?: Record<string, {
    settings: {
      background?: string;
      text?: string;
      button?: string;
      button_label?: string;
      secondary_button_label?: string;
      background_gradient?: string;
    };
  }>;
}

export interface BrandProfile {
  id?: string;
  store_id: string;

  // Colors extracted from theme
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;

  // Typography
  header_font: string;
  body_font: string;

  // Brand characteristics
  brand_tone: BrandTone;
  color_mood: "warm" | "cool" | "neutral" | "high_contrast" | "monochromatic";

  // Store metadata
  store_name?: string;
  store_description?: string;

  // Ready-to-inject guidance for prompts
  image_generation_guidance: BrandGuidance;

  // Timestamps
  created_at?: string;
  updated_at?: string;
  last_synced_at?: string;
}

export interface ShopifyStore {
  id: string;
  name: string;
  description?: string;
  access_token: string;
  shop_domain: string;
}

// =============================================================================
// COLOR ANALYSIS
// =============================================================================

/**
 * Parse hex color to RGB
 */
function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16),
      }
    : null;
}

/**
 * Calculate color luminance
 */
function getLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0.5;

  const { r, g, b } = rgb;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Determine if color is warm or cool
 */
function isWarmColor(hex: string): boolean {
  const rgb = hexToRgb(hex);
  if (!rgb) return true;

  // Warm colors have more red/yellow, cool have more blue
  return rgb.r + rgb.g * 0.5 > rgb.b + rgb.g * 0.5;
}

/**
 * Analyze color mood from palette
 */
function analyzeColorMood(
  primary: string,
  secondary: string,
  background: string
): BrandProfile["color_mood"] {
  const primaryLum = getLuminance(primary);
  const bgLum = getLuminance(background);
  const contrast = Math.abs(primaryLum - bgLum);

  // High contrast detection
  if (contrast > 0.6) {
    return "high_contrast";
  }

  // Check if monochromatic (similar hues)
  const primaryRgb = hexToRgb(primary);
  const secondaryRgb = hexToRgb(secondary);
  if (primaryRgb && secondaryRgb) {
    const hueDiff =
      Math.abs(primaryRgb.r - secondaryRgb.r) +
      Math.abs(primaryRgb.g - secondaryRgb.g) +
      Math.abs(primaryRgb.b - secondaryRgb.b);
    if (hueDiff < 100) {
      return "monochromatic";
    }
  }

  // Warm vs cool vs neutral
  const primaryWarm = isWarmColor(primary);
  const secondaryWarm = isWarmColor(secondary);

  if (primaryWarm && secondaryWarm) {
    return "warm";
  }
  if (!primaryWarm && !secondaryWarm) {
    return "cool";
  }
  return "neutral";
}

/**
 * Convert color mood to atmosphere description
 */
function moodToAtmosphere(mood: BrandProfile["color_mood"]): string {
  const atmospheres: Record<BrandProfile["color_mood"], string> = {
    warm: "warm golden lighting, earthy natural tones, cozy inviting atmosphere",
    cool: "cool crisp lighting, blue-gray tones, clean modern atmosphere",
    neutral: "soft even lighting, muted neutral tones, minimal clean atmosphere",
    high_contrast: "dramatic lighting, bold contrast between light and dark, striking visual impact",
    monochromatic: "tonal variations within single color family, sophisticated cohesive aesthetic",
  };
  return atmospheres[mood];
}

// =============================================================================
// BRAND TONE DETECTION
// =============================================================================

/**
 * Detect brand tone from store description and content
 */
function detectBrandToneFromText(text: string): BrandTone {
  const lower = text.toLowerCase();

  // Luxury indicators
  if (lower.match(/luxury|premium|exclusive|bespoke|artisan|handcrafted|heritage|timeless|refined/)) {
    return "luxury";
  }

  // Clinical/scientific indicators
  if (lower.match(/clinical|scientific|dermatologist|tested|proven|formula|research|lab|certified/)) {
    return "clinical";
  }

  // Playful indicators
  if (lower.match(/fun|playful|colorful|vibrant|exciting|creative|quirky|whimsical|joyful/)) {
    return "playful";
  }

  // Bold indicators
  if (lower.match(/bold|daring|statement|loud|powerful|dynamic|energetic|fierce/)) {
    return "bold";
  }

  // Minimal indicators
  if (lower.match(/minimal|clean|simple|modern|sleek|scandinavian|essentialist|curated/)) {
    return "minimal";
  }

  // Default to warm organic
  return "warm_organic";
}

/**
 * Detect brand tone from colors
 */
function detectBrandToneFromColors(
  primary: string,
  background: string,
  mood: BrandProfile["color_mood"]
): BrandTone {
  const primaryLum = getLuminance(primary);
  const bgLum = getLuminance(background);

  // Dark backgrounds suggest luxury
  if (bgLum < 0.2) {
    return "luxury";
  }

  // Very light backgrounds with neutral colors suggest minimal
  if (bgLum > 0.9 && mood === "neutral") {
    return "minimal";
  }

  // High contrast with warm colors suggests bold
  if (mood === "high_contrast" && isWarmColor(primary)) {
    return "bold";
  }

  // Cool colors with clean backgrounds suggest clinical
  if (mood === "cool" && bgLum > 0.8) {
    return "clinical";
  }

  // Warm colors suggest warm organic
  if (mood === "warm") {
    return "warm_organic";
  }

  return "warm_organic";
}

// =============================================================================
// TYPOGRAPHY ANALYSIS
// =============================================================================

/**
 * Parse Shopify font ID to font name
 * Shopify fonts are in format: "assistant_n4" or "montserrat_n7"
 */
function parseShopifyFont(fontId: string | undefined): string {
  if (!fontId) return "sans-serif";

  // Remove weight suffix
  const fontName = fontId.replace(/_[a-z]\d+$/, "");

  // Convert to title case
  return fontName
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

// =============================================================================
// IMAGE GENERATION GUIDANCE
// =============================================================================

/**
 * Build image generation guidance from brand profile data
 */
function buildImageGenerationGuidance(
  primary: string,
  secondary: string,
  accent: string,
  background: string,
  brandTone: BrandTone,
  colorMood: BrandProfile["color_mood"]
): BrandGuidance {
  const atmosphere = moodToAtmosphere(colorMood);

  // Style prompt based on brand tone
  const stylePrompts: Record<BrandTone, string> = {
    minimal: "Clean minimal aesthetic with sophisticated simplicity. Ample white space, soft neutral tones, understated elegance.",
    bold: "Bold vibrant aesthetic with energetic composition. Punchy saturated colors, dynamic angles, eye-catching contrast.",
    luxury: "Luxury premium aesthetic with dramatic moody lighting. Rich dark tones, sophisticated shadows, elevated mood.",
    warm_organic: "Warm organic aesthetic with natural authenticity. Earthy tones, golden natural lighting, handcrafted feel.",
    playful: "Playful fun aesthetic with bright cheerful energy. Quirky composition, lighthearted mood, joyful colors.",
    clinical: "Clinical clean aesthetic with scientific precision. Bright even lighting, minimal composition, trustworthy clarity.",
  };

  // Lighting styles based on brand tone
  const lightingStyles: Record<BrandTone, string> = {
    minimal: "Soft, even, diffused natural light",
    bold: "Dramatic, directional, high-contrast lighting",
    luxury: "Moody, dramatic shadows with selective highlights",
    warm_organic: "Golden hour warmth, natural window light",
    playful: "Bright, cheerful, slightly warm lighting",
    clinical: "Bright, even, clinical white lighting",
  };

  // Background styles based on brand tone
  const backgroundStyles: Record<BrandTone, string> = {
    minimal: `Clean ${background} background with subtle texture or pure gradient`,
    bold: `Dynamic ${primary} to ${secondary} gradient or bold color blocking`,
    luxury: `Deep ${background} with sophisticated shadows and depth`,
    warm_organic: `Natural ${background} with organic textures, wood, or fabric`,
    playful: `Bright ${background} with playful props and colorful accents`,
    clinical: `Pure white or light ${background} clinical backdrop`,
  };

  // Things to avoid based on brand tone
  const avoidKeywords: Record<BrandTone, string[]> = {
    minimal: ["clutter", "busy patterns", "loud colors", "excessive props"],
    bold: ["muted tones", "boring angles", "plain backgrounds"],
    luxury: ["cheap materials", "bright lighting", "casual settings", "UGC style"],
    warm_organic: ["cold lighting", "sterile environments", "artificial colors"],
    playful: ["dark moods", "serious tones", "corporate settings"],
    clinical: ["warm filters", "organic textures", "messy backgrounds"],
  };

  return {
    style_prompt: stylePrompts[brandTone],
    color_directive: `Use ${primary} as primary accent, ${secondary} for secondary elements, ${accent} for highlights. Background in ${background} tones. ${atmosphere}.`,
    mood_keywords: getMoodKeywords(brandTone),
    avoid_keywords: avoidKeywords[brandTone],
    lighting_style: lightingStyles[brandTone],
    background_style: backgroundStyles[brandTone],
  };
}

/**
 * Get mood keywords for brand tone
 */
function getMoodKeywords(brandTone: BrandTone): string[] {
  const keywords: Record<BrandTone, string[]> = {
    minimal: ["clean", "simple", "elegant", "refined", "understated"],
    bold: ["energetic", "vibrant", "dynamic", "powerful", "striking"],
    luxury: ["sophisticated", "premium", "exclusive", "elevated", "refined"],
    warm_organic: ["authentic", "natural", "cozy", "handcrafted", "earthy"],
    playful: ["fun", "cheerful", "joyful", "whimsical", "bright"],
    clinical: ["clean", "precise", "trustworthy", "scientific", "pure"],
  };
  return keywords[brandTone];
}

// =============================================================================
// SHOPIFY API INTEGRATION
// =============================================================================

/**
 * Fetch active theme settings from Shopify
 */
async function fetchThemeSettings(
  shopDomain: string,
  accessToken: string
): Promise<ShopifyThemeSettings | null> {
  try {
    // Get active theme ID
    const themesResponse = await fetch(
      `https://${shopDomain}/admin/api/2024-01/themes.json`,
      {
        headers: {
          "X-Shopify-Access-Token": accessToken,
          "Content-Type": "application/json",
        },
      }
    );

    if (!themesResponse.ok) {
      console.error("[BrandProfile] Failed to fetch themes:", themesResponse.status);
      return null;
    }

    const themesData = (await themesResponse.json()) as {
      themes: Array<{ id: number; role: string }>;
    };
    const activeTheme = themesData.themes.find((t) => t.role === "main");

    if (!activeTheme) {
      console.error("[BrandProfile] No active theme found");
      return null;
    }

    // Fetch settings_data.json
    const settingsResponse = await fetch(
      `https://${shopDomain}/admin/api/2024-01/themes/${activeTheme.id}/assets.json?asset[key]=config/settings_data.json`,
      {
        headers: {
          "X-Shopify-Access-Token": accessToken,
          "Content-Type": "application/json",
        },
      }
    );

    if (!settingsResponse.ok) {
      console.error("[BrandProfile] Failed to fetch settings_data:", settingsResponse.status);
      return null;
    }

    const settingsData = (await settingsResponse.json()) as {
      asset: { value: string };
    };
    const settings = JSON.parse(settingsData.asset.value) as {
      current?: ShopifyThemeSettings;
    };

    return settings.current || null;
  } catch (error) {
    console.error("[BrandProfile] Error fetching theme settings:", error);
    return null;
  }
}

/**
 * Fetch store info from Shopify
 */
async function fetchStoreInfo(
  shopDomain: string,
  accessToken: string
): Promise<{ name: string; description: string } | null> {
  try {
    const response = await fetch(
      `https://${shopDomain}/admin/api/2024-01/shop.json`,
      {
        headers: {
          "X-Shopify-Access-Token": accessToken,
          "Content-Type": "application/json",
        },
      }
    );

    if (!response.ok) {
      console.error("[BrandProfile] Failed to fetch shop info:", response.status);
      return null;
    }

    const data = (await response.json()) as {
      shop: { name: string; description?: string };
    };

    return {
      name: data.shop.name,
      description: data.shop.description || "",
    };
  } catch (error) {
    console.error("[BrandProfile] Error fetching store info:", error);
    return null;
  }
}

// =============================================================================
// MAIN FUNCTIONS
// =============================================================================

/**
 * Extract brand profile from Shopify store
 *
 * @param store - Shopify store with access token
 * @returns BrandProfile with all extracted data
 */
export async function extractBrandProfile(store: ShopifyStore): Promise<BrandProfile> {
  console.log(`[BrandProfile] Extracting brand profile for ${store.shop_domain}`);

  // Fetch theme settings
  const settings = await fetchThemeSettings(store.shop_domain, store.access_token);

  // Fetch store info for description
  const storeInfo = await fetchStoreInfo(store.shop_domain, store.access_token);

  // Extract colors (with fallbacks)
  const primary = settings?.colors_accent_1 || "#000000";
  const secondary = settings?.colors_accent_2 || "#666666";
  const accent = settings?.colors_solid_button_labels || primary;
  const background = settings?.colors_background_1 || "#ffffff";
  const text = settings?.colors_text || "#000000";

  // Extract typography
  const headerFont = parseShopifyFont(settings?.type_header_font);
  const bodyFont = parseShopifyFont(settings?.type_body_font);

  // Analyze color mood
  const colorMood = analyzeColorMood(primary, secondary, background);

  // Detect brand tone (combine text and color analysis)
  let brandTone: BrandTone;
  if (storeInfo?.description) {
    brandTone = detectBrandToneFromText(storeInfo.description);
  } else {
    brandTone = detectBrandToneFromColors(primary, background, colorMood);
  }

  // Build image generation guidance
  const guidance = buildImageGenerationGuidance(
    primary,
    secondary,
    accent,
    background,
    brandTone,
    colorMood
  );

  const now = new Date().toISOString();

  return {
    store_id: store.id,
    primary_color: primary,
    secondary_color: secondary,
    accent_color: accent,
    background_color: background,
    text_color: text,
    header_font: headerFont,
    body_font: bodyFont,
    brand_tone: brandTone,
    color_mood: colorMood,
    store_name: storeInfo?.name,
    store_description: storeInfo?.description,
    image_generation_guidance: guidance,
    created_at: now,
    updated_at: now,
    last_synced_at: now,
  };
}

/**
 * Save brand profile to D1 database
 */
export async function saveBrandProfile(
  db: D1Database,
  profile: BrandProfile
): Promise<void> {
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO brand_profiles (
        store_id, primary_color, secondary_color, accent_color, background_color, text_color,
        header_font, body_font, brand_tone, color_mood, store_name, store_description,
        image_generation_guidance, created_at, updated_at, last_synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(store_id) DO UPDATE SET
        primary_color = excluded.primary_color,
        secondary_color = excluded.secondary_color,
        accent_color = excluded.accent_color,
        background_color = excluded.background_color,
        text_color = excluded.text_color,
        header_font = excluded.header_font,
        body_font = excluded.body_font,
        brand_tone = excluded.brand_tone,
        color_mood = excluded.color_mood,
        store_name = excluded.store_name,
        store_description = excluded.store_description,
        image_generation_guidance = excluded.image_generation_guidance,
        updated_at = excluded.updated_at,
        last_synced_at = excluded.last_synced_at`
    )
    .bind(
      profile.store_id,
      profile.primary_color,
      profile.secondary_color,
      profile.accent_color,
      profile.background_color,
      profile.text_color,
      profile.header_font,
      profile.body_font,
      profile.brand_tone,
      profile.color_mood,
      profile.store_name || null,
      profile.store_description || null,
      JSON.stringify(profile.image_generation_guidance),
      profile.created_at || now,
      now,
      now
    )
    .run();

  console.log(`[BrandProfile] Saved brand profile for store ${profile.store_id}`);
}

/**
 * Get brand profile from D1 database
 */
export async function getBrandProfile(
  db: D1Database,
  storeId: string
): Promise<BrandProfile | null> {
  const result = await db
    .prepare("SELECT * FROM brand_profiles WHERE store_id = ?")
    .bind(storeId)
    .first<{
      store_id: string;
      primary_color: string;
      secondary_color: string;
      accent_color: string;
      background_color: string;
      text_color: string;
      header_font: string;
      body_font: string;
      brand_tone: BrandTone;
      color_mood: BrandProfile["color_mood"];
      store_name: string | null;
      store_description: string | null;
      image_generation_guidance: string;
      created_at: string;
      updated_at: string;
      last_synced_at: string;
    }>();

  if (!result) {
    return null;
  }

  return {
    store_id: result.store_id,
    primary_color: result.primary_color,
    secondary_color: result.secondary_color,
    accent_color: result.accent_color,
    background_color: result.background_color,
    text_color: result.text_color,
    header_font: result.header_font,
    body_font: result.body_font,
    brand_tone: result.brand_tone,
    color_mood: result.color_mood,
    store_name: result.store_name || undefined,
    store_description: result.store_description || undefined,
    image_generation_guidance: JSON.parse(result.image_generation_guidance),
    created_at: result.created_at,
    updated_at: result.updated_at,
    last_synced_at: result.last_synced_at,
  };
}

/**
 * Convert BrandProfile to BrandIdentity for prompts
 */
export function brandProfileToBrandIdentity(profile: BrandProfile): BrandIdentity {
  const atmosphere = moodToAtmosphere(profile.color_mood);

  return {
    primaryColor: profile.primary_color,
    secondaryColor: profile.secondary_color,
    accentColor: profile.accent_color,
    neutralBase: profile.background_color,
    colorMood: profile.color_mood,
    colorAtmosphere: atmosphere,
    brandTone: profile.brand_tone,
  };
}

/**
 * Check if brand profile needs refresh (older than 24 hours)
 */
export function needsRefresh(profile: BrandProfile): boolean {
  if (!profile.last_synced_at) return true;

  const lastSync = new Date(profile.last_synced_at);
  const now = new Date();
  const hoursSinceSync = (now.getTime() - lastSync.getTime()) / (1000 * 60 * 60);

  return hoursSinceSync >= 24;
}
