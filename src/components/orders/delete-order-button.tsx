"use client";

// Step 55 — Part 2: Delete Order. Local-first, same established shape as
// every other order mutation in this app. Step 56 — the actual
// confirm+enqueue+sync sequence now lives in useDeleteOrder
// (use-delete-order.ts), shared with the new Order Board icon button
// (delete-order-icon-button.tsx); this component only owns what happens
// AFTER a successful delete (navigate to the customer profile) and its
// own text-button presentation — both unchanged from Step 55.
//
// Rule A (never delete the customer, never touch a different order) is
// enforced by construction, not by anything in this component: `orderId`
// is the one specific order this button was rendered for.
//
// The confirmation is now <ConfirmDialog> (Radix) rather than
// window.confirm(). The original note here read "no existing
// Dialog/Modal component exists in this project" — one does now, and
// every destructive action in the app shares it, so the prompt can name
// the order and the consequence instead of asking "OK?" in browser
// chrome.
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { navigateAfterLocalSave } from "@/lib/offline/navigate";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useDeleteOrder } from "./use-delete-order";
import { en } from "@/lib/locale";

export function DeleteOrderButton({
  customerId,
  orderId,
  orderNumberDisplay,
}: {
  customerId: string;
  orderId: string;
  /** Already-formatted (formatOrderNumber) — used only in the confirmation prompt, never re-derived here. */
  orderNumberDisplay: string;
}) {
  const router = useRouter();
  const { deleting, error, deleteOrder } = useDeleteOrder(customerId, orderId, orderNumberDisplay);

  function handleClick() {
    // This order's own detail page can no longer be shown — the order
    // that page is FOR was just deleted. The customer profile is the
    // correct landing spot: still exists, still shows its other orders
    // (per Part 2's own example), and already has PendingOrdersNotice/
    // OrderHistoryStatus wired up for exactly this kind of local-first
    // reconciliation.
    deleteOrder(() => navigateAfterLocalSave(router, `/customers/${customerId}`));
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <ConfirmDialog
        destructive
        pending={deleting}
        title={`Delete order ${orderNumberDisplay}?`}
        description="The order and its measurement snapshot are removed. The customer, and every other order of theirs, is untouched. This cannot be undone."
        confirmLabel={`Delete ${orderNumberDisplay}`}
        onConfirm={handleClick}
        trigger={
          <Button variant="danger" disabled={deleting}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {deleting ? en.orderDetail.deletingOrder : en.orderDetail.deleteOrderLinkLabel}
          </Button>
        }
      />
      {error && (
        <p role="alert" className="text-xs text-amber">
          {error}
        </p>
      )}
    </div>
  );
}
