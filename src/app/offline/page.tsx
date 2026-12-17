import { OfflineShell } from "@/components/offline/offline-shell";
import type { Metadata } from "next";

// Page title for the browser tab / history entry (and, on the print
// routes, the browser's own printed page header). The root layout's
// metadata.title template turns this into "Offline · Sui Dhaga".
export const metadata: Metadata = { title: "Offline" };

// Phase 8 (Part D/F/K) — the Service Worker's (public/sw.js) offline
// navigation fallback. Served from Cache Storage, entirely client-side,
// whenever a real navigation fails because the browser has no network —
// see sw.js's own comment for exactly when.
//
// Deliberately still a plain Server Component with no getSession()/
// cookies read (so Next prerenders it at build time, same as any other
// static asset — required for the Service Worker to safely precache it
// during install) — Phase 3 Group 4 moved all of the actual pathname/
// hint-cookie-aware routing logic into OfflineShell (a Client Component;
// window/document/Dexie are all browser-only), so this file's own shape
// is unchanged from Phase 8: thin wrapper, no business data fetched
// here, ever.
export default function OfflinePage() {
  return <OfflineShell />;
}
