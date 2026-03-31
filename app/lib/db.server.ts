// D1 Database Helper for Cloudflare Workers
// Replaces Prisma with direct D1 queries

import type { D1Database } from "@cloudflare/workers-types";

// Type definitions for our database tables
export interface Store {
  id: string;
  shopify_domain: string;
  shopify_access_token: string;
  shopify_shop_id: string;
  shop_name: string | null;
  shop_email: string | null;
  is_active: number;
  seasonal_days: number; // 0 = disabled, 1 = enabled
  // Winning model IDs for brand consistency (each store has unique models)
  winning_female_model_id: string | null;
  winning_male_model_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  store_id: string;
  shopify_product_id: string;
  title: string;
  description: string | null;
  image_urls: string | null; // JSON string
  price: number | null;
  currency: string;
  product_url: string | null;
  product_type: string | null;
  vendor: string | null;
  is_active: number;
  synced_at: string;
  // Autopilot fields
  autopilot_enabled: number;
  performance_score: number | null;
  performance_reason_tags: string | null; // JSON array
  last_score_updated_at: string | null;
}

// Ad status values for the inbox workflow
export type AdStatus =
  | 'DRAFT'
  | 'GENERATING_SCRIPT'
  | 'GENERATING_IMAGE'
  | 'SCRIPT_READY'
  | 'GENERATING_VIDEO'
  | 'VIDEO_READY'      // Legacy - maps to 'inbox'
  | 'inbox'            // Ready for review
  | 'swipe_pending'    // Ready for Ad Tinder swiping
  | 'approved'         // Approved, ready for campaign
  | 'rejected'         // Rejected via swipe or manual
  | 'in_campaign'      // Added to campaign
  | 'archived'         // Hidden but recoverable
  | 'trash'            // Soft deleted
  | 'PUBLISHED'        // Live on platform
  | 'FAILED';          // Generation failed

// Ad source values
export type AdSource = 'manual' | 'scheduled_autopilot' | 'triggered_suggestion';

export interface GeneratedAd {
  id: string;
  store_id: string;
  product_id: string | null;
  script: string;
  concept: string | null;
  tone: string | null;
  target_audience: string | null;
  hook: string | null;
  cta: string | null;
  // Ad platform copy (individual fields - legacy)
  ad_primary_text: string | null;
  ad_headline: string | null;
  ad_description: string | null;
  ad_cta_button: string | null;
  // Ad platform copy (JSON - preferred)
  ad_copy: string | null; // JSON: { headline, primaryText, ctaButton, description }
  // Video details
  video_style: string;
  video_provider: string | null;
  video_url: string | null;
  thumbnail_url: string | null;
  duration: number | null;
  status: AdStatus;
  error_message: string | null;
  title: string | null;
  created_at: string;
  updated_at: string;
  // Autopilot fields
  source: AdSource;
  parent_ad_id: string | null;
  suggestion_reason: string | null;
  // Performance fields (from 0006 migration)
  performance_score: number | null;
  performance_metrics: string | null; // JSON: {roas, ctr, cr, impressions, clicks, conversions, spend, revenue}
  last_metrics_sync_at: string | null;
  is_winning: number | null;
  winning_detected_at: string | null;
  variation_type: string | null; // 'copy_only' | 'image_only' | 'full'
  // Deck fields (from 0008 migration - Ad Tinder)
  deck_id: string | null;
  slot_number: number | null;
  creative_strategy: string | null;
  human_presence: string | null; // 'none' | 'hands' | 'model'
  color_mood: string | null;
  brand_tone: string | null;
  // Provider tracking (from 0012 migration)
  provider: string | null; // 'gemini' | 'flux' | 'bria' | 'fashn' | 'ideogram'
  generation_duration_ms: number | null;
}

// Autopilot settings
export type GenerationMode = 'manual' | 'scheduled' | 'hybrid';

export interface AutopilotSettings {
  id: string;
  store_id: string;
  generation_mode: GenerationMode;
  max_ads_per_week: number;
  max_ads_per_product_per_week: number;
  min_days_between_same_product: number;
  approval_required: number;
  platforms_enabled: string; // JSON array
  creative_types_enabled: string; // JSON array
  schedule_days: string; // JSON array
  schedule_time: string;
  created_at: string;
  updated_at: string;
}

