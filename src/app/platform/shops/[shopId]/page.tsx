import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/tenancy/platform-auth";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { ShopStateControl } from "@/components/platform/shop-state-control";
import { ShopStateBadge } from "@/components/platform/shop-state-badge";

export const metadata: Metadata = { title: "Shop · Stitch Hub" };

// One shop, as the platform sees it.
//
// Scope is deliberately narrow: who can sign in, how much is in there,
// and whether the shop is live. It does NOT list customers or orders.
// An operator console able to read a tailor's customer book would make
// every tenant's privacy depend on operator discipline, and the whole
// point of the tenancy work was to stop relying on that.
export default async function PlatformShopPage({ params }: { params: { shopId: string } }) {
  await requirePlatformAdmin();

  const shop = await prisma.shop.findUnique({
    where: { id: params.shopId },
    include: {
      settings: true,
      users: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, email: true, role: true, createdAt: true } },
    },
  });
  if (!shop) notFound();

  const [customerCount, orderCount, openOrders, lastOrder, designOptionCount] = await Promise.all([
    prisma.customer.count({ where: { shopId: shop.id, deletedAt: null } }),
    prisma.order.count({ where: { shopId: shop.id } }),
    prisma.order.aggregate({
      where: { shopId: shop.id, status: { not: "DELIVERED" } },
      _count: { _all: true },
      _sum: { balanceAmount: true },
    }),
    prisma.order.findFirst({ where: { shopId: shop.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.designOption.count({ where: { shopId: shop.id, isActive: true } }),
  ]);

  const outstanding = Number(openOrders._sum.balanceAmount ?? 0);

  return (
    <>
      <Link
        href="/platform"
        className="inline-block rounded-sm text-sm text-white/50 transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        ← Shops
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-white">{shop.name}</h1>
            <ShopStateBadge isActive={shop.isActive} />
          </div>
          <p className="mt-1 font-mono text-xs text-white/35">
            {shop.slug} · codes {shop.codePrefix}-000001 · added {formatDate(shop.createdAt)}
          </p>
        </div>
        <ShopStateControl shopId={shop.id} shopName={shop.name} isActive={shop.isActive} />
      </div>

      {!shop.isActive && (
        <p className="mt-5 rounded-sm border border-amber/30 bg-amber/10 px-4 py-3 text-sm text-amber">
          This shop is suspended. Its staff cannot sign in. Nothing has been deleted — restoring the shop returns it
          exactly as it was.
        </p>
      )}

      <div className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-white/10 bg-white/10 sm:grid-cols-4">
        <Figure label="Customers" value={customerCount.toLocaleString()} />
        <Figure label="Orders" value={orderCount.toLocaleString()} note={`${openOrders._count._all} open`} />
        <Figure label="Outstanding" value={formatMoney(outstanding)} tone={outstanding > 0 ? "attention" : "muted"} />
        <Figure
          label="Last order"
          value={lastOrder ? formatDate(lastOrder.createdAt) : "None"}
          tone={lastOrder ? "default" : "muted"}
        />
      </div>

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Accounts" hint="Everyone who can sign in to this shop.">
          <ul className="divide-y divide-white/10">
            {shop.users.map((user) => (
              <li key={user.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm text-white/90">{user.name}</p>
                  <p className="truncate text-xs text-white/40">{user.email}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-white/50">{user.role}</p>
                  <p className="text-[11px] text-white/30">since {formatDate(user.createdAt)}</p>
                </div>
              </li>
            ))}
            {shop.users.length === 0 && (
              // Only reachable if an account was removed directly in the
              // database — the console always creates a shop with one.
              <li className="py-3 text-sm text-amber">
                No accounts. Nobody can sign in to this shop.
              </li>
            )}
          </ul>
        </Panel>

        <Panel title="Shop settings" hint="Filled in by the shop itself, on its own Settings screen.">
          {shop.settings ? (
            <dl className="space-y-3">
              <Row label="Name on receipts" value={shop.settings.name || "—"} />
              <Row label="Phone" value={shop.settings.phone || "—"} />
              <Row label="Address" value={shop.settings.address || "—"} />
              <Row label="Design options" value={`${designOptionCount} active`} />
              <Row label="Restores applied" value={String(shop.settings.restoreGeneration)} />
              <Row label="Last changed" value={formatDateTime(shop.settings.updatedAt)} />
            </dl>
          ) : (
            <p className="text-sm text-white/40">
              This shop has not saved its settings yet. Its receipts will print without a shop name or phone number
              until it does.
            </p>
          )}
        </Panel>
      </div>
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
      <p className={`mt-1.5 truncate text-xl font-semibold tabular-nums tracking-tight ${valueClass}`}>{value}</p>
      {note && <p className="mt-0.5 text-[11px] text-white/35">{note}</p>}
    </div>
  );
}

function Panel({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-sm border border-white/10 bg-[#101725] p-5">
      <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-white/80">{title}</h2>
      <p className="mt-1 text-xs text-white/40">{hint}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <dt className="text-xs text-white/45">{label}</dt>
      <dd className="min-w-0 truncate text-sm text-white/85">{value}</dd>
    </div>
  );
}
