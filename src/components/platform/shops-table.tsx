import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatMoney } from "@/lib/format";
import type { ShopSummary } from "@/lib/tenancy/platform-metrics";

// Every shop, as one scannable table.
//
// Cards were the wrong instrument. They read well at two shops and fall
// apart at twenty: each one repeats its own labels, so the eye cannot
// run down a column and compare. A table puts every shop's outstanding
// balance in the same place, which is the only way to spot the one that
// is drifting.
//
// The volume bar is the part a plain table cannot do. Absolute order
// counts across shops of different sizes say little; each bar is drawn
// relative to the busiest shop, so the distribution is visible without
// anyone reading a single number.

export function ShopsTable({ shops }: { shops: ShopSummary[] }) {
  const busiest = Math.max(1, ...shops.map((s) => s.orderCount));

  return (
    <section className="overflow-hidden rounded-lg border border-console-line bg-console-surface">
      <header className="flex items-baseline justify-between gap-3 border-b border-console-line px-5 py-4">
        <h2 className="text-sm font-medium text-console-text">Shops</h2>
        <span className="text-xs tabular-nums text-console-faint">
          {shops.length} {shops.length === 1 ? "shop" : "shops"}
        </span>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-console-line text-left">
              <Th>Shop</Th>
              <Th className="w-[20%]">Volume</Th>
              <Th className="w-24 text-right">Customers</Th>
              <Th className="w-24 text-right">Open</Th>
              <Th className="w-32 text-right">Outstanding</Th>
              <Th className="w-32">Last order</Th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {shops.map((shop) => (
              <tr
                key={shop.id}
                // `relative` is load-bearing, not decoration: the row
                // link below stretches itself with `after:inset-0`, and
                // an absolutely positioned box resolves against its
                // nearest POSITIONED ancestor. Without this the overlay
                // escaped to the viewport and every click anywhere on
                // the page navigated to whichever row rendered last.
                className="group relative border-b border-console-line/70 transition last:border-0 hover:bg-console-raised/60"
              >
                <td className="px-5 py-3.5">
                  <Link
                    href={`/platform/shops/${shop.id}`}
                    // The row's single focusable target. `after:inset-0`
                    // stretches its hit area over the whole row, so the
                    // row is clickable without nesting interactive
                    // elements inside one another.
                    className="after:absolute after:inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent"
                  >
                    <span className="block font-medium text-console-text">{shop.name}</span>
                  </Link>
                  <span className="mt-0.5 block font-mono text-[11px] text-console-faint">/{shop.slug}</span>
                </td>

                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="h-1.5 w-full max-w-[7rem] overflow-hidden rounded-full bg-console-raised">
                      <div
                        className={`h-full rounded-full ${shop.isActive ? "bg-console-accent" : "bg-console-faint/50"}`}
                        style={{ width: `${Math.round((shop.orderCount / busiest) * 100)}%` }}
                      />
                    </div>
                    <span className="tabular-nums text-xs text-console-muted">{shop.orderCount}</span>
                  </div>
                </td>

                <Td align="right" dim={shop.customerCount === 0}>
                  {shop.customerCount.toLocaleString()}
                </Td>
                <Td align="right" dim={shop.openOrderCount === 0}>
                  {shop.openOrderCount.toLocaleString()}
                </Td>
                <Td align="right" dim={shop.outstanding === 0} tone={shop.outstanding > 0 ? "amber" : undefined}>
                  {formatMoney(shop.outstanding)}
                </Td>

                <td className="whitespace-nowrap px-5 py-3.5 text-xs text-console-faint">
                  {shop.lastOrderAt ? (
                    relativeDay(shop.lastOrderAt)
                  ) : (
                    // The single most useful fact about a new tenant:
                    // whether anyone has actually started using it.
                    <span className="text-console-amber">Never</span>
                  )}
                </td>

                <td className="px-5 py-3.5 text-right">
                  {!shop.isActive && (
                    <span className="mr-2 inline-block rounded border border-console-amber/40 px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-console-amber">
                      Paused
                    </span>
                  )}
                  <ChevronRight
                    className="inline h-4 w-4 flex-none text-console-faint transition group-hover:translate-x-0.5 group-hover:text-console-muted"
                    aria-hidden="true"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Th({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  return (
    <th className={`px-5 py-2.5 text-[11px] font-medium uppercase tracking-wide text-console-faint ${className}`}>
      {children}
    </th>
  );
}

function Td({
  children,
  align = "left",
  dim = false,
  tone,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  dim?: boolean;
  tone?: "amber";
}) {
  const colour = tone === "amber" ? "text-console-amber" : dim ? "text-console-faint/60" : "text-console-muted";
  return (
    <td className={`whitespace-nowrap px-5 py-3.5 tabular-nums ${align === "right" ? "text-right" : ""} ${colour}`}>
      {children}
    </td>
  );
}

/** "today" / "3d ago" / a date once it stops being a useful relative distance. */
function relativeDay(date: Date): string {
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });
}
