"use client";

// Offline printing — offline equivalent of
// src/app/(app)/customers/[customerId]/orders/[orderId]/receipt/page.tsx.
// Reuses Phase 2's readOrderDetailLocally()/readShopSettingsLocally()
// and Phase 3's resolveOrderEditSuitsLocally() for the same per-suit
// resolution the online page uses via order-print-data.ts.
//
// Pricing — itemized breakdown and frozen-price rule, both copied
// verbatim from the online page: princeCoatTotal/waistcoatTotal read
// ONLY order.princeCoatUnitPrice/waistcoatUnitPrice (this order's own
// frozen, persisted unit price), never today's Settings default prices
// — a historical reprint stays accurate even after a later price change,
// exactly like the online page. kameezShalwarTotal is likewise derived
// only from this order's own already-frozen totalAmount minus the two
// Coat figures above, never recomputed from current suit-type prices.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { OfflinePrintShell } from "@/components/offline/offline-print-shell";
import { readOrderDetailLocally, readShopSettingsLocally, type LocalOrderDetail } from "@/lib/offline/read-adapters";
import { resolveOrderEditSuitsLocally } from "@/lib/offline/order-edit-resolution";
import type { LocalShopSettings } from "@/lib/offline/types";
import { formatDate, formatMoney, formatOrderNumber } from "@/lib/format";
import { en } from "@/lib/locale";