export interface AutopilotGenerationLog {
  id: string;
  store_id: string;
  product_id: string;
  ad_id: string;
  source: string;
  generated_at: string;
}

export interface Session {
  id: string;
  store_id: string;
  user_id: string | null;
  current_store_id: string | null;
  expires_at: string;
  created_at: string;
}

// Multi-store support types
export interface User {
  id: string;
  email: string;
  name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export type UserRole = 'owner' | 'admin' | 'member';

export interface UserStore {
  id: string;
  user_id: string;
  store_id: string;
  role: UserRole;
  is_default: number;
  created_at: string;
}

// Helper to generate unique IDs
export function generateId(): string {
  return crypto.randomUUID();
}

// Database access class
export class Database {
  public db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  // ============ STORES ============

  async createStore(data: {
    shopify_domain: string;
    shopify_access_token: string;
    shopify_shop_id: string;
    shop_name?: string;
    shop_email?: string;
  }): Promise<Store> {
    const id = generateId();
    const now = new Date().toISOString();

    await this.db
      .prepare(
        `INSERT INTO stores (id, shopify_domain, shopify_access_token, shopify_shop_id, shop_name, shop_email, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        data.shopify_domain,
        data.shopify_access_token,
        data.shopify_shop_id,
        data.shop_name || null,
        data.shop_email || null,
        now,
        now
      )
      .run();

    return this.getStoreById(id) as Promise<Store>;
  }

  async getStoreById(id: string): Promise<Store | null> {
    const result = await this.db
      .prepare("SELECT * FROM stores WHERE id = ?")
      .bind(id)
      .first<Store>();
    return result;
  }

  async getStoreByDomain(domain: string): Promise<Store | null> {
    const result = await this.db
      .prepare("SELECT * FROM stores WHERE shopify_domain = ?")
      .bind(domain)
      .first<Store>();
    return result;
  }

  async getStoreByShopId(shopId: string): Promise<Store | null> {
    const result = await this.db
      .prepare("SELECT * FROM stores WHERE shopify_shop_id = ?")
      .bind(shopId)
      .first<Store>();
    return result;
  }

  async updateStoreToken(id: string, accessToken: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        "UPDATE stores SET shopify_access_token = ?, updated_at = ? WHERE id = ?"
      )
      .bind(accessToken, now, id)
      .run();
  }

  async updateSeasonalDays(id: string, enabled: boolean): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        "UPDATE stores SET seasonal_days = ?, updated_at = ? WHERE id = ?"
      )
      .bind(enabled ? 1 : 0, now, id)
      .run();
  }

  async getSeasonalDays(id: string): Promise<boolean> {
    const store = await this.getStoreById(id);
    return store?.seasonal_days === 1;
  }

  /**
   * Get winning models for a store (for brand consistency)
   */
  async getWinningModels(storeId: string): Promise<{ female: string | null; male: string | null }> {
    const store = await this.getStoreById(storeId);
    return {
      female: store?.winning_female_model_id || null,
      male: store?.winning_male_model_id || null,
    };
  }

  /**
   * Set winning model for a store (called when a model outperforms others)
   */
  async setWinningModel(storeId: string, gender: "female" | "male", modelId: string): Promise<void> {
    const now = new Date().toISOString();
    const column = gender === "female" ? "winning_female_model_id" : "winning_male_model_id";
    await this.db
      .prepare(`UPDATE stores SET ${column} = ?, updated_at = ? WHERE id = ?`)
      .bind(modelId, now, storeId)
      .run();
    console.log(`[DB] Set winning ${gender} model for store ${storeId}: ${modelId}`);
  }

  // ============ PRODUCTS ============

  async upsertProduct(data: {
    store_id: string;
    shopify_product_id: string;
    title: string;
    description?: string;
    image_urls?: string[];
    price?: number;
    currency?: string;
    product_url?: string;
    product_type?: string;
    vendor?: string;
  }): Promise<Product> {
    const id = generateId();
    const now = new Date().toISOString();
    const imageUrlsJson = data.image_urls ? JSON.stringify(data.image_urls) : null;

    // Try to insert, on conflict update
    await this.db
      .prepare(
        `INSERT INTO products (id, store_id, shopify_product_id, title, description, image_urls, price, currency, product_url, product_type, vendor, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(store_id, shopify_product_id) DO UPDATE SET
           title = excluded.title,
           description = excluded.description,
           image_urls = excluded.image_urls,
           price = excluded.price,
           currency = excluded.currency,
           product_url = excluded.product_url,
           product_type = excluded.product_type,
           vendor = excluded.vendor,
           synced_at = excluded.synced_at`
      )
      .bind(
        id,
        data.store_id,
        data.shopify_product_id,
        data.title,
        data.description || null,
        imageUrlsJson,
        data.price || null,
        data.currency || "USD",
        data.product_url || null,
        data.product_type || null,
        data.vendor || null,
        now
      )
      .run();

    return this.getProductByShopifyId(data.store_id, data.shopify_product_id) as Promise<Product>;
  }

  async getProductById(id: string): Promise<Product | null> {
    const result = await this.db
      .prepare("SELECT * FROM products WHERE id = ?")
      .bind(id)
      .first<Product>();
    return result;
  }

  async getProductByShopifyId(storeId: string, shopifyProductId: string): Promise<Product | null> {
    const result = await this.db
      .prepare("SELECT * FROM products WHERE store_id = ? AND shopify_product_id = ?")
      .bind(storeId, shopifyProductId)
      .first<Product>();
    return result;
  }

  async getProductsByStore(storeId: string): Promise<Product[]> {
    const result = await this.db
      .prepare("SELECT * FROM products WHERE store_id = ? AND is_active = 1 ORDER BY synced_at DESC")
      .bind(storeId)
      .all<Product>();
    return result.results;
  }

  async deleteProduct(storeId: string, shopifyProductId: string): Promise<void> {
    await this.db
      .prepare("UPDATE products SET is_active = 0 WHERE store_id = ? AND shopify_product_id = ?")
      .bind(storeId, shopifyProductId)
      .run();
  }

  // ============ GENERATED ADS ============

  async createAd(data: {
    store_id: string;
    product_id?: string;
    script: string;
    concept?: string;
    tone?: string;
    target_audience?: string;
    hook?: string;
    cta?: string;
    video_style: string;
    video_provider?: string;
    video_url?: string;
    thumbnail_url?: string;
    duration?: number;
    status?: string;
    title?: string;
  }): Promise<GeneratedAd> {
    const id = generateId();
    const now = new Date().toISOString();
    const status = data.status || "DRAFT";

    await this.db
      .prepare(
        `INSERT INTO generated_ads (id, store_id, product_id, script, concept, tone, target_audience, hook, cta, video_style, video_provider, video_url, thumbnail_url, duration, status, title, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        data.store_id,
        data.product_id || null,
        data.script,
        data.concept || null,
        data.tone || null,
        data.target_audience || null,
        data.hook || null,
        data.cta || null,
        data.video_style,
        data.video_provider || null,
        data.video_url || null,
        data.thumbnail_url || null,
        data.duration || null,
        status,
        data.title || null,
        now,
        now
      )
      .run();

    return this.getAdById(id) as Promise<GeneratedAd>;
  }

  async getAdById(id: string): Promise<GeneratedAd | null> {
    const result = await this.db
      .prepare("SELECT * FROM generated_ads WHERE id = ?")
      .bind(id)
      .first<GeneratedAd>();
    return result;
  }

  async getAdsByStore(storeId: string, limit = 50): Promise<GeneratedAd[]> {
    const result = await this.db
      .prepare("SELECT * FROM generated_ads WHERE store_id = ? ORDER BY created_at DESC LIMIT ?")
      .bind(storeId, limit)
      .all<GeneratedAd>();
    return result.results;
  }

  async getAdCountForProduct(productId: string): Promise<number> {
    const result = await this.db
      .prepare("SELECT COUNT(*) as count FROM generated_ads WHERE product_id = ?")
      .bind(productId)
      .first<{ count: number }>();
    return result?.count || 0;
  }

  async updateAdStatus(id: string, status: string, errorMessage?: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare("UPDATE generated_ads SET status = ?, error_message = ?, updated_at = ? WHERE id = ?")
      .bind(status, errorMessage || null, now, id)
      .run();
  }

  async updateAdVideo(id: string, videoUrl: string, thumbnailUrl?: string, duration?: number): Promise<void> {
    const now = new Date().toISOString();
    // Use 'inbox' status for new workflow (ready for review)
    await this.db
      .prepare("UPDATE generated_ads SET video_url = ?, thumbnail_url = ?, duration = ?, status = 'inbox', updated_at = ? WHERE id = ?")
      .bind(videoUrl, thumbnailUrl || null, duration || null, now, id)
      .run();
  }

  async updateAdScript(
    id: string,
    scriptData: {
      script: string;
      concept?: string;
      tone?: string;
      targetAudience?: string;
      hookLine?: string;
      callToAction?: string;
      duration?: number;
      adCopy?: {
        primaryText?: string;
        headline?: string;
        description?: string;
        ctaButton?: string;
      };
    }
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE generated_ads SET
          script = ?, concept = ?, tone = ?, target_audience = ?, hook = ?, cta = ?, duration = ?,
          ad_primary_text = ?, ad_headline = ?, ad_description = ?, ad_cta_button = ?,
          status = 'SCRIPT_READY', updated_at = ?
        WHERE id = ?`
      )
      .bind(
        scriptData.script,
        scriptData.concept || null,
        scriptData.tone || null,
        scriptData.targetAudience || null,
        scriptData.hookLine || null,
        scriptData.callToAction || null,
        scriptData.duration || null,
        scriptData.adCopy?.primaryText || null,
        scriptData.adCopy?.headline || null,
        scriptData.adCopy?.description || null,
        scriptData.adCopy?.ctaButton || null,
        now,
        id
      )
      .run();
  }

  async getAdCountsByStatus(storeId: string): Promise<Record<string, number>> {
    const result = await this.db
      .prepare("SELECT status, COUNT(*) as count FROM generated_ads WHERE store_id = ? GROUP BY status")
      .bind(storeId)
      .all<{ status: string; count: number }>();

    const counts: Record<string, number> = {
      // Processing states
      DRAFT: 0,
      GENERATING_SCRIPT: 0,
      SCRIPT_READY: 0,
      GENERATING_VIDEO: 0,
      // Workflow states
      VIDEO_READY: 0,  // Legacy, maps to inbox
      inbox: 0,
      approved: 0,
      in_campaign: 0,
      archived: 0,
      trash: 0,
      PUBLISHED: 0,
      FAILED: 0,
    };

    for (const row of result.results) {
      counts[row.status] = row.count;
    }

    // Combine VIDEO_READY with inbox for UI purposes
    counts.inbox = (counts.inbox || 0) + (counts.VIDEO_READY || 0);

    return counts;
  }

  async getAdCountsByStyle(storeId: string): Promise<Record<string, number>> {
    const result = await this.db
      .prepare("SELECT video_style, COUNT(*) as count FROM generated_ads WHERE store_id = ? GROUP BY video_style")
      .bind(storeId)
      .all<{ video_style: string; count: number }>();

    const counts: Record<string, number> = {
      STATIC_IMAGE: 0,
      PRODUCT_SHOWCASE: 0,
      AVATAR_SPOKESPERSON: 0,
    };

    for (const row of result.results) {
      counts[row.video_style] = row.count;
    }

    return counts;
  }

  async getAdsWithProducts(storeId: string, limit = 10): Promise<(GeneratedAd & { product?: Product })[]> {
    const ads = await this.getAdsByStore(storeId, limit);
    const adsWithProducts = await Promise.all(
      ads.map(async (ad) => {
        if (ad.product_id) {
          const product = await this.getProductById(ad.product_id);
          return { ...ad, product: product || undefined };
        }
        return { ...ad, product: undefined };
      })
    );
    return adsWithProducts;
  }

  // ============ SESSIONS ============

  async createSession(storeId: string, expiresInHours = 24 * 7): Promise<Session> {
    const id = generateId();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + expiresInHours * 60 * 60 * 1000);

    await this.db
      .prepare(
        "INSERT INTO sessions (id, store_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
      )
      .bind(id, storeId, expiresAt.toISOString(), now.toISOString())
      .run();

    return { id, store_id: storeId, expires_at: expiresAt.toISOString(), created_at: now.toISOString() };
  }

  async getSession(id: string): Promise<Session | null> {
    const result = await this.db
      .prepare("SELECT * FROM sessions WHERE id = ? AND expires_at > datetime('now')")
      .bind(id)
      .first<Session>();
    return result;
  }

  async deleteSession(id: string): Promise<void> {
    await this.db.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
  }

  async cleanExpiredSessions(): Promise<void> {
    await this.db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  }

  // ============ USERS (Multi-Store Support) ============

  async createUser(data: {
    email: string;
    name?: string;
    avatar_url?: string;
  }): Promise<User> {
    const id = generateId();
    const now = new Date().toISOString();

    await this.db
      .prepare(
        `INSERT INTO users (id, email, name, avatar_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(id, data.email, data.name || null, data.avatar_url || null, now, now)
      .run();

    return this.getUserById(id) as Promise<User>;
  }

  async getUserById(id: string): Promise<User | null> {
    const result = await this.db
      .prepare("SELECT * FROM users WHERE id = ?")
      .bind(id)
      .first<User>();
    return result;
  }

  async getUserByEmail(email: string): Promise<User | null> {
    const result = await this.db
      .prepare("SELECT * FROM users WHERE email = ?")
      .bind(email)
      .first<User>();
    return result;
  }

  async getOrCreateUserByEmail(email: string, name?: string): Promise<User> {
    let user = await this.getUserByEmail(email);
    if (!user) {
      user = await this.createUser({ email, name });
    }
    return user;
  }

  // ============ USER-STORE RELATIONSHIPS ============

  async linkUserToStore(
    userId: string,
    storeId: string,
    role: UserRole = 'owner',
    isDefault = false
  ): Promise<UserStore> {
    const id = generateId();
    const now = new Date().toISOString();

    // If setting as default, unset other defaults first
    if (isDefault) {
      await this.db
        .prepare("UPDATE user_stores SET is_default = 0 WHERE user_id = ?")
        .bind(userId)
        .run();
    }

    await this.db
      .prepare(
        `INSERT INTO user_stores (id, user_id, store_id, role, is_default, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, store_id) DO UPDATE SET role = excluded.role, is_default = excluded.is_default`
      )
      .bind(id, userId, storeId, role, isDefault ? 1 : 0, now)
      .run();

    return this.getUserStore(userId, storeId) as Promise<UserStore>;
  }

  async getUserStore(userId: string, storeId: string): Promise<UserStore | null> {
    const result = await this.db
      .prepare("SELECT * FROM user_stores WHERE user_id = ? AND store_id = ?")
      .bind(userId, storeId)
      .first<UserStore>();
    return result;
  }

  async getStoresForUser(userId: string): Promise<(Store & { role: UserRole; is_default: number })[]> {
    const result = await this.db
      .prepare(
        `SELECT s.*, us.role, us.is_default
         FROM stores s
         JOIN user_stores us ON s.id = us.store_id
         WHERE us.user_id = ?
         ORDER BY us.is_default DESC, s.shop_name ASC`
      )
      .bind(userId)
      .all<Store & { role: UserRole; is_default: number }>();
    return result.results;
  }

  async getDefaultStoreForUser(userId: string): Promise<Store | null> {
    const result = await this.db
      .prepare(
        `SELECT s.*
         FROM stores s
         JOIN user_stores us ON s.id = us.store_id
         WHERE us.user_id = ? AND us.is_default = 1
         LIMIT 1`
      )
      .bind(userId)
      .first<Store>();

    // If no default, get the first store
    if (!result) {
      const firstStore = await this.db
        .prepare(
          `SELECT s.*
           FROM stores s
           JOIN user_stores us ON s.id = us.store_id
           WHERE us.user_id = ?
           ORDER BY us.created_at ASC
           LIMIT 1`
        )
        .bind(userId)
        .first<Store>();
      return firstStore;
    }

    return result;
  }

  async setDefaultStore(userId: string, storeId: string): Promise<void> {
    // Unset all defaults
    await this.db
      .prepare("UPDATE user_stores SET is_default = 0 WHERE user_id = ?")
      .bind(userId)
      .run();

    // Set the new default
    await this.db
      .prepare("UPDATE user_stores SET is_default = 1 WHERE user_id = ? AND store_id = ?")
      .bind(userId, storeId)
      .run();
  }

  async getUserStoreCount(userId: string): Promise<number> {
    const result = await this.db
      .prepare("SELECT COUNT(*) as count FROM user_stores WHERE user_id = ?")
      .bind(userId)
      .first<{ count: number }>();
    return result?.count || 0;
  }

  // ============ SESSION WITH USER SUPPORT ============

  async createSessionForUser(
    userId: string,
    storeId: string,
    expiresInHours = 24 * 7
  ): Promise<Session> {
    const id = generateId();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + expiresInHours * 60 * 60 * 1000);

    await this.db
      .prepare(
        `INSERT INTO sessions (id, store_id, user_id, current_store_id, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(id, storeId, userId, storeId, expiresAt.toISOString(), now.toISOString())
      .run();

    return {
      id,
      store_id: storeId,
      user_id: userId,
      current_store_id: storeId,
      expires_at: expiresAt.toISOString(),
      created_at: now.toISOString(),
    };
  }

  async switchStore(sessionId: string, newStoreId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare("UPDATE sessions SET current_store_id = ?, store_id = ? WHERE id = ?")
      .bind(newStoreId, newStoreId, sessionId)
      .run();
  }

  async getSessionWithUser(id: string): Promise<(Session & { user?: User }) | null> {
    const session = await this.db
      .prepare("SELECT * FROM sessions WHERE id = ? AND expires_at > datetime('now')")
      .bind(id)
      .first<Session>();

    if (!session) return null;

    if (session.user_id) {
      const user = await this.getUserById(session.user_id);
      return { ...session, user: user || undefined };
    }

    return session;
  }

  // ============ PRODUCT AUTOPILOT ============

  async updateProductAutopilot(productId: string, enabled: boolean): Promise<void> {
    await this.db
      .prepare("UPDATE products SET autopilot_enabled = ? WHERE id = ?")
      .bind(enabled ? 1 : 0, productId)
      .run();
  }

  async updateProductPerformanceScore(
    productId: string,
    score: number,
    reasonTags: string[]
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        "UPDATE products SET performance_score = ?, performance_reason_tags = ?, last_score_updated_at = ? WHERE id = ?"
      )
      .bind(score, JSON.stringify(reasonTags), now, productId)
      .run();
  }

  async getAutopilotEnabledProducts(storeId: string): Promise<Product[]> {
    const result = await this.db
      .prepare(
        "SELECT * FROM products WHERE store_id = ? AND autopilot_enabled = 1 AND is_active = 1 ORDER BY performance_score DESC NULLS LAST"
      )
      .bind(storeId)
      .all<Product>();
    return result.results;
  }

  async getTopPerformingProducts(storeId: string, limit = 10): Promise<Product[]> {
    const result = await this.db
      .prepare(
        "SELECT * FROM products WHERE store_id = ? AND is_active = 1 AND performance_score IS NOT NULL ORDER BY performance_score DESC LIMIT ?"
      )
      .bind(storeId, limit)
      .all<Product>();
    return result.results;
  }

  // ============ AUTOPILOT SETTINGS ============

  async getAutopilotSettings(storeId: string): Promise<AutopilotSettings | null> {
    const result = await this.db
      .prepare("SELECT * FROM autopilot_settings WHERE store_id = ?")
      .bind(storeId)
      .first<AutopilotSettings>();
    return result;
  }

  async upsertAutopilotSettings(
    storeId: string,
    settings: Partial<Omit<AutopilotSettings, 'id' | 'store_id' | 'created_at' | 'updated_at'>>
  ): Promise<AutopilotSettings> {
    const existing = await this.getAutopilotSettings(storeId);
    const now = new Date().toISOString();

    if (existing) {
      const updates: string[] = [];
      const values: (string | number)[] = [];

      if (settings.generation_mode !== undefined) {
        updates.push("generation_mode = ?");
        values.push(settings.generation_mode);
      }
      if (settings.max_ads_per_week !== undefined) {
        updates.push("max_ads_per_week = ?");
        values.push(settings.max_ads_per_week);
      }
      if (settings.max_ads_per_product_per_week !== undefined) {
        updates.push("max_ads_per_product_per_week = ?");
        values.push(settings.max_ads_per_product_per_week);
      }
      if (settings.min_days_between_same_product !== undefined) {
        updates.push("min_days_between_same_product = ?");
        values.push(settings.min_days_between_same_product);
      }
      if (settings.approval_required !== undefined) {
        updates.push("approval_required = ?");
        values.push(settings.approval_required);
      }
      if (settings.platforms_enabled !== undefined) {
        updates.push("platforms_enabled = ?");
        values.push(settings.platforms_enabled);
      }
      if (settings.creative_types_enabled !== undefined) {
        updates.push("creative_types_enabled = ?");
        values.push(settings.creative_types_enabled);
      }
      if (settings.schedule_days !== undefined) {
        updates.push("schedule_days = ?");
        values.push(settings.schedule_days);
      }
      if (settings.schedule_time !== undefined) {
        updates.push("schedule_time = ?");
        values.push(settings.schedule_time);
      }

      updates.push("updated_at = ?");
      values.push(now);
      values.push(storeId);

      await this.db
        .prepare(`UPDATE autopilot_settings SET ${updates.join(", ")} WHERE store_id = ?`)
        .bind(...values)
        .run();
    } else {
      const id = generateId();
      await this.db
        .prepare(
          `INSERT INTO autopilot_settings (id, store_id, generation_mode, max_ads_per_week, max_ads_per_product_per_week, min_days_between_same_product, approval_required, platforms_enabled, creative_types_enabled, schedule_days, schedule_time, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          storeId,
          settings.generation_mode || 'manual',
          settings.max_ads_per_week || 10,
          settings.max_ads_per_product_per_week || 2,
          settings.min_days_between_same_product || 3,
          settings.approval_required ?? 1,
          settings.platforms_enabled || '["META"]',
          settings.creative_types_enabled || '["STATIC_IMAGE"]',
          settings.schedule_days || '["monday", "wednesday", "friday"]',
          settings.schedule_time || '09:00',
          now,
          now
        )
        .run();
    }

    return this.getAutopilotSettings(storeId) as Promise<AutopilotSettings>;
  }

  // ============ ADS BY STATUS (INBOX WORKFLOW) ============

  async getAdsByStatus(storeId: string, status: AdStatus | AdStatus[], limit = 50): Promise<GeneratedAd[]> {
    const statuses = Array.isArray(status) ? status : [status];
    const placeholders = statuses.map(() => '?').join(', ');

    const result = await this.db
      .prepare(
        `SELECT * FROM generated_ads WHERE store_id = ? AND status IN (${placeholders}) ORDER BY created_at DESC LIMIT ?`
      )
      .bind(storeId, ...statuses, limit)
      .all<GeneratedAd>();
    return result.results;
  }

  async getInboxAds(storeId: string, limit = 50): Promise<GeneratedAd[]> {
    // Include both 'inbox' and legacy 'VIDEO_READY'
    return this.getAdsByStatus(storeId, ['inbox', 'VIDEO_READY'], limit);
  }

  async getApprovedAds(storeId: string, limit = 50): Promise<GeneratedAd[]> {
    return this.getAdsByStatus(storeId, 'approved', limit);
  }

  async getInCampaignAds(storeId: string, limit = 50): Promise<GeneratedAd[]> {
    return this.getAdsByStatus(storeId, 'in_campaign', limit);
  }

  async getArchivedAds(storeId: string, limit = 50): Promise<GeneratedAd[]> {
    return this.getAdsByStatus(storeId, 'archived', limit);
  }

  async getTrashedAds(storeId: string, limit = 50): Promise<GeneratedAd[]> {
    return this.getAdsByStatus(storeId, 'trash', limit);
  }

  // ============ AD WORKFLOW ACTIONS ============

  async approveAd(adId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare("UPDATE generated_ads SET status = 'approved', updated_at = ? WHERE id = ?")
      .bind(now, adId)
      .run();
  }

  async archiveAd(adId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare("UPDATE generated_ads SET status = 'archived', updated_at = ? WHERE id = ?")
      .bind(now, adId)
      .run();
  }

  async trashAd(adId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare("UPDATE generated_ads SET status = 'trash', updated_at = ? WHERE id = ?")
      .bind(now, adId)
      .run();
  }

  async restoreAd(adId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare("UPDATE generated_ads SET status = 'inbox', updated_at = ? WHERE id = ?")
      .bind(now, adId)
      .run();
  }

  async markAdInCampaign(adId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare("UPDATE generated_ads SET status = 'in_campaign', updated_at = ? WHERE id = ?")
      .bind(now, adId)
      .run();
  }

  // ============ AUTOPILOT GENERATION LOG ============

  async logAutopilotGeneration(
    storeId: string,
    productId: string,
    adId: string,
    source: AdSource
  ): Promise<void> {
    const id = generateId();
    await this.db
      .prepare(
        "INSERT INTO autopilot_generation_log (id, store_id, product_id, ad_id, source) VALUES (?, ?, ?, ?, ?)"
      )
      .bind(id, storeId, productId, adId, source)
      .run();
  }

  async getRecentGenerationsForProduct(
    storeId: string,
    productId: string,
    days: number
  ): Promise<AutopilotGenerationLog[]> {
    const result = await this.db
      .prepare(
        `SELECT * FROM autopilot_generation_log
         WHERE store_id = ? AND product_id = ? AND generated_at > datetime('now', '-${days} days')
         ORDER BY generated_at DESC`
      )
      .bind(storeId, productId)
      .all<AutopilotGenerationLog>();
    return result.results;
  }

  async getWeeklyGenerationCount(storeId: string): Promise<number> {
    const result = await this.db
      .prepare(
        `SELECT COUNT(*) as count FROM autopilot_generation_log
         WHERE store_id = ? AND generated_at > datetime('now', '-7 days')`
      )
      .bind(storeId)
      .first<{ count: number }>();
    return result?.count || 0;
  }

  async getWeeklyGenerationCountForProduct(storeId: string, productId: string): Promise<number> {
    const result = await this.db
      .prepare(
        `SELECT COUNT(*) as count FROM autopilot_generation_log
         WHERE store_id = ? AND product_id = ? AND generated_at > datetime('now', '-7 days')`
      )
      .bind(storeId, productId)
      .first<{ count: number }>();
    return result?.count || 0;
  }

  // ============ CREATE AD WITH AUTOPILOT FIELDS ============

  async createAdWithSource(data: {
    store_id: string;
    product_id?: string;
    script: string;
    concept?: string;
    tone?: string;
    target_audience?: string;
    hook?: string;
    cta?: string;
    video_style: string;
    video_provider?: string;
    video_url?: string;
    thumbnail_url?: string;
    duration?: number;
    status?: AdStatus;
    title?: string;
    source?: AdSource;
    parent_ad_id?: string;
    suggestion_reason?: string;
  }): Promise<GeneratedAd> {
    const id = generateId();
    const now = new Date().toISOString();
    const status = data.status || 'DRAFT';
    const source = data.source || 'manual';

    await this.db
      .prepare(
        `INSERT INTO generated_ads (id, store_id, product_id, script, concept, tone, target_audience, hook, cta, video_style, video_provider, video_url, thumbnail_url, duration, status, title, source, parent_ad_id, suggestion_reason, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        data.store_id,
        data.product_id || null,
        data.script,
        data.concept || null,
        data.tone || null,
        data.target_audience || null,
        data.hook || null,
        data.cta || null,
        data.video_style,
        data.video_provider || null,
        data.video_url || null,
        data.thumbnail_url || null,
        data.duration || null,
        status,
        data.title || null,
        source,
        data.parent_ad_id || null,
        data.suggestion_reason || null,
        now,
        now
      )
      .run();

    return this.getAdById(id) as Promise<GeneratedAd>;
  }
}

// Helper to get database instance from context
export function getDB(context: { cloudflare: { env: { DB: D1Database } } }): Database {
  return new Database(context.cloudflare.env.DB);
}
