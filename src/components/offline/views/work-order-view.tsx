"use client";

// Offline printing — offline equivalent of
// src/app/(app)/customers/[customerId]/orders/[orderId]/work-order/page.tsx.
// Reuses Phase 2's readOrderDetailLocally() + Phase 3's
// resolveOrderEditSuitsLocally() for the exact same per-suit
// inherit-unless-overridden resolution the online page (and
// order-print-data.ts) already use, and reuses the online page's own
// print components UNCHANGED: MeasurementSnapshotPrintGrid and
// WorkOrderStyleBox take plain data, not a Prisma-bound query result —
// LocalMeasurementSnapshot/LocalDesignOption share the exact same field
// names as their Prisma counterparts (see order-edit-resolution.ts's own
// "asSnapshotRecord" comment for why this kind of cast is already this
// codebase's established pattern), so passing a Dexie-sourced snapshot
// through them is safe and renders identically — the type mismatch is
// Decimal-vs-string only, never a shape difference.
//
// The suit-filtering, sheet-pairing, and per-suit style-box logic below
// is intentionally a verbatim copy of the online page's own (same
// variable names, same order) — not refactored into a shared helper —
// so this view can never silently drift from the business rule it
// mirrors: no prices anywhere on this sheet, A4 landscape, two suits per
// sheet, Urdu labels only.
import { useEffect, useState } from "react";
import type { MeasurementMode as PrismaMeasurementMode, MeasurementSnapshot as PrismaMeasurementSnapshot } from "@prisma/client";
import { PageContainer } from "@/components/ui/page-container";
import { OfflinePrintShell } from "@/components/offline/offline-print-shell";
import { MeasurementSnapshotPrintGrid } from "@/components/print/measurement-snapshot-print-grid";
import { WorkOrderStyleBox } from "@/components/print/work-order-style-box";
import { includesPrinceCoat, includesWaistcoat } from "@/lib/coat-garment-selection";
import { readOrderDetailLocally, type LocalOrderDetail } from "@/lib/offline/read-adapters";
import { resolveOrderEditSuitsLocally, type LocalOrderSuit } from "@/lib/offline/order-edit-resolution";
import type { LocalOrder } from "@/lib/offline/types";
import { formatOrderNumber } from "@/lib/format";
import { en } from "@/lib/locale";
import {
  SUIT_TYPE_UR,
  COLLAR_TYPE_UR,
  BAIN_TYPE_UR,
  CUFF_TYPE_UR,
  GHERA_TYPE_UR,
  WORK_ORDER_UR,
  suitOfTotalUr,
} from "@/lib/work-order-style-labels";
import {
  SUIT_TYPE_IMAGES,
  COLLAR_TYPE_IMAGES,
  BAIN_TYPE_IMAGES,
  CUFF_TYPE_IMAGES,
  GHERA_TYPE_IMAGES,
  DESIGN_OPTION_IMAGES,
} from "@/lib/order-options";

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

  const { order, pattiOption, panchaOption } = detail;
  const suits = resolveOrderEditSuitsLocally(detail);
  const orderHref = `/customers/${customerId}/orders/${orderId}`;

  function styleBoxesForSuit(suit: LocalOrderSuit): { label: string; imageSrc?: string }[] {
    if (suit.measurementMode === "COAT") return [];
    const boxes: { label: string; imageSrc?: string }[] = [];
    if (suit.style.suitType) {
      boxes.push({ label: SUIT_TYPE_UR[suit.style.suitType], imageSrc: SUIT_TYPE_IMAGES[suit.style.suitType] });
    }
    if (suit.style.cuffType) {
      boxes.push({ label: CUFF_TYPE_UR[suit.style.cuffType], imageSrc: CUFF_TYPE_IMAGES[suit.style.cuffType] });
    }
    if (suit.style.gheraType) {
      boxes.push({ label: GHERA_TYPE_UR[suit.style.gheraType], imageSrc: GHERA_TYPE_IMAGES[suit.style.gheraType] });
    }
    if (suit.style.collarType) {
      boxes.push({ label: COLLAR_TYPE_UR[suit.style.collarType], imageSrc: COLLAR_TYPE_IMAGES[suit.style.collarType] });
    }
    if (suit.style.bainType) {
      boxes.push({ label: BAIN_TYPE_UR[suit.style.bainType], imageSrc: BAIN_TYPE_IMAGES[suit.style.bainType] });
    }
    if (suit.style.pocketOption) {
      boxes.push({ label: suit.style.pocketOption.label, imageSrc: DESIGN_OPTION_IMAGES[suit.style.pocketOption.code] });
    }
    if (suit.style.pocketOption2) {
      boxes.push({ label: suit.style.pocketOption2.label, imageSrc: DESIGN_OPTION_IMAGES[suit.style.pocketOption2.code] });
    }
    // Patti/Pancha are order-level only (no per-suit override) — read
    // from LocalOrderDetail's own top-level fields, not `order`:
    // Prisma's include-shaped OrderPrintData nests them under `order`,
    // but LocalOrderDetail keeps them as sibling fields instead.
    if (pattiOption) {
      boxes.push({ label: pattiOption.label, imageSrc: DESIGN_OPTION_IMAGES[pattiOption.code] });
    }
    if (panchaOption) {
      boxes.push({ label: panchaOption.label, imageSrc: DESIGN_OPTION_IMAGES[panchaOption.code] });
    }
    return boxes;
  }

  const deliveryDateText = order.deliveryDate ? formatDateNumeric(new Date(order.deliveryDate)) : "—";

  const orderedSuits = suits.filter((suit) => {
    if (suit.measurementMode === "COAT") {
      return (
        (includesPrinceCoat(suit.coatGarmentSelection) && suit.hasPrinceCoatData) ||
        (includesWaistcoat(suit.coatGarmentSelection) && suit.hasWaistcoatData)
      );
    }
    return suit.hasKameezData;
  });

  const sheets: [LocalOrderSuit, LocalOrderSuit | null][] = [];
  for (let i = 0; i < orderedSuits.length; i += 2) {
    sheets.push([orderedSuits[i], orderedSuits[i + 1] ?? null]);
  }

  return (
    <OfflinePrintShell backTo={orderHref} backLabel={en.print.backToOrder} printLabel={en.print.workOrder.printButton} wide>
      <style>{"@media print { @page { size: A4 landscape; margin: 8mm; } }"}</style>

      <div className="space-y-8 print:space-y-0">
        {sheets.map((pair, sheetIndex) => (
          <div
            key={sheetIndex}
            className={`overflow-hidden rounded-sm border border-rule bg-card print:aspect-[297/210] print:break-inside-avoid print:rounded-none print:border-2 print:border-black ${
              pair[1]
                ? "grid grid-cols-2"
                : "mx-auto grid max-w-[456px] grid-cols-1 print:mx-0 print:max-w-none print:grid-cols-2"
            } ${sheetIndex < sheets.length - 1 ? "print:break-after-page" : ""}`}
          >
            <WorkOrderHalf
              order={order}
              suit={pair[0]}
              displayPosition={sheetIndex * 2 + 1}
              totalSuits={orderedSuits.length}
              styleBoxes={styleBoxesForSuit(pair[0])}
              deliveryDateText={deliveryDateText}
            />

            <div className={`border-l border-dashed border-graphite/40 print:border-black ${pair[1] ? "" : "hidden print:block"}`}>
              {pair[1] && (
                <WorkOrderHalf
                  order={order}
                  suit={pair[1]}
                  displayPosition={sheetIndex * 2 + 2}
                  totalSuits={orderedSuits.length}
                  styleBoxes={styleBoxesForSuit(pair[1])}
                  deliveryDateText={deliveryDateText}
                />
              )}
            </div>
          </div>
        ))}
      </div>
    </OfflinePrintShell>
  );
}

