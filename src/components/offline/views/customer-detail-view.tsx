"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/customers/[customerId]/page.tsx. Reads through Phase 2's
// readCustomerDetailLocally() instead of Prisma; every order shown here
// already comes from the local Dexie mirror (synced or not), so there is
// no separate "pending, not yet in the table" case to call out the way
// PendingOrdersNotice does online — syncStatus is shown per-row instead.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { SectionCard } from "@/components/ui/section-card";
import { ShellLink } from "@/components/offline/shell-link";
import { formatDate, formatMoney, formatOrderNumber, formatRelativeTime } from "@/lib/format";
import { toFractionDisplay } from "@/lib/fractions";
import { KAMEEZ_FIELDS, SHALWAR_DECIMAL_FIELDS, SHALWAR_POCKET_FIELD } from "@/lib/measurement-fields";
import { readCustomerDetailLocally, type LocalCustomerDetail } from "@/lib/offline/read-adapters";
import { en } from "@/lib/locale";

const SYNC_LABEL: Record<string, string> = {
  synced: "",
  pending: "Pending sync",
  conflict: "Needs attention",
};

export function CustomerDetailView({ customerId }: { customerId: string }) {
  const [detail, setDetail] = useState<LocalCustomerDetail | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    readCustomerDetailLocally(customerId).then((result) => {
      if (cancelled) return;
      setDetail(result);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  if (loaded && !detail) {
    return (
      <main className="min-h-screen bg-paper">
        <PageContainer size="lg">
          <p className="mt-6 rounded-sm border border-dashed border-rule bg-card p-4 text-sm text-graphite/60">
            This customer could not be found on this device while offline.
          </p>
        </PageContainer>
      </main>
    );
  }

  const customer = detail?.customer;
  const measurement = detail?.measurement ?? null;
  const orders = detail?.orders ?? [];

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="xl">
        {customer && (
          <div className="rounded-sm border border-rule bg-card p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-xl font-semibold text-graphite">{customer.name}</h1>
                <p className="mt-1 text-sm text-graphite/60">
                  <span className="tabular-nums">{customer.phonePrimary}</span>
                  {" · "}
                  {customer.customerCode ?? "Pending sync…"}
                </p>
              </div>
              <ShellLink
                to={`/customers/${customerId}/edit`}
                className="rounded-sm border border-rule px-3.5 py-2 text-sm text-graphite hover:bg-paper hover:no-underline"
              >
                Edit
              </ShellLink>
            </div>
          </div>
        )}

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
          <SectionCard
            title={en.profile.orderHistory}
            action={
              <ShellLink to={`/customers/${customerId}/orders/new`} className="text-sm text-indigo hover:underline">
                {en.orderForm.heading}
              </ShellLink>
            }
          >
            {loaded && orders.length === 0 ? (
              <p className="rounded-sm border border-dashed border-rule bg-paper p-4 text-sm text-graphite/60">
                {en.profile.noOrdersYet}
              </p>
            ) : (
              <ul className="divide-y divide-rule/60 text-sm">
                {orders.map((order) => (
                  <li key={order.id}>
                    <ShellLink
                      to={`/customers/${customerId}/orders/${order.id}`}
                      className="flex w-full flex-wrap items-center justify-between gap-2 py-2.5 text-left hover:bg-paper hover:no-underline"
                    >
                      <span className="tabular-nums font-semibold text-ink">
                        {order.orderNumber ? formatOrderNumber(order.orderNumber) : "Pending sync…"}
                      </span>
                      <span className="tabular-nums text-graphite/70">{formatDate(new Date(order.orderDate))}</span>
                      <span className="tabular-nums text-graphite">{Math.max(1, order.itemCount)} suit(s)</span>
                      <span className={`tabular-nums ${Number(order.balanceAmount) > 0 ? "text-amber" : "text-graphite/40"}`}>
                        {formatMoney(order.balanceAmount)}
                      </span>
                      <span className="text-xs text-graphite/50">{SYNC_LABEL[order.syncStatus] ?? ""}</span>
                    </ShellLink>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title={en.profile.savedMeasurements}
            action={
              <ShellLink to={`/customers/${customerId}/measurement/edit`} className="text-sm text-indigo hover:underline">
                {measurement ? en.profile.editMeasurement : en.profile.addMeasurement}
              </ShellLink>
            }
          >
            {measurement && (
              <p className="-mt-1 mb-2 text-xs text-graphite/50">
                {en.profile.measurementAgeTemplate.replace("{age}", formatRelativeTime(new Date(measurement.updatedAt)))}
                {SYNC_LABEL[measurement.syncStatus] ? ` · ${SYNC_LABEL[measurement.syncStatus]}` : ""}
              </p>
            )}
            {!measurement ? (
              <p className="rounded-sm border border-dashed border-rule bg-paper p-4 text-sm text-graphite/60">
                {en.profile.noMeasurementYet}
              </p>
            ) : (
              <div className="space-y-4">
                <MeasurementGroup title={en.profile.kameez} values={measurement as unknown as Record<string, unknown>} decimalFields={KAMEEZ_FIELDS} />
                <MeasurementGroup
                  title={en.profile.shalwar}
                  values={measurement as unknown as Record<string, unknown>}
                  decimalFields={SHALWAR_DECIMAL_FIELDS}
                  pocketField={SHALWAR_POCKET_FIELD}
                />
                {measurement.note && (
                  <div>
                    <h3 className="text-xs font-medium uppercase tracking-wide text-graphite/60">{en.profile.note}</h3>
                    <p className="mt-1 rounded-sm border border-rule bg-paper p-3 text-sm text-graphite">{measurement.note}</p>
                  </div>
                )}
              </div>
            )}

            <div className="mt-4 border-t border-rule pt-3">
              <ShellLink to={`/customers/${customerId}/coat-measurement/edit`} className="text-sm text-indigo hover:underline">
                {en.profile.addCoatMeasurement}
              </ShellLink>
            </div>
          </SectionCard>
        </div>
      </PageContainer>
    </main>
  );
}

function MeasurementGroup({
  title,
  values,
  decimalFields,
  pocketField,
}: {
  title: string;
  values: Record<string, unknown>;
  decimalFields: readonly { key: string; ur: string; label: string }[];
  pocketField?: { key: string; ur: string; label: string };
}) {
  return (
    <div>
      <h3 className="text-xs font-medium uppercase tracking-wide text-graphite/60">{title}</h3>
      <dl className="mt-1 divide-y divide-rule/40 rounded-sm border border-rule bg-paper">
        {decimalFields.map((field) => (
          <Row key={field.key} ur={field.ur} label={field.label} value={formatDecimalValue(values[field.key])} />
        ))}
        {pocketField && <Row key={pocketField.key} ur={pocketField.ur} label={pocketField.label} value={formatPocketValue(values[pocketField.key])} />}
      </dl>
    </div>
  );
}

function Row({ ur, label, value }: { ur: string; label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-3 py-2">
      <span className="flex items-baseline gap-2">
        <span dir="rtl" className="font-naskh text-base text-graphite">
          {ur}
        </span>
        <span className="text-[11px] uppercase tracking-wide text-graphite/40">{label}</span>
      </span>
      <span className="tabular-nums text-graphite">{value}</span>
    </div>
  );
}

function formatDecimalValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return toFractionDisplay(String(value));
}

function formatPocketValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return value ? en.profile.yes : en.profile.no;
}
