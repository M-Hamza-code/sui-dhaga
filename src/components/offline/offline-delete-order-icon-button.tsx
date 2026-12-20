"use client";

// Phase 4 (offline parity fix) — offline-safe equivalent of
// delete-order-icon-button.tsx. Reuses useDeleteOrder (use-delete-order.ts)
// completely unchanged — that hook was already 100% local-first
// (enqueueDeleteOrder + processSyncQueue, no network call inline). The
// ONLY reason the online button can't be reused directly here is that it
// calls useRouter()'s router.refresh() afterward, which doesn't apply to
// this shell's own pushState-based navigation — this component takes an
// onDeleted callback instead, same pattern order-board-view.tsx already
// uses for its own tab-change reload.
import { Trash2 } from "lucide-react";
import { useDeleteOrder } from "@/components/orders/use-delete-order";
import { en } from "@/lib/locale";

export function OfflineDeleteOrderIconButton({
  customerId,
  orderId,
  orderNumberDisplay,
  onDeleted,
}: {
  customerId: string;
  orderId: string;
  orderNumberDisplay: string;
  onDeleted: () => void;
}) {
  const { deleting, error, deleteOrder } = useDeleteOrder(customerId, orderId, orderNumberDisplay);

  function handleClick(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    deleteOrder(onDeleted);
  }

  return (
    <div className="flex items-center justify-end gap-1.5">
      {error && (
        <span role="alert" className="text-xs text-amber">
          {error}
        </span>
      )}
      <button
        type="button"
        onClick={handleClick}
        disabled={deleting}
        aria-label={en.orderBoard.deleteOrderAriaLabel}
        title={en.orderBoard.deleteOrderAriaLabel}
        className="flex h-8 w-8 flex-none items-center justify-center rounded-sm text-graphite/40 transition hover:bg-red-50 hover:text-red-700 focus:outline-none focus:ring-2 focus:ring-indigo focus:ring-offset-2 disabled:opacity-50"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
