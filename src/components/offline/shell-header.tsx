"use client";

// Phase 3 (offline shell), Group 4 — the offline shell's own back-link
// bar, visually matching src/components/page-header.tsx's existing
// "← Back" bar, but built on ShellLink (pushState) instead of next/link
// — see offline-nav-context.tsx's own comment for why a real <Link>
// can't be reused for in-shell navigation.
import { ShellLink } from "./shell-link";

export function ShellHeader({ backTo, backLabel }: { backTo?: string; backLabel?: string }) {
  if (!backTo) return null;
  return (
    <div className="border-b border-rule/70 bg-card/50 px-6 py-2.5">
      <ShellLink to={backTo} className="inline-flex items-center gap-1.5 text-sm text-graphite/70 hover:text-ink hover:no-underline">
        <span aria-hidden="true">←</span>
        {backLabel ?? "Back"}
      </ShellLink>
    </div>
  );
}
