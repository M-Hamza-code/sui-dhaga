"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { RANGE_DAYS, type RangeKey } from "@/lib/tenancy/platform-analytics";

// The window every figure on the console is measured over.
//
// State lives in the URL, not in React: a range an operator chose is
// worth keeping across a refresh, and worth being able to send to
// someone else. The server reads the same `?range=` and recomputes, so
// there is one source of truth rather than a client copy that can drift
// from the numbers beside it.
export function RangeTabs({ active }: { active: RangeKey }) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  function select(range: RangeKey) {
    const next = new URLSearchParams(params?.toString() ?? "");
    next.set("range", range);
    startTransition(() => router.push(`/platform?${next}`, { scroll: false }));
  }

  return (
    <div
      role="group"
      aria-label="Time range"
      // Dimmed while the server recomputes, rather than swapped for a
      // spinner: the numbers are still the real previous answer, and
      // blanking them would be a worse lie than showing them stale for
      // 200ms.
      className={`flex rounded-md border border-console-line bg-console-surface p-0.5 transition-opacity ${pending ? "opacity-60" : ""}`}
    >
      {(Object.keys(RANGE_DAYS) as RangeKey[]).map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => select(key)}
          aria-pressed={key === active}
          className={`rounded px-3 py-1.5 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent ${
            key === active ? "bg-console-raised text-console-text" : "text-console-faint hover:text-console-muted"
          }`}
        >
          {RANGE_DAYS[key]}d
        </button>
      ))}
    </div>
  );
}
