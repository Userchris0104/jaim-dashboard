/**
 * Session Management for Cloudflare Workers
 * Uses cookies + D1 for session storage
 * Supports multi-store: one user can own multiple stores
 */

import { Database, type Store, type User, type UserRole } from "./db.server";

const SESSION_COOKIE_NAME = "jaim_session";
const SESSION_DURATION_HOURS = 24 * 7; // 1 week

export interface SessionContext {
  user: User | null;
  store: Store;
  stores: (Store & { role: UserRole; is_default: number })[];
  sessionId: string;
}

/**
 * Create a session and return cookie header (legacy - single store)
 */
export async function createSession(
  db: Database,
  storeId: string
): Promise<{ sessionId: string; cookieHeader: string }> {
  const session = await db.createSession(storeId, SESSION_DURATION_HOURS);

  const cookieHeader = `${SESSION_COOKIE_NAME}=${session.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DURATION_HOURS * 60 * 60}`;

  return { sessionId: session.id, cookieHeader };
}

/**
 * Create a session for a user (multi-store support)
 */
export async function createUserSession(
  db: Database,
  userId: string,
  storeId: string
): Promise<{ sessionId: string; cookieHeader: string }> {
  const session = await db.createSessionForUser(userId, storeId, SESSION_DURATION_HOURS);

  const cookieHeader = `${SESSION_COOKIE_NAME}=${session.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DURATION_HOURS * 60 * 60}`;

  return { sessionId: session.id, cookieHeader };
}

/**
 * Get session from cookie
 */
export function getSessionIdFromCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;

  const cookies = cookieHeader.split(";").map((c) => c.trim());
  const sessionCookie = cookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));

  if (!sessionCookie) return null;

  return sessionCookie.split("=")[1];
}

/**
 * Get the current store from session
 */
export async function getStoreFromSession(
  db: Database,
  request: Request
): Promise<Store | null> {
  const cookieHeader = request.headers.get("Cookie");
  const sessionId = getSessionIdFromCookie(cookieHeader);

  if (!sessionId) return null;

  const session = await db.getSession(sessionId);
  if (!session) return null;

  // Use current_store_id if available, otherwise fall back to store_id
  const storeId = session.current_store_id || session.store_id;
  return db.getStoreById(storeId);
}

/**
 * Get full session context with user and all their stores
 */
export async function getSessionContext(
  db: Database,
  request: Request
): Promise<SessionContext | null> {
  const cookieHeader = request.headers.get("Cookie");
  const sessionId = getSessionIdFromCookie(cookieHeader);

  if (!sessionId) return null;

  const session = await db.getSessionWithUser(sessionId);
  if (!session) return null;

  const storeId = session.current_store_id || session.store_id;
  const store = await db.getStoreById(storeId);
  if (!store) return null;

  // Get all stores for this user (or just this one if no user)
  let stores: (Store & { role: UserRole; is_default: number })[] = [];

  if (session.user_id) {
    stores = await db.getStoresForUser(session.user_id);
  } else {
    // Legacy session without user - just return current store
    stores = [{ ...store, role: 'owner' as UserRole, is_default: 1 }];
  }

  return {
    user: session.user || null,
    store,
    stores,
    sessionId,
  };
}

/**
 * Switch to a different store in the session
 */
export async function switchStore(
  db: Database,
  request: Request,
  newStoreId: string
): Promise<{ success: boolean; error?: string }> {
  const cookieHeader = request.headers.get("Cookie");
  const sessionId = getSessionIdFromCookie(cookieHeader);

  if (!sessionId) {
    return { success: false, error: "No session found" };
  }

  const session = await db.getSessionWithUser(sessionId);
  if (!session) {
    return { success: false, error: "Session expired" };
  }

  // Verify user has access to this store
  if (session.user_id) {
    const userStore = await db.getUserStore(session.user_id, newStoreId);
    if (!userStore) {
      return { success: false, error: "No access to this store" };
    }
  }

  // Update session to use new store
  await db.switchStore(sessionId, newStoreId);

  return { success: true };
}

/**
 * Destroy session and return cookie header to clear it
 */
export async function destroySession(
  db: Database,
  request: Request
): Promise<string> {
  const cookieHeader = request.headers.get("Cookie");
  const sessionId = getSessionIdFromCookie(cookieHeader);

  if (sessionId) {
    await db.deleteSession(sessionId);
  }

  // Return cookie header that clears the session cookie
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/**
 * Require authentication - redirect to auth if not logged in
 * Supports dev mode bypass via Referer header containing ?dev=true
 */
export async function requireAuth(
  db: Database,
  request: Request
): Promise<Store> {
  let store = await getStoreFromSession(db, request);

  // Dev mode bypass - check if request came from a page with ?dev=true
  if (!store) {
    const referer = request.headers.get("Referer") || "";
    const isDev = referer.includes("dev=true");

    if (isDev) {
      // Get first store for dev mode
      const result = await db.db
        .prepare("SELECT * FROM stores LIMIT 1")
        .first();
      if (result) {
        store = result as Store;
      }
    }
  }

  if (!store) {
    throw new Response(null, {
      status: 302,
      headers: {
        Location: "/?error=auth_required",
      },
    });
  }

  return store;
}
