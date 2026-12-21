import { notFound } from "next/navigation";
import { getOrderPrintData, type OrderPrintData, type OrderPrintSuit } from "@/lib/order-print-data";
import { includesPrinceCoat, includesWaistcoat } from "@/lib/coat-garment-selection";
import { PrintPreviewShell } from "@/components/print/print-preview-shell";
import { MeasurementSnapshotPrintGrid } from "@/components/print/measurement-snapshot-print-grid";
import { WorkOrderStyleBox } from "@/components/print/work-order-style-box";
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
import type { Metadata } from "next";

// Page title for the browser tab / history entry (and, on the print
// routes, the browser's own printed page header). The root layout's
// metadata.title template turns this into "Work Order · Sui Dhaga".
export const metadata: Metadata = { title: "Work Order" };

// Karigar Work Order print preview — Urdu/RTL content (Step 22), printed
// on the shop's thermal roll (72mm printable width): one Work Order per suit, each in a
// single vertical column directly below the previous one, each exactly
// as tall as its content (the width is fixed by PrintPreviewShell; the
// height is left to the printer driver's roll setting). Only THIS page's
// own printable content is RTL — the surrounding PrintPreviewShell
// (PageHeader, back link, Print button) stays plain English/LTR chrome,
// shared with the Receipt page.
//
// No money anywhere on this sheet (never was, still isn't). Order date
// and status stay dropped, matching Step 22's decision (neither appears
// in the authoritative mockup's own print template).
export default async function WorkOrderPage({
  params,
}: {
  params: { customerId: string; orderId: string };
}) {
  const data = await getOrderPrintData(params.customerId, params.orderId);
  if (!data) {
    notFound();
  }

  const { order, suits } = data;
  const customer = order.customer;
  const orderHref = `/customers/${customer.id}/orders/${order.id}`;

  // Step 50 — each suit's own style boxes, resolved by getOrderPrintData
  // (item override, or inherited from the order — same rule as the
  // measurement snapshot). Was a single shared array computed once from
  // order.* directly; now built per suit so a multi-suit order where
  // suit 2 has a different collar/cuff/etc. than suit 1 prints correctly
  // on each half. A single-suit order (or any suit with no override)
  // still resolves to exactly the order's own style — unchanged output
  // for every existing order. Only the 5 enum-backed groups always show
  // (none of those columns are nullable); Pocket only when one was
  // actually selected for that suit. Pocket's real design names aren't
  // confirmed data yet (see work-order-style-labels.ts), so its box shows
  // the DesignOption's own stored label as-is rather than an invented
  // Urdu translation.
  //
  // Step 58 — each box now also carries `imageSrc`, the same design
  // photo the on-screen Order Form tile for that exact selection shows
  // (SUIT_TYPE_IMAGES etc. / DESIGN_OPTION_IMAGES — order-options.ts's
  // single source of truth, keyed the same way its label counterparts
  // already are). Never guessed/invented here — a category with no
  // matching image just renders a box with no photo, same as an
  // unselected Pocket/Patti already renders no box at all. Patti Style
  // is order-level only (no per-suit override — see Order.pattiOptionId's
  // own schema comment), so every suit's box for it is the same value,
  // read from `order.pattiOption` rather than `suit.style`.
  function styleBoxesForSuit(suit: OrderPrintSuit): { label: string; imageSrc?: string }[] {
    // A Coat-mode suit has no Suit & Styles selections at all — same rule
    // the order form itself follows (none of these fields are ever
    // submitted for one).
    if (suit.measurementMode === "COAT") return [];
    const boxes: { label: string; imageSrc?: string }[] = [];
    // Upgrade — Suit Type/Cuff/Ghera can now each independently be "Not
    // Specified" (null), same conditional-box treatment Collar/Bain/
    // Pocket/Patti/Pancha already use just below.
    if (suit.style.suitType) {
      boxes.push({ label: SUIT_TYPE_UR[suit.style.suitType], imageSrc: SUIT_TYPE_IMAGES[suit.style.suitType] });
    }
    if (suit.style.cuffType) {
      boxes.push({ label: CUFF_TYPE_UR[suit.style.cuffType], imageSrc: CUFF_TYPE_IMAGES[suit.style.cuffType] });
    }
    if (suit.style.gheraType) {
      boxes.push({ label: GHERA_TYPE_UR[suit.style.gheraType], imageSrc: GHERA_TYPE_IMAGES[suit.style.gheraType] });
    }
    // Step 63 — Collar and Bain are now a single combined choice
    // (exactly one set, never both, never neither) — each box only
    // prints when that field actually has a value, the same conditional
    // pattern Pocket/Patti already use just below. A legacy suit saved
    // before this change may still have both set and will correctly
    // print both boxes.
    if (suit.style.collarType) {
      boxes.push({ label: COLLAR_TYPE_UR[suit.style.collarType], imageSrc: COLLAR_TYPE_IMAGES[suit.style.collarType] });
    }
    if (suit.style.bainType) {
      boxes.push({ label: BAIN_TYPE_UR[suit.style.bainType], imageSrc: BAIN_TYPE_IMAGES[suit.style.bainType] });
    }
    if (suit.style.pocketOption) {
      boxes.push({ label: suit.style.pocketOption.label, imageSrc: DESIGN_OPTION_IMAGES[suit.style.pocketOption.code] });
    }
    // Upgrade — second, independent Pocket Type slot (max 2 selections
    // per suit). Prints as its own additional box, same as the first.
    if (suit.style.pocketOption2) {
      boxes.push({ label: suit.style.pocketOption2.label, imageSrc: DESIGN_OPTION_IMAGES[suit.style.pocketOption2.code] });
    }
    if (order.pattiOption) {
      boxes.push({ label: order.pattiOption.label, imageSrc: DESIGN_OPTION_IMAGES[order.pattiOption.code] });
    }
    // Pancha Style — same order-level-only shape as Patti above (no
    // per-suit override), no confirmed images yet either (real photos to
    // be provided later) — imageSrc is simply undefined until
    // DESIGN_OPTION_IMAGES gains PANCHA_* entries, same honest-placeholder
    // rendering Pocket/Patti already use.
    if (order.panchaOption) {
      boxes.push({ label: order.panchaOption.label, imageSrc: DESIGN_OPTION_IMAGES[order.panchaOption.code] });
    }
    return boxes;
  }

  const deliveryDateText = order.deliveryDate ? formatDateNumeric(order.deliveryDate) : "—";

  // "Only show garments actually ordered" — a suit whose tab was merely
  // opened (defaulting its quantity to 1) but never actually filled in
  // has nothing for the Karigar to stitch, so it's dropped entirely
  // before printing, same hasKameezData/hasPrinceCoatData/
  // hasWaistcoatData flags Receipt/Order Detail use (see
  // garment-ordered.ts's own comment). Structure elsewhere (position
  // numbers, OrderItem rows) is completely unaffected — this is a
  // display-only filter on the array this page prints from.
  const orderedSuits = suits.filter((suit) => {
    if (suit.measurementMode === "COAT") {
      return (includesPrinceCoat(suit.coatGarmentSelection) && suit.hasPrinceCoatData) ||
        (includesWaistcoat(suit.coatGarmentSelection) && suit.hasWaistcoatData);
    }
    return suit.hasKameezData;
  });

  return (
    <PrintPreviewShell
      headerTitle={en.print.workOrder.pageTitle}
      backHref={orderHref}
      backLabel={en.print.backToOrder}
      printLabel={en.print.workOrder.printButton}
      wide
    >
      {/* Work-Order-only @page override — same cascade-by-property
          pattern this route used for its old A4-landscape size (Receipt
          never sees this; see PrintPreviewShell's own shared rule). This
          `id` is a hook: PrintButton's `fitPageToContent()` rewrites this
          exact rule's height to the real rendered content height (plus a
          small tear-off allowance) on `beforeprint`, every time — the
          literal numeric height declared here becomes the actual physical
          page length sent to the print pipeline/driver, so a large fixed
          value (this route's own earlier fix) produces a very long blank-
          paper feed on a real continuous-roll printer; `auto` was
          verified to silently fall back to a plain Letter page instead of
          sizing to content. The 2000mm here is a defensive fallback only
          — comfortably larger than any realistic order, so no forced
          page split can occur before the JS correction runs on an actual
          print (which always happens first; see PrintButton's comment for
          why). */}
      <style id="thermal-page-size">{"@media print { @page { size: 72mm 2000mm; margin: 0; } }"}</style>

      {/* Thermal roll (72mm printable width): every suit's Work Order is
          its own full-width block in ONE vertical column, each directly
          below the previous one. No forced height or page break, so each
          block is exactly as tall as its content — w-full fills the
          shell's own 72mm print width exactly, the same on screen and in
          print, so the preview wraps exactly like the printed slip. */}
      <div className="space-y-4 print:space-y-[2mm]">
        {orderedSuits.map((suit, index) => (
          <div
            key={suit.position}
            className="mx-auto w-[72.2mm] rounded-sm border border-rule bg-card print:mx-0 print:w-full print:break-inside-avoid print:rounded-none print:border-2 print:border-black"
          >
            <WorkOrderSlip
              order={order}
              suit={suit}
              displayPosition={index + 1}
              totalSuits={orderedSuits.length}
              styleBoxes={styleBoxesForSuit(suit)}
              deliveryDateText={deliveryDateText}
            />
          </div>
        ))}
      </div>
    </PrintPreviewShell>
  );
}

