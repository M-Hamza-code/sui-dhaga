"use client";

// Phase 3 (offline shell), Group 4 — the actual pathname/hint-cookie-
// aware shell router. src/app/offline/page.tsx (a Server Component,
// unchanged in every other respect — no session read, still
// prerenderable at build time for the Service Worker's install-time
// precache) renders only this component; everything below is client-only
// by necessity (window.location, document.cookie, Dexie are all
// browser-only).
//
// WHY THIS COMPONENT EXISTS AT ALL (see the Phase 3 clarification this
// was built from): when the Service Worker's own navigate-mode fetch
// handler (public/sw.js) fails over to the cached /offline document for
// a request to some OTHER url (e.g. /customers/abc123), the browser's
// own address bar / window.location.pathname still reflects that
// ORIGINAL requested url — only the document's BODY came from the
// /offline cache entry. This component reads that real pathname on
// mount and renders the matching offline view instead of the generic
// "you're offline" message whenever one applies.
//
// sd_session_hint (SESSION_HINT_COOKIE) is read strictly as a UI hint,
// never as proof of identity or authorization (Phase 3 safeguard #1/#2):
// it is a forgeable, non-httpOnly cookie that only ever means "a real
// login happened on THIS browser at some point". Its absence is treated
// as "never confirmed a session here" and always falls back to the
// plain offline message — no cached business data is ever shown to a
// browser that never carried this hint, regardless of what might
// otherwise be sitting in IndexedDB (a shared/public device scenario).
import { useEffect, useState } from "react";
import { SyncStatusIndicator } from "@/components/offline/sync-status-indicator";
import { SESSION_HINT_COOKIE } from "@/lib/session";
import { matchShellRoute, type ShellRoute } from "@/lib/offline/shell-router";
import { OfflineNavContext } from "@/components/offline/offline-nav-context";
import { DashboardView } from "@/components/offline/views/dashboard-view";
import { SearchHomeView } from "@/components/offline/views/search-home-view";
import { CustomerListView } from "@/components/offline/views/customer-list-view";
import { CustomerDetailView } from "@/components/offline/views/customer-detail-view";
import { NewCustomerView } from "@/components/offline/views/new-customer-view";
import { EditCustomerView } from "@/components/offline/views/edit-customer-view";
import { MeasurementView } from "@/components/offline/views/measurement-view";
import { CoatMeasurementView } from "@/components/offline/views/coat-measurement-view";
import { OrderBoardView } from "@/components/offline/views/order-board-view";
import { OrderDetailView } from "@/components/offline/views/order-detail-view";
import { NewOrderView } from "@/components/offline/views/new-order-view";
import { EditOrderView } from "@/components/offline/views/edit-order-view";
import { PrintPreviewView } from "@/components/offline/views/print-preview-view";
import { WorkOrderView } from "@/components/offline/views/work-order-view";
import { ReceiptView } from "@/components/offline/views/receipt-view";
import { SettingsView } from "@/components/offline/views/settings-view";
import { NewCustomerOrderView } from "@/components/offline/views/new-customer-order-view";
import { RestoreUnavailableView } from "@/components/offline/views/restore-unavailable-view";
import { OfflineAppShell } from "@/components/offline/offline-app-shell";

function hasSessionHintCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie
    .split("; ")
    .some((pair) => pair.split("=")[0].endsWith("_hint"));
}

function FallbackCard() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 text-center">
      <div className="w-full max-w-sm rounded-sm border border-rule bg-card p-8 shadow-sm">
        <p className="font-nastaliq text-2xl text-ink" dir="rtl">
          سوئی دھاگہ
        </p>
        <h1 className="mt-4 text-lg font-semibold text-graphite">You&apos;re offline</h1>
        <p className="mt-2 text-sm text-graphite/70">
          This page needs an internet connection to open for the first time. Anything you already
          saved on this device is safe and will sync automatically once you&apos;re back online.
        </p>

        <div className="mt-5 flex justify-center">
          <SyncStatusIndicator />
        </div>

        <a
          href="/dashboard"
          className="mt-5 block w-full rounded-sm bg-indigo px-4 py-2.5 text-sm text-white transition hover:bg-indigo-hover"
        >
          Try again
        </a>
      </div>
    </main>
  );
}

function renderRoute(route: ShellRoute): React.ReactNode {
  switch (route.kind) {
    case "search-home":
      return <SearchHomeView />;
    case "dashboard":
      return <DashboardView />;
    case "customer-list":
      return <CustomerListView />;
    case "customer-new":
      return <NewCustomerView />;
    case "customer-new-order":
      return <NewCustomerOrderView />;
    case "customer-detail":
      return <CustomerDetailView customerId={route.customerId} />;
    case "customer-edit":
      return <EditCustomerView customerId={route.customerId} />;
    case "measurement-edit":
      return <MeasurementView customerId={route.customerId} />;
    case "coat-measurement-edit":
      return <CoatMeasurementView customerId={route.customerId} />;
    case "order-board":
      return <OrderBoardView />;
    case "order-new":
      return <NewOrderView customerId={route.customerId} />;
    case "order-detail":
      return <OrderDetailView customerId={route.customerId} orderId={route.orderId} />;
    case "order-edit":
      return <EditOrderView customerId={route.customerId} orderId={route.orderId} />;
    case "print-preview":
      return <PrintPreviewView customerId={route.customerId} orderId={route.orderId} />;
    case "work-order":
      return <WorkOrderView customerId={route.customerId} orderId={route.orderId} />;
    case "receipt":
      return <ReceiptView customerId={route.customerId} orderId={route.orderId} />;
    case "settings":
      return <SettingsView />;
    case "restore-unavailable":
      return <RestoreUnavailableView />;
    case "fallback":
      return <FallbackCard />;
  }
}

export function OfflineShell() {
  // Both start `null` — "not yet determined" — rather than guessing a
  // default on the server-rendered first pass, since window/document
  // don't exist there at all; the mount effect below is the first point
  // either is actually readable, and this file is never itself server-
  // rendered with real content (see FallbackCard's own identical markup
  // being this component's safe pre-mount placeholder too).
  const [pathname, setPathname] = useState<string | null>(null);
  const [hasHint, setHasHint] = useState(false);

  useEffect(() => {
    setPathname(window.location.pathname);
    setHasHint(hasSessionHintCookie());

    function onPopState() {
      setPathname(window.location.pathname);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function navigate(path: string) {
    window.history.pushState(null, "", path);
    setPathname(path);
  }

  if (pathname === null) {
    // Still reading window.location/document.cookie (a single
    // synchronous effect tick) — the exact same markup every other
    // branch below can also land on, so there is nothing to flash away
    // from once the real route resolves a moment later.
    return <FallbackCard />;
  }

  if (!hasHint) {
    return <FallbackCard />;
  }

  const route = matchShellRoute(pathname);

  return (
    <OfflineNavContext.Provider value={navigate}>
      <OfflineAppShell pathname={pathname}>{renderRoute(route)}</OfflineAppShell>
    </OfflineNavContext.Provider>
  );
}
