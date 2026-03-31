/**
 * Trend Detection Service
 *
 * Automatically detects what's trending and determines ad styling:
 * - Seasonal events (Black Friday, Valentine's, Christmas, etc.)
 * - New products (added in last 7 days)
 * - Active sales (compare_at_price > price)
 * - Performance trends (what's working in the category)
 *
 * This data feeds into the ad generation to add banners/styling when relevant.
 */

export interface TrendContext {
  hasActiveSale: boolean;
  salePercentage?: number;
  isNewProduct: boolean;
  daysSinceCreated?: number;
  seasonalEvent?: string;
  seasonalEventName?: string;
  trendingStyle?: "minimal" | "bold" | "lifestyle";
  suggestedBannerText?: string;
  suggestedBannerColor?: string;
}

export interface ProductForTrends {
  id: string;
  title: string;
  price?: number;
  compareAtPrice?: number;
  createdAt?: string | Date;
  category?: string;
}

export interface StoreTrends {
  hasStoreSale?: boolean;
  saleEventName?: string;
  topPerformingStyle?: "minimal" | "bold" | "lifestyle";
}

/**
 * Seasonal Events Calendar
 * Dates are approximate - events activate a few days before
 */
const SEASONAL_EVENTS: {
  name: string;
  id: string;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
  bannerText: string;
  bannerColor: string;
}[] = [
  // Q1
  {
    name: "New Year Sale",
    id: "new-year",
    startMonth: 1, startDay: 1,
    endMonth: 1, endDay: 7,
    bannerText: "NEW YEAR SALE",
    bannerColor: "8B5CF6",
  },
  {
    name: "Valentine's Day",
    id: "valentines",
    startMonth: 2, startDay: 7,
    endMonth: 2, endDay: 14,
    bannerText: "VALENTINE'S",
    bannerColor: "EC4899",
  },

  // Q2
  {
    name: "Mother's Day",
    id: "mothers-day",
    startMonth: 5, startDay: 1,
    endMonth: 5, endDay: 12, // 2nd Sunday varies, cover the range
    bannerText: "MOTHER'S DAY",
    bannerColor: "F472B6",
  },
  {
    name: "Memorial Day",
    id: "memorial-day",
    startMonth: 5, startDay: 20,
    endMonth: 5, endDay: 31,
    bannerText: "MEMORIAL DAY",
    bannerColor: "3B82F6",
  },

  // Q3
  {
    name: "Summer Sale",
    id: "summer-sale",
    startMonth: 6, startDay: 15,
    endMonth: 7, endDay: 15,
    bannerText: "SUMMER SALE",
    bannerColor: "F59E0B",
  },
  {
    name: "Back to School",
    id: "back-to-school",
    startMonth: 8, startDay: 1,
    endMonth: 9, endDay: 7,
    bannerText: "BACK TO SCHOOL",
    bannerColor: "10B981",
  },
  {
    name: "Labor Day",
    id: "labor-day",
    startMonth: 8, startDay: 28,
    endMonth: 9, endDay: 7,
    bannerText: "LABOR DAY SALE",
    bannerColor: "EF4444",
  },

  // Q4 - The big ones
  {
    name: "Halloween",
    id: "halloween",
    startMonth: 10, startDay: 20,
    endMonth: 10, endDay: 31,
    bannerText: "HALLOWEEN",
    bannerColor: "F97316",
  },
  {
    name: "Black Friday",
    id: "black-friday",
    startMonth: 11, startDay: 20,
    endMonth: 11, endDay: 29,
    bannerText: "BLACK FRIDAY",
    bannerColor: "000000",
  },
  {
    name: "Cyber Monday",
    id: "cyber-monday",
    startMonth: 11, startDay: 27,
    endMonth: 12, endDay: 3,
    bannerText: "CYBER MONDAY",
    bannerColor: "0EA5E9",
  },
  {
    name: "Holiday Sale",
    id: "christmas",
    startMonth: 12, startDay: 1,
    endMonth: 12, endDay: 25,
    bannerText: "HOLIDAY SALE",
    bannerColor: "DC2626",
  },
  {
    name: "Year End Sale",
    id: "year-end",
    startMonth: 12, startDay: 26,
    endMonth: 12, endDay: 31,
    bannerText: "YEAR END SALE",
    bannerColor: "6366F1",
  },
];

/**
 * Detect current seasonal event based on date
 */
export function detectSeasonalEvent(date: Date = new Date()): {
  event?: typeof SEASONAL_EVENTS[0];
  isActive: boolean;
} {
  const month = date.getMonth() + 1; // 1-indexed
  const day = date.getDate();

  for (const event of SEASONAL_EVENTS) {
    // Handle year wrap (e.g., Dec 26 - Jan 7)
    if (event.startMonth > event.endMonth) {
      // Event wraps around year
      if (
        (month === event.startMonth && day >= event.startDay) ||
        (month > event.startMonth) ||
        (month < event.endMonth) ||
        (month === event.endMonth && day <= event.endDay)
      ) {
        return { event, isActive: true };
      }
    } else {
      // Normal date range
      const afterStart = month > event.startMonth ||
                        (month === event.startMonth && day >= event.startDay);
      const beforeEnd = month < event.endMonth ||
                       (month === event.endMonth && day <= event.endDay);

      if (afterStart && beforeEnd) {
        return { event, isActive: true };
      }
    }
  }

  return { isActive: false };
}

