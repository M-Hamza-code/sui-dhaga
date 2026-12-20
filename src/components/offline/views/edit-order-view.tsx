"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/customers/[customerId]/orders/[orderId]/edit/page.tsx.
// That page builds OrderForm's `orderData` prop from getOrderPrintData()
// (Prisma); this view builds the exact same shape from Phase 2's
// readOrderDetailLocally() + Phase 3 Group 1's
// resolveOrderEditSuitsLocally()/fromSnapshotLocal()/coatFromSnapshotLocal()
// — the local twins built specifically for this. OrderForm itself
// (mode="edit") is reused completely unchanged; saving is already fully
// local-first (enqueueUpdateOrder, Phase 6) and — per the Phase 3
// investigation into order-edit-resolution.ts — never touches
// measurementSnapshotId/defaultMeasurementSnapshotId, so original
// measurements/overrides/prices survive an offline edit exactly as they
// already do online.
import { useEffect, useState } from "react";
import type { CollarType, BainType } from "@/lib/offline/types";
import { PageContainer } from "@/components/ui/page-container";
import { ShellHeader } from "@/components/offline/shell-header";
import { OrderForm, type OrderEditData } from "@/components/orders/order-form";
import { formatOrderNumber } from "@/lib/format";
import { readOrderDetailLocally, readDesignOptionsLocally, readDefaultPricesLocally, type LocalOrderDetail } from "@/lib/offline/read-adapters";
import { resolveOrderEditSuitsLocally, fromSnapshotLocal, coatFromSnapshotLocal } from "@/lib/offline/order-edit-resolution";
import type { PrefillMeasurement } from "@/lib/measurement-prefill";
import type { PrefillCoatMeasurement } from "@/lib/coat-measurement-prefill";
import type { DesignOption } from "@prisma/client";
import type { DefaultPricesMap } from "@/lib/shop-settings";
import { en } from "@/lib/locale";

/** Local twin of the edit page's own normalizeCollarBain — see that file's comment: Collar wins when both are legacy-set. */
function normalizeCollarBain(collarType: CollarType | null, bainType: BainType | null): { collarType: CollarType | ""; bainType: BainType | "" } {
  if (collarType) return { collarType, bainType: "" };
  return { collarType: "", bainType: bainType ?? "" };
}

function money(value: string | null): string {
  if (value === null) return "";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : value;
}

function buildOrderEditData(detail: LocalOrderDetail): OrderEditData {
  const { order } = detail;
  const suits = resolveOrderEditSuitsLocally(detail);
  const orderCollarBain = normalizeCollarBain(order.collarType, order.bainType);

  return {
    orderId: order.id,
    orderDateDisplay: order.orderDate.slice(0, 10),
    deliveryDate: order.deliveryDate ? order.deliveryDate.slice(0, 10) : "",
    measurementMode: order.measurementMode,
    suitType: order.suitType ?? "",
    collarType: orderCollarBain.collarType,
    bainType: orderCollarBain.bainType,
    cuffType: order.cuffType ?? "",
    gheraType: order.gheraType ?? "",
    pocketOptionId: order.pocketOptionId ?? "",
    pocketOptionId2: order.pocketOptionId2 ?? "",
    pattiOptionId: order.pattiOptionId ?? "",
    panchaOptionId: order.panchaOptionId ?? "",
    totalAmount: money(order.totalAmount),
    advanceAmount: money(order.advanceAmount),
    princeCoatUnitPrice: money(order.princeCoatUnitPrice),
    waistcoatUnitPrice: money(order.waistcoatUnitPrice),
    note: order.note ?? "",
    baseUpdatedAt: order.baseUpdatedAt ?? order.updatedAt,
    defaultMeasurement: detail.defaultMeasurementSnapshot ? (fromSnapshotLocal(detail.defaultMeasurementSnapshot) as unknown as PrefillMeasurement) : null,
    defaultCoatMeasurement: detail.defaultMeasurementSnapshot
      ? (coatFromSnapshotLocal(detail.defaultMeasurementSnapshot) as unknown as PrefillCoatMeasurement)
      : null,
    defaultNote: detail.defaultMeasurementSnapshot?.note ?? "",
    items: suits.map((suit) => {
      const suitCollarBain = normalizeCollarBain(suit.style.collarType, suit.style.bainType);
      return {
        position: suit.position,
        override: suit.isOverride,
        measurement: suit.isOverride && suit.snapshot ? (fromSnapshotLocal(suit.snapshot) as unknown as PrefillMeasurement) : null,
        coatMeasurement: suit.isOverride && suit.snapshot ? (coatFromSnapshotLocal(suit.snapshot) as unknown as PrefillCoatMeasurement) : null,
        measurementMode: suit.measurementMode !== order.measurementMode ? suit.measurementMode : null,
        coatGarmentSelection: suit.coatGarmentSelection,
        style: suit.isStyleOverride
          ? {
              suitType: suit.style.suitType ?? "",
              ...suitCollarBain,
              cuffType: suit.style.cuffType ?? "",
              gheraType: suit.style.gheraType ?? "",
              pocketOptionId: suit.style.pocketOption?.id ?? "",
              pocketOptionId2: suit.style.pocketOption2?.id ?? "",
            }
          : null,
      };
    }),
  };
}

export function EditOrderView({ customerId, orderId }: { customerId: string; orderId: string }) {
  const [orderData, setOrderData] = useState<OrderEditData | null>(null);
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  const [options, setOptions] = useState<{ pocket: DesignOption[]; patti: DesignOption[]; pancha: DesignOption[] } | null>(null);
  const [defaultPrices, setDefaultPrices] = useState<DefaultPricesMap>({});
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [detail, pocketOptions, pattiOptions, panchaOptions, prices] = await Promise.all([
        readOrderDetailLocally(orderId),
        readDesignOptionsLocally("POCKET"),
        readDesignOptionsLocally("PATTI"),
        readDesignOptionsLocally("PANCHA"),
        readDefaultPricesLocally(),
      ]);
      if (cancelled) return;
      if (!detail || detail.order.customerId !== customerId) {
        setNotFound(true);
        return;
      }
      setOrderData(buildOrderEditData(detail));
      setOrderNumber(detail.order.orderNumber);
      setOptions({
        pocket: pocketOptions as unknown as DesignOption[],
        patti: pattiOptions as unknown as DesignOption[],
        pancha: panchaOptions as unknown as DesignOption[],
      });
      setDefaultPrices(prices);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [customerId, orderId]);

  if (notFound) {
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

  return (
    <main className="min-h-screen bg-paper">
      <ShellHeader backTo={`/customers/${customerId}/orders/${orderId}`} backLabel={en.print.backToOrder} />
      <PageContainer size="lg">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.orderForm.editHeading}</h1>
          <span className="tabular-nums text-2xl font-semibold text-ink">
            {orderNumber ? formatOrderNumber(orderNumber) : "Pending sync…"}
          </span>
        </div>

        {orderData && options && (
          <OrderForm
            mode="edit"
            customerId={customerId}
            customerExists
            orderData={orderData}
            measurement={null}
            pocketOptions={options.pocket}
            pattiOptions={options.patti}
            panchaOptions={options.pancha}
            defaultPrices={defaultPrices}
          />
        )}
      </PageContainer>
    </main>
  );
}
