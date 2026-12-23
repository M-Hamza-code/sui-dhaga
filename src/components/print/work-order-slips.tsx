import type { MeasurementMode, MeasurementSnapshot } from "@prisma/client";
import type { CoatGarmentSelectionLike } from "@/lib/coat-garment-selection";
import type { WorkOrderStyleBoxData } from "@/lib/work-order-print-content";
import { MeasurementSnapshotPrintGrid } from "@/components/print/measurement-snapshot-print-grid";
import { WorkOrderStyleBox } from "@/components/print/work-order-style-box";
import { en } from "@/lib/locale";
import { WORK_ORDER_UR, suitOfTotalUr } from "@/lib/work-order-style-labels";
import { SLIP_RASTER_ATTR } from "@/lib/print/slip-marker";

// The printed Karigar Work Order slip itself — one shared implementation
// for both the online route (Prisma-sourced) and the offline view
// (Dexie-sourced), which each previously carried a verbatim copy of this
// exact markup. See work-order-print-content.ts's header for why the copy
// was removed; this file is the presentation half of that same split.
//
// No directive: imported by a Server Component (the online route) and a
// Client Component (the offline view) alike, the same way
// MeasurementSnapshotPrintGrid and WorkOrderStyleBox already are.
//
// Thermal roll (Black Copper BC-86AC, ~79.5mm roll, 72mm printable
// width): one full-width slip per suit, stacked in a single vertical
// column, each exactly as tall as its content (the width is fixed by the
// surrounding printable frame; the height is left to the driver's roll
// setting). No money anywhere on this sheet, by design — never was.

/** One suit's printable content, already resolved by the caller (snapshot inherited-or-overridden, style boxes built by buildWorkOrderStyleBoxes). */
export interface WorkOrderSlipData {
  /** React key — the suit's structural `position`, which may skip numbers once unordered suits are filtered out. */
  key: string | number;
  /** The big number at the top of the slip, already formatted. The offline view passes its own "not yet synced" fallback here rather than a guessed number. */
  orderNumberText: string;
  /**
   * The suit's effective measurement snapshot. Typed as Prisma's model
   * because MeasurementSnapshotPrintGrid is; the offline caller passes a
   * Dexie-sourced LocalMeasurementSnapshot through the one documented
   * cast at its own call site (the field names are identical — the
   * mismatch is Decimal-vs-string only, never a shape difference; see
   * order-edit-resolution.ts's "asSnapshotRecord" comment for why this is
   * already this codebase's established pattern).
   */
  snapshot: MeasurementSnapshot | null;
  measurementMode: MeasurementMode;
  coatGarmentSelection: CoatGarmentSelectionLike;
  styleBoxes: WorkOrderStyleBoxData[];
}

export function WorkOrderSlips({
  slips,
  deliveryDateText,
  customerName = null,
}: {
  slips: WorkOrderSlipData[];
  deliveryDateText: string;
  /**
   * The customer's name, printed on every slip.
   *
   * Order-level, not per-suit — like deliveryDateText, and for the same
   * reason: every slip in a bundle belongs to one order, so passing it
   * once is the shape that cannot disagree with itself.
   *
   * Null renders nothing at all rather than an empty labelled row. The
   * offline path reaches that case honestly: a locally-created order
   * whose customer row has not been mirrored to this device yet has no
   * name to print, and a blank "گاہک —" line on a karigar's slip is
   * worse than no line.
   */
  customerName?: string | null;
}) {
  return (
    // Every slip but the last ends its printed page, so the driver's
    // "Paper Cutting: After one page" cuts after each suit — and never
    // after a trailing blank page.
    <div className="space-y-4 print:space-y-0">
      {slips.map((slip, index) => (
        <div
          key={slip.key}
          // Marks this element for the ESC/POS path (slip-raster.ts),
          // which rasterises these exact rendered nodes to 576-dot
          // bitmaps. Inert for the browser-print path.
          {...{ [SLIP_RASTER_ATTR]: "" }}
          // Deliberately NO `break-inside-avoid`. It reads like the
          // right thing — keep a slip whole — but on a thermal roll it
          // is the difference between a cosmetic problem and a useless
          // one. The driver's page size is set by hand on the shop's
          // laptop and can be a millimetre short of the slip for all
          // sorts of reasons; with break-inside-avoid, Chrome responds
          // by moving the ENTIRE slip to page two and feeding page one
          // out blank. Without it, the worst case is a slip that
          // continues onto the next page — still printed, still usable.
          className="mx-auto w-[68mm] rounded-sm border border-rule bg-card print:mx-0 print:w-full print:break-after-page print:last:break-after-auto print:rounded-none print:border-2 print:border-black"
        >
          <WorkOrderSlip
            slip={slip}
            displayPosition={index + 1}
            totalSuits={slips.length}
            deliveryDateText={deliveryDateText}
            customerName={customerName}
          />
        </div>
      ))}
    </div>
  );
}