function WorkOrderSlip({
  order,
  suit,
  displayPosition,
  totalSuits,
  styleBoxes,
  deliveryDateText,
}: {
  order: OrderPrintData["order"];
  suit: OrderPrintSuit;
  /** 1-based position within the PRINTED (ordered-only) suits, for the "Suit X of Y" label — never suit.position itself, which is the structural position and may skip numbers once unordered suits are filtered out above. */
  displayPosition: number;
  totalSuits: number;
  styleBoxes: { label: string; imageSrc?: string }[];
  deliveryDateText: string;
}) {
  return (
    <div dir="rtl" className="flex flex-col p-4 print:p-3">
      {/* Order number huge at the top (design brief §7a) — this is how a
          bundle gets found in a pile of two hundred. */}
      <div className="flex flex-wrap items-start justify-between gap-x-2 border-b-2 border-graphite pb-2 print:border-black">
        <div>
          <div dir="ltr" className="break-words text-5xl font-bold leading-none tabular-nums text-graphite print:text-black">
            {formatOrderNumber(order.orderNumber)}
          </div>
          <div className="mt-1 font-nastaliq text-sm text-graphite print:text-black">{suitOfTotalUr(displayPosition, totalSuits)}</div>
        </div>
        <div className="font-nastaliq text-lg leading-relaxed text-graphite print:text-black">{en.app.nameUrdu}</div>
      </div>

      <div className="mt-3">
        <MeasurementSnapshotPrintGrid snapshot={suit.snapshot} mode={suit.measurementMode} coatGarmentSelection={suit.coatGarmentSelection} />
      </div>

      {styleBoxes.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-graphite pt-3 print:border-black">
          {styleBoxes.map((box, index) => (
            <WorkOrderStyleBox key={index} label={box.label} imageSrc={box.imageSrc} />
          ))}
        </div>
      )}

      {/* Spacer — the slip is now exactly as tall as its content (no
          fixed sheet height), so this only guarantees a minimum gap above
          the delivery-date footer. */}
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

/** "30-08-2026" — plain numeric Latin digits, matching the mockup's own date format exactly (no English month word inside an otherwise all-Urdu document). Local calendar date, not UTC-shifted. */
function formatDateNumeric(date: Date): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}
