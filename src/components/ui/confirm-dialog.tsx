"use client";

import { useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

// Confirmation, as a real dialog.
//
// This replaces window.confirm(), which the app used for suspending a
// shop, deleting an order and removing a logo — three of the few
// genuinely irreversible things it can do. A native confirm is the
// wrong instrument for all of them:
//
//   - It is rendered by the browser, so it looks like the operating
//     system rather than like this product, which is exactly the moment
//     a person's confidence in the software matters most.
//   - It cannot carry formatting, so the consequence has to be crammed
//     into one unstyled paragraph with no way to emphasise the part
//     that matters.
//   - It blocks the main thread, and its "OK" is labelled OK no matter
//     what it is about to do. A button that says "Delete order #412" is
//     a different promise from one that says OK.
//
// Built on @radix-ui/react-dialog rather than by hand because the hard
// parts of a modal are invisible: trapping focus inside it, restoring
// focus to the trigger on close, marking the rest of the page
// aria-hidden, locking body scroll without the layout shifting, and
// closing on Escape. Hand-rolled modals get the visible part right and
// those wrong.

type Tone = "app" | "console";

const SURFACE: Record<Tone, string> = {
  app: "border-rule bg-card",
  console: "border-console-edge bg-console-surface",
};

const TITLE: Record<Tone, string> = {
  app: "text-graphite",
  console: "text-console-text",
};

const BODY: Record<Tone, string> = {
  app: "text-graphite/70",
  console: "text-console-muted",
};

const BADGE: Record<Tone, string> = {
  app: "bg-ink/10 text-ink",
  console: "bg-console-amber/15 text-console-amber",
};

export function ConfirmDialog({
  trigger,
  title,
  description,
  /** The affirmative button's label. Name the ACTION — never "OK". */
  confirmLabel,
  cancelLabel = "Cancel",
  /** Destructive styling and an icon. Off by default: most confirmations are not. */
  destructive = false,
  pending = false,
  tone = "app",
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  pending?: boolean;
  tone?: Tone;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay
          className={cn(
            "fixed inset-0 z-50 backdrop-blur-[2px] data-[state=open]:animate-fade-up",
            tone === "console" ? "bg-black/60" : "bg-graphite/40",
          )}
        />
        <Dialog.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2",
            "rounded-lg border p-6 shadow-lg",
            SURFACE[tone],
            "focus:outline-none data-[state=open]:animate-fade-up",
          )}
        >
          <div className="flex items-start gap-3.5">
            {destructive && (
              <span className={cn("mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-full", BADGE[tone])}>
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <Dialog.Title className={cn("text-base font-semibold tracking-tight", TITLE[tone])}>{title}</Dialog.Title>
              <Dialog.Description asChild>
                <div className={cn("mt-1.5 text-sm leading-relaxed", BODY[tone])}>{description}</div>
              </Dialog.Description>
            </div>
          </div>

          {/* Confirm on the right, where the eye finishes. Cancel is a
              real, equally reachable button rather than a link — backing
              out of a destructive action must never be the fiddly one. */}
          <div className="mt-6 flex justify-end gap-2.5">
            <Dialog.Close asChild>
              <Button variant="secondary" size="sm" tone={tone}>
                {cancelLabel}
              </Button>
            </Dialog.Close>
            <Button
              variant={destructive ? "danger" : "primary"}
              size="sm"
              tone={tone}
              disabled={pending}
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              {confirmLabel}
            </Button>
          </div>

          <Dialog.Close asChild>
            <button
              type="button"
              aria-label="Close"
              className={cn(
                "absolute right-3 top-3 rounded-sm p-1 transition-colors duration-fast ease-out focus:outline-none focus-visible:ring-2",
                tone === "console"
                  ? "text-console-faint hover:bg-console-raised hover:text-console-text focus-visible:ring-console-accent"
                  : "text-graphite/35 hover:bg-graphite/5 hover:text-graphite focus-visible:ring-indigo",
              )}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
