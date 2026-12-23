import Link from "next/link";
import type { Metadata } from "next";
import { formatDate, formatMoney } from "@/lib/format";
import { listShopSummaries, totalsFrom, type ShopSummary } from "@/lib/tenancy/platform-metrics";
import { ShopStateBadge } from "@/components/platform/shop-state-badge";

export const metadata: Metadata = { title: "Shops · Stitch Hub" };

// The console's home: every shop on the platform, with the four figures
// that actually answer an operator's questions — is this shop live, how
// much work is in it, how much money is outstanding, and when did they
// last take an order.
//
// Deliberately NOT a dense admin table. An operator reads this to make a
// judgement about a business, not to scan a spreadsheet; each shop gets
// a card with room for its name and a readable set of numbers. Tables
// win at fifty columns, cards win at five.
export default async function PlatformShopsPage() {
  const shops = await listShopSummaries();
  const totals = totalsFrom(shops);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Shops</h1>
          <p className="mt-1 text-sm text-white/50">
            Every business on Stitch Hub. Figures are live, not cached.
          </p>
        </div>
        <Link
          href="/platform/shops/new"
          className="rounded-sm bg-white px-4 py-2 text-sm font-medium text-[#141C2B] transition hover:bg-white/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141C2B]"
        >
          Add a shop
        </Link>
      </div>

      <div className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-white/10 bg-white/10 sm:grid-cols-4">
        <Figure label="Shops" value={`${totals.activeShops}`} note={totals.shops !== totals.activeShops ? `${totals.shops - totals.activeShops} suspended` : "all active"} />
        <Figure label="Customers" value={totals.customers.toLocaleString()} />
        <Figure label="Orders" value={totals.orders.toLocaleString()} />
        <Figure label="Outstanding" value={formatMoney(totals.outstanding)} tone={totals.outstanding > 0 ? "attention" : "muted"} />
      </div>

      {shops.length === 0 ? (
        <EmptyConsole />
      ) : (
        // One shop gets the full width: a lone half-width card with an
        // empty column beside it reads as a page that failed to load
        // the rest, which is exactly the wrong first impression for a
        // console whose whole job is to say what is there.
        <ul className={`mt-7 grid gap-4 ${shops.length > 1 ? "lg:grid-cols-2" : ""}`}>
          {shops.map((shop) => (
            <li key={shop.id}>
              <ShopCard shop={shop} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Figure({
  label,
  value,
  note,
  tone = "default",
}: {
  label: string;
  value: string;
  note?: string;
  tone?: "default" | "attention" | "muted";
}) {
  const valueClass = tone === "attention" ? "text-amber" : tone === "muted" ? "text-white/35" : "text-white";
  return (
    <div className="bg-[#101725] px-5 py-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">{label}</p>
      <p className={`mt-1.5 text-2xl font-semibold tabular-nums tracking-tight ${valueClass}`}>{value}</p>
      {note && <p className="mt-0.5 text-[11px] text-white/35">{note}</p>}
    </div>
  );
}

function ShopCard({ shop }: { shop: ShopSummary }) {
  return (
    <Link
      href={`/platform/shops/${shop.id}`}
      className="block h-full rounded-sm border border-white/10 bg-[#101725] p-5 transition hover:border-white/25 hover:bg-[#131B2C] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold tracking-tight text-white">{shop.name}</h2>
          <p className="mt-0.5 truncate font-mono text-[11px] text-white/35">
            {shop.slug} · {shop.codePrefix}-000001
          </p>
        </div>
        <ShopStateBadge isActive={shop.isActive} />
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-3">
        <CardFigure label="Customers" value={shop.customerCount.toLocaleString()} />
        <CardFigure label="Open orders" value={shop.openOrderCount.toLocaleString()} dim={shop.openOrderCount === 0} />
        <CardFigure
          label="Outstanding"
          value={formatMoney(shop.outstanding)}
          tone={shop.outstanding > 0 ? "attention" : undefined}
          dim={shop.outstanding === 0}
        />
      </dl>

      <p className="mt-5 border-t border-white/10 pt-3 text-[11px] text-white/40">
        {shop.lastOrderAt ? (
          <>Last order {formatDate(shop.lastOrderAt)}</>
        ) : (
          // The most useful single fact about a new shop: whether anyone
          // has actually started using it.
          <span className="text-amber/80">No orders yet · added {formatDate(shop.createdAt)}</span>
        )}
      </p>
    </Link>
  );
}

function CardFigure({
  label,
  value,
  tone,
  dim = false,
}: {
  label: string;
  value: string;
  tone?: "attention";
  dim?: boolean;
}) {
  const valueClass = tone === "attention" ? "text-amber" : dim ? "text-white/30" : "text-white/90";
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/35">{label}</dt>
      <dd className={`mt-1 truncate text-lg font-semibold tabular-nums ${valueClass}`}>{value}</dd>
    </div>
  );
}

function EmptyConsole() {
  return (
    <div className="mt-7 rounded-sm border border-dashed border-white/15 bg-[#101725] px-6 py-16 text-center">
      <h2 className="text-base font-semibold text-white">No shops yet</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm text-white/45">
        A shop is a tailoring business with its own customers, orders and staff. Nothing is shared between them.
      </p>
      <Link
        href="/platform/shops/new"
        className="mt-6 inline-block rounded-sm bg-white px-4 py-2 text-sm font-medium text-[#141C2B] transition hover:bg-white/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        Add the first shop
      </Link>
    </div>
  );
}
