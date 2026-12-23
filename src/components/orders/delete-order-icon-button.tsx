"use client";

// Step 56 (Issue 4) — Order Board's per-row delete action. Uses the
// project's existing/original delete icon style: lucide-react's Trash2
// (the standard trash/delete glyph), the first icon-library dependency
// this project adds — settings-menu.tsx's own GearIcon comment noted
// "the project has none" as of Step 51; asked for by name here (Trash2/
// SlidersHorizontal), so it's added rather than hand-approximated.
//
// Reuses useDeleteOrder (use-delete-order.ts) — the exact same Step 55
// local-first delete-order.ts's own comment: after a successful delete,
// this row's order is already gone from Dexie/Postgres; router.refresh()
// re-fetches the Order Board's own Server Component data so the row
// disappears in place, the same "re-fetch to reflect a local-first
// mutation" pattern order-status-form.tsx already established — no
// navigation away, unlike delete-order-button.tsx's Order Detail
// destination (there is no "detail page" concept to leave from here).
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useDeleteOrder } from "./use-delete-order";
import { en } from "@/lib/locale";

export function DeleteOrderIconButton({
  customerId,
  orderId,
  orderNumberDisplay,
}: {
  customerId: string;
  orderId: string;
  /** Already-formatted (formatOrderNumber) — used only in the confirmation prompt. */
  orderNumberDisplay: string;
}) {
  const router = useRouter();
  const { deleting, error, deleteOrder } = useDeleteOrder(customerId, orderId, orderNumberDisplay);

  return (
    <div className="flex items-center justify-end gap-1.5">
      {error && (
        <span role="alert" className="text-xs text-amber">
          {error}
        </span>
      )}
      <ConfirmDialog
        destructive
        pending={deleting}
        title={`Delete order ${orderNumberDisplay}?`}
        description="The order and its measurement snapshot are removed. The customer, and every other order of theirs, is untouched. This cannot be undone."
        confirmLabel={`Delete ${orderNumberDisplay}`}
        onConfirm={() => deleteOrder(() => router.refresh())}
        trigger={
          <button
            type="button"
            disabled={deleting}
            aria-label={en.orderBoard.deleteOrderAriaLabel}
            title={en.orderBoard.deleteOrderAriaLabel}
            className="flex h-8 w-8 flex-none items-center justify-center rounded-sm text-graphite/40 transition-colors duration-fast ease-out hover:bg-ink/5 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        }
      />
    </div>
  );
}
