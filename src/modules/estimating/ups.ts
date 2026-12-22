import type { ItemComponent } from './types';

/** Pieces that fit on a sheet (best of both orientations), margins included. */
export function calcUps(sheet: { h: number; w: number }, piece: { h: number; w: number }, bleed: number): number {
  const ph = piece.h + 2 * bleed;
  const pw = piece.w + 2 * bleed;
  if (!(sheet.h > 0 && sheet.w > 0 && ph > 0 && pw > 0)) return 1;
  const a = Math.floor(sheet.w / pw) * Math.floor(sheet.h / ph);
  const b = Math.floor(sheet.w / ph) * Math.floor(sheet.h / pw);
  return Math.max(1, a, b);
}

/**
 * The one number of ups of a component, used everywhere (list, operation window, prices, work order):
 * what was typed by hand, otherwise the layout of the open format on the print sheet.
 */
export function componentUps(c: ItemComponent): number {
  if (c.upsManual) return Math.max(1, Math.round(c.ups) || 1);
  const sheet = c.printSize;
  if (!(sheet?.h > 0 && sheet?.w > 0 && c.open?.h > 0 && c.open?.w > 0)) return Math.max(1, Math.round(c.ups) || 1);
  return calcUps(sheet, c.open, c.bleed ? c.bleedIn : 0);
}

/** The component with its ups, and its operations' ups, brought to the one number (operations counted on press sheets divide by it). */
export function stampUps(c: ItemComponent): ItemComponent {
  const u = componentUps(c);
  const same = c.ups === u && c.operations.every((o) => o.ups === u);
  return same ? c : { ...c, ups: u, operations: c.operations.map((o) => (o.ups === u ? o : { ...o, ups: u })) };
}

export const stampedComponents = (list: ItemComponent[] | undefined): ItemComponent[] => (list ?? []).map(stampUps);
