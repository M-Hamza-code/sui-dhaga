"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/customers/[customerId]/orders/[orderId]/page.tsx.
// Reuses Phase 2's readOrderDetailLocally() for the raw data and Phase 3
// Group 1's resolveOrderEditSuitsLocally() for the exact same
// inherit-unless-overridden per-suit resolution the online page (and
// order-print-data.ts) already use — never a second, drifting
// definition of "which style/measurement applies to this suit".
// OrderStatusForm is reused completely unchanged (already fully
// local-first since Phase 4). Receipt/Work Order now link to their own
// offline shell routes (print-preview-view.tsx/work-order-view.tsx/
// receipt-view.tsx) via ShellLink, the same entry point the online page's
// OrderPrintLinks gives those two routes — WhatsApp is the one remaining
// real link here, deliberately: it genuinely needs a connection, and a
// real <a> clicked while offline correctly falls through to the existing
// Service Worker fallback instead of silently pretending to work.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { SectionCard } from "@/components/ui/section-card";
import { ShellLink } from "@/components/offline/shell-link";
import { OrderStatusForm } from "@/components/orders/order-status-form";
import { formatDate, formatMoney, formatOrderNumber } from "@/lib/format";
import { toFractionDisplay } from "@/lib/fractions";
import { KAMEEZ_FIELDS, SHALWAR_DECIMAL_FIELDS, SHALWAR_POCKET_FIELD } from "@/lib/measurement-fields";
import { COAT_FIELDS, WAISTCOAT_FIELDS } from "@/lib/coat-measurement-fields";
import { SUIT_TYPE_LABELS, COLLAR_TYPE_LABELS, BAIN_TYPE_LABELS, CUFF_TYPE_LABELS, GHERA_TYPE_LABELS } from "@/lib/order-options";
import { combinedPocketLabel } from "@/lib/work-order-style-labels";
import { readOrderDetailLocally, type LocalOrderDetail } from "@/lib/offline/read-adapters";
import { resolveOrderEditSuitsLocally, type LocalOrderSuit } from "@/lib/offline/order-edit-resolution";
import type { LocalMeasurementSnapshot } from "@/lib/offline/types";
import { en } from "@/lib/locale";

