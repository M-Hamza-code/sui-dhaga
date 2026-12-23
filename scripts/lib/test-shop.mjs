// The shop that test fixtures belong to.
//
// Multi-tenancy made shopId required on every tenant-owned row, which
// means every fixture a test builds has to name a shop. Rather than
// have ~90 create() calls each invent one, they all resolve the same
// shop through here.
//
// Deliberately resolves the shop the multi-tenancy migration itself
// created ("sui-dhaga") rather than making a fresh one per test: the
// isolated test database is reset between runs, and a test asserting
// "this customer appears in the list" wants to be in the same shop as
// the session it signs in with, which is seeded against that slug too.
//
// For tests that need a SECOND shop to prove isolation, create one
// directly — see test-upgrade-multi-tenant-isolation.mjs. This helper
// is only for the ordinary single-shop fixture case.

const DEFAULT_SLUG = "sui-dhaga";

let cached = null;

/**
 * Returns the id of the test database's default shop, creating it if
 * the database was built from a bare schema push rather than through
 * the migrations.
 *
 * Cached per process: it is the same row for every fixture in a run,
 * and tests build a lot of fixtures.
 */
export async function getTestShopId(prisma) {
  if (cached) return cached;

  const existing = await prisma.shop.findUnique({ where: { slug: DEFAULT_SLUG }, select: { id: true } });
  if (existing) {
    cached = existing.id;
    return cached;
  }

  const created = await prisma.shop.create({
    data: { slug: DEFAULT_SLUG, codePrefix: "SD", name: "Sui Dhaga" },
    select: { id: true },
  });
  cached = created.id;
  return cached;
}
