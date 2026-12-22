// Phase 4 (offline parity fix) — offline sync Route Handler for
// UPDATE_SHOP_SETTINGS. Same pattern as customer-update/route.ts. All
// guard/version/mutation logic lives in shop-settings-sync.ts's
// applyShopSettingsUpdateSync(), which re-validates the raw fields
// itself via parseShopSettingsInput (the client's own local parse is
// never trusted) — the existing updateShopSettings Server Action
// remains completely separate and unmodified.
//
// Returns 409 with the current server updatedAt on a genuine conflict —
// this endpoint never silently overwrites Settings that changed
// elsewhere since the client's edit was based on it.
import { NextResponse } from "next/server";
import { resolveShopScope } from "@/lib/tenancy/route-scope";
import { applyShopSettingsUpdateSync } from "@/lib/shop-settings-sync";

export const dynamic = "force-dynamic";

interface ShopSettingsUpdateSyncBody {
  name?: unknown;
  phone?: unknown;
  address?: unknown;
  tagline?: unknown;
  defaultAdvancePercent?: unknown;
  prices?: unknown;
  baseUpdatedAt?: unknown;
}

export async function POST(request: Request) {
  // Multi-tenancy — one call yields the tenant or the refusal; there
  // is no path to shopId that skips the check.
  const scope = await resolveShopScope();
  if (!scope.ok) return scope.response;
  const { session, shopId } = scope;

  let body: ShopSettingsUpdateSyncBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Malformed JSON body" }, { status: 400 });
  }

  const { name, phone, address, tagline, defaultAdvancePercent, prices, baseUpdatedAt } = body ?? {};
  if (typeof baseUpdatedAt !== "string" || !baseUpdatedAt) {
    return NextResponse.json({ error: "baseUpdatedAt is required" }, { status: 400 });
  }
  if (typeof prices !== "object" || prices === null || Array.isArray(prices)) {
    return NextResponse.json({ error: "prices is required" }, { status: 400 });
  }

  const result = await applyShopSettingsUpdateSync(shopId, {
    name: typeof name === "string" ? name : "",
    phone: typeof phone === "string" ? phone : "",
    address: typeof address === "string" ? address : "",
    tagline: typeof tagline === "string" ? tagline : "",
    defaultAdvancePercent: typeof defaultAdvancePercent === "string" ? defaultAdvancePercent : "",
    prices: prices as Record<string, string>,
    baseUpdatedAt,
  });

  if (!result.ok) {
    if (result.reason === "conflict") {
      return NextResponse.json(
        { error: "Shop Settings were changed elsewhere since this edit started", serverUpdatedAt: result.serverUpdatedAt },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: result.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, updatedAt: result.updatedAt });
}
