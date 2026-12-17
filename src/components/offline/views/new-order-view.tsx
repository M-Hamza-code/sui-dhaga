"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/customers/[customerId]/orders/new/page.tsx. That page's
// only job besides rendering OrderForm is resolving the customer's
// prefill measurement/coat-measurement, the three design-option lists,
// and Settings' default prices — all via Phase 2/3's local adapters
// here instead of Prisma. OrderForm itself (mode="existing") is reused
// completely unchanged; it is already fully local-first since Phase 6
// (enqueueCreateOrder) and already checks local Dexie for the
// customer's own existence on mount, so customerExists={false} here is
// exactly what the online page already passes for a customer created
// offline and not yet synced.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { ShellHeader } from "@/components/offline/shell-header";
import { OrderForm } from "@/components/orders/order-form";
import type { PrefillMeasurement } from "@/lib/measurement-prefill";
import type { PrefillCoatMeasurement } from "@/lib/coat-measurement-prefill";
import type { DesignOption } from "@prisma/client";
import {
  getLatestMeasurementForPrefillLocally,
  getLatestCoatMeasurementForPrefillLocally,
} from "@/lib/offline/order-edit-resolution";
import { readDesignOptionsLocally, readDefaultPricesLocally, readDefaultGarmentPricesLocally, readShopSettingsLocally } from "@/lib/offline/read-adapters";
import type { DefaultPricesMap, DefaultGarmentPricesMap } from "@/lib/shop-settings";
import { en } from "@/lib/locale";

interface LoadedData {
  measurement: PrefillMeasurement | null;
  coatMeasurement: PrefillCoatMeasurement | null;
  pocketOptions: DesignOption[];
  pattiOptions: DesignOption[];
  panchaOptions: DesignOption[];
  defaultAdvancePercent: string | null;
  defaultPrices: DefaultPricesMap;
  defaultGarmentPrices: DefaultGarmentPricesMap;
}

export function NewOrderView({ customerId }: { customerId: string }) {
  const [data, setData] = useState<LoadedData | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [measurement, coatMeasurement, pocketOptions, pattiOptions, panchaOptions, defaultPrices, defaultGarmentPrices, shopSettings] =
        await Promise.all([
          getLatestMeasurementForPrefillLocally(customerId),
          getLatestCoatMeasurementForPrefillLocally(customerId),
          readDesignOptionsLocally("POCKET"),
          readDesignOptionsLocally("PATTI"),
          readDesignOptionsLocally("PANCHA"),
          readDefaultPricesLocally(),
          readDefaultGarmentPricesLocally(),
          readShopSettingsLocally(),
        ]);
      if (cancelled) return;
      setData({
        measurement: measurement as unknown as PrefillMeasurement | null,
        coatMeasurement: coatMeasurement as unknown as PrefillCoatMeasurement | null,
        pocketOptions: pocketOptions as unknown as DesignOption[],
        pattiOptions: pattiOptions as unknown as DesignOption[],
        panchaOptions: panchaOptions as unknown as DesignOption[],
        defaultAdvancePercent: shopSettings?.defaultAdvancePercent ?? null,
        defaultPrices,
        defaultGarmentPrices,
      });
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  return (
    <main className="min-h-screen bg-paper">
      <ShellHeader backTo={`/customers/${customerId}`} backLabel="Back to profile" />
      <PageContainer size="lg">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.orderForm.heading}</h1>
        {data && (
          <OrderForm
            customerId={customerId}
            customerExists={false}
            measurement={data.measurement}
            coatMeasurement={data.coatMeasurement}
            pocketOptions={data.pocketOptions}
            pattiOptions={data.pattiOptions}
            panchaOptions={data.panchaOptions}
            defaultAdvancePercent={data.defaultAdvancePercent}
            defaultPrices={data.defaultPrices}
            defaultGarmentPrices={data.defaultGarmentPrices}
          />
        )}
      </PageContainer>
    </main>
  );
}
