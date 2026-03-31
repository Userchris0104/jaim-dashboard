/**
 * Store Preference Learning System
 *
 * Learns what ad styles each store prefers based on swipe signals.
 * Used to bias deck generation toward proven preferences while
 * maintaining exploration slots for continued learning.
 */

import type { Database } from "~/lib/db.server";

// ============================================
// Types
// ============================================

export type CreativeStrategy =
  | "specs_focused"
  | "emotion_lifestyle"
  | "ugc_discovery"
  | "styled_product"
  | "scroll_stopper"
  | "ugc_relatable"
  | "ugc_aspirational"
  | "clean_product";

export type HumanPresence = "none" | "hands" | "model";

export type ColorMood =
  | "brand_palette"
  | "luxury_deep"
  | "rich_warm"
  | "dopamine"
  | "high_contrast"
  | "trendy"
  | "minimal";

export type BrandTone =
  | "warm_organic"
  | "cool_minimal"
  | "bold_energetic"
  | "luxury_refined"
  | "playful_casual";

export type SwipeSignal = "like" | "dislike" | "save" | "skip";

export interface DeckSlot {
  slotNumber: number;
  strategy: CreativeStrategy;
  humanPresence: HumanPresence;
  colorMood: ColorMood;
  brandTone: BrandTone;
  isExploration: boolean; // true = always show regardless of preferences
}

export interface StorePreferences {
  storeId: string;
  preferredStrategies: CreativeStrategy[];
  avoidedStrategies: CreativeStrategy[];
  preferredHuman: HumanPresence | "mixed";
  preferredColorMood: ColorMood;
  preferredBrandTone: BrandTone;
  confidence: number;
  signalCount: number;
  updatedAt: string;
}

export interface SwipeSignalRow {
  store_id: string;
  ad_id: string;
  product_id: string;
  deck_id: string;
  signal: SwipeSignal;
  creative_strategy: string;
  human_presence: HumanPresence;
  color_mood: string;
  brand_tone: string;
  slot_number: number;
  swiped_at: string;
}

// ============================================
// Default Deck Structure (8 slots)
// ============================================

/**
 * The default deck structure covers the full strategy space.
 * Each slot is intentionally different to maximize learning signal.
 * Slots 5-8 are marked as exploration slots that remain even when preferences are applied.
 */
export const DEFAULT_DECK: DeckSlot[] = [
  {
    slotNumber: 1,
    strategy: "specs_focused",
    humanPresence: "none",
    colorMood: "brand_palette",
    brandTone: "cool_minimal",
    isExploration: false,
  },
  {
    slotNumber: 2,
    strategy: "emotion_lifestyle",
    humanPresence: "model",
    colorMood: "luxury_deep",
    brandTone: "luxury_refined",
    isExploration: false,
  },
  {
    slotNumber: 3,
    strategy: "ugc_discovery",
    humanPresence: "hands",
    colorMood: "dopamine",
    brandTone: "playful_casual",
    isExploration: false,
  },
  {
    slotNumber: 4,
    strategy: "styled_product",
    humanPresence: "none",
    colorMood: "brand_palette",
    brandTone: "warm_organic",
    isExploration: false,
  },
  {
    slotNumber: 5,
    strategy: "scroll_stopper",
    humanPresence: "none",
    colorMood: "high_contrast",
    brandTone: "bold_energetic",
    isExploration: true, // Always explore
  },
  {
    slotNumber: 6,
    strategy: "ugc_relatable",
    humanPresence: "model",
    colorMood: "dopamine",
    brandTone: "playful_casual",
    isExploration: true, // Always explore
  },
  {
    slotNumber: 7,
    strategy: "ugc_aspirational",
    humanPresence: "model",
    colorMood: "trendy",
    brandTone: "bold_energetic",
    isExploration: true, // Always explore
  },
  {
    slotNumber: 8,
    strategy: "clean_product",
    humanPresence: "none",
    colorMood: "minimal",
    brandTone: "cool_minimal",
    isExploration: true, // Always explore
  },
];

