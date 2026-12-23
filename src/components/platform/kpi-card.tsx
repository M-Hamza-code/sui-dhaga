import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { Delta } from "@/lib/tenancy/platform-analytics";

// A headline figure with what it is up or down against.
//
// A number on its own is almost never useful to an operator — "41
// orders" only means something next to last period's 32. The delta is
// the point; the figure is the context.
//
// Direction is never assumed to be good. `goodWhenUp` says which way is
// healthy, because for most figures here up is good, and the moment one
// is added where it isn't (refunds, suspensions) a green arrow pointing
// the wrong way would actively mislead.
export function KpiCard({
  label,
  value,
  delta,
  goodWhenUp = true,
  rangeLabel,
  footnote,
}: {
  label: string;
  value: string;
  /** Omitted for figures that have no previous period to compare against — see `footnote`. */
  delta?: Delta;
  goodWhenUp?: boolean;
  rangeLabel: string;
  /**
   * Replaces the delta row entirely. For a figure that is a running
   * total rather than a windowed one — money owed, say — there is no
   * previous period, and rendering "0.0% vs previous 30 days" would be
   * a comparison that was never made.
   */
  footnote?: string;
}) {
  if (!delta) {
    return (
      <div className="group rounded-lg border border-console-line bg-console-surface px-5 py-4 transition hover:border-console-edge">
        <p className="text-xs font-medium text-console-faint">{label}</p>
        <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-console-text">{value}</p>
        <p className="mt-2.5 truncate text-xs text-console-faint">{footnote ?? "\u00A0"}</p>
      </div>
    );
  }

  const change = delta.percent;
  const flat = change === null || Math.abs(change) < 0.5;
  const up = (change ?? 0) > 0;
  const good = up === goodWhenUp;

  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  const toneClass = flat ? "text-console-faint" : good ? "text-console-success" : "text-console-amber";

  return (
    <div className="group rounded-lg border border-console-line bg-console-surface px-5 py-4 transition hover:border-console-edge">
      <p className="text-xs font-medium text-console-faint">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-console-text">{value}</p>

      <div className="mt-2.5 flex items-center gap-1.5">
        <span className={`inline-flex items-center gap-0.5 text-xs font-medium tabular-nums ${toneClass}`}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {change === null ? "new" : `${Math.abs(change).toFixed(change >= 100 ? 0 : 1)}%`}
        </span>
        <span className="truncate text-xs text-console-faint">vs previous {rangeLabel}</span>
      </div>
    </div>
  );
}