/**
 * Detect if product is on sale
 */
export function detectSale(product: ProductForTrends): {
  isOnSale: boolean;
  percentage?: number;
} {
  if (!product.price || !product.compareAtPrice) {
    return { isOnSale: false };
  }

  if (product.compareAtPrice > product.price) {
    const percentage = Math.round(
      ((product.compareAtPrice - product.price) / product.compareAtPrice) * 100
    );
    return { isOnSale: true, percentage };
  }

  return { isOnSale: false };
}

/**
 * Detect if product is new (created within last N days)
 */
export function detectNewProduct(
  product: ProductForTrends,
  thresholdDays: number = 14
): { isNew: boolean; daysSinceCreated?: number } {
  if (!product.createdAt) {
    return { isNew: false };
  }

  const createdDate = new Date(product.createdAt);
  const now = new Date();
  const diffTime = now.getTime() - createdDate.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  return {
    isNew: diffDays <= thresholdDays,
    daysSinceCreated: diffDays,
  };
}

/**
 * Get suggested style based on category and trends
 */
export function suggestStyle(
  category: string,
  hasActiveSale: boolean,
  isNewProduct: boolean,
  seasonalEvent?: string
): "minimal" | "bold" | "lifestyle" {
  // During big sales, use bold style to stand out
  if (seasonalEvent === "black-friday" || seasonalEvent === "cyber-monday") {
    return "bold";
  }

  // Sales benefit from bold styling
  if (hasActiveSale) {
    return "bold";
  }

  // New products can use lifestyle to create aspiration
  if (isNewProduct) {
    return "lifestyle";
  }

  // Category defaults
  const categoryStyles: Record<string, "minimal" | "bold" | "lifestyle"> = {
    jewelry: "minimal",
    fashion: "lifestyle",
    skincare: "lifestyle",
    pets: "lifestyle",
  };

  return categoryStyles[category.toLowerCase()] || "minimal";
}

/**
 * Main function: Detect all trends for a product
 */
export function detectTrends(
  product: ProductForTrends,
  storeTrends?: StoreTrends,
  date?: Date
): TrendContext {
  const currentDate = date || new Date();

  // Detect sale
  const saleInfo = detectSale(product);

  // Detect new product
  const newInfo = detectNewProduct(product);

  // Detect seasonal event
  const seasonalInfo = detectSeasonalEvent(currentDate);

  // Determine if we should show a sale (product sale OR store-wide sale)
  const hasActiveSale = saleInfo.isOnSale || !!storeTrends?.hasStoreSale;

  // Build context
  const context: TrendContext = {
    hasActiveSale,
    salePercentage: saleInfo.percentage,
    isNewProduct: newInfo.isNew,
    daysSinceCreated: newInfo.daysSinceCreated,
    trendingStyle: suggestStyle(
      product.category || "general",
      hasActiveSale,
      newInfo.isNew,
      seasonalInfo.event?.id
    ),
  };

  // Add seasonal event if active
  if (seasonalInfo.isActive && seasonalInfo.event) {
    context.seasonalEvent = seasonalInfo.event.id;
    context.seasonalEventName = seasonalInfo.event.name;
    context.suggestedBannerText = seasonalInfo.event.bannerText;
    context.suggestedBannerColor = seasonalInfo.event.bannerColor;
  }

  // Override banner for product-specific situations
  if (saleInfo.isOnSale && saleInfo.percentage && saleInfo.percentage >= 20) {
    // Significant sale - show percentage
    context.suggestedBannerText = `${saleInfo.percentage}% OFF`;
    context.suggestedBannerColor = "FF3366";
  } else if (newInfo.isNew && !seasonalInfo.isActive) {
    // New product and no seasonal event
    context.suggestedBannerText = "NEW";
    context.suggestedBannerColor = "8B5CF6";
  }

  return context;
}

/**
 * Format trends for the ad pipeline
 */
export function formatTrendsForPipeline(context: TrendContext): {
  hasActiveSale?: boolean;
  isNewProduct?: boolean;
  seasonalEvent?: string;
} {
  return {
    hasActiveSale: context.hasActiveSale,
    isNewProduct: context.isNewProduct,
    seasonalEvent: context.seasonalEvent,
  };
}

/**
 * Get upcoming events (for planning/preview)
 */
export function getUpcomingEvents(
  withinDays: number = 30,
  fromDate: Date = new Date()
): typeof SEASONAL_EVENTS {
  const upcoming: typeof SEASONAL_EVENTS = [];
  const month = fromDate.getMonth() + 1;
  const day = fromDate.getDate();

  for (const event of SEASONAL_EVENTS) {
    // Simple check: is this event coming up?
    const eventStart = new Date(
      fromDate.getFullYear(),
      event.startMonth - 1,
      event.startDay
    );

    // If event already passed this year, check next year
    if (eventStart < fromDate) {
      eventStart.setFullYear(eventStart.getFullYear() + 1);
    }

    const daysUntil = Math.ceil(
      (eventStart.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24)
    );

    if (daysUntil <= withinDays && daysUntil > 0) {
      upcoming.push(event);
    }
  }

  return upcoming;
}
