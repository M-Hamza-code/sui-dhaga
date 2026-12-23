// The bordered panel with a small-caps title, used for the Order Form's
// sections, the Customer Profile's lists, the Dashboard's recent
// activity, and Settings' fieldsets.
//
// WHAT THE REDESIGN FIXED
// The title was ink red, uppercase and bold — the single most dated
// thing in the interface, and a misuse of the palette's most emphatic
// colour on a label that is only ever scaffolding. Ink is for headings
// the reader is meant to ACT on; a panel title just says where you are.
// It is graphite now, and the panel earns its separation from a
// hairline rule rather than from colour.
//
// The API is unchanged (id / title / action / children), so every call
// site picks this up without edits. `id` and the scroll margin still
// exist for the Order Form's sticky section nav; with no id they are a
// complete no-op, exactly as before.
export function SectionCard({
  id,
  title,
  action,
  children,
}: {
  id?: string;
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div id={id} className="scroll-mt-20 overflow-hidden rounded-sm border border-rule/70 bg-card shadow-[0_1px_2px_rgba(43,39,36,0.04)]">
      <div className="flex items-center justify-between gap-3 border-b border-rule/60 px-5 py-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-graphite/55">{title}</h2>
        {action}
      </div>
      <div className="px-5 py-4">{children}</div>
    </div>
  );
}
