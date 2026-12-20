"use client";

// Phase 4 (offline parity fix) — the offline shell's own equivalent of
// AppShell (src/components/app-shell.tsx). AppShell is only ever
// mounted by src/app/(app)/layout.tsx, which does not wrap /offline at
// all (see that file's own BARE_ROUTES entry for "/offline" — this is
// deliberate, Phase 0's "the SW-precached /offline document never
// embeds session-derived markup" rule). That means every offline shell
// view was rendering with NO navigation chrome whatsoever: this is the
// root cause of the real-world report "the dashboard's main content
// appears, but the blue sidebar disappears" — not a caching bug, an
// architectural gap (the rail was simply never in this tree to begin
// with).
//
// This is a NEW component, not a modification of AppShell — AppShell
// itself is untouched. Visual markup/classes are copied from AppShell
// so the two rails look identical, but every interactive piece is
// swapped for this shell's own offline-safe primitives:
//   - next/link -> ShellLink (pushState, no network — see
//     offline-nav-context.tsx)
//   - usePathname() -> a `pathname` prop (OfflineShell already tracks
//     this in state; duplicating a second window.location reader here
//     would just be a second source of truth for the same value)
//   - BackupExportControls / SettingsMenu are NOT reused here: both
//     call Server Actions (generateFullBackup, logout) that need a
//     network round-trip, and SettingsMenu's menu items link to
//     /settings?view=... routes this shell doesn't resolve. Carrying
//     them over would add chrome that visibly fails the moment it's
//     touched offline. Settings gets its own read-only ShellLink entry
//     instead (see settings-view.tsx); sign-out and backup/export stay
//     online-only for now — reconnecting restores them.
import { ClipboardList, LayoutDashboard, Users, SlidersHorizontal } from "lucide-react";
import { ShellLink } from "@/components/offline/shell-link";
import { SyncStatusIndicator } from "@/components/offline/sync-status-indicator";
import { en } from "@/lib/locale";

// Phase 4 fix — this previously had /dashboard and /customers swapped
// relative to the real online nav (app-shell.tsx), which is the other
// half of the "/dashboard shows the wrong screen" regression: the rail
// itself pointed "Dashboard" at /dashboard and "Customers/Search" at
// /customers, backwards from online's own NAV. Now byte-for-byte the
// same hrefs/owns as app-shell.tsx's NAV (minus BackupExportControls/
// SettingsMenu, which stay online-only — see this file's header).
const NAV = [
  { href: "/overview", label: en.nav.dashboard, Icon: LayoutDashboard, owns: ["/overview"] },
  { href: "/dashboard", label: en.nav.customersSearch, Icon: Users, owns: ["/dashboard", "/customers"] },
  { href: "/orders", label: en.nav.orderBoard, Icon: ClipboardList, owns: ["/orders"] },
] as const;

function isActive(pathname: string, owns: readonly string[]): boolean {
  return owns.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function OfflineAppShell({ pathname, children }: { pathname: string; children: React.ReactNode }) {
  const settingsActive = isActive(pathname, ["/settings"]);

  return (
    <div className="lg:flex lg:min-h-screen print:block">
      <nav
        aria-label={en.nav.primaryNavAriaLabel}
        className="sticky top-0 z-30 flex items-center gap-2 bg-indigo px-4 py-2.5 text-white/80 lg:static lg:h-auto lg:w-60 lg:flex-none lg:flex-col lg:items-stretch lg:gap-0 lg:px-0 lg:py-0 print:hidden"
      >
        <ShellLink
          to="/overview"
          className="hidden flex-none items-baseline gap-2 rounded-sm px-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 lg:flex lg:flex-col lg:items-start lg:gap-0 lg:border-b lg:border-white/10 lg:px-5 lg:pb-4 lg:pt-5"
        >
          <span
            className="hidden whitespace-nowrap font-nastaliq text-2xl leading-[1.7] text-white lg:inline"
            dir="rtl"
          >
            {en.app.nameUrdu}
          </span>
          <span className="hidden whitespace-nowrap text-[10px] uppercase tracking-widest text-white/45 lg:inline">
            {en.app.tagline}
          </span>
        </ShellLink>

        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto lg:mt-3 lg:flex-none lg:flex-col lg:items-stretch lg:gap-0.5 lg:overflow-visible lg:px-3">
          {NAV.map(({ href, label, Icon, owns }) => {
            const active = isActive(pathname, owns);
            return (
              <ShellLink
                key={href}
                to={href}
                className={`flex flex-none items-center gap-2.5 whitespace-nowrap rounded-sm px-3 py-2 text-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 lg:flex-auto ${
                  active
                    ? "bg-white/15 font-medium text-white"
                    : "text-white/70 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 flex-none" aria-hidden="true" />
                <span className="hidden sm:inline lg:inline">{label}</span>
              </ShellLink>
            );
          })}
        </div>

        <div className="ml-auto flex flex-none items-center gap-2 lg:ml-0 lg:mt-auto lg:flex-col lg:items-stretch lg:gap-2.5 lg:border-t lg:border-white/10 lg:px-4 lg:py-4">
          <div className="flex items-center gap-2">
            <SyncStatusIndicator onDark />
            <ShellLink
              to="/settings"
              className={`flex h-9 w-9 flex-none items-center justify-center rounded-sm border transition focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-indigo ${
                settingsActive
                  ? "border-white/40 bg-white/15 text-white"
                  : "border-white/25 text-white/85 hover:bg-white/10 hover:text-white focus:ring-white/70"
              }`}
              aria-label={en.nav.settings}
            >
              <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
            </ShellLink>
          </div>
        </div>
      </nav>

      <div className="min-w-0 flex-1 bg-paper print:bg-white">{children}</div>
    </div>
  );
}
