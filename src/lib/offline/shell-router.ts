// Phase 3 (offline shell), Group 4 — pure pathname -> view matching for
// the offline shell router. Deliberately a plain function with no React,
// no Dexie, no network: offline-shell.tsx owns deciding WHEN to call this
// (after reading window.location.pathname) and what to do with the
// result; this file only decides WHICH view a given pathname maps to,
// mirroring the real app's own existing route structure (see the
// App Router folders under src/app/(app)) so the same URL that works
// online resolves to the matching offline view.
//
// Every id segment is returned exactly as written in the URL (only
// decodeURIComponent'd) — ownership/existence checks happen in the view
// itself (against Dexie), never here.
export type ShellRoute =
  // Real online /dashboard — S1 Search/Home. Distinct from "dashboard"
  // below (the /overview stats page) — see offline-app-shell.tsx and
  // search-home-view.tsx for why these were previously conflated.
  | { kind: "search-home" }
  | { kind: "dashboard" }
  | { kind: "customer-list" }
  | { kind: "customer-new" }
  | { kind: "customer-new-order" }
  | { kind: "customer-detail"; customerId: string }
  | { kind: "customer-edit"; customerId: string }
  | { kind: "measurement-edit"; customerId: string }
  | { kind: "coat-measurement-edit"; customerId: string }
  | { kind: "order-board" }
  | { kind: "order-new"; customerId: string }
  | { kind: "order-detail"; customerId: string; orderId: string }
  | { kind: "order-edit"; customerId: string; orderId: string }
  | { kind: "print-preview"; customerId: string; orderId: string }
  | { kind: "work-order"; customerId: string; orderId: string }
  | { kind: "receipt"; customerId: string; orderId: string }
  | { kind: "settings" }
  // Restore is a genuinely server-only, whole-database operation (admin-
  // gated upload/validate/apply against Postgres) — see restore-unavailable-
  // view.tsx for why. Matched explicitly so it's never silently dropped
  // into the generic "fallback" card, which would look identical to "this
  // page was never cached" instead of saying why it's unavailable.
  | { kind: "restore-unavailable" }
  // No route matched this pathname (or the root fallback message is the
  // intended content, e.g. no hint cookie) — the shell's existing static
  // "You're offline" card.
  | { kind: "fallback" };

export function matchShellRoute(pathname: string): ShellRoute {
  if (pathname === "/dashboard") {
    return { kind: "search-home" };
  }
  if (pathname === "/overview") {
    return { kind: "dashboard" };
  }
  if (pathname === "/customers") {
    return { kind: "customer-list" };
  }
  if (pathname === "/customers/new") {
    return { kind: "customer-new" };
  }
  if (pathname === "/customers/new/order") {
    return { kind: "customer-new-order" };
  }
  if (pathname === "/orders") {
    return { kind: "order-board" };
  }
  if (pathname === "/settings/restore") {
    return { kind: "restore-unavailable" };
  }
  if (pathname === "/settings") {
    return { kind: "settings" };
  }

  let match = pathname.match(/^\/customers\/([^/]+)\/edit\/?$/);
  if (match) {
    return { kind: "customer-edit", customerId: decodeURIComponent(match[1]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/measurement\/edit\/?$/);
  if (match) {
    return { kind: "measurement-edit", customerId: decodeURIComponent(match[1]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/coat-measurement\/edit\/?$/);
  if (match) {
    return { kind: "coat-measurement-edit", customerId: decodeURIComponent(match[1]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/orders\/new\/?$/);
  if (match) {
    return { kind: "order-new", customerId: decodeURIComponent(match[1]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/orders\/([^/]+)\/edit\/?$/);
  if (match) {
    return { kind: "order-edit", customerId: decodeURIComponent(match[1]), orderId: decodeURIComponent(match[2]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/orders\/([^/]+)\/print-preview\/?$/);
  if (match) {
    return { kind: "print-preview", customerId: decodeURIComponent(match[1]), orderId: decodeURIComponent(match[2]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/orders\/([^/]+)\/work-order\/?$/);
  if (match) {
    return { kind: "work-order", customerId: decodeURIComponent(match[1]), orderId: decodeURIComponent(match[2]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/orders\/([^/]+)\/receipt\/?$/);
  if (match) {
    return { kind: "receipt", customerId: decodeURIComponent(match[1]), orderId: decodeURIComponent(match[2]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/orders\/([^/]+)\/?$/);
  if (match) {
    return { kind: "order-detail", customerId: decodeURIComponent(match[1]), orderId: decodeURIComponent(match[2]) };
  }

  match = pathname.match(/^\/customers\/([^/]+)\/?$/);
  if (match) {
    return { kind: "customer-detail", customerId: decodeURIComponent(match[1]) };
  }

  return { kind: "fallback" };
}