export function ReceiptView({ customerId, orderId }: { customerId: string; orderId: string }) {
  const [detail, setDetail] = useState<LocalOrderDetail | null>(null);
  const [shopSettings, setShopSettings] = useState<LocalShopSettings | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([readOrderDetailLocally(orderId), readShopSettingsLocally()]).then(([orderResult, settingsResult]) => {
      if (cancelled) return;
      setDetail(orderResult);
      setShopSettings(settingsResult);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  if (loaded && (!detail || detail.order.customerId !== customerId)) {
    return (
      <main className="min-h-screen bg-paper">
        <PageContainer size="lg">
          <p className="mt-6 rounded-sm border border-dashed border-rule bg-card p-4 text-sm text-graphite/60">
            This order could not be found on this device while offline.
          </p>
        </PageContainer>
      </main>
    );
  }

  if (!detail) {
    return <main className="min-h-screen bg-paper" />;
  }

  const { order, customer } = detail;
  const suits = resolveOrderEditSuitsLocally(detail);
  const orderHref = `/customers/${customerId}/orders/${orderId}`;

  let princeCoatQuantity = 0;
  let waistcoatQuantity = 0;
  for (const suit of suits) {
    if (suit.measurementMode !== "COAT") continue;
    if ((suit.coatGarmentSelection === "PRINCE_COAT" || suit.coatGarmentSelection === "BOTH") && suit.hasPrinceCoatData) princeCoatQuantity++;
    if ((suit.coatGarmentSelection === "WAISTCOAT" || suit.coatGarmentSelection === "BOTH") && suit.hasWaistcoatData) waistcoatQuantity++;
  }
  const princeCoatTotal = princeCoatQuantity > 0 && order.princeCoatUnitPrice ? Number(order.princeCoatUnitPrice) * princeCoatQuantity : null;
  const waistcoatTotal = waistcoatQuantity > 0 && order.waistcoatUnitPrice ? Number(order.waistcoatUnitPrice) * waistcoatQuantity : null;
  const kameezOrdered = suits.some((suit) => suit.measurementMode !== "COAT" && suit.hasKameezData);

  const hasCoatEntries = princeCoatQuantity > 0 || waistcoatQuantity > 0;
  const kameezShalwarTotal =
    hasCoatEntries && kameezOrdered ? Number(order.totalAmount) - (princeCoatTotal ?? 0) - (waistcoatTotal ?? 0) : null;

  return (
    <OfflinePrintShell backTo={orderHref} backLabel={en.print.backToOrder} printLabel={en.print.receipt.printButton}>
      {/* Receipt-only @page override — same reasoning as the online
          receipt/page.tsx's own comment: handled independently from Work
          Order's, generous 10000mm height to stay immune to the
          browser's Letter default regardless of driver behavior. */}
      <style>{"@media print { @page { size: 72mm 10000mm; margin: 0; } }"}</style>

      <div className="text-center">
        <p className="text-xl font-semibold text-ink print:text-black">{shopSettings?.name || en.app.name}</p>
        {shopSettings?.tagline && <p className="text-xs text-graphite/60 print:text-black">{shopSettings.tagline}</p>}
        {(shopSettings?.address || shopSettings?.phone) && (
          <p className="mt-0.5 text-xs text-graphite/60 print:text-black">
            {[shopSettings?.address, shopSettings?.phone].filter(Boolean).join(" · ")}
          </p>
        )}
        <p className="mt-2 text-xs uppercase tracking-widest text-graphite/50 print:text-black">{en.print.receipt.documentLabel}</p>
      </div>

      <div className="mt-5 flex items-baseline justify-between border-y border-rule py-3 print:flex-wrap print:gap-x-2 print:border-black">
        <span className="text-3xl font-bold tabular-nums text-ink print:text-black">
          {order.orderNumber ? formatOrderNumber(order.orderNumber) : "Pending sync…"}
        </span>
        <div className="min-w-0 break-words text-right">
          <p className="font-medium text-graphite print:text-black">{customer?.name}</p>
          <p className="tabular-nums text-sm text-graphite/70 print:text-black">{customer?.phonePrimary}</p>
        </div>
      </div>

      <dl className="mt-4 space-y-1.5 text-sm">
        <Row label={en.print.receipt.orderDate} value={formatDate(new Date(order.orderDate))} />
        <Row label={en.print.receipt.deliveryDate} value={order.deliveryDate ? formatDate(new Date(order.deliveryDate)) : "—"} />
        <Row label={en.print.receipt.status} value={en.status[order.status]} />
        <Row
          label={en.print.receipt.suits}
          value={
            suits.length === 1
              ? en.print.receipt.suitLabelTemplate.replace("{n}", "1")
              : suits.map((s) => en.print.receipt.suitLabelTemplate.replace("{n}", String(s.position))).join(", ")
          }
        />
      </dl>

      {hasCoatEntries && (
        <dl className="mt-4 space-y-1.5 border-t border-rule pt-4 text-sm print:border-black">
          {kameezShalwarTotal !== null && (
            <Row label={en.orderForm.kameezShalwarTotal} value={formatMoney(kameezShalwarTotal)} />
          )}
          {princeCoatQuantity > 0 && (
            <Row
              label={`${en.orderForm.princeCoatTotal} (${princeCoatQuantity} × Rs. ${order.princeCoatUnitPrice ? Number(order.princeCoatUnitPrice).toFixed(2) : "—"})`}
              value={princeCoatTotal !== null ? formatMoney(princeCoatTotal) : "—"}
            />
          )}
          {waistcoatQuantity > 0 && (
            <Row
              label={`${en.orderForm.waistcoatTotal} (${waistcoatQuantity} × Rs. ${order.waistcoatUnitPrice ? Number(order.waistcoatUnitPrice).toFixed(2) : "—"})`}
              value={waistcoatTotal !== null ? formatMoney(waistcoatTotal) : "—"}
            />
          )}
        </dl>
      )}

      <dl className="mt-5 space-y-1.5 border-t border-rule pt-4 text-sm print:border-black">
        <Row label={en.print.receipt.total} value={formatMoney(order.totalAmount)} />
        <Row label={en.print.receipt.advance} value={formatMoney(order.advanceAmount)} />
        <div className="mt-1 flex items-baseline justify-between border-t border-rule pt-2 print:border-black">
          <dt className="font-semibold text-graphite print:text-black">{en.print.receipt.balance}</dt>
          <dd
            className={`text-lg font-bold tabular-nums ${Number(order.balanceAmount) > 0 ? "text-amber" : "text-graphite"} print:text-black`}
          >
            {formatMoney(order.balanceAmount)}
          </dd>
        </div>
      </dl>

      <p className="mt-6 text-center text-xs text-graphite/50 print:text-black">{en.print.receipt.thankYou}</p>
    </OfflinePrintShell>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 print:gap-2">
      <dt className="text-graphite/60 print:text-black">{label}</dt>
      <dd className="text-right tabular-nums text-graphite print:shrink-0 print:whitespace-nowrap print:text-black">{value}</dd>
    </div>
  );
}
