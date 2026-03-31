/**
 * Cloudinary Ad Compositing Service
 *
 * Smart ad generation that adapts to:
 * - Product category (fashion, jewelry, skincare, pets)
 * - Trending styles and seasonal events
 * - Whether text/banners are needed at all
 *
 * Fashion/Jewelry: Minimal text, product hero
 * Skincare: Benefits-focused, clean aesthetic
 * Pets: Playful, can have more text
 */

const CLOUDINARY_CLOUD_NAME = "dygob2vm2";

export interface TextOverlayConfig {
  headline?: string;
  price?: string;
  cta?: string;
  banner?: string; // Optional promotional banner (e.g., "20% OFF", "NEW")
  headlineColor?: string;
  ctaColor?: string;
  ctaBgColor?: string;
  priceColor?: string;
  bannerColor?: string;
  bannerBgColor?: string;
}

export interface AdFormat {
  name: string;
  width: number;
  height: number;
  aspectRatio: string;
}

export type ProductCategory = "fashion" | "jewelry" | "skincare" | "pets" | "general";

export interface AdStyleConfig {
  category: ProductCategory;
  showHeadline: boolean;
  showPrice: boolean;
  showCta: boolean;
  showBanner: boolean;
  productSize: "small" | "medium" | "large" | "hero";
  textPosition: "top" | "bottom" | "minimal";
}

export const AD_FORMATS: Record<string, AdFormat> = {
  square: { name: "Square", width: 1080, height: 1080, aspectRatio: "1:1" },
  portrait: { name: "Portrait", width: 1080, height: 1350, aspectRatio: "4:5" },
  story: { name: "Story", width: 1080, height: 1920, aspectRatio: "9:16" },
};

/**
 * Category-specific style presets
 * Based on what performs well for each niche
 */
const CATEGORY_STYLES: Record<ProductCategory, AdStyleConfig> = {
  fashion: {
    category: "fashion",
    showHeadline: false, // Let the product speak
    showPrice: true,
    showCta: true,
    showBanner: false, // Only for sales
    productSize: "hero",
    textPosition: "bottom",
  },
  jewelry: {
    category: "jewelry",
    showHeadline: false, // Minimal, elegant
    showPrice: true,
    showCta: true,
    showBanner: false,
    productSize: "hero",
    textPosition: "bottom",
  },
  skincare: {
    category: "skincare",
    showHeadline: true, // Benefits matter
    showPrice: true,
    showCta: true,
    showBanner: false,
    productSize: "large",
    textPosition: "bottom",
  },
  pets: {
    category: "pets",
    showHeadline: true, // Playful messaging
    showPrice: true,
    showCta: true,
    showBanner: false,
    productSize: "large",
    textPosition: "bottom",
  },
  general: {
    category: "general",
    showHeadline: true,
    showPrice: true,
    showCta: true,
    showBanner: false,
    productSize: "large",
    textPosition: "bottom",
  },
};

/**
 * Determine if a promotional banner should show based on trends/events
 */
export function shouldShowBanner(trends?: {
  hasActiveSale?: boolean;
  isNewProduct?: boolean;
  seasonalEvent?: string;
  trendingHashtag?: string;
}): { show: boolean; text?: string; bgColor?: string } {
  if (!trends) return { show: false };

  // Active sale - always show
  if (trends.hasActiveSale) {
    return { show: true, text: "SALE", bgColor: "FF3366" };
  }

  // New product launch
  if (trends.isNewProduct) {
    return { show: true, text: "NEW", bgColor: "8B5CF6" };
  }

  // Seasonal events
  if (trends.seasonalEvent) {
    const events: Record<string, { text: string; bgColor: string }> = {
      "black-friday": { text: "BLACK FRIDAY", bgColor: "000000" },
      "cyber-monday": { text: "CYBER MONDAY", bgColor: "0EA5E9" },
      "valentines": { text: "VALENTINE'S", bgColor: "EC4899" },
      "mothers-day": { text: "MOTHER'S DAY", bgColor: "F472B6" },
      "christmas": { text: "HOLIDAY SALE", bgColor: "DC2626" },
      "summer-sale": { text: "SUMMER SALE", bgColor: "F59E0B" },
    };
    const event = events[trends.seasonalEvent];
    if (event) return { show: true, ...event };
  }

  return { show: false };
}

/**
 * Build smart ad with category-aware styling
 */
