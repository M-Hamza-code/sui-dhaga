// The header an offline device uses to declare which shop a queued
// operation was captured under.
//
// Shared by the sync engine (which sets it) and resolveShopScope (which
// checks it), so the two can never disagree about the spelling.
//
// This value is NEVER the tenant. The tenant is always the signed
// session's own shopId. This header only answers a different question:
// "was this operation composed against the same shop the sender is now
// signed in to?" A mismatch means the device was re-pointed at another
// shop while work was still queued locally, and the operation must be
// refused rather than applied to whichever shop happens to be current.
export const SHOP_SCOPE_HEADER = "x-sui-dhaga-shop";
