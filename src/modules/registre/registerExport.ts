/**
 * Filters of the register (period, customer, carrier, billing) and its Excel export. Shared with the tests: relative
 * imports carry their .ts extension.
 */
import { rebillAmount } from './billing.ts';
import { buildXlsx, type Column } from './xlsx.ts';
import type { BillingMode, ShipmentEntry } from './types';

export interface RegisterFilter {
  from: string; // YYYY-MM-DD, '' = no bound
  to: string;
  customer: string;
  carrier: string;
  billing: BillingMode | '';
  /** A quick "what is wrong / what is special" filter ('' = none). */
  flag?: RegisterFlag | '';
}
export const NO_FILTER: RegisterFilter = { from: '', to: '', customer: '', carrier: '', billing: '', flag: '' };

/** Quick filters: lines that need a second look. */
export type RegisterFlag = 'notracking' | 'costmissing' | 'skids' | 'overdue';
export const REGISTER_FLAGS: { id: RegisterFlag; fr: string; en: string; hintFr: string; hintEn: string }[] = [
  { id: 'notracking', fr: 'Sans numéro de suivi', en: 'No tracking number', hintFr: 'Expédiées ou livrées sans numéro de suivi', hintEn: 'Shipped or delivered with no tracking number' },
  { id: 'costmissing', fr: 'Coût manquant', en: 'Cost missing', hintFr: 'Refacturées sans coût de transport écrit', hintEn: 'Rebilled with no freight cost written' },
  { id: 'skids', fr: 'Palettes', en: 'Skids', hintFr: 'Envois avec au moins une palette', hintEn: 'Shipments with at least one skid' },
  { id: 'overdue', fr: 'Prévues en retard', en: 'Overdue planned', hintFr: 'Prévues dont la date est passée', hintEn: 'Planned lines whose date has passed' },
];
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export function matchesFlag(e: ShipmentEntry, flag: RegisterFlag): boolean {
  switch (flag) {
    case 'notracking': return (e.status === 'shipped' || e.status === 'delivered') && !e.trackingNo;
    case 'costmissing': return e.billing === 'rebill' && !(e.freightCost && e.freightCost > 0);
    case 'skids': return (e.skids ?? 0) > 0 || e.packageType === 'skid';
    case 'overdue': return e.status === 'planned' && e.shipDate < localToday();
  }
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** The customer billed, without the "→ ship-to" part ("CopyCo (VMX) → Herger" → "CopyCo (VMX)"). */
export const customerOf = (e: Pick<ShipmentEntry, 'customer'>) => e.customer.split('→')[0].trim();

export function matchesFilter(e: ShipmentEntry, f: RegisterFilter): boolean {
  if (f.from && e.shipDate < f.from) return false;
  if (f.to && e.shipDate > f.to) return false;
  if (f.customer && !fold(e.customer).includes(fold(f.customer))) return false;
  if (f.carrier && e.carrier !== f.carrier) return false;
  if (f.billing && e.billing !== f.billing) return false;
  if (f.flag && !matchesFlag(e, f.flag)) return false;
  return true;
}

/** The distinct customers, for the picker, most frequent first. */
export function customerList(entries: ShipmentEntry[]): string[] {
  const n = new Map<string, number>();
  for (const e of entries) {
    const c = customerOf(e);
    if (c) n.set(c, (n.get(c) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
}

export interface Totals {
  count: number;
  boxes: number;
  skids: number;
  freightCost: number;
  rebilled: number;
}
export function totals(entries: ShipmentEntry[], markupPct: number): Totals {
  const t: Totals = { count: entries.length, boxes: 0, skids: 0, freightCost: 0, rebilled: 0 };
  for (const e of entries) {
    if (e.packageType === 'skid') t.skids += e.packages;
    else t.boxes += e.packages;
    t.skids += e.skids ?? 0;
    if (e.billing === 'rebill') {
      t.freightCost += e.freightCost ?? 0;
      t.rebilled += rebillAmount(e.billing, e.freightCost, markupPct) ?? 0;
    }
  }
  t.freightCost = Math.round(t.freightCost * 100) / 100;
  t.rebilled = Math.round(t.rebilled * 100) / 100;
  return t;
}

const BILLING_FR: Record<BillingMode, string> = { rebill: 'Pubco paie — refacturé', client_account: 'Compte client', included: 'Inclus dans le prix' };
const STATUS_FR: Record<ShipmentEntry['status'], string> = { planned: 'Prévue', shipped: 'Expédiée', delivered: 'Livrée', cancelled: 'Annulée' };

const COLUMNS: Column[] = [
  { header: 'No', width: 12 },
  { header: 'Date d’expédition', width: 14, type: 'date' },
  { header: 'Client', width: 30 },
  { header: 'Destination', width: 22 },
  { header: 'Description', width: 28 },
  { header: 'Envois BC (L)', width: 16 },
  { header: 'Commande', width: 12 },
  { header: 'PO client', width: 14 },
  { header: 'Transporteur', width: 16 },
  { header: 'Service', width: 14 },
  { header: 'No de suivi', width: 22 },
  { header: 'Boîtes', width: 8, type: 'number' },
  { header: 'Palettes', width: 9, type: 'number' },
  { header: 'Poids (kg)', width: 10, type: 'number' },
  { header: 'Facturation', width: 22 },
  { header: 'Coût transport', width: 14, type: 'money' },
  { header: 'À refacturer', width: 13, type: 'money' },
  { header: 'Compte client', width: 14 },
  { header: 'Apparence', width: 10 },
  { header: 'Inspection camion', width: 10 },
  { header: 'Non-conformité', width: 24 },
  { header: 'Statut', width: 11 },
  { header: 'Livré le', width: 11, type: 'date' },
  { header: 'Notes', width: 30 },
];

/** The .xlsx bytes of these register lines (oldest first, like the paper register). */
export function registerXlsx(entries: ShipmentEntry[], markupPct: number): Uint8Array {
  const rows = [...entries]
    .sort((a, b) => a.shipDate.localeCompare(b.shipDate) || a.no.localeCompare(b.no))
    .map((e) => {
      const skid = e.packageType === 'skid';
      return [
        e.no,
        e.shipDate,
        e.customer,
        e.destination,
        e.description,
        (e.bcShipments ?? []).map((b) => b.no).join(', '),
        e.jobNo,
        e.customerPo,
        e.carrier,
        e.service,
        e.trackingNo,
        skid ? 0 : e.packages,
        (skid ? e.packages : 0) + (e.skids ?? 0),
        e.weightKg || undefined,
        e.billing ? BILLING_FR[e.billing] : '',
        e.billing === 'rebill' ? e.freightCost : undefined,
        rebillAmount(e.billing, e.freightCost, markupPct),
        e.billing === 'client_account' ? e.clientAccount : '',
        e.appearance,
        e.truckInspection,
        e.ncNote,
        STATUS_FR[e.status],
        e.tracking?.deliveredAt?.slice(0, 10),
        e.notes,
      ];
    });
  return buildXlsx('Expéditions', COLUMNS, rows);
}

/** "registre-expeditions_2026-11-01_2026-11-30_CopyCo.xlsx". */
export function exportName(f: RegisterFilter): string {
  const parts = ['registre-expeditions', f.from || 'debut', f.to || 'aujourdhui', f.customer, f.carrier].filter(Boolean);
  return parts.join('_').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-') + '.xlsx';
}
