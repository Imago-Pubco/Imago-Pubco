/**
 * The "Suivi des projets" matrix: one row per production file, one column per kind of work (purchasing, prepress, print, varnish,
 * lamination, foil, die-cut, gluing, assembly…), each cell telling where that work stands for the file. A kind of work the file does
 * not have shows "N/A", so a project without foil stamping has nothing to follow in that column.
 */
import type { FileItem, FileStep } from './fromEstimate';
import { purchaseRows } from './purchaseRows';
import type { WorkOrder } from './types';

export type CellState = 'na' | 'todo' | 'doing' | 'done';

export interface MatrixColumn {
  key: string;
  fr: string;
  en: string;
  /** What in a step's name makes it belong to this column (tested in this order, the first column that matches wins). */
  test?: RegExp;
}

/** The columns, in the order of the shop's own tracking sheet. `purchase` and `other` are not found by name. */
export const MATRIX_COLUMNS: MatrixColumn[] = [
  { key: 'purchase', fr: 'Achat', en: 'Purchasing', test: /^achat|approvision|commande de|purchas/i },
  { key: 'design', fr: 'Design / Matrice', en: 'Design / Die', test: /matrice|\bdie\b|forme de d[ée]coupe|design/i },
  { key: 'graphics', fr: 'Infographie / Montage', en: 'Graphics / Layout', test: /pr[ée]presse|infograph|montage|traitement des fichiers|[ée]preuve/i },
  { key: 'primer', fr: 'Primer', en: 'Primer', test: /primer/i },
  { key: 'print', fr: 'Impression', en: 'Printing', test: /impression|num[ée]rique|offset|flexo|indigo|xerox|digital|print/i },
  { key: 'varnish', fr: 'Vernis', en: 'Varnish', test: /(vernis|varnish)(?!.*\buv\b)|aqueux|waterbase|water base|coating/i },
  { key: 'lamination', fr: 'Lamination', en: 'Lamination', test: /lamina|soft touch|pelliculage/i },
  { key: 'uv', fr: 'UV', en: 'UV', test: /\buv\b/i },
  { key: 'foil', fr: 'Estampage', en: 'Foil stamping', test: /estamp|foil|dorure|emboss|gaufrage|gravure/i },
  { key: 'diecut', fr: 'Découpe', en: 'Die-cutting', test: /d[ée]coup|platine|d[ée]corticage|die.?cut|rainage|outillage/i },
  { key: 'gluing', fr: 'Collage', en: 'Gluing', test: /collage|colleuse|plieuse|glu(e|ing)/i },
  { key: 'mactac', fr: 'Mactac', en: 'Mactac', test: /mactac|autocollant|adh[ée]sif/i },
  { key: 'blister', fr: 'Blister', en: 'Blister', test: /blister|thermoform/i },
  { key: 'assembly', fr: 'Assemblage', en: 'Assembly', test: /assembl|emballage|packing|main-d|finition|kitting/i },
  { key: 'other', fr: 'Autres', en: 'Other' },
];

/** The name of a step without its component ("Impression - Boîte" → "Impression"). */
const nameOf = (s: FileStep): string => (s.group && s.label.endsWith(` - ${s.group}`) ? s.label.slice(0, -(s.group.length + 3)) : s.label);

/** Column a step belongs to. */
export function columnOf(s: FileStep): string {
  const n = nameOf(s);
  return MATRIX_COLUMNS.find((c) => c.test?.test(n))?.key ?? 'other';
}

export interface Cell {
  state: CellState;
  /** The steps behind the cell (for its tooltip). */
  items: string[];
}

const stateOf = (done: number, started: number, total: number): CellState => (total === 0 ? 'na' : done === total ? 'done' : done > 0 || started > 0 ? 'doing' : 'todo');

/** Where each kind of work stands for one file: from its steps (done / started on the job card) and from its purchasing lines. */
export function matrixOf(wo: WorkOrder, steps: FileStep[], item?: FileItem): Record<string, Cell> {
  const out: Record<string, Cell> = {};
  for (const c of MATRIX_COLUMNS) out[c.key] = { state: 'na', items: [] };

  const by = new Map<string, FileStep[]>();
  for (const s of steps) by.set(columnOf(s), [...(by.get(columnOf(s)) ?? []), s]);
  for (const [key, list] of by) {
    // Started: hours on the job card or a running timer; for a file without estimate, a task being worked on.
    const started = list.filter((s) => !s.done && ((wo.fileState?.opWork?.[s.key]?.spentH ?? 0) > 0 || !!wo.fileState?.opWork?.[s.key]?.startedAt || ['doing', 'blocked'].includes(wo.tasks.find((x) => x.id === s.key)?.status ?? ''))).length;
    out[key] = { state: stateOf(list.filter((s) => s.done).length, started, list.length), items: list.map((s) => `${s.done ? '✓' : '○'} ${s.label}`) };
  }

  // Purchasing: the lines of the file, received or not.
  const rows = item ? purchaseRows(item.buys, wo.purchaseForm) : [];
  if (rows.length) {
    const got = rows.filter((r) => r.got).length;
    out.purchase = { state: stateOf(got, 0, rows.length), items: rows.map((r) => `${r.got ? '✓' : '○'} ${r.product}`) };
  }
  return out;
}

/** "Production" / "Préparation" / "Attente" of the tracking sheet, from the status of the file. */
export function phaseOf(wo: WorkOrder): { key: 'production' | 'prep' | 'hold' | 'done' | 'off'; fr: string; en: string } {
  switch (wo.status) {
    case 'in_progress': return { key: 'production', fr: 'Production', en: 'Production' };
    case 'hold': return { key: 'hold', fr: 'Attente', en: 'On hold' };
    case 'done': case 'shipped': return { key: 'done', fr: 'Terminé / Livré', en: 'Done / Shipped' };
    case 'cancelled': return { key: 'off', fr: 'Annulé', en: 'Cancelled' };
    default: return { key: 'prep', fr: 'Préparation', en: 'Preparation' };
  }
}
