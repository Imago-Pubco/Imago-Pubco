import type { SigBlock, SigDesign, SigSection, SigSlot } from './types.ts';

let n = 0;
const sid = () => `s${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 4)}`;

export const MAX_COLS = 3;

export function newSection(columns: 1 | 2 | 3 = 1, cols?: SigBlock[][]): SigSection {
  return { id: sid(), columns, widths: columns === 1 ? [] : columns === 2 ? [140] : [140, 140], cols: Array.from({ length: columns }, (_, i) => cols?.[i] ?? []) };
}

/** The sections of a design; old designs (columns / left / right / footer) are turned into sections. */
export function sectionsOf(d: SigDesign): SigSection[] {
  if (d.sections) return d.sections.map(fit);
  const main: SigSection = d.columns === 2
    ? { id: 'main', columns: 2, widths: [d.leftWidth || 140], cols: [d.left, d.right] }
    : { id: 'main', columns: 1, widths: [], cols: [d.left] };
  return [main, { id: 'footer', columns: 1, widths: [], cols: [d.footer] }];
}

/** Makes sure `cols` and `widths` match `columns`. */
function fit(s: SigSection): SigSection {
  const cols = Array.from({ length: s.columns }, (_, i) => s.cols[i] ?? []);
  const widths = Array.from({ length: s.columns - 1 }, (_, i) => s.widths?.[i] ?? 140);
  return { ...s, cols, widths };
}

/** A design stored with sections (legacy arrays kept empty). */
export function withSections(d: SigDesign, sections: SigSection[]): SigDesign {
  return { ...d, sections, columns: 1, left: [], right: [], footer: [] };
}

export const slotId = (sectionId: string, col: number): SigSlot => `${sectionId}:${col}`;
export function parseSlot(slot: SigSlot): { section: string; col: number } {
  const i = slot.lastIndexOf(':');
  return { section: slot.slice(0, i), col: Number(slot.slice(i + 1)) || 0 };
}

export function slotBlocks(d: SigDesign, slot: SigSlot): SigBlock[] {
  const { section, col } = parseSlot(slot);
  return sectionsOf(d).find((s) => s.id === section)?.cols[col] ?? [];
}

export function allSlots(d: SigDesign): SigSlot[] {
  return sectionsOf(d).flatMap((s) => s.cols.map((_, i) => slotId(s.id, i)));
}

export function findBlock(d: SigDesign, id: string): { slot: SigSlot; index: number; block: SigBlock } | null {
  for (const s of sectionsOf(d))
    for (let c = 0; c < s.cols.length; c++) {
      const index = s.cols[c].findIndex((b) => b.id === id);
      if (index >= 0) return { slot: slotId(s.id, c), index, block: s.cols[c][index] };
    }
  return null;
}

/** Replaces the blocks of one slot. */
export function setSlotBlocks(d: SigDesign, slot: SigSlot, blocks: SigBlock[]): SigDesign {
  const { section, col } = parseSlot(slot);
  return withSections(d, sectionsOf(d).map((s) => (s.id === section ? { ...s, cols: s.cols.map((c, i) => (i === col ? blocks : c)) } : s)));
}

/** Applies a function to every slot (used for edits that touch a block wherever it sits). */
export function mapBlocks(d: SigDesign, fn: (blocks: SigBlock[], slot: SigSlot) => SigBlock[]): SigDesign {
  return withSections(d, sectionsOf(d).map((s) => ({ ...s, cols: s.cols.map((c, i) => fn(c, slotId(s.id, i))) })));
}

/** Changes the number of columns; blocks of removed columns move to the last kept one. */
export function setColumns(s: SigSection, columns: 1 | 2 | 3): SigSection {
  const kept = s.cols.slice(0, columns).map((c) => [...c]);
  while (kept.length < columns) kept.push([]);
  for (const extra of s.cols.slice(columns)) kept[columns - 1].push(...extra);
  return fit({ ...s, columns, cols: kept });
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return list;
  const out = list.slice();
  const [x] = out.splice(from, 1);
  out.splice(Math.min(Math.max(to, 0), out.length), 0, x);
  return out;
}
