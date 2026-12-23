"use client";

import { useTransition } from "react";
import { setShopActive } from "@/lib/tenancy/platform-actions";

// Suspend / restore, with a confirmation on the destructive direction
// only.
//
// Suspending locks a real business out of its own books, so it asks
// first. Restoring is the undo and asks nothing — a control that
// interrogates you on the way back out of a mistake just makes the
// mistake last longer.
export function ShopStateControl({ shopId, shopName, isActive }: { shopId: string; shopName: string; isActive: boolean }) {
  const [pending, startTransition] = useTransition();

  function toggle() {
    if (isActive) {
      const confirmed = window.confirm(
        `Suspend ${shopName}?\n\nIts staff will not be able to sign in. No customer, order or measurement data is deleted, and you can restore the shop at any time.`,
      );
      if (!confirmed) return;
    }
    startTransition(() => setShopActive(shopId, !isActive));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      className={
        isActive
          ? "rounded-sm border border-console-amber/40 px-4 py-2 text-sm font-medium text-console-amber transition hover:bg-console-amber/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-console-amber disabled:cursor-not-allowed disabled:opacity-50"
          : "rounded-sm border border-console-success/50 px-4 py-2 text-sm font-medium text-console-success transition hover:bg-console-success/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-console-success disabled:cursor-not-allowed disabled:opacity-50"
      }
    >
      {pending ? "Saving…" : isActive ? "Suspend shop" : "Restore shop"}
    </button>
  );
}
