import { DesignOptionCategory, type Prisma } from "@prisma/client";

// What a brand-new shop starts with.
//
// DesignOption is per shop (see schema.prisma), so a shop created from
// the console needs its own copy of the catalogue or its order form
// opens with three empty style pickers. This is the one definition of
// that starting catalogue, shared by prisma/seed.ts and the console's
// createShop action — two copies would drift, and the drift would only
// show up as a shop whose printed slips are missing a style.
//
// Codes are the stable key: order-options.ts's DESIGN_OPTION_IMAGES maps
// each one to its design photo, and a historical order's FK points at a
// row with this code. Never rename an existing code — only add.

export interface DesignOptionSeed {
  category: DesignOptionCategory;
  code: string;
  label: string;
  sortOrder: number;
}

export const DEFAULT_DESIGN_OPTIONS: readonly DesignOptionSeed[] = [
  { category: DesignOptionCategory.POCKET, code: "POCKET_A", label: "Pocket A", sortOrder: 1 },
  { category: DesignOptionCategory.POCKET, code: "POCKET_B", label: "Pocket B", sortOrder: 2 },
  { category: DesignOptionCategory.POCKET, code: "POCKET_C", label: "Pocket C", sortOrder: 3 },
  { category: DesignOptionCategory.POCKET, code: "POCKET_D", label: "Pocket D", sortOrder: 4 },
  { category: DesignOptionCategory.POCKET, code: "POCKET_E", label: "Side Pocket", sortOrder: 5 },

  { category: DesignOptionCategory.PATTI, code: "PATTI_A", label: "Chourous Patti", sortOrder: 1 },
  { category: DesignOptionCategory.PATTI, code: "PATTI_B", label: "Nok Daar Patti", sortOrder: 2 },
  { category: DesignOptionCategory.PATTI, code: "PATTI_C", label: "Fold Patti", sortOrder: 3 },

  // Pancha STYLE (the shalwar cuff pattern), distinct from the numeric
  // Measurement.pancha cuff width. No photos yet — StyleTile and
  // WorkOrderStyleBox both render a label-only tile when there is none.
  { category: DesignOptionCategory.PANCHA, code: "PANCHA_A", label: "Sada Pancha", sortOrder: 1 },
  { category: DesignOptionCategory.PANCHA, code: "PANCHA_B", label: "Jaali Pancha", sortOrder: 2 },
  { category: DesignOptionCategory.PANCHA, code: "PANCHA_C", label: "Kanta Pancha", sortOrder: 3 },
  { category: DesignOptionCategory.PANCHA, code: "PANCHA_D", label: "Doora Pancha", sortOrder: 4 },
];

/**
 * Gives one shop its starting design-option catalogue.
 *
 * Upserts rather than creates, so re-running it against an existing
 * shop (the seed's own re-run path) refreshes labels and ordering
 * without duplicating rows or disturbing any option the shop has since
 * added of its own.
 *
 * Takes a transaction client so the console can provision the shop, its
 * admin and this catalogue atomically.
 */
export async function seedDesignOptionsForShop(
  tx: Prisma.TransactionClient,
  shopId: string,
): Promise<number> {
  for (const option of DEFAULT_DESIGN_OPTIONS) {
    await tx.designOption.upsert({
      where: { shopId_category_code: { shopId, category: option.category, code: option.code } },
      update: { label: option.label, sortOrder: option.sortOrder },
      create: { shopId, ...option },
    });
  }
  return DEFAULT_DESIGN_OPTIONS.length;
}
