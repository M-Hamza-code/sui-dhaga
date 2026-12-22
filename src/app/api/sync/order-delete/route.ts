// Step 55 — offline sync Route Handler for DELETE_ORDER. Same JSON-body
// pattern as order-status/route.ts (no form fields to validate beyond
// two ids — unlike create/update, a delete has no order data of its
// own). All guard/mutation logic lives in order-delete-sync.ts's
// applyOrderDeleteSync(); nothing here duplicates it.
import { NextResponse } from "next/server";
import { resolveShopScope } from "@/lib/tenancy/route-scope";
import { applyOrderDeleteSync } from "@/lib/order-delete-sync";

export const dynamic = "force-dynamic";

interface OrderDeleteSyncBody {
  customerId?: unknown;
  orderId?: unknown;
  baseUpdatedAt?: unknown;
}

export async function POST(request: Request) {
  // Multi-tenancy — one call yields the tenant or the refusal; there
  // is no path to shopId that skips the check.
  const scope = await resolveShopScope();
  if (!scope.ok) return scope.response;
  const { session, shopId } = scope;

  let body: OrderDeleteSyncBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Malformed JSON body" }, { status: 400 });
  }

  const { customerId, orderId, baseUpdatedAt } = body ?? {};
  if (typeof customerId !== "string" || !customerId) {
    return NextResponse.json({ error: "customerId is required" }, { status: 400 });
  }
  if (typeof orderId !== "string" || !orderId) {
    return NextResponse.json({ error: "orderId is required" }, { status: 400 });
  }
  if (typeof baseUpdatedAt !== "string" || !baseUpdatedAt) {
    return NextResponse.json({ error: "baseUpdatedAt is required" }, { status: 400 });
  }

  const result = await applyOrderDeleteSync(shopId, customerId, orderId, baseUpdatedAt);

  if (!result.ok) {
    if (result.reason === "customer-not-found") {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }
    if (result.reason === "conflict") {
      return NextResponse.json(
        { error: "This order was changed elsewhere since this delete was queued", serverUpdatedAt: result.serverUpdatedAt },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, alreadyDeleted: result.alreadyDeleted });
}
