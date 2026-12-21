import type { MeasurementMode, MeasurementSnapshot } from "@prisma/client";
import { KAMEEZ_FIELDS, SHALWAR_DECIMAL_FIELDS, SHALWAR_POCKET_FIELD } from "@/lib/measurement-fields";
import { COAT_FIELDS, WAISTCOAT_FIELDS } from "@/lib/coat-measurement-fields";
import { includesPrinceCoat, includesWaistcoat, type CoatGarmentSelectionLike } from "@/lib/coat-garment-selection";
import { toFractionDisplay } from "@/lib/fractions";
import { WORK_ORDER_UR } from "@/lib/work-order-style-labels";

// Print-oriented rendering of one MeasurementSnapshot for the Karigar
// Work Order (Step 22 — this component's only consumer). Reuses the
// exact same field list/Urdu glyphs (measurement-fields.ts) and
// fraction-glyph display (fractions.ts, Step 13) already used
// everywhere else in the app — no measurement storage/resolution logic
// lives here, only presentation. The one thing that changes for print is
// typeface: Nastaliq, not the on-screen Naskh (design brief §2: "Print
// headings... Noto Nastaliq Urdu"; the mockup's own print template uses
// Nastaliq for these same row labels too — see work-order-style-labels.ts).
// Numeric values stay Latin digits, wrapped in dir="ltr" so they render
// correctly inside the surrounding RTL document instead of being
// bidi-reordered. `snapshot` is null when neither an override nor a
// default snapshot exists (a legacy order with nothing recorded) — shown
// honestly, never invented.
export function MeasurementSnapshotPrintGrid({
  snapshot,
  mode = "KAMEEZ_SHALWAR",
  coatGarmentSelection = "BOTH",
}: {
  snapshot: MeasurementSnapshot | null;
  mode?: MeasurementMode;
  /** Measurement-group visibility fix — filters which of the two Coat/Waistcoat groups print, using this specific suit's own saved coatGarmentSelection (the caller already resolves a legacy NULL to "BOTH" — see order-print-data.ts). Only consulted when mode === "COAT"; ignored otherwise. No pricing of any kind is added here — this sheet stays exactly as money-free as it always was. */
  coatGarmentSelection?: CoatGarmentSelectionLike;
}) {
  if (!snapshot) {
    return (
      <p dir="rtl" className="font-nastaliq text-sm text-graphite/60 print:text-black">
        {WORK_ORDER_UR.measurementsNotAvailable}
      </p>
    );
  }

  if (mode === "COAT") {
    return (
      <div dir="rtl" className="grid grid-cols-2 gap-x-6 gap-y-1">
        {includesPrinceCoat(coatGarmentSelection) && <Group title={WORK_ORDER_UR.princeCoatHeading} fields={COAT_FIELDS} snapshot={snapshot} />}
        {includesWaistcoat(coatGarmentSelection) && <Group title={WORK_ORDER_UR.waistcoatHeading} fields={WAISTCOAT_FIELDS} snapshot={snapshot} />}
      </div>
    );
  }

  return (
    // gap-x-3, not gap-x-6: at 72mm the gutter was eating 6mm that the
    // two columns needed for their own labels.
    <div dir="rtl" className="grid grid-cols-2 gap-x-3 gap-y-1">
      <Group title={WORK_ORDER_UR.kameezHeading} fields={KAMEEZ_FIELDS} snapshot={snapshot} />
      <Group
        title={WORK_ORDER_UR.shalwarHeading}
        fields={SHALWAR_DECIMAL_FIELDS}
        pocketField={SHALWAR_POCKET_FIELD}
        snapshot={snapshot}
      />
    </div>
  );
}

function Group({
  title,
  fields,
  pocketField,
  snapshot,
}: {
  title: string;
  fields: readonly { key: keyof MeasurementSnapshot; ur: string; label: string }[];
  pocketField?: { key: keyof MeasurementSnapshot; ur: string; label: string };
  snapshot: MeasurementSnapshot;
}) {
  return (
    <div>
      <h4 className="font-nastaliq text-sm font-semibold text-graphite print:text-black">{title}</h4>
      <dl className="mt-0.5 border-t border-graphite pt-0.5 print:border-black">
        {fields.map((field) => (
          <Row key={field.key} ur={field.ur} value={formatDecimal(snapshot[field.key])} />
        ))}
        {pocketField && <Row ur={pocketField.ur} value={formatPocket(snapshot[pocketField.key])} />}
      </dl>
    </div>
  );
}

function Row({ ur, value }: { ur: string; value: string }) {
  return (
    // At 72mm each of these two columns is only ~34mm wide, and the
    // longer Urdu labels ("گھیرا تیار", "بازو کا گھیرا") need two lines.
    // A wrapped label used to push its own row taller than the one
    // beside it, so the two columns stopped lining up and the grid read
    // as crooked — most of why this sheet looked wrong on paper.
    //
    // Fixed with a uniform row height rather than by truncating: every
    // row is the same height whether its label wrapped or not, so the
    // two columns stay in step. Truncation was tried and is worse — a
    // clipped Urdu label is not a label, and the Karigar reads these.
    <div className="flex min-h-[30px] items-center justify-between gap-2">
      <span className="min-w-0 font-nastaliq text-[13px] leading-[1.15] text-graphite print:text-black">{ur}</span>
      {/* Step 36: bumped from text-xl (20px) to match the authoritative
          mockup's own work-order numeral size (26px) — the design brief
          §7a separately specifies "24pt minimum" for this exact value;
          20px was under both readings. 24px here keeps that floor while
          giving the label the few pixels it needed to stay on one line. */}
      <span
        dir="ltr"
        style={{ unicodeBidi: "isolate" }}
        className="shrink-0 tabular-nums text-[22px] font-semibold leading-none text-graphite print:text-black"
      >
        {value}
      </span>
    </div>
  );
}

function formatDecimal(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return toFractionDisplay(String(value));
}

function formatPocket(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return value ? WORK_ORDER_UR.yes : WORK_ORDER_UR.no;
}
