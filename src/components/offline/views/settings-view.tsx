"use client";

// Phase 4 (offline parity fix) — offline equivalent of
// src/app/(app)/settings/page.tsx's Shop Information + Order Defaults
// form. ShopSettings is a true singleton with its own `updatedAt`, the
// same shape the existing baseUpdatedAt-conflict-guard pattern already
// uses for Customer/Order — so unlike an earlier version of this view,
// editing offline is genuinely safe, not just cached-and-read-only.
// Submitting writes the edit into Dexie + a queued UPDATE_SHOP_SETTINGS
// item in one atomic transaction (enqueueUpdateShopSettings,
// sync-engine.ts), same pattern as EditCustomerForm's
// enqueueUpdateCustomer. updateShopSettings (shop-settings-actions.ts)
// itself is completely unchanged; the offline-sync Route Handler
// enforces the exact same validation via the shared
// shop-settings-validation.ts module.
//
// Backup/Language/Reset-local-data and Restore are deliberately NOT
// reproduced here — Backup/Language are informational only online too,
// and Restore is a genuine server-only limitation (see
// restore-unavailable-view.tsx, linked from /settings/restore offline).
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  readShopSettingsLocally,
  readDefaultPricesLocally,
  readDefaultGarmentPricesLocally,
} from "@/lib/offline/read-adapters";
import { enqueueUpdateShopSettings, processSyncQueue } from "@/lib/offline/sync-engine";
import { SUIT_TYPE_OPTIONS } from "@/lib/order-options";
import { en } from "@/lib/locale";

const INPUT_CLASS =
  "mt-1 block w-full rounded-sm border border-rule bg-paper px-3 py-2 text-graphite focus:border-indigo focus:outline-none focus:ring-1 focus:ring-indigo";

interface FormValues {
  name: string;
  phone: string;
  address: string;
  tagline: string;
  defaultAdvancePercent: string;
  prices: Record<string, string>;
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-graphite">
        {label}
      </label>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export function SettingsView() {
  const [values, setValues] = useState<FormValues | null>(null);
  const [pendingSync, setPendingSync] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    const [settings, prices, garment] = await Promise.all([
      readShopSettingsLocally(),
      readDefaultPricesLocally(),
      readDefaultGarmentPricesLocally(),
    ]);
    const priceFields: Record<string, string> = {};
    for (const option of SUIT_TYPE_OPTIONS) {
      priceFields[option.value] = prices[option.value] ?? "";
    }
    priceFields.PRINCE_COAT = garment.PRINCE_COAT;
    priceFields.WAISTCOAT = garment.WAISTCOAT;
    setValues({
      name: settings?.name ?? "",
      phone: settings?.phone ?? "",
      address: settings?.address ?? "",
      tagline: settings?.tagline ?? "",
      defaultAdvancePercent: settings?.defaultAdvancePercent ?? "",
      prices: priceFields,
    });
    setPendingSync(settings?.syncStatus === "pending" || settings?.syncStatus === "conflict");
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!values) return;
    setError(null);
    setSaved(false);
    setSubmitting(true);

    const result = await enqueueUpdateShopSettings({
      name: values.name,
      phone: values.phone,
      address: values.address,
      tagline: values.tagline,
      defaultAdvancePercent: values.defaultAdvancePercent,
      prices: values.prices,
    });

    if (!result.queued) {
      setError(result.message ?? "Could not save changes.");
      setSubmitting(false);
      return;
    }

