/**
 * Rebuilds the estimate of a production file from the file's own docket, for the day an estimate is gone while its production
 * file is still there (the docket keeps the operations, hours, budgets, materials and the description it was filled from).
 *
 * What comes back exactly: the customer, the project, the quantity, the delivery date, every operation with its hours, crew and
 * cost, the materials and packaging lines. What is only approximate: the component sizes, the press, the ups and the price
 * breaks. The rebuilt estimate keeps the old estimate's id and the operations' own ids, so the production file, its ticks and
 * the job-card records (time spent, waste) stay linked; every cost is typed over (costOverride) so the budget does not move.
 */
import { uid } from '@/data/db';
import type { Estimate, EstClient, EstimateItem, ItemComponent, ItemOperation, ItemPackaging, Material, OperationDef } from '@/modules/estimating/types';
import { blankComponent } from '@/modules/estimating/components/ProductionPanels';
import { blankSpec } from '@/modules/estimating/items';
import { num, type Docket, type DocketProdRow } from './docket';
import type { WorkOrder } from './types';

const SEP = ' — ';
const r2 = (n: number) => Math.round(n * 100) / 100;
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "170 $/h", "0,55 $/pièce", "1 200 $/1 000", "475 $" → unit and rate. */
export function parseRate(text: string): { unit: ItemOperation['unit']; rate: number } {
  const m = text.match(/([\d\s .,]+)\s*\$\s*(\/h|\/pi[eè]ce|\/1\s?000)?/i);
  if (!m) return { unit: 'flat', rate: 0 };
  const rate = num(m[1]);
  const per = (m[2] ?? '').toLowerCase();
  return { unit: per === '/h' ? 'hour' : per.startsWith('/pi') ? 'unit' : per.startsWith('/1') ? 'thousand' : 'flat', rate };
}

/** One row of the production budget → the operation it came from (same id, same hours, same cost). */
export function operationOfRow(r: DocketProdRow, qty: number, defs: OperationDef[]): { op: ItemOperation; group: string } {
  const parts = r.operation.split(SEP);
  const group = parts.length > 1 ? parts[0].trim() : '';
  let name = (parts.length > 1 ? parts.slice(1).join(SEP) : r.operation).trim();
  let supplier: string | undefined;
  const ext = name.match(/^(.*) chez (.+)$/);
  if (ext) {
    name = ext[1].trim();
    supplier = ext[2].trim();
  }
  const { unit, rate } = parseRate(r.rate);
  const hours = r.hoursAllocated.trim() ? num(r.hoursAllocated) : undefined;
  const cost = num(r.budget);
  const def = defs.find((d) => fold(d.name) === fold(name));
  const op: ItemOperation = {
    id: r.key || uid('io_'),
    defId: def?.id,
    name,
    family: def?.family ?? (supplier ? 'Sous-traitance' : 'Opération'),
    kind: supplier ? 'external' : 'internal',
    unit,
    rate: unit === 'flat' ? cost : rate,
    setup: 0,
    supplier,
    amount: unit === 'hour' ? (hours ?? 0) : 1,
    costOverride: cost,
    crew: num(r.crew) > 0 ? num(r.crew) : undefined,
    notes: 'Reconstruite depuis le dossier de production.',
  };
  if (unit === 'hour' && hours !== undefined) op.hoursOverride = hours;
  if (unit === 'unit' && rate > 0) op.qtyOverride = Math.round(cost / rate);
  if (unit === 'thousand' && rate > 0) op.qtyOverride = Math.round((cost / rate) * 1000);
  void qty;
  return { op, group };
}

export interface RebuildContext {
  materials: Material[];
  clients: EstClient[];
  operations: OperationDef[];
  /** Numbers already used by estimates that exist now. */
  usedNos: string[];
  /** Next free number, when the old one is taken. */
  nextNo: string;
  by: string;
}

