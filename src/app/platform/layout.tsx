import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/tenancy/platform-auth";
import { prisma } from "@/lib/prisma";
import { PlatformSignOut } from "@/components/platform/platform-sign-out";

// The Stitch Hub operator console.
//
// A deliberate sibling of the (app) route group, not a child: AppShell's
// navigation rail is built around one shop's screens (Customers, Orders,
// Settings), all of which refuse a session with no tenant. Nothing here
// belongs in that rail, and nothing in that rail belongs here.
//
// VISUAL INTENT — this must not feel like the shop app wearing a
// different hat. An operator who can suspend a business, and a tailor
// taking a measurement, should never be one glance away from thinking
// they are on the same screen. The shop app is warm paper and ink; this
// is a deep indigo console on the same palette. Same family, unmistakably
// a different room. No new colour tokens were invented for it.
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePlatformAdmin();

  // Shown in the rail so an operator always knows the size of what they
  // are looking at, without the console's own pages having to pass it
  // down. Two cheap counts, not a dashboard.
  const [shopCount, activeShopCount] = await Promise.all([
    prisma.shop.count(),
    prisma.shop.count({ where: { isActive: true } }),
  ]);

  return (
    <div className="min-h-screen bg-console-bg text-console-text">
      <header className="border-b border-console-line bg-console-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-4">
          <Link
            href="/platform"
            className="group flex items-baseline gap-2.5 rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent"
          >
            <span className="text-lg font-semibold tracking-tight text-console-text">Stitch Hub</span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-console-faint transition group-hover:text-console-muted">
              Operator Console
            </span>
          </Link>

          <nav className="flex items-center gap-1">
            <PlatformNavLink href="/platform">Overview</PlatformNavLink>
            <PlatformNavLink href="/platform/shops/new">Add shop</PlatformNavLink>
          </nav>

          <div className="ml-auto flex items-center gap-4">
            <span className="hidden text-xs tabular-nums text-console-faint sm:inline">
              {activeShopCount} active
              {shopCount !== activeShopCount && <span className="text-console-faint"> / {shopCount} total</span>}
            </span>
            <span className="hidden max-w-[22ch] truncate text-xs text-console-muted md:inline" title={session.email}>
              {session.email}
            </span>
            <PlatformSignOut />
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl px-6 py-8">
        {children}
      </main>
    </div>
  );
}

/**
 * Deliberately not an active-state-aware link. usePathname() would make
 * the whole header a Client Component for two items, and the console's
 * pages already name themselves in their own h1 — there is no ambiguity
 * about where you are.
 */
function PlatformNavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-sm px-3 py-1.5 text-sm text-console-muted transition hover:bg-console-raised hover:text-console-text focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent"
    >
      {children}
    </Link>
  );
}