function WorkOrderSlip({
  slip,
  displayPosition,
  totalSuits,
  deliveryDateText,
  customerName,
}: {
  slip: WorkOrderSlipData;
  /** 1-based position within the PRINTED (ordered-only) suits, for the "Suit X of Y" label — never the suit's structural position, which may skip numbers. */
  displayPosition: number;
  totalSuits: number;
  deliveryDateText: string;
  customerName: string | null;
}) {
  return (
    <div dir="rtl" className="flex flex-col p-4 print:p-3">
      {/* Order number huge at the top (design brief §7a) — this is how a
          bundle gets found in a pile of two hundred. */}
      <div className="flex flex-wrap items-start justify-between gap-x-2 border-b-2 border-graphite pb-2 print:border-black">
        <div>
          <div dir="ltr" className="break-words text-5xl font-bold leading-none tabular-nums text-graphite print:text-black">
            {slip.orderNumberText}
          </div>
          <div className="mt-1 font-nastaliq text-sm text-graphite print:text-black">{suitOfTotalUr(displayPosition, totalSuits)}</div>
        </div>
        <div className="font-nastaliq text-lg leading-relaxed text-graphite print:text-black">{en.app.nameUrdu}</div>
      </div>

      {/* Customer name, directly under the order number.

          The order number finds the bundle in the pile; the name is what
          settles it once it's in hand — and it is the only thing on this
          slip a person can check against the customer standing at the
          counter. It sits in the identification block at the top for
          that reason, not down by the delivery date.

          Sized well below the order number on purpose: the number is
          what the karigar scans a pile for, and two large figures at the
          top of a 68mm slip would compete rather than rank. */}
      {customerName && (
        // dir="ltr" on the row itself, not just the name: the label and
        // the name read as one phrase ("Customer: Ahmed Raza"), and an
        // RTL row would put the colon on the wrong side of it. Everything
        // else on this slip stays RTL/Urdu as it was.
        <div dir="ltr" className="border-b border-graphite pb-1.5 pt-1.5 print:border-black">
          <span className="text-xs uppercase tracking-wide text-graphite print:text-black">Customer: </span>
          <span className="break-words text-lg font-semibold leading-tight text-graphite print:text-black">{customerName}</span>
        </div>
      )}

      <div className="mt-3">
        <MeasurementSnapshotPrintGrid
          snapshot={slip.snapshot}
          mode={slip.measurementMode}
          coatGarmentSelection={slip.coatGarmentSelection}
        />
      </div>

      {slip.styleBoxes.length > 0 && (
        // items-start: without it the flex row's default `stretch` makes a
        // label-only chip (a style with no photo yet) as tall as the 76px
        // photo tiles beside it, which prints as a big empty box.
        <div className="mt-3 flex flex-wrap items-start gap-2 border-t border-graphite pt-3 print:border-black">
          {slip.styleBoxes.map((box, index) => (
            <WorkOrderStyleBox key={index} label={box.label} imageSrc={box.imageSrc} />
          ))}
        </div>
      )}

      {/* Spacer — the slip is exactly as tall as its content (no fixed
          sheet height), so this only guarantees a minimum gap above the
          delivery-date footer. */}
      <div className="min-h-3 flex-1" />

      <div className="flex flex-wrap items-end justify-between gap-x-2 border-t-2 border-graphite pt-2 print:border-black">
        <span className="font-nastaliq text-base text-graphite print:text-black">{WORK_ORDER_UR.deliveryDateLabel}</span>
        <span dir="ltr" style={{ unicodeBidi: "isolate" }} className="text-3xl font-bold tabular-nums text-graphite print:text-black">
          {deliveryDateText}
        </span>
      </div>
    </div>
  );
}
