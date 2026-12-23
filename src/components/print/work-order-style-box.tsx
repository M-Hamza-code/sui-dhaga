// Selected-style visual box for the Karigar Work Order print sheet
// (Step 22). Step 58 — shows the shop's actual design photo (the same
// public/design-images/ files the on-screen Order Form tiles use, see
// order-options.ts), replacing the text-only placeholder this box
// originally was.
//
// A category with no photo yet (Pancha, whose real images are still to be
// provided) renders as a LABEL-ONLY chip rather than an empty bordered
// square. An empty square on a printed Work Order reads as "this was
// supposed to show something and failed" — a labelled chip reads as what
// it is, the Karigar's own written instruction.
export function WorkOrderStyleBox({ label, imageSrc }: { label: string; imageSrc?: string }) {
  if (!imageSrc) {
    return (
      // max-w-full + break-words: the chip sizes to its own label, and
      // a long one (a shop naming a style descriptively rather than
      // "Pocket A") would otherwise push past the roll's printable
      // width, where the head simply never prints it. Wrapping costs a
      // line; overflowing costs the words.
      <div className="flex min-h-[26px] max-w-full flex-none items-center justify-center border-[1.5px] border-graphite px-2 py-1 text-center print:border-black">
        <span className="break-words font-nastaliq text-[13px] leading-snug text-graphite print:text-black">{label}</span>
      </div>
    );
  }

  return (
    <div className="flex w-[76px] flex-none flex-col items-center gap-1 text-center">
      <div className="flex h-[76px] w-[76px] flex-none items-center justify-center overflow-hidden border-[1.5px] border-graphite print:border-black">
        {/* eslint-disable-next-line @next/next/no-img-element -- fixed local /public asset, print output, not a remote/optimizable image */}
        {/* `print-photo` (globals.css, print media only) flattens the
            photo to high-contrast monochrome so it survives the thermal
            head's 1-bit dithering — on screen this class does nothing. */}
        <img src={imageSrc} alt="" className="print-photo h-full w-full object-cover" />
      </div>
      <div className="w-full break-words font-nastaliq text-[13px] leading-snug text-graphite print:text-black">{label}</div>
    </div>
  );
}
