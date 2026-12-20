// Phase 3 (offline shell) — local, Dexie-backed equivalents of the
// resolution logic Order Edit/Order Detail/New Order prefill already use
// online, so an offline-rendered Edit Order screen shows the exact same
// "which measurement/style applies to this suit" and "what should this
// new order start with" answers the server-rendered pages already give —
// never a second, drifting definition of either rule.
//
// Split into two kinds, matched to what each original actually is:
//
//   - resolveOrderEditSuitsLocally() mirrors order-print-data.ts's
//     getOrderPrintData() "suits" array. That logic (item.measurementSnapshot
//     ?? order.defaultMeasurementSnapshot, item.suitType ?? order.suitType,
//     etc.) is plain object-field access + nullish-coalescing — nothing
//     Prisma/Decimal-specific — so it is reproduced here VERBATIM, just
//     typed against Phase 2's LocalOrderDetail instead of Prisma's nested
//     include shape. It is also a pure, synchronous function: every input
//     it needs is already sitting on the LocalOrderDetail object Phase 2's
//     readOrderDetailLocally() returns, so no extra Dexie read happens here.
//
//   - fromSnapshotLocal()/coatFromSnapshotLocal() are local twins of
//     measurement-prefill.ts's fromSnapshot()/coat-measurement-prefill.ts's
//     coatFromSnapshot(). The originals are NOT directly reusable here —
//     they're typed against Prisma's MeasurementSnapshot (Decimal fields),
//     while LocalMeasurementSnapshot stores the same fields as plain
//     strings; a real type mismatch, not just a missing field. Their
//     bodies are themselves plain field copies with no Decimal-specific
//     method calls, so these twins reproduce them exactly, retyped.
//
//   - getLatestMeasurementForPrefillLocally()/getLatestCoatMeasurementForPrefillLocally()
//     are local twins of measurement-prefill.ts's/coat-measurement-prefill.ts's
//     own getLatestMeasurementForPrefill()/getLatestCoatMeasurementForPrefill() —
//     those are server-only (direct Prisma calls), so these reimplement
//     the exact same recency rule (whichever of the live Measurement row
//     or the customer's most recent snapshot-bearing order was actually
//     recorded more recently wins) against the local `measurements`/
//     `orders`/`measurementSnapshots` tables instead.
//
// Reused, not duplicated: hasKameezMeasurementData/hasPrinceCoatMeasurementData/
// hasWaistcoatMeasurementData (garment-ordered.ts) are called here UNCHANGED,
// with no cast — their own signature is already `Record<string, unknown> |
// null | undefined`, not Prisma-typed, so they are directly reusable against
// LocalMeasurementSnapshot as-is.
//
// Writes nothing. Reads only from the existing Phase 2 Dexie tables.
import { getOfflineDb, isOfflineDbAvailable } from "./db";
import { hasKameezMeasurementData, hasPrinceCoatMeasurementData, hasWaistcoatMeasurementData } from "@/lib/garment-ordered";
import type { LocalOrderDetail } from "./read-adapters";
import type {
  LocalMeasurement,
  LocalCoatMeasurement,
  LocalMeasurementSnapshot,
  LocalDesignOption,
  SuitType,
  CollarType,
  BainType,
  CuffType,
  GheraType,
  MeasurementMode,
  CoatGarmentSelection,
} from "./types";

// ── Snapshot -> prefill-shape conversion (local twins) ───────────────────

/** Local twin of measurement-prefill.ts's PrefillMeasurement — same field list, string-decimal fields instead of Decimal. */
export interface LocalPrefillMeasurement {
  [key: string]: unknown;
  length: string | null;
  shoulder: string | null;
  sleeve: string | null;
  armHole: string | null;
  kohni: string | null;
  neck: string | null;
  chest: string | null;
  waist: string | null;
  hem: string | null;
  shalwarLength: string | null;
  pancha: string | null;
  shalwarPocket: boolean | null;
  shalwarGheraReady: string | null;
  note: string | null;
}

/** Local twin of measurement-prefill.ts's fromSnapshot() — same field-for-field copy, retyped against LocalMeasurementSnapshot. */
export function fromSnapshotLocal(snapshot: LocalMeasurementSnapshot): LocalPrefillMeasurement {
  return {
    length: snapshot.length,
    shoulder: snapshot.shoulder,
    sleeve: snapshot.sleeve,
    armHole: snapshot.armHole,
    kohni: snapshot.kohni,
    neck: snapshot.neck,
    chest: snapshot.chest,
    waist: snapshot.waist,
    hem: snapshot.hem,
    shalwarLength: snapshot.shalwarLength,
    pancha: snapshot.pancha,
    shalwarPocket: snapshot.shalwarPocket,
    shalwarGheraReady: snapshot.shalwarGheraReady,
    note: snapshot.note,
  };
}

