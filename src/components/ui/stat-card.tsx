import Link from "next/link";

// One glanceable number. Used across the Dashboard, the Order Board's
// header and the Customer Profile — presentation only; every value is
// already computed by the calling page's own queries.
//
// WHAT THE REDESIGN FIXED
// Four identical white boxes, each with a full border and the same type
// weight, gave a zero exactly as much presence as the one figure that
// mattered. "Rs. 0.00" rendered in near-black at 30px shouted louder
// than an overdue count, which is the opposite of useful.
//
// Three rules now carry the hierarchy, and nothing else:
//   - A zero RECEDES. It is the absence of work; it should read as
//     settled, not as a headline.
//   - Colour is earned, never decorative. Amber appears only on a
//     non-zero attention figure, success only on a non-zero positive
//     one. A quiet panel means a quiet day, at a glance.
//   - A linked card says so. It carries a hairline accent on the edge
//     that thickens on hover, instead of relying on the cursor alone.
//
// The public shape (label / value / tone / href) is unchanged, so every
// existing call site renders the better card without edits.
export function StatCard({
  label,
  value,
  tone = "neutral",
  href,
  footnote,
}: {
  label: string;
  value: string | number;
  tone?: "neutral" | "attention" | "positive";
  href?: string;
  /**
   * One quiet line under the number, for the figure that qualifies it —
   * "Rs. 12,400 booked" under a count of orders taken. Always below the
   * value, never beside it: a number with a second number on the same
   * line stops being glanceable, which is this card's whole job.
   */
  footnote?: string;
}) {
  // A money string formats as "Rs. 0.00", so a plain `value === 0`
  // check would miss exactly the figure most often zero.
  const isZero = value === 0 || value === "0" || /^[^\d]*0(?:[.,]0+)?$/.test(String(value));

  const valueClass = isZero
    ? "text-graphite/25"
    : tone === "attention"
      ? "text-amber"
      : tone === "positive"
        ? "text-success"
        : "text-graphite";

  // The accent only exists where it means something: an attention or
  // positive figure that is actually non-zero.
  const accentClass =
    isZero || tone === "neutral" ? "bg-transparent" : tone === "attention" ? "bg-amber" : "bg-success";

  const content = (
    <>
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-[3px] ${accentClass}`} />
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-graphite/45">{label}</p>
      <p className={`mt-2 whitespace-nowrap text-[26px] font-semibold leading-none tracking-tight tabular-nums sm:text-[30px] ${valueClass}`}>
        {value}
      </p>
      {footnote && <p className="mt-1.5 truncate text-xs tabular-nums text-graphite/50">{footnote}</p>}
    </>
  );

  const base = "relative block overflow-hidden rounded-sm border bg-card px-4 py-4";

  if (href) {
    return (
      <Link
        href={href}
        className={`${base} border-rule/70 transition hover:border-indigo/45 hover:shadow-[0_1px_3px_rgba(43,39,36,0.07)] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1`}
      >
        {content}
      </Link>
    );
  }

  return <div className={`${base} border-rule/70`}>{content}</div>;
}
