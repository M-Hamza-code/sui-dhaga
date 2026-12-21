// Shared content rules for the Karigar Work Order slip — the single
// source of truth for *what goes on the slip*, used by both the online
// route (src/app/(app)/customers/[customerId]/orders/[orderId]/work-order/
// page.tsx, Prisma-sourced) and the offline view (src/components/offline/
// views/work-order-view.tsx, Dexie-sourced).
//
// Why this file exists: those two renderers previously each carried their
// own verbatim copy of `styleBoxesForSuit`, the ordered-suit filter and
// the date formatter. The copy was deliberate at the time (work-order-
// view.tsx's own former comment: "intentionally a verbatim copy ... so
// this view can never silently drift"), but a verbatim copy is exactly
// what *allows* drift — a fix applied to one renderer silently leaves the
// other wrong, which is how the same print bug can appear fixed online and
// broken offline. One implementation, two callers, matching the rule this
// codebase already follows for order mutations (order-create-sync.ts et
// al, see PROJECT_HANDOFF.md Part 7).
//
// Everything here is pure: no Prisma, no Dexie, no React. The two data
// sources differ only in where Patti/Pancha live (nested under `order`
// for Prisma's include-shaped result, sibling fields on LocalOrderDetail)
// — so those are passed in explicitly rather than read off the suit.
import type { SuitType, CollarType, BainType, CuffType, GheraType, MeasurementMode } from "@prisma/client";
import { includesPrinceCoat, includesWaistcoat, type CoatGarmentSelectionLike } from "@/lib/coat-garment-selection";
import {
  SUIT_TYPE_UR,
  COLLAR_TYPE_UR,
  BAIN_TYPE_UR,
  CUFF_TYPE_UR,
  GHERA_TYPE_UR,
} from "@/lib/work-order-style-labels";
import {
  SUIT_TYPE_IMAGES,
  COLLAR_TYPE_IMAGES,
  BAIN_TYPE_IMAGES,
  CUFF_TYPE_IMAGES,
  GHERA_TYPE_IMAGES,
  DESIGN_OPTION_IMAGES,
} from "@/lib/order-options";

/** Structural shape both Prisma's `DesignOption` and offline's `LocalDesignOption` already satisfy — only `code` (the image key) and `label` (the printed text) are ever needed here. */
export interface WorkOrderDesignOptionLike {
  code: string;
  label: string;
}

/** Structural shape of one suit's resolved style — satisfied as-is by both `OrderPrintSuit["style"]` and `LocalOrderSuitStyle`. */
export interface WorkOrderStyleLike {
  suitType: SuitType | null;
  collarType: CollarType | null;
  bainType: BainType | null;
  cuffType: CuffType | null;
  gheraType: GheraType | null;
  pocketOption: WorkOrderDesignOptionLike | null;
  pocketOption2: WorkOrderDesignOptionLike | null;
}

/** The subset of a resolved suit this module reads. Both `OrderPrintSuit` and `LocalOrderSuit` satisfy it structurally — neither needs a cast. */
export interface WorkOrderSuitLike {
  position: number;
  measurementMode: MeasurementMode;
  coatGarmentSelection: CoatGarmentSelectionLike;
  hasKameezData: boolean;
  hasPrinceCoatData: boolean;
  hasWaistcoatData: boolean;
  style: WorkOrderStyleLike;
}

/** Order-level style choices — Patti and Pancha have no per-suit override (see `Order.pattiOption`'s own schema comment), so they are read once per order and repeated on every suit's slip. */
export interface WorkOrderOrderLevelOptions {
  pattiOption: WorkOrderDesignOptionLike | null;
  panchaOption: WorkOrderDesignOptionLike | null;
}

/** One printed style box: the Urdu (or stored) label, plus the design photo for that exact selection when one exists. */
export interface WorkOrderStyleBoxData {
  label: string;
  imageSrc?: string;
}

/**
 * The style boxes for one suit, in printed order.
 *
 * Step 50 — resolved per suit (item override, or inherited from the
 * order — the same rule the measurement snapshot follows), so a
 * multi-suit order where suit 2 has a different collar/cuff/etc. prints
 * correctly on each slip. A single-suit order (or any suit with no
 * override) still resolves to exactly the order's own style.
 *
 * Step 58 — each box carries `imageSrc`, the same design photo the
 * on-screen Order Form tile for that exact selection shows
 * (order-options.ts is the single source of truth, keyed the same way its
 * label counterparts are). Never guessed here: a category with no
 * matching image renders a box with no photo, the same honest-placeholder
 * treatment Pancha already gets until DESIGN_OPTION_IMAGES gains
 * PANCHA_* entries.
 */
