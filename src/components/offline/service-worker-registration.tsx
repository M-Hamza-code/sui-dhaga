"use client";

// Phase 8 (Part B/C/J) — registers the Service Worker (public/sw.js).
// Mounted once in root layout, same pattern as GlobalShortcuts/
// InitialSyncBootstrap/SyncQueueBootstrap (Phase 2-4): a single,
// non-visual client component. Renders nothing; contains no caching or
// synchronization logic itself — that all lives in sw.js and the
// existing sync-engine.ts, respectively.
//
// Production only (Part J): registering a Service Worker during
// `npm run dev` would let it intercept Next's own dev-mode asset
// requests — which are NOT content-hashed the way a real build's are
// and change on every save — causing exactly the confusing, stale-
// asset development experience this phase's own instructions warn
// against. In development, any Service Worker already controlling this
// origin (e.g. left over from an earlier `npm run build && npm start`
// on the same port) is actively unregistered instead, together with
// its caches, so switching back to `npm run dev` can never get stuck
// behind a stale production Service Worker.
//
// Phase 3 (offline shell) — also prefetches /offline's own route via
// Next's router. sw.js's install-time PRECACHE_URLS only re-fetches
// /offline's HTML document itself (content-hashed JS chunk filenames
// aren't knowable ahead of time by a hand-written Service Worker); the
// JS chunks that document's own enhanced client-side code depends on
// are only ever cached by sw.js's existing cache-first static-asset
// handler, and ONLY once the browser actually requests them. Without
// this line, nothing ever causes that request unless the owner
// happens to visit /offline directly while online — which they have
// no reason to do. router.prefetch() is what makes the browser issue
// that request after a single ordinary online visit to ANY page, so
// the shell's own JS is already cache-first-cached by the time it's
// ever actually needed. See the Phase 3 plan's own §3 for why a
// version bump alone does not achieve this.
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function ServiceWorkerRegistration() {
  const router = useRouter();

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker
          .getRegistrations()
          .then((registrations) => {
            for (const registration of registrations) {
              registration.unregister().catch(() => {});
            }
          })
          .catch(() => {});
      }
      if (typeof caches !== "undefined") {
        caches
          .keys()
          .then((keys) => Promise.all(keys.filter((key) => key.startsWith("sui-dhaga-shell-")).map((key) => caches.delete(key))))
          .catch(() => {});
      }
      return;
    }

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch((err) => {
        console.error("[pwa] service worker registration failed", err);
      });
    }

    // Independent of Service Worker support — a normal Next.js route
    // prefetch, which sw.js's own existing cache-first static-asset
    // handler then opportunistically caches as a side effect on a
    // browser that does have one. Harmless no-op on a browser with
    // neither.
    router.prefetch("/offline");
  }, [router]);

  return null;
}
