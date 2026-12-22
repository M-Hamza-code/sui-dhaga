// The tenant scope for the current request.
//
// Every query that touches shop-owned data must be filtered by exactly
// one shopId, and that shopId must come from the signed session — never
// from a URL segment, a form field, or a request body, all of which the
// caller controls. This module is the only approved source.
//
// Two rules it exists to enforce:
//
//   1. A missing tenant is an ERROR, never "all tenants". The dangerous
//      bug in a shared-database design is `where: { shopId: undefined }`,
//      which Prisma silently treats as "no filter" and which therefore
//      returns every shop's rows. requireShopId() throws instead.
//
//   2. A PLATFORM_ADMIN (shopId null) is not a wildcard. It has no shop,
//      so it cannot run tenant queries at all; it must pick a shop
//      explicitly through the platform panel. That is what makes the
//      null case safe rather than a backdoor.

import { getSession, requireSession } from "@/lib/auth";

/**
 * Thrown when tenant-scoped work is attempted without a tenant. Caught
 * at Route Handler boundaries and turned into a 403; left to surface in
 * Server Components, where it is a programming error, not a user state.
 */
export class MissingShopScopeError extends Error {
  constructor(message = "No shop is in scope for this request.") {
    super(message);
    this.name = "MissingShopScopeError";
  }
}

/**
 * The current session's shop, or throws.
 *
 * Use this at the top of every Server Action and tenant query path.
 * Redirects to /login when there is no session at all (same contract as
 * requireSession), and throws MissingShopScopeError when the session is
 * a platform admin, which belongs to no shop.
 */
export async function requireShopId(): Promise<string> {
  const session = await requireSession();
  if (!session.shopId) {
    throw new MissingShopScopeError(
      "This session belongs to no shop (platform admin). Select a shop before running shop-scoped work.",
    );
  }
  return session.shopId;
}

/**
 * The current session's shop, or null — for Route Handlers, which answer
 * with their own JSON status rather than redirecting.
 *
 * Returns null both for "not signed in" and for "signed in with no
 * shop". Callers must treat both the same way: refuse. Deliberately does
 * NOT distinguish them, so a caller cannot accidentally fall through the
 * platform-admin case into an unscoped query.
 */
export async function getShopId(): Promise<string | null> {
  const session = await getSession();
  return session?.shopId ?? null;
}

/**
 * Narrows an untrusted shopId supplied by a client (currently only the
 * offline sync queue, which stamps the shop it was captured under) to
 * the session's own shop.
 *
 * Returns false when they disagree, which is the signal that a device
 * was re-pointed at a different shop while operations were still queued
 * locally. Those operations must be discarded, never applied under the
 * new tenant — see the offline wipe-on-mismatch handling in
 * lib/offline/initial-sync.ts.
 */
export function clientShopMatches(sessionShopId: string, claimedShopId: unknown): boolean {
  return typeof claimedShopId === "string" && claimedShopId === sessionShopId;
}
