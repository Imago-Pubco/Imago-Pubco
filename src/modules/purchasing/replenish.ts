/**
 * Replenishment planning: what is in stock (Business Central, read only), what is already coming (purchase orders), what is
 * already asked for (requisitions) and what the projects still need, to say what must be ordered, from whom and how much.
 * The reorder point, target level and lead time of Business Central can be overridden here without touching Business Central:
 * the overrides are Imago's own planning values and are shown in another colour.
 */
import { useEffect, useState } from 'react';
import { API_MODE, api, collection } from '@/data/db';
import type { BcPurchaseOrder } from '@/modules/accounting/types';
import type { Row as ProjectLine } from './PurchaseTracker';
import type { PurchaseOrder, Requisition } from './store';

export interface StockItem {
  no: string;
  name: string;
  unit: string;
  category: string;
  inventory: number;
  /** Inventory minus what is already promised (BC); missing when the BC web service does not give it. */
  available?: number;
  reorderPoint?: number;
  vendorNo: string;
  vendorName: string;
  unitCost: number;
  blocked: boolean;
  genProdPostingGroup: string;
}

/** Imago's own planning values for an item (id = item number): they win over the Business Central ones. */
export interface PlanningOverride {
  id: string;
  reorderPoint?: number;
  target?: number;
  leadDays?: number;
}
export const planning = collection<PlanningOverride>('pur.planning');

/* ---------- demo data (browser mode only) ---------- */

const V = { cascades: ['F00010', 'Cascades Papiers'], matrices: ['F00011', 'Atelier Matrices Québec'], laval: ['F00012', 'Adhésifs Laval'], encres: ['F00013', 'Encres et Vernis du Nord'], rive: ['F00014', 'Emballages Rive-Sud'] } as const;
const S = (no: string, name: string, unit: string, category: string, inventory: number, available: number | undefined, reorderPoint: number | undefined, v: readonly [string, string], unitCost: number): StockItem => ({
  no, name, unit, category, inventory, available, reorderPoint, vendorNo: v[0], vendorName: v[1], unitCost, blocked: false, genProdPostingGroup: 'MATIERES',
});
const DEMO_STOCK: StockItem[] = [
  S('1000', 'Carton SBS blanchi 18 pt — feuille 28 × 40 po', 'FEUILLE', 'CARTON', 18400, 17100, 15000, V.cascades, 0.92),
  S('1001', 'Carton SBS blanchi 24 pt — feuille 28 × 40 po', 'FEUILLE', 'CARTON', 6200, 6200, 8000, V.cascades, 1.18),
  S('1002', 'Carton recyclé CRB 20 pt — feuille 26 × 40 po', 'FEUILLE', 'CARTON', 0, 0, 5000, V.cascades, 0.71),
  S('1010', 'Carton graphique FSC gris 2 mm', 'FEUILLE', 'CARTON', 940, 940, 500, V.cascades, 3.4),
  S('1020', 'Microcannelure E — feuille 40 × 48 po', 'FEUILLE', 'ONDULE', 3150, 2900, 3000, V.rive, 0.95),
  S('1021', 'Ondulé double BC 44 ECT — feuille 48 × 60 po', 'FEUILLE', 'ONDULE', 780, 780, 700, V.rive, 1.36),
  S('2000', 'Encre HP Indigo ElectroInk cyan', 'CANETTE', 'ENCRE', 14, 14, 12, V.encres, 118),
  S('2001', 'Encre HP Indigo ElectroInk magenta', 'CANETTE', 'ENCRE', 9, 9, 12, V.encres, 118),
  S('2002', 'Vernis UV brillant — seau 20 L', 'SEAU', 'ENCRE', 6, 6, 4, V.encres, 214.5),
  S('3000', 'Film de lamination mat 1,2 mil — rouleau 40 po × 3 000 pi', 'ROULEAU', 'FILM', 22, 22, 10, V.laval, 312),
  S('3001', 'Film de lamination brillant 1,2 mil — rouleau 40 po × 3 000 pi', 'ROULEAU', 'FILM', 0, 0, 8, V.laval, 298),
  S('3100', 'Feuille PET transparente 0,30 mm', 'FEUILLE', 'PLASTIQUE', 410, 410, 300, V.laval, 2.1),
  S('4000', 'Colle blanche PVA — seau 18 kg', 'SEAU', 'ADHESIF', 31, 31, 12, V.laval, 64),
  S('4010', 'Ruban adhésif double face 12 mm', 'ROULEAU', 'ADHESIF', 220, 220, 250, V.laval, 3.85),
  S('5010', 'Pellicule étirable 18 po', 'ROULEAU', 'EMBALLAGE', 48, 48, 24, V.rive, 21.5),
  S('7000', 'Lame de découpe 23,8 mm (platine)', 'UNITE', 'OUTILLAGE', 40, 40, undefined, V.matrices, 9.75),
];

