"use client";

// Step 56 — the confirm+enqueue+sync sequence Delete Order always uses,
// extracted out of delete-order-button.tsx (Step 55) so the new compact
// Order Board icon button (delete-order-icon-button.tsx) can reuse the
// exact same local-first deletion logic instead of a second copy of it.
// Only WHAT HAPPENS AFTER a successful delete differs between the two
// call sites (navigate away vs. refresh in place), which is why this
// takes an `onDeleted` callback rather than deciding that itself.
//
// Still exactly the Step 55 mechanism, unchanged: enqueueDeleteOrder
// (Dexie write + DELETE_ORDER syncQueue item, one transaction) ->
// processSyncQueue() fire-and-forget. No second deletion mechanism.
import { useState } from "react";
import { enqueueDeleteOrder, processSyncQueue } from "@/lib/offline/sync-engine";
import { useToast } from "@/components/ui/toast";
import { en } from "@/lib/locale";

/**
 * The confirm step moved OUT of this hook and into the call sites,
 * which now wrap their button in <ConfirmDialog>.
 *
 * It had to: window.confirm() blocks synchronously and can be called
 * from anywhere, which is why it was convenient to bury in here. A real
 * dialog is a component — it has to be rendered, so the decision of
 * what the confirmation says belongs where the button is. The hook
 * keeps the part that was always its job: enqueue, sync, report.
 */
export function useDeleteOrder(customerId: string, orderId: string, orderNumberDisplay: string) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function deleteOrder(onDeleted: () => void) {
    setError(null);
    setDeleting(true);

    const result = await enqueueDeleteOrder(customerId, orderId);
    if (!result.queued) {
      const message = result.message ?? en.orderDetail.deleteOrderFailed;
      setError(message);
      setDeleting(false);
      toast.error("Order not deleted", message);
      return;
    }

    toast.success(`Order ${orderNumberDisplay} deleted`);

    // Fire-and-forget, same as every other local-first mutation in this
    // app — the deletion is already durable locally regardless of
    // whether this succeeds immediately, later, or not at all right now.
    processSyncQueue().catch(() => {});
    onDeleted();
  }

  return { deleting, error, deleteOrder };
}
