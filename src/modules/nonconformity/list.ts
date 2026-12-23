/** The tracker's list: production reports and audit findings side by side, its filters and its Excel export. Shared with the tests. */
import { buildXlsx, type Column } from '../registre/xlsx.ts';
import type { Audit } from '../compliance/types.ts';
import { isLate, ncCheck, type Nonconformity } from './model.ts';

export interface NcRow {
  id: string;
  source: 'production' | 'audit';
  no: string;
  jobNo: string;
  customer: string;
  step: string;
  description: string;
  owner: string;
  dueDate: string;
  cost: number;
  status: Nonconformity['status'];
  /** YYYY-MM-DD */
  day: string;
  nc?: Nonconformity;
}

const localDayOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const reportRow = (n: Nonconformity): NcRow => ({
  id: n.id, source: 'production', no: n.no, jobNo: n.jobNo, customer: n.customer ?? '', step: n.step, description: n.description,
  owner: n.owner?.name ?? '', dueDate: n.dueDate ?? '', cost: n.cost, status: n.status, day: localDayOf(n.opened.at), nc: n,
});

/** The findings of the compliance audits. Observations are not nonconformities: they stay in the audit. */
export const findingRows = (audits: Audit[], nameOf: (id: string) => string): NcRow[] =>
  audits.flatMap((a) =>
    a.findings.filter((f) => f.severity !== 'observation').map((f) => ({
      id: `${a.id}:${f.id}`, source: 'audit' as const, no: '', jobNo: '', customer: '', step: '', description: `${f.title} (${a.title})`,
      owner: f.ownerId ? nameOf(f.ownerId) : '', dueDate: f.dueDate ?? '', cost: 0, status: f.closed ? ('closed' as const) : ('open' as const), day: a.date.slice(0, 10),
    })),
  );

export type NcView = '' | 'draft' | 'open' | 'late' | 'closed';
export interface NcFilter {
  view: NcView;
  text: string;
  source: '' | NcRow['source'];
  step: string;
  owner: string;
  from: string;
  to: string;
}
export const NO_FILTER: NcFilter = { view: '', text: '', source: '', step: '', owner: '', from: '', to: '' };

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filterRows(rows: NcRow[], f: NcFilter, today: string): NcRow[] {
  const words = fold(f.text).split(/\s+/).filter(Boolean);
  return rows
    .filter((r) => {
      if (f.view === 'late' ? !isLate(r, today) : f.view && r.status !== f.view) return false;
      if ((f.source && r.source !== f.source) || (f.step && r.step !== f.step) || (f.owner && r.owner !== f.owner)) return false;
      if ((f.from && r.day < f.from) || (f.to && r.day > f.to)) return false;
      const text = fold([r.no, r.jobNo, r.customer, r.step, r.nc?.opLabel, r.description, r.owner, r.nc?.cause, r.nc?.action].join(' '));
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => Number(b.status === 'draft') - Number(a.status === 'draft') || b.day.localeCompare(a.day) || b.no.localeCompare(a.no));
}

const COLUMNS: Column[] = [
  { header: 'No', width: 10 }, { header: 'Source', width: 11 }, { header: 'Statut', width: 12 }, { header: 'Créée le', width: 11, type: 'date' },
  { header: 'Commande', width: 13 }, { header: 'Client', width: 26 }, { header: 'Étape', width: 18 }, { header: 'Opération', width: 24 },
  { header: 'Quantité reçue', width: 13, type: 'number' }, { header: 'Extra prévu', width: 11, type: 'number' }, { header: 'Gâche', width: 9, type: 'number' }, { header: 'Rejets', width: 9, type: 'number' }, { header: 'Au-delà du prévu', width: 14, type: 'number' },
  { header: 'Ce qui s’est passé', width: 40 }, { header: 'Cause', width: 30 }, { header: 'Action corrective', width: 30 },
  { header: 'Responsable', width: 20 }, { header: 'Échéance', width: 11, type: 'date' }, { header: 'Coût', width: 11, type: 'money' }, { header: 'Fermée le', width: 11, type: 'date' }, { header: 'Fermée par', width: 20 },
];
const STATUS_FR = { draft: 'À compléter', open: 'Ouverte', closed: 'Fermée' };

export function ncXlsx(rows: NcRow[]): Uint8Array {
  return buildXlsx('Non-conformités', COLUMNS, rows.map((r) => {
    const n = r.nc;
    const c = n && ncCheck(n);
    return [
      r.no, r.source === 'audit' ? 'Audit' : 'Production', STATUS_FR[r.status], r.day, r.jobNo, r.customer, r.step, n?.opLabel ?? '',
      n?.qtyIn, c?.allowance, n?.scrap, n?.rejects, c?.overPlan, r.description, n?.cause ?? '', n?.action ?? '',
      r.owner, r.dueDate || undefined, r.cost || undefined, n?.closed ? localDayOf(n.closed.at) : undefined, n?.closed?.by ?? '',
    ];
  }));
}
