"use client";

// Offline printing — offline equivalent of
// src/app/(app)/customers/[customerId]/orders/[orderId]/work-order/page.tsx.
//
// This view is now only the OFFLINE data source. It reuses Phase 2's
// readOrderDetailLocally() + Phase 3's resolveOrderEditSuitsLocally() for
// the exact same per-suit inherit-unless-overridden resolution the online
// page (and order-print-data.ts) use, then hands normalized slips to the
// same shared WorkOrderSlips component the online route renders, with the
// slip's content built by the same buildWorkOrderStyleBoxes /
// isSuitOrderedForPrint rules.
//
// Previously the suit filter, the per-suit style-box logic and the entire
// slip markup were a deliberate verbatim copy of the online page's, on the
// reasoning that a copy "can never silently drift from the business rule
// it mirrors". In practice the copy is what permits drift — a print fix
// applied online left this path untouched and wrong. The shared modules
// now make the two identical by construction; only the data plumbing
// below is genuinely this path's own.
import { useEffect, useState } from "react";
import type { MeasurementSnapshot as PrismaMeasurementSnapshot } from "@prisma/client";
import { PageContainer } from "@/components/ui/page-container";
import { OfflinePrintShell } from "@/components/offline/offline-print-shell";
import { WorkOrderSlips, type WorkOrderSlipData } from "@/components/print/work-order-slips";
import {
  buildWorkOrderStyleBoxes,
  isSuitOrderedForPrint,
  formatWorkOrderDate,
} from "@/lib/work-order-print-content";
import { readOrderDetailLocally, type LocalOrderDetail } from "@/lib/offline/read-adapters";
import { resolveOrderEditSuitsLocally } from "@/lib/offline/order-edit-resolution";
import { formatOrderNumber } from "@/lib/format";
import { en } from "@/lib/locale";

export function WorkOrderView({ customerId, orderId }: { customerId: string; orderId: string }) {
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

  const { order, customer, pattiOption, panchaOption } = detail;
  const orderHref = `/customers/${customerId}/orders/${orderId}`;

  // Patti/Pancha are order-level only (no per-suit override) — read from
  // LocalOrderDetail's own top-level fields, not `order`: Prisma's
  // include-shaped OrderPrintData nests them under `order`, but
  // LocalOrderDetail keeps them as sibling fields instead. This is the one
  // real shape difference between the two data sources, which is exactly
  // why buildWorkOrderStyleBoxes takes them as an explicit argument.
  const orderLevel = { pattiOption, panchaOption };

  const slips: WorkOrderSlipData[] = resolveOrderEditSuitsLocally(detail)
    .filter(isSuitOrderedForPrint)
    .map((suit) => ({
      key: suit.position,
      // A locally-created order not yet synced has no server-assigned
      // orderNumber — same honest fallback OrderDetailView already uses,
      // never a guessed number.
      orderNumberText: order.orderNumber ? formatOrderNumber(order.orderNumber) : "Pending sync…",
      // LocalMeasurementSnapshot shares the exact same field names as its
      // Prisma counterpart (see order-edit-resolution.ts's own
      // "asSnapshotRecord" comment for why this kind of cast is already
      // this codebase's established pattern) — the mismatch is
      // Decimal-vs-string only, never a shape difference, so it renders
      // identically. This is the single cast site for the whole offline
      // print path.
      snapshot: suit.snapshot as unknown as PrismaMeasurementSnapshot | null,
      measurementMode: suit.measurementMode,
      coatGarmentSelection: suit.coatGarmentSelection,
      styleBoxes: buildWorkOrderStyleBoxes(suit, orderLevel),
    }));

  return (
    <OfflinePrintShell backTo={orderHref} backLabel={en.print.backToOrder} printLabel={en.print.workOrder.printButton} wide>
      <WorkOrderSlips
        slips={slips}
        deliveryDateText={order.deliveryDate ? formatWorkOrderDate(new Date(order.deliveryDate)) : "—"}
        // Null when the customer row has not reached this device — the
        // slip then prints without the name rather than with a blank
        // one. Not a guess, and not an error either: the order itself is
        // still fully printable.
        customerName={customer?.name ?? null}
      />
    </OfflinePrintShell>
  );
}