export function buildAdWithTextOverlays(
  backgroundUrl: string,
  productUrl: string,
  text: TextOverlayConfig,
  format: AdFormat = AD_FORMATS.portrait,
  category: ProductCategory = "general",
  trends?: Parameters<typeof shouldShowBanner>[0]
): string {
  const { width, height } = format;
  const style = CATEGORY_STYLES[category];
  const bannerInfo = shouldShowBanner(trends);

  // Override style if banner/text explicitly provided
  const showBanner = bannerInfo.show || !!text.banner;
  const showHeadline = style.showHeadline && !!text.headline;
  const showPrice = style.showPrice && !!text.price;
  const showCta = style.showCta && !!text.cta;

  // Colors
  const priceColor = (text.priceColor || "FFFFFF").replace("#", "");
  const ctaColor = (text.ctaColor || "FFFFFF").replace("#", "");
  const ctaBgColor = (text.ctaBgColor || "FF6B35").replace("#", "");
  const headlineColor = (text.headlineColor || "FFFFFF").replace("#", "");
  const bannerBgColor = (text.bannerBgColor || bannerInfo.bgColor || "FF3366").replace("#", "");
  const bannerTextColor = (text.bannerColor || "FFFFFF").replace("#", "");

  // Product sizing based on style
  const productSizes = {
    small: { w: 0.5, h: 0.35 },
    medium: { w: 0.65, h: 0.45 },
    large: { w: 0.75, h: 0.55 },
    hero: { w: 0.85, h: 0.65 },
  };
  const pSize = productSizes[style.productSize];
  const productW = Math.round(width * pSize.w);
  const productH = Math.round(height * pSize.h);

  // Font sizes
  const headlineSize = Math.round(width * 0.035);
  const priceSize = Math.round(width * 0.045);
  const ctaSize = Math.round(width * 0.030);
  const bannerSize = Math.round(width * 0.028);

  // Positions - product upper, text at bottom
  const productY = Math.round(height * 0.08);
  const ctaY = Math.round(height * 0.04);
  const priceY = showCta ? Math.round(height * 0.12) : Math.round(height * 0.06);
  const headlineY = showPrice ? Math.round(height * 0.20) : Math.round(height * 0.12);
  const bannerY = Math.round(height * 0.03);

  // Encode URLs
  const productB64 = btoa(productUrl)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const encText = (s: string) =>
    encodeURIComponent(s.substring(0, 25)).replace(/%20/g, "%2520");

  // Build transformation chain
  const transforms: string[] = [
    // 1. Resize background
    `c_fill,w_${width},h_${height}`,

    // 2. Product image (upper-center)
    `l_fetch:${productB64}`,
    `c_fit,w_${productW},h_${productH}`,
    `fl_layer_apply,g_center,y_-${productY}`,
  ];

  // 3. Headline (if showing)
  if (showHeadline && text.headline) {
    transforms.push(
      `l_text:Montserrat_${headlineSize}_bold:${encText(text.headline)}`,
      `co_rgb:${headlineColor}`,
      `fl_layer_apply,g_south,y_${headlineY}`
    );
  }

  // 4. Price (if showing)
  if (showPrice && text.price) {
    transforms.push(
      `l_text:Montserrat_${priceSize}_bold:${encText(text.price)}`,
      `co_rgb:${priceColor}`,
      `fl_layer_apply,g_south,y_${priceY}`
    );
  }

  // 5. CTA button (if showing)
  if (showCta && text.cta) {
    transforms.push(
      `l_text:Montserrat_${ctaSize}_bold:${encText(text.cta)}`,
      `co_rgb:${ctaColor},b_rgb:${ctaBgColor},bo_16px_solid_rgb:${ctaBgColor},r_30`,
      `fl_layer_apply,g_south,y_${ctaY}`
    );
  }

  // 6. Promotional banner (if showing) - top corner
  if (showBanner) {
    const bannerText = text.banner || bannerInfo.text || "SALE";
    transforms.push(
      `l_text:Montserrat_${bannerSize}_bold:${encText(bannerText)}`,
      `co_rgb:${bannerTextColor},b_rgb:${bannerBgColor},bo_12px_solid_rgb:${bannerBgColor},r_8`,
      `fl_layer_apply,g_north_east,x_${Math.round(width * 0.05)},y_${bannerY}`
    );
  }

  const bgEncoded = encodeURIComponent(backgroundUrl);
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/fetch/${transforms.join("/")}/${bgEncoded}`;
}

/**
 * Generate all format variations for an ad
 */
export function generateAllFormats(
  backgroundUrl: string,
  productUrl: string,
  text: TextOverlayConfig,
  category: ProductCategory = "general",
  trends?: Parameters<typeof shouldShowBanner>[0]
): Map<string, string> {
  const results = new Map<string, string>();
  for (const [key, format] of Object.entries(AD_FORMATS)) {
    results.set(key, buildAdWithTextOverlays(backgroundUrl, productUrl, text, format, category, trends));
  }
  return results;
}

/**
 * Build a simple composite URL without any text
 * For categories that need minimal styling (fashion/jewelry hero shots)
 */
export function buildCleanProductAd(
  backgroundUrl: string,
  productUrl: string,
  format: AdFormat = AD_FORMATS.portrait
): string {
  const { width, height } = format;
  const productB64 = btoa(productUrl)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  // Hero-sized product, no text
  const productW = Math.round(width * 0.85);
  const productH = Math.round(height * 0.70);

  const transforms = [
    `c_fill,w_${width},h_${height}`,
    `l_fetch:${productB64}`,
    `c_fit,w_${productW},h_${productH}`,
    `fl_layer_apply,g_center`,
  ].join("/");

  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/fetch/${transforms}/${encodeURIComponent(backgroundUrl)}`;
}

// Re-export for backwards compatibility
export const buildSimpleComposite = buildCleanProductAd;