// Signal scores for preference calculation
const SIGNAL_SCORES: Record<SwipeSignal, number> = {
  like: 2,
  save: 3,
  skip: 0,
  dislike: -2,
};

// ============================================
// Core Functions
// ============================================

/**
 * Rebuilds the store's preference profile based on recent swipe signals.
 *
 * Queries the last 50 swipe signals, calculates scores per strategy
 * (likes = +2, saves = +3, skips = 0, dislikes = -2), ranks strategies
 * by score, and writes to store_preferences.
 *
 * Confidence formula: Math.min(signal_count / 25, 1.0)
 * Reaches full confidence at 25 signals.
 *
 * @param db - Database instance
 * @param storeId - The store ID to rebuild preferences for
 */
export async function rebuildStorePreferences(
  db: Database,
  storeId: string
): Promise<StorePreferences | null> {
  // Query last 50 swipe signals for this store
  const signals = await db.db
    .prepare(
      `SELECT * FROM store_swipe_signals
       WHERE store_id = ?
       ORDER BY swiped_at DESC
       LIMIT 50`
    )
    .bind(storeId)
    .all<SwipeSignalRow>();

  if (!signals.results || signals.results.length === 0) {
    return null;
  }

  const signalCount = signals.results.length;

  // Calculate scores per strategy
  const strategyScores: Record<string, number> = {};
  const humanPresenceCounts: Record<string, number> = { none: 0, hands: 0, model: 0 };
  const colorMoodCounts: Record<string, number> = {};
  const brandToneCounts: Record<string, number> = {};

  for (const signal of signals.results) {
    const score = SIGNAL_SCORES[signal.signal as SwipeSignal] || 0;

    // Strategy scoring
    if (!strategyScores[signal.creative_strategy]) {
      strategyScores[signal.creative_strategy] = 0;
    }
    strategyScores[signal.creative_strategy] += score;

    // Only count positive signals for other preferences
    if (signal.signal === "like" || signal.signal === "save") {
      // Human presence
      humanPresenceCounts[signal.human_presence] =
        (humanPresenceCounts[signal.human_presence] || 0) + 1;

      // Color mood
      colorMoodCounts[signal.color_mood] =
        (colorMoodCounts[signal.color_mood] || 0) + 1;

      // Brand tone
      brandToneCounts[signal.brand_tone] =
        (brandToneCounts[signal.brand_tone] || 0) + 1;
    }
  }

  // Rank strategies by score
  const rankedStrategies = Object.entries(strategyScores)
    .sort((a, b) => b[1] - a[1])
    .map(([strategy]) => strategy);

  const preferredStrategies = rankedStrategies
    .filter((s) => strategyScores[s] > 0)
    .slice(0, 4) as CreativeStrategy[];

  const avoidedStrategies = rankedStrategies
    .filter((s) => strategyScores[s] < 0)
    .slice(-3) as CreativeStrategy[];

  // Determine preferred human presence
  const maxHumanCount = Math.max(...Object.values(humanPresenceCounts));
  const preferredHuman =
    maxHumanCount === 0
      ? "mixed"
      : (Object.entries(humanPresenceCounts).find(
          ([, count]) => count === maxHumanCount
        )?.[0] as HumanPresence | "mixed") || "mixed";

  // Determine preferred color mood
  const preferredColorMood =
    (Object.entries(colorMoodCounts).sort((a, b) => b[1] - a[1])[0]?.[0] as ColorMood) ||
    "rich_warm";

  // Determine preferred brand tone
  const preferredBrandTone =
    (Object.entries(brandToneCounts).sort((a, b) => b[1] - a[1])[0]?.[0] as BrandTone) ||
    "warm_organic";

  // Calculate confidence (0.0 - 1.0)
  const confidence = Math.min(signalCount / 25, 1.0);

  // Upsert preferences
  await db.db
    .prepare(
      `INSERT INTO store_preferences
       (store_id, preferred_strategies, avoided_strategies, preferred_human,
        preferred_color_mood, preferred_brand_tone, confidence, signal_count, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(store_id) DO UPDATE SET
         preferred_strategies = excluded.preferred_strategies,
         avoided_strategies = excluded.avoided_strategies,
         preferred_human = excluded.preferred_human,
         preferred_color_mood = excluded.preferred_color_mood,
         preferred_brand_tone = excluded.preferred_brand_tone,
         confidence = excluded.confidence,
         signal_count = excluded.signal_count,
         updated_at = CURRENT_TIMESTAMP`
    )
    .bind(
      storeId,
      JSON.stringify(preferredStrategies),
      JSON.stringify(avoidedStrategies),
      preferredHuman,
      preferredColorMood,
      preferredBrandTone,
      confidence,
      signalCount
    )
    .run();

  return {
    storeId,
    preferredStrategies,
    avoidedStrategies,
    preferredHuman,
    preferredColorMood: preferredColorMood,
    preferredBrandTone: preferredBrandTone,
    confidence,
    signalCount,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Retrieves the store's current preference profile.
 *
 * @param db - Database instance
 * @param storeId - The store ID to get preferences for
 * @returns StorePreferences if exists, null otherwise
 */
export async function getStorePreferences(
  db: Database,
  storeId: string
): Promise<StorePreferences | null> {
  const result = await db.db
    .prepare(`SELECT * FROM store_preferences WHERE store_id = ?`)
    .bind(storeId)
    .first<{
      store_id: string;
      preferred_strategies: string;
      avoided_strategies: string;
      preferred_human: string;
      preferred_color_mood: string;
      preferred_brand_tone: string;
      confidence: number;
      signal_count: number;
      updated_at: string;
    }>();

  if (!result) {
    return null;
  }

  return {
    storeId: result.store_id,
    preferredStrategies: JSON.parse(result.preferred_strategies || "[]"),
    avoidedStrategies: JSON.parse(result.avoided_strategies || "[]"),
    preferredHuman: result.preferred_human as HumanPresence | "mixed",
    preferredColorMood: result.preferred_color_mood as ColorMood,
    preferredBrandTone: result.preferred_brand_tone as BrandTone,
    confidence: result.confidence,
    signalCount: result.signal_count,
    updatedAt: result.updated_at,
  };
}

/**
 * Applies store preferences to the default deck structure.
 *
 * When confidence >= 0.4: 60% preferred strategies, 40% exploration.
 * Below 0.4: Returns the full default deck unchanged (exploration mode).
 *
 * Replaces non-exploration slots (1-4) with preferred strategies
 * while keeping exploration slots (5-8) unchanged for continued learning.
 *
 * @param defaultDeck - The default 8-slot deck structure
 * @param preferences - The store's learned preferences (or null if none)
 * @returns Modified deck biased toward preferences, or default if confidence < 0.4
 */
export function applyPreferencesToDeck(
  defaultDeck: DeckSlot[],
  preferences: StorePreferences | null
): DeckSlot[] {
  // No preferences or low confidence: return default deck
  if (!preferences || preferences.confidence < 0.4) {
    return [...defaultDeck];
  }

  const modifiedDeck = [...defaultDeck];

  // Get preferred strategies to apply
  const preferredStrategies = preferences.preferredStrategies;
  if (preferredStrategies.length === 0) {
    return modifiedDeck;
  }

  // Replace non-exploration slots (1-4) with preferred strategies
  // Keep slots 5-8 as exploration
  const nonExplorationSlots = modifiedDeck.filter((slot) => !slot.isExploration);

  // Apply up to 4-5 preferred strategies to non-exploration slots
  for (let i = 0; i < Math.min(preferredStrategies.length, nonExplorationSlots.length); i++) {
    const slot = nonExplorationSlots[i];
    const preferredStrategy = preferredStrategies[i];

    // Find the slot in the original deck and update it
    const slotIndex = modifiedDeck.findIndex((s) => s.slotNumber === slot.slotNumber);
    if (slotIndex !== -1) {
      modifiedDeck[slotIndex] = {
        ...modifiedDeck[slotIndex],
        strategy: preferredStrategy,
        // Apply preferred human presence if not mixed
        humanPresence:
          preferences.preferredHuman !== "mixed"
            ? preferences.preferredHuman
            : modifiedDeck[slotIndex].humanPresence,
        // Apply preferred color mood
        colorMood: preferences.preferredColorMood,
        // Apply preferred brand tone
        brandTone: preferences.preferredBrandTone,
      };
    }
  }

  return modifiedDeck;
}

/**
 * Generates a human-readable explanation of what JAIM has learned.
 *
 * Used in the deck response to show merchants why they're seeing
 * certain ad styles. Returns null if confidence is too low.
 *
 * @param preferences - The store's learned preferences
 * @returns Plain language explanation or null
 */
export function generatePreferenceNote(preferences: StorePreferences | null): string | null {
  if (!preferences || preferences.confidence < 0.4) {
    return null;
  }

  const parts: string[] = [];

  // Preferred strategies
  if (preferences.preferredStrategies.length > 0) {
    const strategyNames = preferences.preferredStrategies
      .slice(0, 2)
      .map(formatStrategyName)
      .join(" and ");
    parts.push(`you prefer ${strategyNames} styles`);
  }

  // Human presence preference
  if (preferences.preferredHuman !== "mixed") {
    const humanText =
      preferences.preferredHuman === "model"
        ? "ads with people"
        : preferences.preferredHuman === "hands"
        ? "hands-only product shots"
        : "product-only images";
    parts.push(humanText);
  }

  if (parts.length === 0) {
    return "Based on your choices, JAIM is learning your style. Keep swiping to refine further.";
  }

  return `Based on your choices, JAIM sees ${parts.join(", ")}. We're showing more of what works for you while exploring new styles.`;
}

/**
 * Formats a strategy name for human-readable display.
 */
function formatStrategyName(strategy: CreativeStrategy): string {
  const names: Record<CreativeStrategy, string> = {
    specs_focused: "clean product",
    emotion_lifestyle: "lifestyle",
    ugc_discovery: "UGC-style",
    styled_product: "styled product",
    scroll_stopper: "bold attention-grabbing",
    ugc_relatable: "relatable",
    ugc_aspirational: "aspirational",
    clean_product: "minimal",
  };
  return names[strategy] || strategy;
}

/**
 * Records a swipe signal and returns whether preferences should be rebuilt.
 *
 * @param db - Database instance
 * @param storeId - Store ID
 * @param adId - Ad that was swiped
 * @param signal - The swipe decision
 * @param adMetadata - Creative DNA of the ad
 * @returns true if preferences should be rebuilt (every 5 swipes)
 */
export async function recordSwipeSignal(
  db: Database,
  storeId: string,
  adId: string,
  signal: SwipeSignal,
  adMetadata: {
    productId: string;
    deckId: string;
    creativeStrategy: string;
    humanPresence: HumanPresence;
    colorMood: string;
    brandTone: string;
    slotNumber: number;
  }
): Promise<boolean> {
  // Insert swipe signal
  await db.db
    .prepare(
      `INSERT INTO store_swipe_signals
       (store_id, ad_id, product_id, deck_id, signal, creative_strategy,
        human_presence, color_mood, brand_tone, slot_number)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      storeId,
      adId,
      adMetadata.productId,
      adMetadata.deckId,
      signal,
      adMetadata.creativeStrategy,
      adMetadata.humanPresence,
      adMetadata.colorMood,
      adMetadata.brandTone,
      adMetadata.slotNumber
    )
    .run();

  // Count total signals for this store
  const countResult = await db.db
    .prepare(`SELECT COUNT(*) as count FROM store_swipe_signals WHERE store_id = ?`)
    .bind(storeId)
    .first<{ count: number }>();

  const totalSignals = countResult?.count || 0;

  // Rebuild preferences every 5 swipes
  return totalSignals % 5 === 0;
}
