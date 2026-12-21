"use client";

import { useState } from "react";
import { printSlipsThermally } from "@/lib/print/slip-raster";

// "Print on thermal printer" — the ESC/POS path, alongside (not instead
// of) the existing browser Print button.
//
// Both buttons stay. The browser one still works with any printer the
// laptop has and is the fallback if the thermal service is misconfigured;
// this one talks to the BC-86AC in its own language and is the one that
// cannot produce a blank feed, because the job it sends contains no page
// to leave blank.
//
// Status is shown inline rather than through a toast: the shop is
// printing a physical thing, and "did that work?" needs an answer next to
// the button that caused it, not in a corner that may already have
// faded.
export function ThermalPrintButton({ label = "Print on thermal printer" }: { label?: string }) {
  const [state, setState] = useState<"idle" | "printing">("idle");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function print() {
    setState("printing");
    setMessage(null);
    try {
      const result = await printSlipsThermally();
      setMessage(
        result.ok
          ? { ok: true, text: `Sent ${result.slips} slip${result.slips === 1 ? "" : "s"} to the printer.` }
          : { ok: false, text: [result.error, result.detail].filter(Boolean).join(" — ") || "Printing failed." },
      );
    } catch (error) {
      // A rasterisation failure (missing slips, no canvas context) lands
      // here; a printer/spooler failure comes back as result.ok === false
      // above. Both are shown verbatim — a vague "something went wrong"
      // on a shop counter costs someone a phone call.
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Could not prepare the slips for printing." });
    } finally {
      setState("idle");
    }
  }

  return (
    <div className="flex flex-col items-end gap-1.5 print:hidden">
      <button
        type="button"
        onClick={print}
        disabled={state === "printing"}
        className="rounded-sm border border-indigo px-4 py-2 text-sm text-indigo transition hover:bg-indigo hover:text-white focus:outline-none focus:ring-2 focus:ring-indigo focus:ring-offset-2 disabled:opacity-60"
      >
        {state === "printing" ? "Printing…" : label}
      </button>
      {message && (
        <p role="status" className={`max-w-sm text-right text-xs ${message.ok ? "text-graphite/70" : "text-red-700"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