/** Every stock item with its reorder data. Business Central through the server; fictional demo data on the dev server. */
export function useStockItems() {
  const [state, setState] = useState<{ rows: StockItem[]; notes: string[]; loading: boolean; error: string }>({ rows: [], notes: [], loading: true, error: '' });
  useEffect(() => {
    let live = true;
    if (!API_MODE) {
      setState({ rows: DEMO_STOCK, notes: [], loading: false, error: '' });
      return;
    }
    api<{ rows: StockItem[]; notes?: string[] }>('/bc/stock')
      .then((r) => live && setState({ rows: r.rows, notes: r.notes ?? [], loading: false, error: '' }))
      .catch((e: Error) => live && setState({ rows: [], notes: [], loading: false, error: e.message }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/* ---------- the plan ---------- */

export type PlanStatus = 'out' | 'order' | 'watch' | 'ok' | 'unset';
export const STATUS_ORDER: PlanStatus[] = ['out', 'order', 'watch', 'unset', 'ok'];

export interface PlanRow {
  item: StockItem;
  reorderPoint?: number;
  reorderOverridden: boolean;
  target: number;
  targetOverridden: boolean;
  leadDays: number;
  leadOverridden: boolean;
  onHand: number;
  available: number;
  onOrder: number;
  inReq: number;
  demand: number;
  projected: number;
  status: PlanStatus;
  /** What to order to get back to the target level (0 when nothing is needed or it is already requested). */
  suggested: number;
  pos: { no: string; qty: number; expected: string; source: 'imago' | 'bc' }[];
  reqs: { no: string; qty: number; status: string }[];
  projects: { wo: string; project: string; qty: number; stage: string }[];
}

export const DEFAULT_LEAD_DAYS = 7;

export function buildPlan(items: StockItem[], overrides: PlanningOverride[], pos: PurchaseOrder[], bcPos: BcPurchaseOrder[], reqs: Requisition[], lines: ProjectLine[]): PlanRow[] {
  const ov = new Map(overrides.map((o) => [o.id, o]));
  const bcNos = new Set(bcPos.map((p) => p.no));
  const rows: PlanRow[] = [];
  for (const item of items) {
    if (item.blocked) continue;
    const o = ov.get(item.no);
    const orders: PlanRow['pos'] = [];
    for (const p of pos) {
      if (p.status !== 'open' || (p.bcNo && bcNos.has(p.bcNo))) continue; // a linked BC order is counted once, from BC
      for (const l of p.lines) if (l.code === item.no && l.qty > 0) orders.push({ no: p.no, qty: l.qty, expected: p.expectedAt?.slice(0, 10) ?? '', source: 'imago' });
    }
    for (const p of bcPos) {
      if (p.status === 'Closed') continue;
      for (const l of p.lines) if (l.itemNo === item.no && l.quantity - l.quantityReceived > 0) orders.push({ no: p.no, qty: l.quantity - l.quantityReceived, expected: (p.requestedReceiptDate ?? '').slice(0, 10), source: 'bc' });
    }
    const asked: PlanRow['reqs'] = [];
    for (const r of reqs) {
      if (r.poId || !['draft', 'submitted', 'approved'].includes(r.status)) continue;
      for (const l of r.lines) if (l.code === item.no && l.qty > 0) asked.push({ no: r.no, qty: l.qty, status: r.status });
    }
    const needs: PlanRow['projects'] = lines.filter((l) => !l.received && l.code === item.no && l.qty > 0).map((l) => ({ wo: l.wo.no, project: l.wo.project, qty: l.qty, stage: l.stage }));

    const onOrder = orders.reduce((s, x) => s + x.qty, 0);
    const inReq = asked.reduce((s, x) => s + x.qty, 0);
    const demand = needs.reduce((s, x) => s + x.qty, 0);
    const available = item.available ?? item.inventory;
    const projected = available + onOrder - demand;
    const rp = o?.reorderPoint !== undefined ? o.reorderPoint : item.reorderPoint && item.reorderPoint > 0 ? item.reorderPoint : undefined;
    const target = o?.target !== undefined ? o.target : rp ? rp * 2 : 0;

    let status: PlanStatus;
    if (available <= 0 && (rp !== undefined || demand > 0)) status = 'out';
    else if (projected < 0 || (rp !== undefined && projected <= rp)) status = 'order';
    else if (rp !== undefined && projected <= rp * 1.25) status = 'watch';
    else if (rp === undefined) status = 'unset';
    else status = 'ok';

    const need = status === 'out' || status === 'order' ? Math.max(0, Math.ceil(Math.max(target, 0) - projected - inReq)) : 0;
    rows.push({
      item, reorderPoint: rp, reorderOverridden: o?.reorderPoint !== undefined, target, targetOverridden: o?.target !== undefined,
      leadDays: o?.leadDays ?? DEFAULT_LEAD_DAYS, leadOverridden: o?.leadDays !== undefined,
      onHand: item.inventory, available, onOrder, inReq, demand, projected, status, suggested: need, pos: orders, reqs: asked, projects: needs,
    });
  }
  return rows;
}