    processSyncQueue().catch(() => {});
    setSubmitting(false);
    setSaved(true);
    await load();
  }

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="sm">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.settings.heading}</h1>

        <div className="mt-6 rounded-sm border border-amber bg-amber/10 px-4 py-3">
          <p className="text-sm text-graphite/80">{en.settings.offlineEditNotice}</p>
        </div>

        {saved && (
          <p className="mt-4 rounded-sm border border-indigo bg-indigo/10 px-4 py-2 text-sm text-indigo">{en.settings.saved}</p>
        )}
        {pendingSync && !saved && (
          <p className="mt-4 text-xs text-graphite/50">{en.settings.offlinePendingSync}</p>
        )}

        {values && (
          <form onSubmit={handleSubmit} className="mt-6 space-y-8">
            <fieldset className="rounded-sm border border-dashed border-rule bg-paper p-5">
              <legend className="px-1 text-sm font-semibold uppercase tracking-wide text-graphite/70">
                {en.settings.shopInformation}
              </legend>
              <div className="mt-3 space-y-4">
                <Field label={en.settings.shopName} htmlFor="name">
                  <input
                    id="name"
                    type="text"
                    required
                    maxLength={120}
                    value={values.name}
                    onChange={(e) => setValues((v) => (v ? { ...v, name: e.target.value } : v))}
                    className={INPUT_CLASS}
                  />
                </Field>
                <Field label={en.settings.phone} htmlFor="phone">
                  <PhoneInput
                    id="phone"
                    maxLength={20}
                    value={values.phone}
                    onChange={(e) => setValues((v) => (v ? { ...v, phone: e.target.value } : v))}
                    className={INPUT_CLASS}
                  />
                </Field>
                <Field label={en.settings.address} htmlFor="address">
                  <textarea
                    id="address"
                    rows={2}
                    maxLength={500}
                    value={values.address}
                    onChange={(e) => setValues((v) => (v ? { ...v, address: e.target.value } : v))}
                    className={INPUT_CLASS}
                  />
                </Field>
                <Field label={en.settings.tagline} htmlFor="tagline">
                  <input
                    id="tagline"
                    type="text"
                    maxLength={200}
                    value={values.tagline}
                    onChange={(e) => setValues((v) => (v ? { ...v, tagline: e.target.value } : v))}
                    className={INPUT_CLASS}
                  />
                </Field>
              </div>
            </fieldset>

            <fieldset className="rounded-sm border border-dashed border-rule bg-paper p-5">
              <legend className="px-1 text-sm font-semibold uppercase tracking-wide text-graphite/70">
                {en.settings.orderDefaults}
              </legend>
              <div className="mt-3">
                <Field label={en.settings.defaultAdvancePercent} htmlFor="defaultAdvancePercent">
                  <div className="flex items-center gap-2">
                    <input
                      id="defaultAdvancePercent"
                      type="text"
                      inputMode="decimal"
                      className={`${INPUT_CLASS} w-28 text-right tabular-nums`}
                      value={values.defaultAdvancePercent}
                      onChange={(e) => setValues((v) => (v ? { ...v, defaultAdvancePercent: e.target.value } : v))}
                    />
                    <span className="text-sm text-graphite/60">%</span>
                  </div>
                  <p className="mt-1 text-xs text-graphite/50">{en.settings.defaultAdvancePercentHint}</p>
                </Field>
              </div>
              <div className="mt-5 border-t border-rule pt-4">
                <span className="block text-sm font-medium text-graphite">{en.settings.defaultPrices}</span>
                <p className="mt-0.5 text-xs text-graphite/50">{en.settings.defaultPricesHint}</p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {SUIT_TYPE_OPTIONS.map((option) => (
                    <div key={option.value} className="flex items-center justify-between gap-3">
                      <label htmlFor={`price-${option.value}`} className="whitespace-nowrap text-sm text-graphite">
                        {option.label}
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-graphite/50">Rs.</span>
                        <input
                          id={`price-${option.value}`}
                          type="text"
                          inputMode="decimal"
                          className={`${INPUT_CLASS} w-24 text-right tabular-nums`}
                          value={values.prices[option.value] ?? ""}
                          onChange={(e) =>
                            setValues((v) => (v ? { ...v, prices: { ...v.prices, [option.value]: e.target.value } } : v))
                          }
                        />
                      </div>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="price-PRINCE_COAT" className="whitespace-nowrap text-sm text-graphite">
                      {en.settings.princeCoat}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-graphite/50">Rs.</span>
                      <input
                        id="price-PRINCE_COAT"
                        type="text"
                        inputMode="decimal"
                        className={`${INPUT_CLASS} w-24 text-right tabular-nums`}
                        value={values.prices.PRINCE_COAT ?? ""}
                        onChange={(e) =>
                          setValues((v) => (v ? { ...v, prices: { ...v.prices, PRINCE_COAT: e.target.value } } : v))
                        }
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="price-WAISTCOAT" className="whitespace-nowrap text-sm text-graphite">
                      {en.settings.waistcoat}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-graphite/50">Rs.</span>
                      <input
                        id="price-WAISTCOAT"
                        type="text"
                        inputMode="decimal"
                        className={`${INPUT_CLASS} w-24 text-right tabular-nums`}
                        value={values.prices.WAISTCOAT ?? ""}
                        onChange={(e) =>
                          setValues((v) => (v ? { ...v, prices: { ...v.prices, WAISTCOAT: e.target.value } } : v))
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            </fieldset>

            {error && (
              <p role="alert" className="rounded-sm border border-amber bg-amber/10 px-4 py-2 text-sm text-graphite">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-sm bg-indigo px-4 py-2.5 text-white transition hover:bg-indigo-hover focus:outline-none focus:ring-2 focus:ring-indigo focus:ring-offset-2 disabled:opacity-60"
            >
              {en.settings.save}
            </button>
          </form>
        )}
      </PageContainer>
    </main>
  );
}
