"use client";

import { useTransition } from "react";
import { PauseCircle, PlayCircle } from "lucide-react";
import { setShopActive } from "@/lib/tenancy/platform-actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";

// Suspend / restore, with a confirmation on the destructive direction
// only.
//
// Suspending locks a real business out of its own books, so it asks
// first. Restoring is the undo and asks nothing — a control that
// interrogates you on the way back out of a mistake just makes the
// mistake last longer.
export function ShopStateControl({ shopId, shopName, isActive }: { shopId: string; shopName: string; isActive: boolean }) {
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  function apply(next: boolean) {
    startTransition(async () => {
      await setShopActive(shopId, next);
      toast.success(
        next ? `${shopName} restored` : `${shopName} suspended`,
        next ? "Its staff can sign in again." : "Its staff can no longer sign in. Nothing was deleted.",
      );
    });
  }

  // Restoring is the undo and asks nothing — a control that
  // interrogates you on the way back out of a mistake only makes the
  // mistake last longer.
  if (!isActive) {
    return (
      <Button
        tone="console"
        variant="secondary"
        // The one bespoke colour left in the console: a green it shares
        // with no other button, because "this shop is working again" is
        // the only genuinely positive state the console reports.
        className="border-console-success/50 bg-transparent text-console-success hover:border-console-success hover:bg-console-success/10"
        onClick={() => apply(true)}
        disabled={pending}
      >
        <PlayCircle className="h-4 w-4" aria-hidden="true" />
        {pending ? "Saving…" : "Restore shop"}
      </Button>
    );
  }

  // Suspending locks a real business out of its own books, so it asks
  // first — and asks in the product's own voice, naming the shop and
  // the consequence, rather than in a browser chrome dialog whose only
  // affirmative label is "OK".
  return (
    <ConfirmDialog
      tone="console"
      destructive
      pending={pending}
      title={`Suspend ${shopName}?`}
      description={
        <>
          Its staff will not be able to sign in. No customer, order or measurement data is deleted, and you can
          restore the shop at any time.
        </>
      }
      confirmLabel="Suspend shop"
      onConfirm={() => apply(false)}
      trigger={
        <Button tone="console" variant="danger" disabled={pending}>
          <PauseCircle className="h-4 w-4" aria-hidden="true" />
          {pending ? "Saving…" : "Suspend shop"}
        </Button>
      }
    />
  );
}
