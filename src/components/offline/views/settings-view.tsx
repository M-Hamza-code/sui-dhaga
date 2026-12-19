"use client";

// Phase 4 (offline parity fix) — offline equivalent of
// src/app/(app)/settings/page.tsx. LocalShopSettings is explicitly
// documented as "never offline-writable" (see its own comment, "Correction
// 7") — updateShopSettings is a Server Action writing the single
// ShopSettings row directly in Postgres, with no local-first/sync-queue
// path of its own, and building one would be a new feature, not a fix
// (out of scope — "do not start a new implementation or redesign the
// application"). So this view is deliberately read-only: it shows
// whatever was last synced into Dexie via readShopSettingsLocally/
// readDefaultPricesLocally/readDefaultGarmentPricesLocally (Phase 2),
// the same read-adapters the offline Work Order/Receipt views already
// use for frozen pricing display, and says plainly that editing needs a
// connection. This also means "Settings" (the 4th item the real offline
// test reported missing from the sidebar) is now actually reachable
// offline, not just visually present.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { formatMoney } from "@/lib/format";
import {
  readShopSettingsLocally,
  readDefaultPricesLocally,
  readDefaultGarmentPricesLocally,
} from "@/lib/offline/read-adapters";
import type { LocalShopSettings } from "@/lib/offline/types";
import type { DefaultPricesMap, DefaultGarmentPricesMap } from "@/lib/shop-settings";
import { SUIT_TYPE_OPTIONS } from "@/lib/order-options";
import { en } from "@/lib/locale";

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="block text-sm font-medium text-graphite">{label}</span>
      <p className="mt-1 text-sm text-graphite/80">{value || "—"}</p>
    </div>
  );
}

export function SettingsView() {
  const [settings, setSettings] = useState<LocalShopSettings | null>(null);
  const [defaultPrices, setDefaultPrices] = useState<DefaultPricesMap>({});
  const [garmentPrices, setGarmentPrices] = useState<DefaultGarmentPricesMap | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [shopSettings, prices, garment] = await Promise.all([
        readShopSettingsLocally(),
        readDefaultPricesLocally(),
        readDefaultGarmentPricesLocally(),
      ]);
      if (cancelled) return;
      setSettings(shopSettings);
      setDefaultPrices(prices);
      setGarmentPrices(garment);
      setLoaded(true);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="sm">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.settings.heading}</h1>

        <div className="mt-6 rounded-sm border border-amber bg-amber/10 px-4 py-3">
          <p className="text-sm text-graphite/80">{en.settings.offlineReadOnlyNotice}</p>
        </div>

        {loaded && (
          <div className="mt-6 space-y-8">
            <fieldset className="rounded-sm border border-dashed border-rule bg-paper p-5">
              <legend className="px-1 text-sm font-semibold uppercase tracking-wide text-graphite/70">
                {en.settings.shopInformation}
              </legend>
              <div className="mt-3 space-y-4">
                <ReadOnlyField label={en.settings.shopName} value={settings?.name ?? ""} />
                <ReadOnlyField label={en.settings.phone} value={settings?.phone ?? ""} />
                <ReadOnlyField label={en.settings.address} value={settings?.address ?? ""} />
                <ReadOnlyField label={en.settings.tagline} value={settings?.tagline ?? ""} />
              </div>
            </fieldset>

            <fieldset className="rounded-sm border border-dashed border-rule bg-paper p-5">
              <legend className="px-1 text-sm font-semibold uppercase tracking-wide text-graphite/70">
                {en.settings.orderDefaults}
              </legend>
              <div className="mt-3">
                <ReadOnlyField
                  label={en.settings.defaultAdvancePercent}
                  value={settings?.defaultAdvancePercent ? `${settings.defaultAdvancePercent}%` : ""}
                />
              </div>
              <div className="mt-5 border-t border-rule pt-4">
                <span className="block text-sm font-medium text-graphite">{en.settings.defaultPrices}</span>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {SUIT_TYPE_OPTIONS.map((option) => (
                    <div key={option.value} className="flex items-center justify-between gap-3">
                      <span className="text-sm text-graphite">{option.label}</span>
                      <span className="tabular-nums text-sm text-graphite/80">
                        {defaultPrices[option.value] ? formatMoney(defaultPrices[option.value]!) : "—"}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-graphite">{en.settings.princeCoat}</span>
                    <span className="tabular-nums text-sm text-graphite/80">
                      {garmentPrices ? formatMoney(garmentPrices.PRINCE_COAT) : "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-graphite">{en.settings.waistcoat}</span>
                    <span className="tabular-nums text-sm text-graphite/80">
                      {garmentPrices ? formatMoney(garmentPrices.WAISTCOAT) : "—"}
                    </span>
                  </div>
                </div>
              </div>
            </fieldset>
          </div>
        )}
      </PageContainer>
    </main>
  );
}
