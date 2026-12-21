/**
 * Attribute marking a rendered Work Order slip element as rasterisable by
 * the ESC/POS path (print/slip-raster.ts finds slips by querying for it).
 *
 * Its own module, rather than living in slip-raster.ts, because that file
 * is "use client" — a Server Component rendering the slips must be able
 * to name this attribute without pulling the browser-only rasteriser into
 * the server bundle.
 *
 * Inert for the ordinary browser-print path: it is a plain data
 * attribute, styled by nothing and read by nothing else.
 */
export const SLIP_RASTER_ATTR = "data-thermal-slip";
