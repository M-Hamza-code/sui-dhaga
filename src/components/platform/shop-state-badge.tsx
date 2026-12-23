// Whether a shop is live, as a single glanceable mark.
//
// Success green for active, amber for suspended — the same two tokens
// the shop app already uses for "this is fine" and "this needs your
// attention", never a new colour. Suspension is deliberately amber and
// not red: it is a reversible administrative state, not a failure.
export function ShopStateBadge({ isActive }: { isActive: boolean }) {
  const [tone, label] = isActive
    ? ["border-console-success/40 bg-console-success/15 text-console-success", "Active"]
    : ["border-console-amber/40 bg-console-amber/15 text-console-amber", "Suspended"];

  return (
    <span className={`inline-flex flex-none items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11px] font-medium ${tone}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${isActive ? "bg-console-success" : "bg-console-amber"}`} />
      {label}
    </span>
  );
}