function fromMeasurementLocal(measurement: LocalMeasurement): LocalPrefillMeasurement {
  return {
    length: measurement.length,
    shoulder: measurement.shoulder,
    sleeve: measurement.sleeve,
    armHole: measurement.armHole,
    kohni: measurement.kohni,
    neck: measurement.neck,
    chest: measurement.chest,
    waist: measurement.waist,
    hem: measurement.hem,
    shalwarLength: measurement.shalwarLength,
    pancha: measurement.pancha,
    shalwarPocket: measurement.shalwarPocket,
    shalwarGheraReady: measurement.shalwarGheraReady,
    note: measurement.note,
  };
}

/** Local twin of coat-measurement-prefill.ts's PrefillCoatMeasurement. */
export interface LocalPrefillCoatMeasurement {
  [key: string]: unknown;
  note: string | null;
}

const ALL_COAT_FIELD_KEYS_LOCAL: readonly string[] = [
  "coatLength", "coatShoulder", "coatChest", "coatWaist", "coatHipSeat", "coatSleeve", "coatArmHole", "coatBicep", "coatCuff", "coatNeck", "coatBackWidth", "coatFrontLength",
  "waistcoatLength", "waistcoatShoulder", "waistcoatChest", "waistcoatWaist", "waistcoatHipSeat", "waistcoatArmHole", "waistcoatNeck", "waistcoatBackWidth", "waistcoatFrontLength",
];

/** Local twin of coat-measurement-prefill.ts's coatFromSnapshot(). */
export function coatFromSnapshotLocal(snapshot: LocalMeasurementSnapshot): LocalPrefillCoatMeasurement {
  const out: LocalPrefillCoatMeasurement = { note: snapshot.note };
  for (const key of ALL_COAT_FIELD_KEYS_LOCAL) {
    out[key] = (snapshot as unknown as Record<string, unknown>)[key];
  }
  return out;
}

function fromCoatMeasurementLocal(measurement: LocalCoatMeasurement): LocalPrefillCoatMeasurement {
  const out: LocalPrefillCoatMeasurement = { note: measurement.note };
  for (const key of ALL_COAT_FIELD_KEYS_LOCAL) {
    out[key] = (measurement as unknown as Record<string, unknown>)[key];
  }
  return out;
}

// ── New-order prefill — same recency rule as the server, against Dexie ──

/** Local twin of measurement-prefill.ts's getLatestMeasurementForPrefill(). */
export async function getLatestMeasurementForPrefillLocally(customerId: string): Promise<LocalPrefillMeasurement | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();

  const [measurement, orders] = await Promise.all([
    db.measurements.where("customerId").equals(customerId).first(),
    db.orders.where("customerId").equals(customerId).toArray(),
  ]);

  const candidateOrders = orders.filter((o) => o.defaultMeasurementSnapshotId !== null);
  candidateOrders.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const latestOrder = candidateOrders[0];
  const snapshot = latestOrder ? await db.measurementSnapshots.get(latestOrder.defaultMeasurementSnapshotId as string) : undefined;

  if (!measurement && !snapshot) return null;
  if (!snapshot) return measurement ? fromMeasurementLocal(measurement) : null;
  if (!measurement) return fromSnapshotLocal(snapshot);
  // Same recency rule as the server: whichever was actually recorded more recently wins.
  return measurement.updatedAt > snapshot.createdAt ? fromMeasurementLocal(measurement) : fromSnapshotLocal(snapshot);
}

/** Local twin of coat-measurement-prefill.ts's getLatestCoatMeasurementForPrefill(). */
export async function getLatestCoatMeasurementForPrefillLocally(customerId: string): Promise<LocalPrefillCoatMeasurement | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();

  const [measurement, orders] = await Promise.all([
    db.coatMeasurements.where("customerId").equals(customerId).first(),
    db.orders.where("customerId").equals(customerId).toArray(),
  ]);

  const candidateOrders = orders.filter((o) => o.measurementMode === "COAT" && o.defaultMeasurementSnapshotId !== null);
  candidateOrders.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const latestOrder = candidateOrders[0];
  const snapshot = latestOrder ? await db.measurementSnapshots.get(latestOrder.defaultMeasurementSnapshotId as string) : undefined;

  if (!measurement && !snapshot) return null;
  if (!snapshot) return measurement ? fromCoatMeasurementLocal(measurement) : null;
  if (!measurement) return coatFromSnapshotLocal(snapshot);
  return measurement.updatedAt > snapshot.createdAt ? fromCoatMeasurementLocal(measurement) : coatFromSnapshotLocal(snapshot);
}