export function buildWorkOrderStyleBoxes(
  suit: WorkOrderSuitLike,
  orderLevel: WorkOrderOrderLevelOptions,
): WorkOrderStyleBoxData[] {
  // A Coat-mode suit has no Suit & Styles selections at all — the same
  // rule the order form itself follows (none of these fields are ever
  // submitted for one).
  if (suit.measurementMode === "COAT") return [];

  const boxes: WorkOrderStyleBoxData[] = [];
  const { style } = suit;

  // Upgrade — Suit Type/Cuff/Ghera can each independently be "Not
  // Specified" (null), the same conditional-box treatment Collar/Bain/
  // Pocket/Patti/Pancha already use below.
  if (style.suitType) {
    boxes.push({ label: SUIT_TYPE_UR[style.suitType], imageSrc: SUIT_TYPE_IMAGES[style.suitType] });
  }
  if (style.cuffType) {
    boxes.push({ label: CUFF_TYPE_UR[style.cuffType], imageSrc: CUFF_TYPE_IMAGES[style.cuffType] });
  }
  if (style.gheraType) {
    boxes.push({ label: GHERA_TYPE_UR[style.gheraType], imageSrc: GHERA_TYPE_IMAGES[style.gheraType] });
  }
  // Step 63 — Collar and Bain are a single combined choice (exactly one
  // set, never both, never neither). A legacy suit saved before that
  // change may still have both set and will correctly print both boxes.
  if (style.collarType) {
    boxes.push({ label: COLLAR_TYPE_UR[style.collarType], imageSrc: COLLAR_TYPE_IMAGES[style.collarType] });
  }
  if (style.bainType) {
    boxes.push({ label: BAIN_TYPE_UR[style.bainType], imageSrc: BAIN_TYPE_IMAGES[style.bainType] });
  }
  // Pocket's real design names aren't confirmed data yet (see
  // work-order-style-labels.ts), so its box shows the DesignOption's own
  // stored label as-is rather than an invented Urdu translation.
  if (style.pocketOption) {
    boxes.push({ label: style.pocketOption.label, imageSrc: DESIGN_OPTION_IMAGES[style.pocketOption.code] });
  }
  // Upgrade — second, independent Pocket Type slot (max 2 per suit).
  if (style.pocketOption2) {
    boxes.push({ label: style.pocketOption2.label, imageSrc: DESIGN_OPTION_IMAGES[style.pocketOption2.code] });
  }
  if (orderLevel.pattiOption) {
    boxes.push({ label: orderLevel.pattiOption.label, imageSrc: DESIGN_OPTION_IMAGES[orderLevel.pattiOption.code] });
  }
  if (orderLevel.panchaOption) {
    boxes.push({ label: orderLevel.panchaOption.label, imageSrc: DESIGN_OPTION_IMAGES[orderLevel.panchaOption.code] });
  }

  return boxes;
}

/**
 * "Only show garments actually ordered" — a suit whose tab was merely
 * opened (defaulting its quantity to 1) but never actually filled in has
 * nothing for the Karigar to stitch, so it is dropped before printing,
 * using the same hasKameezData/hasPrinceCoatData/hasWaistcoatData flags
 * the Receipt and Order Detail already use (see garment-ordered.ts).
 *
 * Display-only: structure elsewhere (position numbers, OrderItem rows) is
 * completely unaffected.
 */
export function isSuitOrderedForPrint(suit: WorkOrderSuitLike): boolean {
  if (suit.measurementMode === "COAT") {
    return (
      (includesPrinceCoat(suit.coatGarmentSelection) && suit.hasPrinceCoatData) ||
      (includesWaistcoat(suit.coatGarmentSelection) && suit.hasWaistcoatData)
    );
  }
  return suit.hasKameezData;
}

/** "30-08-2026" — plain numeric Latin digits, matching the mockup's own date format exactly (no English month word inside an otherwise all-Urdu document). Local calendar date, not UTC-shifted. */
export function formatWorkOrderDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}
