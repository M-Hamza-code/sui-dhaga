import {
  Prisma,
  OrderStatus,
  type SuitType,
  type CollarType,
  type BainType,
  type CuffType,
  type GheraType,
  type MeasurementMode,
  type CoatGarmentSelection,
} from "@prisma/client";
import type { toMeasurementValueData } from "@/lib/measurement-value";
import type { toCoatMeasurementValueData } from "@/lib/coat-measurement-value";

// Extracted (Step 25) into its own plain module — a "use server" file's
// exports must all be async Server Actions, and buildOrderCreateData is
// a pure, synchronous data builder both order-actions.ts's createOrder
// and the combined new-customer+order action (customer-order-actions.ts)
// need to share rather than duplicate.

/**
 * Step 50 — one suit's (position 2+) explicit style, when it was
 * configured differently from the order's own (= suit 1's) style. All
 * six fields are always set together — never a partial override — and a
 * position with no override at all is simply `null` in itemStyles below.
 */
export interface ItemStyleOverride {
  // Upgrade — nullable now, same "Not Specified" reasoning as the
  // order-level fields below.
  suitType: SuitType | null;
  // Step 63 — exactly one of collarType/bainType is ever non-null, never
  // both, never neither (enforced in order-actions.ts's
  // validateOrderInput). Always assigned directly below (never omitted),
  // which is what correctly clears the other one on an update.
  collarType: CollarType | null;
  bainType: BainType | null;
  cuffType: CuffType | null;
  gheraType: GheraType | null;
  pocketOptionId?: string;
  /** Upgrade — second, independent Pocket Type slot (max 2 selections per suit). Optional, same shape as pocketOptionId above. */
  pocketOptionId2?: string;
}

export interface ValidatedOrderInput {
  orderDate: Date;
  deliveryDate: Date;
  /** Which measurement form this order's default block used — see MeasurementMode's own schema.prisma comment. */
  measurementMode: MeasurementMode;
  // Upgrade — all three nullable now: each can be deliberately "Not
  // Specified" (mirrors collarType/bainType's own long-standing
  // nullability), and a Coat-mode order submits none of the five at all.
  suitType: SuitType | null;
  collarType: CollarType | null;
  bainType: BainType | null;
  cuffType: CuffType | null;
  gheraType: GheraType | null;
  pocketOptionId?: string;
  /** Upgrade — second, independent Pocket Type slot (max 2 selections), order-level = suit 1's own style. Same shape as pocketOptionId above. */
  pocketOptionId2?: string;
  /** Step 57 — order-level only, no per-suit override (OrderItem has no pattiOptionId column — see ItemStyleOverride's own comment). */
  pattiOptionId?: string;
  /** Pancha Style — same order-level-only shape as pattiOptionId above. */
  panchaOptionId?: string;
  totalAmount: string;
  advanceAmount: string;
  balanceAmount: string;
  /** The actual Prince Coat/Waistcoat per-unit price frozen for this order — see Order.princeCoatUnitPrice's own schema.prisma comment. Null when this order has no Coat/Waistcoat entries. */
  princeCoatUnitPrice: string | null;
  waistcoatUnitPrice: string | null;
  note: string | null;
  quantity: number;
  defaultSnapshotData: ReturnType<typeof toMeasurementValueData> &
    ReturnType<typeof toCoatMeasurementValueData> & { note: string | null; isBackfilled: boolean };
  itemOverrides: ((ReturnType<typeof toMeasurementValueData> & ReturnType<typeof toCoatMeasurementValueData>) | null)[];
  /** Step 50 — one entry per suit position, same length/order as itemOverrides; null = "same style as the order" (always true for position 1). */
  itemStyles: (ItemStyleOverride | null)[];
  /** "Ideally, an order should also support both garment types" — one entry per suit position; null = "same measurementMode as the order" (always true for position 1). */
  itemMeasurementModes: (MeasurementMode | null)[];
  /** Explicit per-entry Coat/Waistcoat garment selection (see CoatGarmentSelection's own schema.prisma comment) — one entry per suit position, same length/order as itemMeasurementModes; null for every Kameez/Shalwar position, a real value (never content-derived) for every Coat position. */
  itemCoatGarmentSelections: (CoatGarmentSelection | null)[];
}

/**
 * Builds the nested Prisma write for one Order + its default snapshot +
 * every OrderItem + any per-suit override snapshot, connected to
 * `customerId` — exactly the same shape createOrder has always written.
 * Never touches the database itself; purely a data builder, so it can be
 * called with a customerId that was only just created moments earlier in
 * the same transaction (Step 25's combined new-customer+order action).
 */
