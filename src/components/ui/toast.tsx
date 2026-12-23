"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import * as RadixToast from "@radix-ui/react-toast";
import { AlertTriangle, Check, X } from "lucide-react";
import { cn } from "@/lib/cn";

// Action feedback.
//
// Until now the app told you something had happened in exactly three
// ways: a full page navigation, a ?success= query param that survived
// until you noticed it, or nothing at all. "Nothing at all" covered
// most of it — marking an order Ready, deleting one, saving a logo, a
// queued change syncing. On a shop counter, silence after a tap is
// indistinguishable from a tap that did not register, which is how you
// get the same order marked Ready three times.
//
// Built on @radix-ui/react-toast because the parts that make a toast
// usable are the ones nobody implements by hand: it announces itself to
// a screen reader without stealing focus, it pauses its own timer while
// the pointer is over it or the window is in the background, and
// swipe-to-dismiss works on the phones the shop actually uses.

type Tone = "success" | "error";

interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: Tone;
}

interface ToastApi {
  /** Confirm something happened. Keep the title to a few words — it is read at a glance, mid-task. */
  success: (title: string, description?: string) => void;
  /** Report something that did not. Stays twice as long: a failure the reader misses is a failure they never learn about. */
  error: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/**
 * Read the toast API.
 *
 * Returns a no-op outside the provider rather than throwing. Several of
 * these components also render inside the offline shell and the print
 * routes, which mount their own trees — a missing toast is a missing
 * nicety, not a reason to take the screen down.
 */
export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  return context ?? NOOP;
}

const NOOP: ToastApi = { success: () => {}, error: () => {} };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const push = useCallback((tone: Tone, title: string, description?: string) => {
    // Date.now() would collide when two land in the same millisecond,
    // which is exactly what a bulk action does.
    setItems((current) => [...current, { id: nextId(), title, description, tone }]);
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, description) => push("success", title, description),
      error: (title, description) => push("error", title, description),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      <RadixToast.Provider swipeDirection="right" duration={4000}>
        {children}

        {items.map((item) => (
          <RadixToast.Root
            key={item.id}
            duration={item.tone === "error" ? 8000 : 4000}
            onOpenChange={(open) => {
              if (!open) setItems((current) => current.filter((i) => i.id !== item.id));
            }}
            className={cn(
              "flex items-start gap-3 rounded-md border bg-card p-3.5 shadow-md",
              "data-[state=open]:animate-fade-up",
              "data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=cancel]:translate-x-0",
              item.tone === "error" ? "border-ink/30" : "border-rule",
            )}
          >
            <span
              className={cn(
                "mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full",
                item.tone === "error" ? "bg-ink/10 text-ink" : "bg-success/15 text-success",
              )}
            >
              {item.tone === "error" ? (
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Check className="h-3 w-3" aria-hidden="true" />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <RadixToast.Title className="text-sm font-medium text-graphite">{item.title}</RadixToast.Title>
              {item.description && (
                <RadixToast.Description className="mt-0.5 text-xs leading-relaxed text-graphite/60">
                  {item.description}
                </RadixToast.Description>
              )}
            </div>

            <RadixToast.Close
              aria-label="Dismiss"
              className="flex-none rounded-sm p-0.5 text-graphite/30 transition-colors duration-fast ease-out hover:bg-graphite/5 hover:text-graphite focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </RadixToast.Close>
          </RadixToast.Root>
        ))}

        {/* Bottom-right, above the viewport edge. Not top-centre: the
            app's own page headers live up there, and a toast that
            covers the thing you just acted on defeats the point.
            `print:hidden` because a work slip must never carry a
            transient UI message onto paper. */}
        <RadixToast.Viewport className="fixed bottom-4 right-4 z-[60] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 outline-none print:hidden" />
      </RadixToast.Provider>
    </ToastContext.Provider>
  );
}

let counter = 0;
function nextId(): number {
  counter += 1;
  return counter;
}
