"use client";

// Offline printing — offline equivalent of
// src/app/(app)/customers/[customerId]/orders/[orderId]/print-preview/page.tsx.
// Reuses Phase 2's readOrderDetailLocally() for ownership + order number/
// customer display. Every link below stays inside the offline shell's
// own pushState router (ShellLink) rather than a real navigation — this
// screen's whole job is routing to the other two offline print views and
// back to Order Detail, and none of those need a real network request —
// EXCEPT WhatsApp, which genuinely does (the composer reads/sends live
// data) and is deliberately left as a plain <a href>: clicking it while
// actually offline falls through to the Service Worker's existing
// offline fallback exactly like any other not-yet-supported route, which
// is the correct, honest behavior for a feature that needs a connection.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { ShellLink } from "@/components/offline/shell-link";
import { readOrderDetailLocally, type LocalOrderDetail } from "@/lib/offline/read-adapters";
import { formatOrderNumber } from "@/lib/format";
import { en } from "@/lib/locale";

export function PrintPreviewView({ customerId, orderId }: { customerId: string; orderId: string }) {
  const [detail, setDetail] = useState<LocalOrderDetail | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Mirrors the online page's `searchParams.whatsapp === "1"` — read
  // directly from the real address bar on mount rather than threaded
  // through matchShellRoute/ShellRoute (which only ever carries the
  // pathname, by design — see shell-router.ts's own comment), since this
  // is the only offline view that needs a query-string value at all.
  const [wasMarkedForWhatsApp, setWasMarkedForWhatsApp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    readOrderDetailLocally(orderId).then((result) => {
      if (cancelled) return;
      setDetail(result);
      setLoaded(true);
    });
    setWasMarkedForWhatsApp(new URLSearchParams(window.location.search).get("whatsapp") === "1");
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

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="lg">
        <div className="flex items-start gap-3 border-b-2 border-ink pb-3">
          <span className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-success text-sm text-white">
            ✓
          </span>
          <div>
            <p className="text-2xl font-semibold text-graphite">
              {en.printPreview.savedHeadingTemplate.replace(
                "{no}",
                order.orderNumber ? formatOrderNumber(order.orderNumber) : "Pending sync…"
              )}
            </p>
            <p className="mt-1 text-sm text-graphite/60">
              {customer?.name} · <span className="tabular-nums">{customer?.phonePrimary}</span>
            </p>
          </div>
        </div>

        <p className="mt-4 text-sm text-graphite/70">{en.printPreview.subheading}</p>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DocumentCard
            variant="workOrder"
            title={en.printPreview.workOrderTitle}
            description={en.printPreview.workOrderDescription}
            to={`/customers/${customerId}/orders/${orderId}/work-order`}
            linkLabel={en.print.workOrder.linkLabel}
          />
          <DocumentCard
            variant="receipt"
            title={en.printPreview.receiptTitle}
            description={en.printPreview.receiptDescription}
            to={`/customers/${customerId}/orders/${orderId}/receipt`}
            linkLabel={en.print.receipt.linkLabel}
          />
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-rule pt-6">
          {/* WhatsApp stays internet-required — a real link, not a
              ShellLink, so clicking it is an honest real navigation
              attempt rather than a silent no-op. */}
          <a
            href={`/customers/${customerId}/orders/${orderId}/whatsapp`}
            className={
              wasMarkedForWhatsApp
                ? "rounded-sm bg-indigo px-5 py-2.5 text-sm text-white transition hover:bg-indigo-hover focus:outline-none focus:ring-2 focus:ring-indigo focus:ring-offset-2"
                : "rounded-sm border border-rule px-5 py-2.5 text-sm text-graphite transition hover:bg-card"
            }
          >
            {en.orderForm.sendOnWhatsApp}
          </a>
          {wasMarkedForWhatsApp && <span className="text-xs text-amber">{en.printPreview.readyToSendHint}</span>}

          <span className="flex-1" />

          <ShellLink to={`/customers/${customerId}/orders/${orderId}`} className="text-sm text-graphite/70 hover:text-ink hover:underline">
            {en.printPreview.viewOrderDetail}
          </ShellLink>
          <ShellLink
            to="/dashboard"
            className="rounded-sm border border-rule px-5 py-2.5 text-sm text-graphite transition hover:bg-card hover:no-underline"
          >
            {en.printPreview.backToSearch}
          </ShellLink>
        </div>

        {customer?.deletedAt && <p className="mt-6 text-sm text-graphite/50">{en.profile.deletedNotice}</p>}
      </PageContainer>
    </main>
  );
}

function DocumentCard({
  variant,
  title,
  description,
  to,
  linkLabel,
}: {
  variant: "workOrder" | "receipt";
  title: string;
  description: string;
  to: string;
  linkLabel: string;
}) {
  const accent = variant === "workOrder" ? "border-t-ink" : "border-t-indigo";
  return (
    <div className={`flex flex-col justify-between rounded-sm border border-rule border-t-4 ${accent} bg-card p-5 shadow-sm`}>
      <div>
        <h2 className="text-sm font-semibold text-graphite">{title}</h2>
        <p className="mt-1 text-xs text-graphite/60">{description}</p>
      </div>
      {variant === "receipt" && <div className="my-3 border-t border-dashed border-rule" aria-hidden="true" />}
      <ShellLink
        to={to}
        className={`mt-4 inline-block rounded-sm px-4 py-2 text-center text-sm text-white transition hover:no-underline ${
          variant === "workOrder" ? "bg-ink hover:bg-ink/90" : "bg-indigo hover:bg-indigo-hover"
        }`}
      >
        {linkLabel}
      </ShellLink>
    </div>
  );
}
