"use client";

// Phase 4 (offline parity fix) — offline equivalent of
// src/app/(app)/customers/new/order/page.tsx (Step 25's combined New
// Customer + Order flow). Reuses OrderForm mode="new" completely
// unchanged in its public interface — the local-first offline fallback
// for this mode lives inside order-form.tsx itself (see
// submitNewCustomerOrderOffline there), the same way mode="existing"
// already was local-first since Phase 6. That fallback only engages
// when createCustomerAndOrder's Server Action call actually fails at the
// network layer, so the online page's own success path is unaffected.
//
// pocket/patti/pancha options and default pricing come from the same
// local adapters new-order-view.tsx already uses for an existing
// customer (readDesignOptionsLocally/readDefaultPricesLocally/
// readDefaultGarmentPricesLocally/readShopSettingsLocally) — there is no
// customer to prefill a measurement from here, same as the online page.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { OrderForm } from "@/components/orders/order-form";
import type { DesignOption } from "@prisma/client";
import { readDesignOptionsLocally, readDefaultPricesLocally, readDefaultGarmentPricesLocally, readShopSettingsLocally } from "@/lib/offline/read-adapters";
import type { DefaultPricesMap, DefaultGarmentPricesMap } from "@/lib/shop-settings";
import { en } from "@/lib/locale";

interface LoadedData {
  pocketOptions: DesignOption[];
  pattiOptions: DesignOption[];
  panchaOptions: DesignOption[];
  defaultAdvancePercent: string | null;
  defaultPrices: DefaultPricesMap;
  defaultGarmentPrices: DefaultGarmentPricesMap;
}

export function NewCustomerOrderView() {
  const [data, setData] = useState<LoadedData | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [pocketOptions, pattiOptions, panchaOptions, defaultPrices, defaultGarmentPrices, shopSettings] = await Promise.all([
        readDesignOptionsLocally("POCKET"),
        readDesignOptionsLocally("PATTI"),
        readDesignOptionsLocally("PANCHA"),
        readDefaultPricesLocally(),
        readDefaultGarmentPricesLocally(),
        readShopSettingsLocally(),
      ]);
      if (cancelled) return;
      setData({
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
  }, []);

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="lg">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.orderForm.newCustomerHeading}</h1>
        {data && (
          <OrderForm
            mode="new"
            measurement={null}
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
