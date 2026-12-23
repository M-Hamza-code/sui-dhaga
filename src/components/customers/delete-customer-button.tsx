"use client";

// Delete a customer.
//
// The confirmation is <ConfirmDialog>, not window.confirm(): this
// cascades to every one of the customer's orders, which is far too
// consequential to describe in a line of browser chrome whose
// affirmative button says "OK".
//
// A Server Action still does the work. The dialog cannot submit the
// form from inside a portal — it renders outside this <form> in the
// DOM — so the real submit button is kept here, hidden, and clicked on
// confirm. That keeps the action, its binding, and its progressive
// behaviour exactly as they were.
import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { en } from "@/lib/locale";
import { isBrowserOnline } from "@/lib/offline/online-status";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";

export function DeleteCustomerButton({
  action,
  customerName,
}: {
  action: (formData: FormData) => Promise<void>;
  customerName: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const [offline, setOffline] = useState(false);

  function confirmDelete() {
    // Deletion has no offline-queue path at all, unlike every other
    // mutation in this app — a submit while offline would otherwise
    // fail silently at the network layer. Best-effort guard, the same
    // caveat as every other isBrowserOnline() call site here.
    if (!isBrowserOnline()) {
      setOffline(true);
      toast.error("You are offline", en.profile.deleteCustomerOfflineMessage);
      return;
    }
    setOffline(false);
    formRef.current?.requestSubmit();
  }

  return (
    <form ref={formRef} action={action}>
      <ConfirmDialog
        destructive
        title={`Delete ${customerName}?`}
        description="Their orders and related records are removed too. They disappear from customer lists and search, but their own record is kept so their customer code is never reused."
        confirmLabel="Delete customer"
        onConfirm={confirmDelete}
        trigger={
          <Button type="button" variant="danger" size="sm">
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {en.profile.deleteCustomer}
          </Button>
        }
      />
      {offline && (
        <p role="alert" className="mt-2 text-xs text-ink">
          {en.profile.deleteCustomerOfflineMessage}
        </p>
      )}
    </form>
  );
}
