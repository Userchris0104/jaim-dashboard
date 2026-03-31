/**
 * Seasonal Context Service
 *
 * Provides seasonal modifiers for ad generation based on current quarter.
 * Used to inject timely, relevant angles into ad copy and hooks.
 *
 * Also provides specific dated events for "Seasonal Days" feature.
 */

export type Quarter = "Q1" | "Q2" | "Q3" | "Q4";

// ============================================
// SEASONAL DAYS - Specific Dated Events
// ============================================

export interface SeasonalEvent {
  name: string;
  date: Date;
  tone: string;
  colorPalette: string[];
  imageryKeywords: string[];
  copyThemes: string[];
  urgencyLevel: "low" | "medium" | "high";
}

/**
 * Calculate Easter date for a given year (Computus algorithm)
 */
function getEasterDate(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/**
 * Get Nth weekday of a month (e.g., 2nd Sunday of May)
 */
function getNthWeekdayOfMonth(year: number, month: number, weekday: number, n: number): Date {
  const firstDay = new Date(year, month, 1);
  const firstWeekday = firstDay.getDay();
  let day = 1 + ((weekday - firstWeekday + 7) % 7) + (n - 1) * 7;
  return new Date(year, month, day);
}

/**
 * Get all seasonal events for a given year
 */
function getSeasonalEventsForYear(year: number): SeasonalEvent[] {
  // 4th Thursday of November = Thanksgiving
  const thanksgiving = getNthWeekdayOfMonth(year, 10, 4, 4);
  // Black Friday = day after Thanksgiving
  const blackFriday = new Date(thanksgiving);
  blackFriday.setDate(thanksgiving.getDate() + 1);
  // Cyber Monday = Monday after Thanksgiving
  const cyberMonday = new Date(thanksgiving);
  cyberMonday.setDate(thanksgiving.getDate() + 4);

  return [
    {
      name: "Valentine's Day",
      date: new Date(year, 1, 14), // Feb 14
      tone: "romantic, heartfelt, loving",
      colorPalette: ["#E91E63", "#F48FB1", "#FFCDD2", "#FFFFFF", "#8E0038"],
      imageryKeywords: ["hearts", "roses", "romantic", "couple", "gift", "love"],
      copyThemes: ["Perfect gift for your loved one", "Show your love", "Romance is in the air"],
      urgencyLevel: "medium",
    },
    {
      name: "Easter",
      date: getEasterDate(year),
      tone: "cheerful, family-friendly, spring renewal",
      colorPalette: ["#E1BEE7", "#C5E1A5", "#FFF59D", "#FFCCBC", "#B3E5FC"],
      imageryKeywords: ["pastel", "spring", "family", "eggs", "bunny", "bloom"],
      copyThemes: ["Spring into savings", "Fresh start", "Family celebration"],
      urgencyLevel: "low",
    },
    {
      name: "Mother's Day",
      date: getNthWeekdayOfMonth(year, 4, 0, 2), // 2nd Sunday of May
      tone: "warm, appreciative, heartfelt",
      colorPalette: ["#F8BBD9", "#E91E63", "#9C27B0", "#FFFFFF", "#FFEB3B"],
      imageryKeywords: ["floral", "elegant", "appreciation", "mom", "gift", "care"],
      copyThemes: ["For the best mom", "She deserves the best", "Thank you, Mom"],
      urgencyLevel: "high",
    },
    {
      name: "Father's Day",
      date: getNthWeekdayOfMonth(year, 5, 0, 3), // 3rd Sunday of June
      tone: "bold, simple, appreciative",
      colorPalette: ["#1976D2", "#455A64", "#795548", "#37474F", "#FFFFFF"],
      imageryKeywords: ["bold", "simple", "outdoors", "dad", "gift", "strong"],
      copyThemes: ["For Dad", "He deserves the best", "Thank Dad in style"],
      urgencyLevel: "high",
    },
    {
      name: "Black Friday",
      date: blackFriday,
      tone: "urgent, exciting, deal-focused",
      colorPalette: ["#000000", "#FFD700", "#FF5722", "#FFFFFF", "#F44336"],
      imageryKeywords: ["deals", "sale", "discount", "savings", "limited", "exclusive"],
      copyThemes: ["Biggest sale of the year", "Don't miss out", "Limited time only"],
      urgencyLevel: "high",
    },
    {
      name: "Cyber Monday",
      date: cyberMonday,
      tone: "tech-savvy, fast, digital deals",
      colorPalette: ["#00BCD4", "#7C4DFF", "#000000", "#FFFFFF", "#00E676"],
      imageryKeywords: ["tech", "neon", "digital", "fast", "online", "click"],
      copyThemes: ["Online exclusive", "Click to save", "Digital deals"],
      urgencyLevel: "high",
    },
    {
      name: "Christmas",
      date: new Date(year, 11, 25), // Dec 25
      tone: "festive, warm, joyful, gifting",
      colorPalette: ["#C62828", "#2E7D32", "#FFD700", "#FFFFFF", "#B71C1C"],
      imageryKeywords: ["festive", "gift", "holiday", "snow", "warm", "joy", "family"],
      copyThemes: ["The perfect gift", "Holiday magic", "Make it special"],
      urgencyLevel: "high",
    },
    {
      name: "New Year's",
      date: new Date(year, 0, 1), // Jan 1
      tone: "celebratory, fresh, optimistic",
      colorPalette: ["#FFD700", "#000000", "#FFFFFF", "#C0C0C0", "#9C27B0"],
      imageryKeywords: ["celebration", "gold", "sparkle", "fresh start", "new beginning"],
      copyThemes: ["New year, new you", "Start fresh", "Celebrate in style"],
      urgencyLevel: "medium",
    },
  ];
}

/**
 * Get the upcoming seasonal event within a specified number of days
 * Returns the nearest event, or null if none within range
 */
export function getUpcomingEvent(today: Date = new Date(), daysAhead: number = 45): SeasonalEvent | null {
  const currentYear = today.getFullYear();
  const nextYear = currentYear + 1;

  // Get events for current year and next year (to handle year boundaries)
  const allEvents = [
    ...getSeasonalEventsForYear(currentYear),
    ...getSeasonalEventsForYear(nextYear),
  ];

  // Filter to events within the specified range
  const upcomingEvents = allEvents.filter(event => {
    const daysUntil = Math.ceil((event.date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return daysUntil >= 0 && daysUntil <= daysAhead;
  });

  // Sort by date and return the nearest one
  upcomingEvents.sort((a, b) => a.date.getTime() - b.date.getTime());

  return upcomingEvents.length > 0 ? upcomingEvents[0] : null;
}

/**
 * Get days until a seasonal event
 */
export function getDaysUntilEvent(event: SeasonalEvent, today: Date = new Date()): number {
  return Math.ceil((event.date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Build seasonal prompt injection for ad generation
 * Only called when seasonalDays is enabled and an event is within range
 */
export function buildSeasonalEventPrompt(event: SeasonalEvent): string {
  const daysUntil = getDaysUntilEvent(event);

  return `
SEASONAL EVENT CONTEXT - ${event.name} (${daysUntil} days away):
Incorporate this upcoming holiday/event naturally into the ad creative.

TONE: ${event.tone}
COLOR PALETTE: Use these accent colors where appropriate: ${event.colorPalette.join(", ")}
IMAGERY KEYWORDS: ${event.imageryKeywords.join(", ")}
COPY THEMES: ${event.copyThemes.join("; ")}
URGENCY LEVEL: ${event.urgencyLevel}

Guidelines:
- Subtly incorporate ${event.name} themes without being too on-the-nose
- Use the color palette for accents, buttons, or background elements
- Include urgency if appropriate ("${event.name} is coming!", "Order by...")
- Keep the product as the hero - seasonal theming is secondary
- The ad should still work even without the seasonal context
`;
}

export interface SeasonalContext {
  quarter: Quarter;
  month: number;
  season: string;
  themes: string[];
  keywords: string[];
  hooks: string[];
  urgencyModifiers: string[];
  emotionalAngle: string;
  holidays: string[];
  shoppingEvents: string[];
}

// Helper to get current year dynamically
function getCurrentYear(): number {
  return new Date().getFullYear();
}

/**
 * Seasonal data by quarter - uses functions for dynamic year references
 */
function getSeasonalData(): Record<Quarter, Omit<SeasonalContext, "quarter" | "month">> {
  const year = getCurrentYear();

  return {
    Q1: {
      season: "Winter/New Year",
      themes: ["new year", "fresh start", "resolutions", "self-improvement", "new beginnings"],
      keywords: [String(year), "new year", "resolution", "fresh", "transform", "goals", "new me"],
      hooks: [
        "New year, new you starts here",
        "Start your year right with this",
        "This is the year you finally get...",
        `Your ${year} upgrade is here`,
        "Make this year different",
      ],
      urgencyModifiers: ["Start the year right", "New year special", "Limited January offer"],
      emotionalAngle: "transformation and fresh starts",
      holidays: ["New Year's Day", "Valentine's Day", "President's Day"],
      shoppingEvents: ["Post-Holiday Sales", "Valentine's Day", "Winter Clearance"],
    },
    Q2: {
      season: "Spring",
      themes: ["spring refresh", "renewal", "graduation", "mother's day", "outdoors"],
      keywords: ["spring", "refresh", "bloom", "graduation", "celebrate", "mom", "gift"],
      hooks: [
        "Spring into something new",
        "The perfect graduation gift",
        "Refresh your routine this spring",
        "Mom deserves the best",
        "Spring cleaning your [category]?",
      ],
      urgencyModifiers: ["Spring special", "Limited spring collection", "Mother's Day deadline"],
      emotionalAngle: "renewal and celebration",
      holidays: ["Easter", "Mother's Day", "Memorial Day"],
      shoppingEvents: ["Easter Sales", "Mother's Day", "Graduation Season", "Memorial Day Sales"],
    },
    Q3: {
      season: "Summer",
      themes: ["summer", "vacation", "back-to-school", "outdoor", "travel"],
      keywords: ["summer", "vacation", "travel", "back to school", "ready", "prep", "essential"],
      hooks: [
        "Summer essential you need",
        "Get ready for back-to-school",
        "Your vacation must-have",
        "Summer is calling",
        "Beat the heat with this",
      ],
      urgencyModifiers: ["Summer flash sale", "Back-to-school special", "Limited summer edition"],
      emotionalAngle: "freedom and preparation",
      holidays: ["Independence Day", "Labor Day"],
      shoppingEvents: ["4th of July Sales", "Back-to-School", "Labor Day Sales", "Prime Day"],
    },
    Q4: {
      season: "Fall/Holiday",
      themes: ["holiday gifts", "limited edition", "Black Friday", "cozy season", "year-end"],
      keywords: ["gift", "holiday", "limited", "exclusive", "cozy", "festive", "sale", "deal"],
      hooks: [
        "The perfect holiday gift",
        "Don't miss this Black Friday deal",
        "Limited holiday edition",
        "Give the gift of...",
        "Cozy season essential",
        "Best gift under $[price]",
      ],
      urgencyModifiers: ["Holiday special", "Limited stock", "Gift deadline approaching", "Black Friday only"],
      emotionalAngle: "gifting and celebration",
      holidays: ["Halloween", "Thanksgiving", "Black Friday", "Cyber Monday", "Christmas", "Hanukkah", "New Year's Eve"],
      shoppingEvents: ["Halloween", "Black Friday", "Cyber Monday", "Holiday Shopping Season", "Year-End Sales"],
    },
  };
}

/**
 * Get the current quarter
 */
export function getCurrentQuarter(): Quarter {
  const month = new Date().getMonth() + 1; // 1-12
  if (month >= 1 && month <= 3) return "Q1";
  if (month >= 4 && month <= 6) return "Q2";
  if (month >= 7 && month <= 9) return "Q3";
  return "Q4";
}

/**
 * Get full seasonal context for the current date
 */
export function getSeasonalContext(): SeasonalContext {
  const now = new Date();
  const month = now.getMonth() + 1;
  const quarter = getCurrentQuarter();
  const seasonalData = getSeasonalData();
  const data = seasonalData[quarter];

  return {
    quarter,
    month,
    ...data,
  };
}

/**
 * Get a seasonal hook for a specific product/category
 */
export function getSeasonalHook(category?: string): string {
  const context = getSeasonalContext();
  const hooks = context.hooks;

  // Replace [category] placeholder if category is provided
  const hook = hooks[Math.floor(Math.random() * hooks.length)];
  return category ? hook.replace("[category]", category.toLowerCase()) : hook;
}

/**
 * Get seasonal keywords to include in ad copy
 */
export function getSeasonalKeywords(limit: number = 3): string[] {
  const context = getSeasonalContext();
  return context.keywords.slice(0, limit);
}

/**
 * Get upcoming shopping events (within next 30 days)
 */
export function getUpcomingEvents(): string[] {
  const context = getSeasonalContext();
  // Return all events for the quarter (in production, could filter by specific dates)
  return context.shoppingEvents;
}

/**
 * Build seasonal prompt section for AI generation
 */
export function buildSeasonalPromptSection(): string {
  const context = getSeasonalContext();

  return `
SEASONAL CONTEXT (${context.quarter} - ${context.season}):
- Current themes: ${context.themes.join(", ")}
- Trending keywords: ${context.keywords.join(", ")}
- Example seasonal hooks: ${context.hooks.slice(0, 3).join("; ")}
- Emotional angle: ${context.emotionalAngle}
- Upcoming events: ${context.shoppingEvents.join(", ")}
- Urgency options: ${context.urgencyModifiers.join(", ")}

Consider incorporating seasonal elements naturally when relevant to the product.
`;
}

/**
 * Check if we're in a major shopping period
 */
export function isShoppingPeak(): boolean {
  const now = new Date();
  const month = now.getMonth() + 1;
  const day = now.getDate();

  // Black Friday / Cyber Monday period (late November)
  if (month === 11 && day >= 20) return true;

  // Holiday shopping (December)
  if (month === 12 && day <= 25) return true;

  // Back to school (late July - early September)
  if ((month === 7 && day >= 20) || month === 8 || (month === 9 && day <= 10)) return true;

  return false;
}

/**
 * Get urgency level based on seasonal context
 */
export function getSeasonalUrgency(): "low" | "medium" | "high" {
  if (isShoppingPeak()) return "high";

  const context = getSeasonalContext();
  // Q4 is generally higher urgency due to gift-giving season
  if (context.quarter === "Q4") return "high";
  // Q2 and Q3 have moderate urgency with Mother's Day, Back-to-School
  if (context.quarter === "Q2" || context.quarter === "Q3") return "medium";

  return "low";
}
