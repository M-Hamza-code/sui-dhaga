// Session token signing/verification for Sui Dhaga's single-admin auth.
//
// Deliberately dependency-free: uses the Web Crypto API (`crypto.subtle`),
// which is available as a global in both the Node.js runtime (Node 19+)
// and the Next.js Edge runtime (middleware). That lets this module be
// imported from middleware.ts without pulling in Node-only APIs.
//
// Token shape: `${base64url(payload json)}.${base64url(hmac-sha256 signature)}`
// This is intentionally simpler than a full JWT (no header, no algorithm
// negotiation) since there is exactly one issuer, one verifier, and one
// fixed algorithm — a JWT library would be unnecessary surface area here.

// The cookie name is environment-specific (SESSION_COOKIE_NAME, set in
// .env.test only) so a browser that's ever logged into the real app and
// the isolated test server can hold two completely separate cookies at
// once, never one overwriting or being mistaken for the other — this is
// what makes verifySessionToken's own signature check below actually
// mean something: a token signed for one environment can no longer even
// be *sent* to the other, regardless of whether SESSION_SECRET also
// differs between them (see .env.test's own comment on why it now does
// too). Falls back to the real app's historical "sd_session" whenever
// the env var isn't set, so production/normal development is completely
// unaffected.
export const SESSION_COOKIE = {
  name: process.env.SESSION_COOKIE_NAME || "sd_session",
  maxAge: 60 * 60 * 24 * 7, // 7 days, in seconds
};

// Phase 1 (offline reopening work) — a separate, deliberately NON-httpOnly
// cookie set alongside the real session cookie, read later (Phase 3) by a
// client-side offline shell to decide whether to show cached Dexie data or
// an honest "connect to the internet to sign in" message. It is COSMETIC
// ONLY:
//   - carries no credential, token, user id, email, or role — just a fixed
//     marker value (see SESSION_HINT_COOKIE_VALUE in auth-actions.ts) whose
//     only meaning is "a real login happened on this browser, at some point
//     before this cookie's own expiry";
//   - is never read by any Server Action, Route Handler, or middleware —
//     the real httpOnly SESSION_COOKIE above remains the only thing that
//     ever authorizes anything, exactly as before this file changed;
//   - shares SESSION_COOKIE's own name (so it inherits the exact same
//     per-environment isolation .env.test already relies on — a browser
//     testing against the isolated test server can never collide with a
//     real app hint cookie or vice versa) and maxAge (same 7-day expiry,
//     one source of truth, so the two cookies always expire together).
export const SESSION_HINT_COOKIE = {
  name: `${SESSION_COOKIE.name}_hint`,
  maxAge: SESSION_COOKIE.maxAge,
};

export interface SessionPayload {
  sub: string; // user id
  email: string;
  /**
   * Multi-tenancy — the shop this session may read and write, carried in
   * the signed token rather than looked up per request so that a tenant
   * scope is always available, including in middleware and in Route
   * Handlers that never touch the database.
   *
   * Null means PLATFORM_ADMIN: a session that belongs to no shop. Every
   * tenant query must REFUSE a null shopId rather than treat it as
   * "all shops" — see requireShopId() in lib/tenancy/shop-context.ts.
   * Because it is inside the HMAC body, a tampered shopId invalidates
   * the signature; it cannot be swapped to reach another shop's data.
   */
  shopId: string | null;
  iat: number; // issued-at, unix seconds
  exp: number; // expiry, unix seconds
}

function getSecretKeyBytes(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error(
      "SESSION_SECRET is not set. Add it to your .env file (see .env.example)."
    );
  }
  return new TextEncoder().encode(secret);
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const padLength = (4 - (value.length % 4)) % 4;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLength);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmacSign(data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    getSecretKeyBytes(),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return base64UrlEncode(new Uint8Array(signature));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

export async function createSessionToken(
  claims: Pick<SessionPayload, "sub" | "email" | "shopId">
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    ...claims,
    iat: now,
    exp: now + SESSION_COOKIE.maxAge,
  };
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSign(body);
  return `${body}.${signature}`;
}

export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionPayload | null> {
  if (!token) return null;

  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expectedSignature = await hmacSign(body);
  if (!timingSafeEqual(signature, expectedSignature)) return null;

  let payload: SessionPayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(body)));
  } catch {
    return null;
  }

  if (
    typeof payload.exp !== "number" ||
    typeof payload.sub !== "string" ||
    typeof payload.email !== "string" ||
    payload.exp < Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  // Multi-tenancy — a token minted before shopId existed carries no
  // tenant at all. Treating that as a platform-admin session (shopId
  // null) would hand it cross-shop reach, so such tokens are rejected
  // outright and the holder signs in again. `null` is only accepted when
  // the claim is explicitly present and explicitly null.
  if (!("shopId" in payload) || (payload.shopId !== null && typeof payload.shopId !== "string")) {
    return null;
  }

  return payload;
}