/** The estimate rebuilt from a production file's docket, and what the person must check. */
export function rebuildEstimate(wo: WorkOrder, d: Docket, ctx: RebuildContext): { estimate: Estimate; checks: string[] } {
  const now = new Date().toISOString();
  const qty = Math.round(num(d.qty)) || wo.quantity || 1;
  const checks: string[] = [];
  const itemName = (d.title ?? '').trim() || wo.project;
  // The keys of the docket rows carry the ids of the old item (`<item>:mat`, `<item>:base:print`) and components (`<component>:prepress`):
  // keeping them lets every typed value of the docket stay on its row.
  const keyed = [...d.materials, ...d.production].map((r) => r.key ?? '');
  const oldItemId = keyed.map((k) => k.match(/^(.+?):(?:mat|base:[a-z]+)$/)?.[1]).find((id) => id && !id.startsWith('ip_') && !id.startsWith('cmp_'));
  const description = d.spec.includes(SEP) ? d.spec.slice(d.spec.indexOf(SEP) + SEP.length).split(SEP).join(' — ') : '';

  // Operations, grouped by component (the "Group — operation" rows) or on the whole item.
  const comps = new Map<string, ItemComponent>();
  const itemOps: ItemOperation[] = [];
  let board: Material | undefined;
  const matRows = d.materials.filter((m) => m.material.trim() || m.code.trim());
  if (matRows[0]) {
    const m0 = matRows[0];
    board = ctx.materials.find((m) => m.code && fold(m.code) === fold(m0.code)) ?? ctx.materials.find((m) => m.bcNo && fold(m.bcNo) === fold(m0.code)) ?? ctx.materials.find((m) => fold(m.name) === fold(m0.material));
    if (!board) checks.push(`Matériau « ${m0.material} » (${m0.code}) introuvable dans Matériaux : choisissez-le dans la composante.`);
  }
  const componentOf = (group: string, id?: string): ItemComponent => {
    let c = comps.get(group);
    if (!c) {
      c = { ...blankComponent(group), materialId: board?.id, ups: 1 };
      comps.set(group, c);
    }
    if (id) c.id = id;
    return c;
  };
  for (const r of d.production.filter((x) => x.operation.trim())) {
    const key = r.key ?? '';
    const pre = key.match(/^(.+):(prepress|graphics)$/);
    if (pre) {
      // Prepress hours of a component.
      const group = r.operation.includes(SEP) ? r.operation.split(SEP)[0].trim() : itemName;
      const c = componentOf(group, pre[1]);
      const h = num(r.hoursAllocated);
      if (pre[2] === 'graphics') c.prepress = { ...c.prepress, graphicsHours: h };
      else c.prepress = { ...c.prepress, hours: h };
      continue;
    }
    const { op, group } = operationOfRow(r, qty, ctx.operations);
    // A step of the base model (print, tooling…): the operation takes its place so the budget is not counted twice.
    const base = key.match(/:base:(print|tooling|finishing|labor|assembly)$/)?.[1];
    if (base) {
      op.family = 'Modèle de base';
      const replaces = { print: 'print', tooling: 'die', labor: 'cut,glue,pack', assembly: 'assemble' }[base];
      if (replaces) op.replaces = replaces;
    }
    if (!group || base) {
      itemOps.push(op);
      continue;
    }
    componentOf(group).operations.push(op);
  }
  // The board belongs to a component even when no operation names one.
  if (!comps.size && matRows[0]) comps.set(itemName, { ...blankComponent(itemName), materialId: board?.id });

  // The other material lines are packaging bought for the job.
  const packaging: ItemPackaging[] = matRows.slice(1).map((m) => {
    const n = Math.max(1, Math.round(num(m.qty)) || 1);
    const id = m.key?.match(/^(ip_.+):mat$/)?.[1] ?? uid('ip_');
    return { id, code: m.code, category: 'Emballage', description: m.material, unitCost: r2(num(m.budget) / n), perPackage: Math.max(1, Math.ceil(qty / n)) };
  });

  // The margin that gives back the price of the order: cost ÷ (1 − margin) = total.
  const cost = r2(d.production.reduce((s, r) => s + num(r.budget), 0) + d.materials.reduce((s, r) => s + num(r.budget), 0));
  const total = wo.total > 0 ? wo.total : num(d.clientBudget);
  const marginPct = total > cost && cost > 0 ? Math.round((1 - cost / total) * 1000) / 10 : 30;
  if (!(total > cost)) checks.push('Le prix de vente de l’ordre est inconnu : la marge est à 30 % par défaut.');

  const spec = { ...blankSpec('folding', board?.id ?? ''), notes: description, newDie: false, colorsOutside: 0, finishes: [] as string[] };
  const item: EstimateItem = {
    id: oldItemId ?? (wo.estimateId ? `${wo.estimateId}_1` : uid('itm_')),
    name: itemName,
    spec,
    quantity: qty,
    quantities: [qty],
    marginPct,
    notes: description,
    description,
    components: [...comps.values()],
    operations: itemOps,
    packaging,
    shipping: { pickup: /ramassage/i.test(d.method.join(' ')), shipments: [] },
  };
  checks.push('Formats, presse, ups et paliers de quantité ne sont pas gardés dans le dossier : à ressaisir si besoin.');
  checks.push('Chaque opération garde ses heures et son coût du dossier (coût tapé à la main).');

  const client = ctx.clients.find((c) => fold(c.name) === fold(wo.customer));
  const old = d.link?.no;
  const no = old && !ctx.usedNos.includes(old) ? old : ctx.nextNo;
  const estimate: Estimate = {
    id: wo.estimateId || uid('est_'),
    no,
    status: 'won',
    customer: wo.customer,
    clientId: client?.id,
    contact: wo.contact,
    email: '',
    project: wo.project,
    dueDate: wo.dueDate,
    ownerId: wo.representativeId ?? ctx.by,
    spec,
    quantities: [qty],
    marginPct,
    internalNotes: '',
    projectDescription: description,
    language: 'fr',
    representativeId: wo.representativeId,
    items: [{ ...item, no: `${no}.1` }],
    createdAt: wo.createdAt || now,
    updatedAt: now,
    createdBy: ctx.by,
    history: [{ at: now, userId: ctx.by, action: 'rebuilt', note: `Estimation reconstruite depuis le dossier ${wo.no}` }],
    autoGenerated: true,
    assumptions: checks,
  };
  return { estimate, checks };
}