// ── Order Edit — per-suit "inherit unless overridden" resolution ────────

export interface LocalOrderSuitStyle {
  suitType: SuitType | null;
  collarType: CollarType | null;
  bainType: BainType | null;
  cuffType: CuffType | null;
  gheraType: GheraType | null;
  pocketOption: LocalDesignOption | null;
  pocketOption2: LocalDesignOption | null;
}

// hasKameezMeasurementData/hasPrinceCoatMeasurementData/hasWaistcoatMeasurementData
// (garment-ordered.ts) are typed against `Record<string, unknown> | null |
// undefined`, not against Prisma's MeasurementSnapshot specifically — that's
// what makes them value-safe to reuse unchanged against LocalMeasurementSnapshot
// too. TypeScript still requires an explicit index signature for structural
// assignability, which LocalMeasurementSnapshot's own interface doesn't
// declare (same reason every other `Local*` interface in types.ts is a
// plain interface, not an index-signature type) — this widening cast is
// read-only and changes no runtime behavior, only satisfies that compile-time
// requirement.
function asSnapshotRecord(snapshot: LocalMeasurementSnapshot | null): Record<string, unknown> | null {
  return snapshot as unknown as Record<string, unknown> | null;
}

export interface LocalOrderSuit {
  position: number;
  isOverride: boolean;
  snapshot: LocalMeasurementSnapshot | null;
  measurementMode: MeasurementMode;
  coatGarmentSelection: CoatGarmentSelection;
  hasKameezData: boolean;
  hasPrinceCoatData: boolean;
  hasWaistcoatData: boolean;
  isStyleOverride: boolean;
  style: LocalOrderSuitStyle;
}

/**
 * Local twin of order-print-data.ts's getOrderPrintData() "suits" array —
 * same inherit-unless-overridden rule, same fallback for a pre-Step-14
 * order with zero OrderItem rows (a single synthetic "Suit 1"), reproduced
 * verbatim against a LocalOrderDetail (Phase 2's readOrderDetailLocally())
 * instead of Prisma's nested include. Pure and synchronous — every input
 * it needs is already present on `detail`.
 */
export function resolveOrderEditSuitsLocally(detail: LocalOrderDetail): LocalOrderSuit[] {
  const { order, items } = detail;

  if (items.length === 0) {
    return [
      {
        position: 1,
        isOverride: false,
        snapshot: detail.defaultMeasurementSnapshot,
        measurementMode: order.measurementMode,
        coatGarmentSelection: "BOTH",
        hasKameezData: order.suitType !== null || hasKameezMeasurementData(asSnapshotRecord(detail.defaultMeasurementSnapshot)),
        hasPrinceCoatData: hasPrinceCoatMeasurementData(asSnapshotRecord(detail.defaultMeasurementSnapshot)),
        hasWaistcoatData: hasWaistcoatMeasurementData(asSnapshotRecord(detail.defaultMeasurementSnapshot)),
        isStyleOverride: false,
        style: {
          suitType: order.suitType,
          collarType: order.collarType,
          bainType: order.bainType,
          cuffType: order.cuffType,
          gheraType: order.gheraType,
          pocketOption: detail.pocketOption,
          pocketOption2: detail.pocketOption2,
        },
      },
    ];
  }

  return items.map((item) => {
    const snapshot = item.measurementSnapshot ?? detail.defaultMeasurementSnapshot;
    const measurementMode = item.measurementMode ?? order.measurementMode;
    const suitType = item.suitType ?? order.suitType;
    return {
      position: item.position,
      isOverride: item.measurementSnapshot !== null,
      snapshot,
      measurementMode,
      coatGarmentSelection: item.coatGarmentSelection ?? "BOTH",
      hasKameezData: suitType !== null || hasKameezMeasurementData(asSnapshotRecord(snapshot)),
      hasPrinceCoatData: hasPrinceCoatMeasurementData(asSnapshotRecord(snapshot)),
      hasWaistcoatData: hasWaistcoatMeasurementData(asSnapshotRecord(snapshot)),
      isStyleOverride: item.suitType !== null,
      style: {
        suitType,
        collarType: item.collarType ?? order.collarType,
        bainType: item.bainType ?? order.bainType,
        cuffType: item.cuffType ?? order.cuffType,
        gheraType: item.gheraType ?? order.gheraType,
        pocketOption: item.suitType !== null ? item.pocketOption : detail.pocketOption,
        pocketOption2: item.suitType !== null ? item.pocketOption2 : detail.pocketOption2,
      },
    };
  });
}