export function OrderDetailView({ customerId, orderId }: { customerId: string; orderId: string }) {
  const [detail, setDetail] = useState<LocalOrderDetail | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    readOrderDetailLocally(orderId).then((result) => {
      if (cancelled) return;
      setDetail(result);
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
  const balanceOwed = Number(order.balanceAmount) > 0;

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="lg">
        <div className="rounded-sm border border-rule bg-card p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tabular-nums text-graphite">
                {order.orderNumber ? formatOrderNumber(order.orderNumber) : "Pending sync…"}
              </h1>
              <p className="mt-1 text-sm text-graphite/60">
                {customer?.name} · <span className="tabular-nums">{customer?.phonePrimary}</span>
              </p>
            </div>
            <OrderStatusForm customerId={customerId} orderId={orderId} status={order.status} />
          </div>

          <div className="mt-5 flex flex-wrap gap-2 border-t border-rule pt-4">
            <ShellLink
              to={`/customers/${customerId}/orders/${orderId}/edit`}
              className="rounded-sm border border-rule px-3.5 py-2 text-sm text-graphite hover:bg-paper hover:no-underline"
            >
              {en.orderForm.editLinkLabel}
            </ShellLink>
            <ShellLink
              to={`/customers/${customerId}/orders/${orderId}/receipt`}
              className="rounded-sm border border-rule px-3.5 py-2 text-sm text-graphite hover:bg-paper hover:no-underline"
            >
              {en.print.receipt.linkLabel}
            </ShellLink>
            <ShellLink
              to={`/customers/${customerId}/orders/${orderId}/work-order`}
              className="rounded-sm border border-rule px-3.5 py-2 text-sm text-graphite hover:bg-paper hover:no-underline"
            >
              {en.print.workOrder.linkLabel}
            </ShellLink>
            {/* WhatsApp genuinely needs a connection — a real link, not a ShellLink (see file header). */}
            <a
              href={`/customers/${customerId}/orders/${orderId}/whatsapp`}
              className="rounded-sm border border-rule px-3.5 py-2 text-sm text-graphite hover:bg-paper"
            >
              {en.whatsapp.linkLabel}
            </a>
          </div>
          <p className="mt-3 border-t border-rule pt-3 text-xs text-graphite/50">
            WhatsApp needs a connection — available once you&apos;re back online.
          </p>
        </div>

        <div className="mt-6 space-y-6">
          <SectionCard title={en.orderDetail.orderInformation}>
            <dl className="divide-y divide-rule/60 text-sm">
              <Row label={en.orderDetail.orderDate} value={formatDate(new Date(order.orderDate))} />
              <Row label={en.orderDetail.deliveryDate} value={order.deliveryDate ? formatDate(new Date(order.deliveryDate)) : "—"} />
              <Row label={en.orderDetail.status} value={en.status[order.status]} />
            </dl>
          </SectionCard>

          <SectionCard title={en.orderDetail.suits}>
            <div className="space-y-3">
              {suits.map((suit) => (
                <SuitCard key={suit.position} suit={suit} />
              ))}
            </div>
          </SectionCard>

          <SectionCard title={en.orderDetail.payment}>
            <dl className="divide-y divide-rule/60 text-sm">
              <Row label={en.orderDetail.total} value={formatMoney(order.totalAmount)} />
              <Row label={en.orderDetail.advance} value={formatMoney(order.advanceAmount)} />
            </dl>
            <div
              className={`mt-3 flex items-center justify-between rounded-sm border px-4 py-3 ${
                balanceOwed ? "border-amber bg-amber/10" : "border-success bg-success/10"
              }`}
            >
              <span className="text-sm font-medium text-graphite">{en.orderDetail.balance}</span>
              <span className={`text-xl font-semibold tabular-nums ${balanceOwed ? "text-amber" : "text-success"}`}>
                {formatMoney(order.balanceAmount)}
              </span>
            </div>
          </SectionCard>

          {order.note && (
            <SectionCard title={en.orderDetail.note}>
              <p className="text-sm text-graphite">{order.note}</p>
            </SectionCard>
          )}
        </div>
      </PageContainer>
    </main>
  );
}

function SuitCard({ suit }: { suit: LocalOrderSuit }) {
  return (
    <div className="rounded-sm border border-rule bg-paper p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-graphite">
          {en.orderDetail.suitLabelTemplate.replace("{n}", String(suit.position))}
        </span>
        <span className="text-xs text-graphite/50">{suit.isOverride ? en.orderDetail.overridden : en.orderDetail.sameAsDefault}</span>
      </div>
      {suit.style.suitType && (
        <dl className="mt-2 divide-y divide-rule/50 rounded-sm border border-rule/60 bg-card px-3 text-sm">
          <Row label={en.orderDetail.suitType} value={SUIT_TYPE_LABELS[suit.style.suitType]} />
          {suit.style.collarType && <Row label={en.orderDetail.collar} value={COLLAR_TYPE_LABELS[suit.style.collarType]} />}
          {suit.style.bainType && <Row label={en.orderDetail.bain} value={BAIN_TYPE_LABELS[suit.style.bainType]} />}
          {suit.style.cuffType && <Row label={en.orderDetail.cuff} value={CUFF_TYPE_LABELS[suit.style.cuffType]} />}
          <Row label={en.orderDetail.pocket} value={combinedPocketLabel(suit.style.pocketOption, suit.style.pocketOption2)} />
          {suit.style.gheraType && <Row label={en.orderDetail.ghera} value={GHERA_TYPE_LABELS[suit.style.gheraType]} />}
        </dl>
      )}
      {suit.snapshot && (
        <div className="mt-2">
          <MeasurementSnapshotGrid snapshot={suit.snapshot} isCoat={suit.measurementMode === "COAT"} />
        </div>
      )}
    </div>
  );
}

function MeasurementSnapshotGrid({ snapshot, isCoat }: { snapshot: LocalMeasurementSnapshot; isCoat: boolean }) {
  const record = snapshot as unknown as Record<string, unknown>;
  if (isCoat) {
    return (
      <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        <MeasurementGroup title={en.orderForm.princeCoatMeasurements} fields={COAT_FIELDS} values={record} />
        <MeasurementGroup title={en.orderForm.waistcoatMeasurements} fields={WAISTCOAT_FIELDS} values={record} />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      <MeasurementGroup title={en.profile.kameez} fields={KAMEEZ_FIELDS} values={record} />
      <MeasurementGroup title={en.profile.shalwar} fields={SHALWAR_DECIMAL_FIELDS} pocketField={SHALWAR_POCKET_FIELD} values={record} />
    </div>
  );
}

function MeasurementGroup({
  title,
  fields,
  pocketField,
  values,
}: {
  title: string;
  fields: readonly { key: string; ur: string; label: string }[];
  pocketField?: { key: string; ur: string; label: string };
  values: Record<string, unknown>;
}) {
  return (
    <div>
      <h3 className="text-[11px] font-medium uppercase tracking-wide text-graphite/40">{title}</h3>
      <dl className="mt-1 space-y-0.5">
        {fields.map((field) => (
          <div key={field.key} className="flex items-baseline justify-between gap-3 text-sm">
            <span dir="rtl" className="font-naskh text-graphite">
              {field.ur}
            </span>
            <span className="tabular-nums text-graphite">{formatDecimalValue(values[field.key])}</span>
          </div>
        ))}
        {pocketField && (
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span dir="rtl" className="font-naskh text-graphite">
              {pocketField.ur}
            </span>
            <span className="tabular-nums text-graphite">{formatPocketValue(values[pocketField.key])}</span>
          </div>
        )}
      </dl>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
      <dt className="text-graphite/60">{label}</dt>
      <dd className="text-right tabular-nums text-graphite">{value}</dd>
    </div>
  );
}

function formatDecimalValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return toFractionDisplay(String(value));
}

function formatPocketValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return value ? en.profile.yes : en.profile.no;
}
