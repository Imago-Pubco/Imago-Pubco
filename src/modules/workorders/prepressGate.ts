/**
 * Prepress checks of a production file, and the operations that wait for them. The checks are lines of the docket's own
 * checklists (Studio et approbations, Production et qualité), so the file, the docket and the shop floor share one list.
 * Pure: no React, no storage.
 */
import { newDocket, type Docket, type DocketCheck } from './docket.ts';
import type { OpWork, WorkOrder } from './types';

type ListName = 'prepStudio' | 'prepProduction';
/** What a check holds back: printing, die-cutting, or every production operation. */
export type GateScope = 'print' | 'diecut' | 'all';

export interface PrepressCheck {
  id: string;
  list: ListName;
  /** Its label in the docket (always French there); also how it is found. */
  label: string;
  fr: string;
  en: string;
  scope: GateScope;
}

export const PREPRESS_CHECKS: PrepressCheck[] = [
  { id: 'pdf', list: 'prepStudio', label: 'PDF approuvé', fr: 'PDF approuvé', en: 'PDF approved', scope: 'print' },
  { id: 'color', list: 'prepStudio', label: 'Approbation couleur', fr: 'Couleur approuvée', en: 'Colour approved', scope: 'print' },
  { id: 'dieline', list: 'prepStudio', label: 'Die line finale approuvée', fr: 'Die line finale approuvée', en: 'Final die line approved', scope: 'diecut' },
  { id: 'die', list: 'prepProduction', label: 'Matrice : existante / nouvelle', fr: 'Matrice disponible', en: 'Die available', scope: 'diecut' },
  { id: 'pps', list: 'prepStudio', label: 'PPS approuvé', fr: 'PPS approuvé', en: 'PPS approved', scope: 'all' },
];

export type OpKind = 'prepress' | 'tooling' | 'print' | 'diecut' | 'other';

/** What an operation is, for the checks it waits for; prepress and buying come before the checks, so nothing holds them. "Montage" is sheet mounting here. */
export function kindOfOp(label: string): OpKind {
  const s = label.toLowerCase();
  if (/^achat|pr[ée]presse|infograph|traitement des fichiers|[ée]preuve|^design/.test(s)) return 'prepress';
  if (/d[ée]coup|die.?cut|platine|rainage/.test(s) && !/(forme|matrice)s? (de|à) d[ée]coup/.test(s)) return 'diecut';
  if (/outillage|matrice|forme de d[ée]coupe/.test(s)) return 'tooling';
  if (/impression|imprim|print|offset|flexo|indigo|primer|appr[êe]t|water ?base/.test(s)) return 'print';
  return 'other';
}

const find = (d: Docket | undefined, c: PrepressCheck): DocketCheck | undefined => d?.[c.list]?.find((x) => x.label.trim().toLowerCase() === c.label.toLowerCase());

export interface CheckState extends PrepressCheck {
  state: 'todo' | 'done' | 'na';
  date: string;
  by: string;
}

/** Where the checks of a file stand. */
export const checksOf = (d: Docket | undefined): CheckState[] =>
  PREPRESS_CHECKS.map((c) => {
    const x = find(d, c);
    return { ...c, state: x?.done ? 'done' : x?.na ? 'na' : 'todo', date: x?.date ?? '', by: x?.by ?? '' };
  });

/** Files made before this day keep going as they were: the checks can be ticked on them, but hold nothing back. */
export const LOCKS_FROM = '2026-12-25';
export type GateFile = Pick<WorkOrder, 'docket' | 'createdAt'>;
export const locksApply = (wo: Pick<WorkOrder, 'createdAt'>) => (wo.createdAt ?? '') >= LOCKS_FROM;

/** The checks an operation still waits for. One already started or done is never held: the floor must be able to finish it. */
export function missingFor(wo: GateFile, op: { label: string }, work?: OpWork, done = false): CheckState[] {
  if (!locksApply(wo) || done || work?.startedAt || (work?.spentH ?? 0) > 0) return [];
  const kind = kindOfOp(op.label);
  if (kind === 'prepress' || kind === 'tooling') return [];
  return checksOf(wo.docket).filter((c) => c.state === 'todo' && (c.scope === 'all' || c.scope === kind));
}

/** The docket after one check changes; a docket made before this check existed gets its line. */
export function setCheck(wo: WorkOrder, id: string, state: CheckState['state'], by: string, date: string): Docket {
  const d = wo.docket ?? newDocket(wo);
  const c = PREPRESS_CHECKS.find((x) => x.id === id);
  if (!c) return d;
  const next: DocketCheck = { label: c.label, done: state === 'done', date: state === 'done' ? date : state === 'na' ? 'Non requis' : '', ...(state === 'na' ? { na: true } : {}), ...(state !== 'todo' ? { by } : {}) };
  const old = find(d, c);
  return { ...d, [c.list]: old ? d[c.list].map((x) => (x === old ? { ...next, label: x.label } : x)) : [...d[c.list], next] };
}
