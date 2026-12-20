"use client";

// Phase 4 (offline parity fix) — Restore is a genuinely server-only,
// whole-database operation: src/lib/restore/* is admin-gated
// (requireAdminSession), uploads a backup file to disk, and deliberately
// rebuilds its restore plan fresh from that file at apply time rather
// than trusting anything the client echoes back (anti-tampering/anti-
// staleness design — see restore-actions.ts's own header comment). It
// also bumps ShopSettings.restoreGeneration, a counter every other
// offline device's own sync depends on to know it needs to reconcile.
// There is no local equivalent of "the whole database" to restore into —
// this is a real technical limitation, not a scope choice.
//
// Per the explicit instruction "never silently claim server-dependent
// restore is offline": this route used to fall through to the generic
// "you're offline" fallback card, which looks identical to "this page
// was never cached". This says plainly why it's unavailable instead.
import { en } from "@/lib/locale";

export function RestoreUnavailableView() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 text-center">
      <div className="w-full max-w-sm rounded-sm border border-rule bg-card p-8 shadow-sm">
        <h1 className="text-lg font-semibold text-graphite">{en.settings.restoreUnavailableHeading}</h1>
        <p className="mt-2 text-sm text-graphite/70">{en.settings.restoreUnavailableBody}</p>
      </div>
    </main>
  );
}
