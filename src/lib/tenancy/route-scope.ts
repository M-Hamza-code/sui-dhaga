// Tenant scope for Route Handlers (/api/sync/*, /api/restore/*).
//
// Route Handlers answer with their own JSON status rather than
// redirecting, so they cannot use requireShopId() — which redirects.
// This is the same rule in the shape a handler needs: one call that
// either yields a definite shopId or the exact response to return.
//
// The union return is deliberate. An `if (!scope.ok) return
// scope.response;` line at the top of a handler is impossible to half-
// apply: there is no way to reach the shopId without having handled the
// refusal, which a `string | null` return would have allowed a caller
// to ignore.

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import type { SessionPayload } from "@/lib/session";

export type ShopScope =
  | { ok: true; session: SessionPayload; shopId: string }
  | { ok: false; response: NextResponse };

/**
 * Resolves the tenant for this request, or produces the refusal.
 *
 * 401 when there is no valid session. 403 when the session is a
 * platform admin, which belongs to no shop: those sessions must not
 * reach tenant data through an endpoint whose whole contract is "one
 * shop's rows", even though they are legitimately authenticated.
 */
export async function resolveShopScope(): Promise<ShopScope> {
  const session = await getSession();
  if (!session) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!session.shopId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "This session belongs to no shop. Sign in as a shop user to sync." },
        { status: 403 },
      ),
    };
  }
  return { ok: true, session, shopId: session.shopId };
}