export function buildOrderCreateData(
  /** Multi-tenancy — the shop every row in this graph belongs to. Passed explicitly rather than derived from the customer, so the order, its snapshots and its items are all stamped from one value the caller took from the session. */
  shopId: string,
  customerId: string,
  orderNumber: string,
  sessionSub: string,
  validated: ValidatedOrderInput
): Prisma.OrderCreateInput {
  return {
    shop: { connect: { id: shopId } },
    orderNumber,
    // Relation ("checked") syntax throughout — not raw scalar FK fields —
    // because mixing a raw customerId with the nested
    // defaultMeasurementSnapshot/items creates below forces Prisma's
    // "unchecked" input variant, which does not accept nested relation
    // writes for defaultMeasurementSnapshot at all.
    customer: { connect: { id: customerId } },
    orderDate: validated.orderDate,
    deliveryDate: validated.deliveryDate,
    measurementMode: validated.measurementMode,
    suitType: validated.suitType,
    collarType: validated.collarType,
    bainType: validated.bainType,
    cuffType: validated.cuffType,
    gheraType: validated.gheraType,
    pocketOption: validated.pocketOptionId ? { connect: { id: validated.pocketOptionId } } : undefined,
    pocketOption2: validated.pocketOptionId2 ? { connect: { id: validated.pocketOptionId2 } } : undefined,
    pattiOption: validated.pattiOptionId ? { connect: { id: validated.pattiOptionId } } : undefined,
    panchaOption: validated.panchaOptionId ? { connect: { id: validated.panchaOptionId } } : undefined,
    totalAmount: validated.totalAmount,
    advanceAmount: validated.advanceAmount,
    balanceAmount: validated.balanceAmount,
    princeCoatUnitPrice: validated.princeCoatUnitPrice,
    waistcoatUnitPrice: validated.waistcoatUnitPrice,
    status: OrderStatus.NEW,
    createdBy: { connect: { id: sessionSub } },
    note: validated.note,
    defaultMeasurementSnapshot: { create: { shop: { connect: { id: shopId } }, ...validated.defaultSnapshotData } },
    items: {
      create: validated.itemOverrides.map((override, index) => {
        const styleOverride = validated.itemStyles[index];
        const itemMode = validated.itemMeasurementModes[index];
        const itemCoatGarmentSelection = validated.itemCoatGarmentSelections[index];
        return {
          shop: { connect: { id: shopId } },
          position: index + 1,
          ...(itemMode ? { measurementMode: itemMode } : {}),
          ...(itemCoatGarmentSelection ? { coatGarmentSelection: itemCoatGarmentSelection } : {}),
          ...(override
            ? { measurementSnapshot: { create: { shop: { connect: { id: shopId } }, ...override, note: null, isBackfilled: false } } }
            : {}),
          ...(styleOverride
            ? {
                suitType: styleOverride.suitType,
                collarType: styleOverride.collarType,
                bainType: styleOverride.bainType,
                cuffType: styleOverride.cuffType,
                gheraType: styleOverride.gheraType,
                pocketOption: styleOverride.pocketOptionId ? { connect: { id: styleOverride.pocketOptionId } } : undefined,
                pocketOption2: styleOverride.pocketOptionId2 ? { connect: { id: styleOverride.pocketOptionId2 } } : undefined,
              }
            : {}),
        };
      }),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 53 — Edit Order. Both functions below are purely additive: nothing
// above this line was changed, so buildOrderCreateData's own behavior
// (and every existing test/caller of it) is byte-for-byte unchanged.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The order-level scalar fields an edit can change — everything
 * buildOrderCreateData already writes on create EXCEPT orderDate (Step 53
 * keeps Order Date read-only; see order-form.tsx), customer/createdBy
 * (never reassigned by an edit), status (owned exclusively by the
 * existing OrderStatusForm/updateOrderStatus — an edit never touches it),
 * and orderNumber (never regenerated). defaultMeasurementSnapshot is
 * ALWAYS a fresh nested create, never a mutation of the order's existing
 * snapshot — MeasurementSnapshot rows are immutable once written (see
 * schema.prisma's own comment on the model); the previous snapshot simply
 * becomes unreferenced by this order, never touched or deleted, so
 * historical measurement data always remains intact.
 */
export function buildOrderUpdateData(shopId: string, validated: ValidatedOrderInput): Prisma.OrderUpdateInput {
  return {
    deliveryDate: validated.deliveryDate,
    measurementMode: validated.measurementMode,
    suitType: validated.suitType,
    collarType: validated.collarType,
    bainType: validated.bainType,
    cuffType: validated.cuffType,
    gheraType: validated.gheraType,
    pocketOption: validated.pocketOptionId ? { connect: { id: validated.pocketOptionId } } : { disconnect: true },
    pocketOption2: validated.pocketOptionId2 ? { connect: { id: validated.pocketOptionId2 } } : { disconnect: true },
    pattiOption: validated.pattiOptionId ? { connect: { id: validated.pattiOptionId } } : { disconnect: true },
    panchaOption: validated.panchaOptionId ? { connect: { id: validated.panchaOptionId } } : { disconnect: true },
    totalAmount: validated.totalAmount,
    advanceAmount: validated.advanceAmount,
    balanceAmount: validated.balanceAmount,
    princeCoatUnitPrice: validated.princeCoatUnitPrice,
    waistcoatUnitPrice: validated.waistcoatUnitPrice,
    note: validated.note,
    // The replacement snapshot is stamped with the same shop as the
    // order it belongs to. Snapshots are immutable, so this is always a
    // fresh row, never an edit of the previous one.
    defaultMeasurementSnapshot: { create: { shop: { connect: { id: shopId } }, ...validated.defaultSnapshotData } },
  };
}

/**
 * One suit's measurement-override + style-override fields, shaped for a
 * brand-new OrderItem — the exact same shape buildOrderCreateData's own
 * items.create mapper already produces per position, factored out so a
 * newly-added suit during an edit (quantity increased) is built
 * identically rather than by a second, potentially-drifting copy.
 */
export function newOrderItemFields(
  shopId: string,
  override: (ReturnType<typeof toMeasurementValueData> & ReturnType<typeof toCoatMeasurementValueData>) | null,
  styleOverride: ItemStyleOverride | null,
  measurementMode: MeasurementMode | null = null,
  coatGarmentSelection: CoatGarmentSelection | null = null
): Prisma.OrderItemCreateWithoutOrderInput {
  return {
    shop: { connect: { id: shopId } },
    position: 0, // caller always overwrites this with the real position
    ...(measurementMode ? { measurementMode } : {}),
    ...(coatGarmentSelection ? { coatGarmentSelection } : {}),
    ...(override
      ? { measurementSnapshot: { create: { shop: { connect: { id: shopId } }, ...override, note: null, isBackfilled: false } } }
      : {}),
    ...(styleOverride
      ? {
          suitType: styleOverride.suitType,
          collarType: styleOverride.collarType,
          bainType: styleOverride.bainType,
          cuffType: styleOverride.cuffType,
          gheraType: styleOverride.gheraType,
          pocketOption: styleOverride.pocketOptionId ? { connect: { id: styleOverride.pocketOptionId } } : undefined,
          pocketOption2: styleOverride.pocketOptionId2 ? { connect: { id: styleOverride.pocketOptionId2 } } : undefined,
        }
      : {}),
  };
}

/**
 * The same override fields as newOrderItemFields, shaped for an UPDATE to
 * an ALREADY-EXISTING OrderItem instead. The crucial difference: a
 * Prisma `update` silently leaves an omitted field untouched, so an
 * override that existed before but was removed in this edit must be
 * explicitly cleared (null / disconnect) rather than simply left out —
 * newOrderItemFields' "just omit it" shape is wrong here for exactly that
 * reason, which is why this is its own function rather than one shared
 * with it.
 */
export function updatedOrderItemFields(
  shopId: string,
  override: (ReturnType<typeof toMeasurementValueData> & ReturnType<typeof toCoatMeasurementValueData>) | null,
  styleOverride: ItemStyleOverride | null,
  measurementMode: MeasurementMode | null = null,
  coatGarmentSelection: CoatGarmentSelection | null = null
): Prisma.OrderItemUpdateInput {
  return {
    measurementMode, // null explicitly clears a previously-set per-suit override, same "update must clear what create can just omit" reasoning as every field below
    coatGarmentSelection, // same explicit-clear reasoning — always written fresh from this submission's own itemCoatGarmentSelections, never left stale from a previous save
    measurementSnapshot: override
      ? { create: { shop: { connect: { id: shopId } }, ...override, note: null, isBackfilled: false } }
      : { disconnect: true },
    ...(styleOverride
      ? {
          suitType: styleOverride.suitType,
          collarType: styleOverride.collarType,
          bainType: styleOverride.bainType,
          cuffType: styleOverride.cuffType,
          gheraType: styleOverride.gheraType,
          pocketOption: styleOverride.pocketOptionId ? { connect: { id: styleOverride.pocketOptionId } } : { disconnect: true },
          pocketOption2: styleOverride.pocketOptionId2 ? { connect: { id: styleOverride.pocketOptionId2 } } : { disconnect: true },
        }
      : {
          suitType: null,
          collarType: null,
          bainType: null,
          cuffType: null,
          gheraType: null,
          pocketOption: { disconnect: true },
          pocketOption2: { disconnect: true },
        }),
  };
}