function WorkOrderHalf({
  order,
  suit,
  displayPosition,
  totalSuits,
  styleBoxes,
  deliveryDateText,
}: {
  order: LocalOrder;
  suit: LocalOrderSuit;
  displayPosition: number;
  totalSuits: number;
  styleBoxes: { label: string; imageSrc?: string }[];
  deliveryDateText: string;
}) {
  return (
    <div dir="rtl" className="flex h-full flex-col p-4 print:p-3">
      <div className="flex items-start justify-between border-b-2 border-graphite pb-2 print:border-black">
        <div>
          <div dir="ltr" className="text-5xl font-bold leading-none tabular-nums text-graphite print:text-black">
            {/* A locally-created order not yet synced has no server-assigned orderNumber — same honest fallback OrderDetailView already uses, never a guessed number. */}
            {order.orderNumber ? formatOrderNumber(order.orderNumber) : "Pending sync…"}
          </div>
          <div className="mt-1 font-nastaliq text-sm text-graphite print:text-black">{suitOfTotalUr(displayPosition, totalSuits)}</div>
        </div>
        <div className="font-nastaliq text-lg leading-relaxed text-graphite print:text-black">{en.app.nameUrdu}</div>
      </div>

      <div className="mt-3">
        <MeasurementSnapshotPrintGrid
          snapshot={suit.snapshot as unknown as PrismaMeasurementSnapshot | null}
          mode={suit.measurementMode as unknown as PrismaMeasurementMode}
          coatGarmentSelection={suit.coatGarmentSelection}
        />
      </div>

      {styleBoxes.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-graphite pt-3 print:border-black">
          {styleBoxes.map((box, index) => (
            <WorkOrderStyleBox key={index} label={box.label} imageSrc={box.imageSrc} />
          ))}
        </div>
      )}

      <div className="flex-1" />

      <div className="flex items-end justify-between border-t-2 border-graphite pt-2 print:border-black">
        <span className="font-nastaliq text-base text-graphite print:text-black">{WORK_ORDER_UR.deliveryDateLabel}</span>
        <span dir="ltr" style={{ unicodeBidi: "isolate" }} className="text-3xl font-bold tabular-nums text-graphite print:text-black">
          {deliveryDateText}
        </span>
      </div>
    </div>
  );
}

/** Verbatim copy of work-order/page.tsx's own formatDateNumeric — plain, pure, no server dependency. */
function formatDateNumeric(date: Date): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}
