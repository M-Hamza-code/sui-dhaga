"use client";

// Phase 3 (offline shell), Group 4 — the offline shell's own internal
// navigation, deliberately NOT next/navigation's router and NOT a plain
// <a href>. Both of those trigger a real network request for the target
// URL (a Next.js soft navigation still needs to fetch that route's
// server-rendered payload; a hard navigation needs the Service Worker to
// intercept and fail over again) — correct and already relied upon for
// the "just saved, going to the next real page" moment (see navigate.ts),
// but wrong for moving BETWEEN already-rendered offline views, where
// requirement #6 ("Navigation: move between these screens without
// requiring network requests") means no request should happen at all.
//
// `navigate(path)` instead calls history.pushState — updates the
// browser's own address bar/back-stack with no network involved — and
// offline-shell.tsx listens for the resulting (and the browser's own
// back/forward-triggered) popstate to re-render the matching view. A
// plain React Context, not next/navigation's router, so every offline
// view (and the shared ShellLink below) can reach it without prop-
// drilling through every intermediate component.
import { createContext, useContext } from "react";

export const OfflineNavContext = createContext<(path: string) => void>(() => {});

export function useOfflineNavigate(): (path: string) => void {
  return useContext(OfflineNavContext);
}
