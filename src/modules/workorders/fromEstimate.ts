/**
 * What a production file takes from its estimate. The estimate is the source: the file and the docket v2 only read it,
 * so changing the estimate changes what they show. Pure: no React, no storage.
 */
import { FINISHES, PACKAGING_TYPES, PRINT_PROCESSES, STYLES } from '@/modules/estimating/catalog';
import { chosenQty, compQty, itemChosenPrice, opCost, opHours, packCount, packLabourCost, packMaterialCost, type ItemPrice } from '@/modules/estimating/extras';
import { itemsOf } from '@/modules/estimating/items';
import type { EstClient, Estimate, EstimateItem, EstimatingSettings, ItemComponent, ItemOperation, Material } from '@/modules/estimating/types';
import { METHODS, emptyMaterial, emptyProd, longDay, num, plain, type Docket, type DocketCheck, type DocketMaterialRow, type DocketProdRow } from './docket';
import type { WorkOrder } from './types';

const fin = (n: number) => (Number.isFinite(n) ? n : 0);
const r2 = (n: number) => Math.round(fin(n) * 100) / 100;
const fr = (l: { fr: string }) => l.fr;
const IN_PER_MM = 1 / 25.4;
const inch = (mm: number) => `${(Math.round(mm * IN_PER_MM * 100) / 100).toString().replace('.', ',')}"`;

export interface FileOp {
  key: string;
  /** Component name, or "Globale" for the operations of the whole item. */
  group: string;
  label: string;
  external: boolean;
  supplier?: string;
  /** Planned hours, when known. */
  hours?: number;
  /** What the step costs ($), when it is priced. */
  cost?: number;
}

export interface FileItem {
  id: string;
  no: string;
  name: string;
  qty: number;
  typeLabel: string;
  styleLabel: string;
  /** Lines of the description under the item name. */
  lines: string[];
  components: { key: string; text: string }[];
  globalOps: { key: string; name: string; external: boolean; supplier?: string }[];
  packaging: { key: string; text: string }[];
  pickup: boolean;
  shipments: { key: string; text: string; cost: number; method?: string }[];
  ops: FileOp[];
  materialRows: DocketMaterialRow[];
  prodRows: DocketProdRow[];
  /** Purchases to make for the item (what the requisition list shows). */
  buys: { key: string; product: string; budget: number; qty: number }[];
  price?: ItemPrice;
  processes: string[];
  /** Names of the boards used (certifications are read from them). */
  materialNames: string[];
  /** The item has dielines attached in the estimate. */
  dielines: boolean;
}

/** A customer as the file shows it: BC / Dynamics number, address and the people to contact. */
export interface Party {
  name: string;
  /** Customer number (Dynamics 365 / Business Central), when the client has one. */
  code: string;
  address: string[];
  contact: string;
  email: string;
  contacts: { name: string; email: string }[];
}

export interface EstimateFile {
  estimate: Estimate;
  items: FileItem[];
  billTo: Party;
  soldTo: Party;
  /** Proof method the estimate plans for (digital or physical), as the file words it. */
  approvalMethod: string;
}

export interface FileContext {
  materials: Material[];
  settings: EstimatingSettings;
  clients: EstClient[];
}

/** The operations in the order people gave them (keys); the ones not in that list keep the estimate's order, after. */
export function orderOps<T extends { key: string }>(ops: T[], order?: string[]): T[] {
  if (!order?.length) return ops;
  const at = new Map(order.map((k, i) => [k, i]));
  return ops
    .map((o, i) => ({ o, i }))
    .sort((a, b) => (at.has(a.o.key) ? at.get(a.o.key)! : order.length + a.i) - (at.has(b.o.key) ? at.get(b.o.key)! : order.length + b.i))
    .map((x) => x.o);
}

/** One step of a production file as the follow-up list shows it. */
export interface FileStep {
  key: string;
  label: string;
  /** Planned hours, when known. */
  hours?: number;
  done: boolean;
}

/**
 * The steps of a file: the operations of its estimate, in the order people gave them; a file with no estimate shows its tasks.
 * `fromEstimate` tells which, because ticking a step is saved in a different place for each.
 */
export function stepsOf(wo: WorkOrder, file: EstimateFile | null | undefined): { steps: FileStep[]; fromEstimate: boolean } {
  const item = file ? itemOfOrder(file, wo) : undefined;
  if (item) {
    const done = wo.fileState?.done ?? [];
    return {
      fromEstimate: true,
      steps: orderOps(item.ops, wo.fileState?.opOrder).map((o) => ({ key: o.key, label: o.group && o.group !== 'Globale' ? `${o.label} - ${o.group}` : o.label, hours: o.hours, done: done.includes(o.key) })),
    };
  }
  return { fromEstimate: false, steps: wo.tasks.map((x) => ({ key: x.id, label: x.title, done: x.status === 'done' })) };
}

/** How far a file is: by planned time when the steps have times, else by the number of steps done. */
export function progressOf(steps: FileStep[]): { pct: number; doneH: number; totalH: number; done: number; total: number; byTime: boolean } {
  const totalH = steps.reduce((s, x) => s + (x.hours ?? 0), 0);
  const doneH = steps.filter((x) => x.done).reduce((s, x) => s + (x.hours ?? 0), 0);
  const done = steps.filter((x) => x.done).length;
  const byTime = totalH > 0;
  const pct = byTime ? Math.round((doneH / totalH) * 100) : steps.length ? Math.round((done / steps.length) * 100) : 0;
  return { pct, doneH, totalH, done, total: steps.length, byTime };
}

/** h:mm from hours (0:30, 5:35). */
export function hhmm(hours: number): string {
  const m = Math.round(fin(hours) * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

export function addressOf(c?: EstClient): string[] {
  if (!c) return [];
  const l2 = [c.city, c.province].filter(Boolean).join(' ');
  return [c.street, [l2, c.postalCode].filter(Boolean).join('  '), c.country].filter((x): x is string => !!x);
}

function componentText(c: ItemComponent, mats: Material[]): string {
  const m = mats.find((x) => x.id === c.materialId);
  const f = c.finished;
  const c2 = (n: number) => String(n).replace('.', ',');
  const size = f.h || f.w ? `${c2(f.h)}" X ${c2(f.w)}"${f.d ? ` X ${c2(f.d)}"` : ''}` : '';
  const ink = c.printProcess === 'none' ? '0/0' : `${c.inksFront}/${c.inksBack}`;
  return [c.name, size, ink, m?.name].filter(Boolean).join(' - ');
}

function opLabel(o: ItemOperation): string {
  return o.kind === 'external' && o.supplier ? `${o.name} chez ${o.supplier}` : o.name;
}

function opHoursOf(o: ItemOperation, qty: number): number | undefined {
  const h = opHours(o, qty);
  if (h !== null) return r2(h);
  return o.unit === 'hour' && o.amount > 0 ? r2(o.amount) : undefined;
}

/** One item of the estimate, read for the production file. */
export function fileItem(item: EstimateItem, ctx: FileContext): FileItem {
  const qty = chosenQty(item);
  const mat = ctx.materials.find((m) => m.id === item.spec.materialId);
  const price = itemChosenPrice(item, mat, ctx.settings);
  const comps = item.components ?? [];
  const typeLabel = fr(PACKAGING_TYPES.find((p) => p.key === item.spec.type)?.label ?? { fr: item.spec.type });
  const styleLabel = fr(STYLES[item.spec.type]?.find((s) => s.code === item.spec.style)?.label ?? { fr: item.spec.style });
  const sp = item.spec;

  const components = comps.length
    ? comps.map((c) => ({ key: c.id, text: componentText(c, ctx.materials) }))
    : [{ key: `${item.id}:spec`, text: [item.name, `${inch(sp.lengthMm)} X ${inch(sp.widthMm)} X ${inch(sp.heightMm)}`, `${sp.printProcess === 'none' ? 0 : sp.colorsOutside}/${sp.printProcess === 'none' ? 0 : sp.colorsInside}`, mat?.name].filter(Boolean).join(' - ') }];

  const globalOps = (item.operations ?? []).map((o) => ({ key: o.id, name: o.name, external: o.kind === 'external', supplier: o.supplier }));
  const packaging = (item.packaging ?? []).concat(comps.flatMap((c) => c.packaging)).map((p) => ({
    key: p.id,
    text: `${p.description}${p.perPackage > 0 ? ` — ${packCount(p, qty)} emb. de ${plain(p.perPackage)}` : ''}`,
  }));
  const shipping = item.shipping;
  const shipments = (shipping?.shipments ?? []).map((s) => ({ key: s.id, text: [s.name, s.address, s.method].filter(Boolean).join(' · '), cost: s.cost, method: s.method?.trim() || undefined }));

  /* ---- Operations of the shop floor: prepress, component operations, global operations; base-model steps when there are none ---- */
  const ops: FileOp[] = [];
  for (const c of comps) {
    if ((c.prepress?.graphicsHours ?? 0) > 0) ops.push({ key: `${c.id}:graphics`, group: c.name, label: 'Prépresse — infographie', external: false, hours: r2(c.prepress!.graphicsHours!) });
    if (c.prepress?.hours > 0) ops.push({ key: `${c.id}:prepress`, group: c.name, label: 'Prépresse — traitement des fichiers', external: false, hours: r2(c.prepress.hours) });
    for (const o of c.operations) ops.push({ key: o.id, group: c.name, label: opLabel(o), external: o.kind === 'external', supplier: o.supplier, hours: opHoursOf(o, compQty(c, qty)), cost: r2(opCost(o, compQty(c, qty))) });
  }
  for (const o of item.operations ?? []) ops.push({ key: o.id, group: 'Globale', label: opLabel(o), external: o.kind === 'external', supplier: o.supplier, hours: opHoursOf(o, qty), cost: r2(opCost(o, qty)) });
  const baseLines = (price?.lines ?? []).filter((l) => ['print', 'tooling', 'finishing', 'labor', 'assembly'].includes(l.key) && l.amount > 0);
  const BASE_LABEL: Record<string, string> = { print: 'Impression', tooling: 'Outillage et découpe', finishing: 'Finition', labor: 'Main-d’œuvre', assembly: 'Assemblage' };
  for (const l of baseLines) ops.push({ key: `${item.id}:base:${l.key}`, group: item.name, label: BASE_LABEL[l.key] ?? l.key, external: false, cost: r2(l.amount) });

  /* ---- Rows of the docket (purchases, machine and labour budget) ---- */
  const sheets = (price?.trace ?? []).filter((s) => s.key.startsWith('sheets-')).reduce((s, x) => s + fin(x.result), 0);
  const matLine = price?.lines.find((l) => l.key === 'material')?.amount ?? 0;
  const materialRows: DocketMaterialRow[] = mat
    ? [{ ...emptyMaterial(), key: `${item.id}:mat`, material: mat.name, code: mat.code, supplier: mat.supplier ?? '', qty: sheets ? plain(sheets) : '', total: sheets ? plain(sheets) : '', budget: plain(r2(matLine)) }]
    : [];
  const prodRows: DocketProdRow[] = ops
    .filter((o) => o.cost !== undefined)
    .map((o) => {
      const src = [...(item.operations ?? []), ...comps.flatMap((c) => c.operations)].find((x) => x.id === o.key);
      return {
        ...emptyProd(),
        key: o.key,
        operation: o.group === 'Globale' || o.group === item.name ? o.label : `${o.group} — ${o.label}`,
        crew: src?.crew ? String(src.crew) : '',
        rate: src && src.rate ? `${plain(src.rate)} $${src.unit === 'hour' ? '/h' : src.unit === 'unit' ? '/pièce' : src.unit === 'thousand' ? '/1 000' : ''}` : '',
        hoursAllocated: o.hours !== undefined ? plain(o.hours) : '',
        budget: plain(o.cost ?? 0),
      };
    });
  // Packaging labour and material belong to the production budget too (the materials table holds only the board).
  for (const p of (item.packaging ?? []).concat(comps.flatMap((c) => c.packaging))) {
    const lab = packLabourCost(p);
    if (lab > 0) prodRows.push({ ...emptyProd(), key: `${p.id}:lab`, operation: `Emballage — ${p.description}`, hoursAllocated: p.labourMin ? plain(r2(p.labourMin / 60)) : '', rate: p.labourRate ? `${plain(p.labourRate)} $/h` : '', budget: plain(r2(lab)) });
    const mt = packMaterialCost(p, qty);
    if (mt > 0) materialRows.push({ ...emptyMaterial(), key: `${p.id}:mat`, material: p.description, code: p.code, supplier: '', qty: plain(packCount(p, qty)), total: plain(packCount(p, qty)), budget: plain(r2(mt)) });
  }

  const buys = materialRows.map((r) => ({ key: r.key ?? r.material, product: r.material, budget: num(r.budget), qty: num(r.total) }));
  const processes = [
    fr(PRINT_PROCESSES.find((p) => p.key === sp.printProcess)?.label ?? { fr: '' }),
    ...sp.finishes.map((k) => fr(FINISHES.find((f) => f.key === k)?.label ?? { fr: k })),
    ...[...(item.operations ?? []), ...comps.flatMap((c) => c.operations)].map((o) => o.name),
  ].filter((x) => x && x !== 'Sans impression');

  const lines = [
    item.description?.trim() || '',
    `${typeLabel} — ${styleLabel}`,
    `${plain(sp.lengthMm)} × ${plain(sp.widthMm)} × ${plain(sp.heightMm)} mm${mat ? ` — ${mat.name}` : ''}`,
  ].filter(Boolean);

  return {
    id: item.id,
    no: item.no ?? '',
    name: item.name,
    qty,
    typeLabel,
    styleLabel,
    lines,
    components,
    globalOps,
    packaging,
    pickup: !!shipping?.pickup,
    shipments,
    ops,
    materialRows,
    prodRows,
    buys,
    price,
    processes: [...new Set(processes)],
    materialNames: [mat?.name, ...comps.map((c) => ctx.materials.find((m) => m.id === c.materialId)?.name)].filter((x): x is string => !!x),
    dielines: (item.dielineFileIds?.length ?? 0) > 0,
  };
}

/** The whole estimate read for the production file of a work order. */
export function estimateFile(e: Estimate, ctx: FileContext): EstimateFile {
  const find = (name: string, id?: string) => ctx.clients.find((c) => (id ? c.id === id : c.name.toLowerCase() === name.toLowerCase()));
  const party = (name: string, contact: string, email: string, client?: EstClient): Party => {
    const contacts = (client?.contacts ?? []).map((c) => ({ name: c.name, email: c.email ?? '' }));
    if (contact && !contacts.some((c) => c.name === contact)) contacts.unshift({ name: contact, email });
    return { name, code: client?.dynamicsNo ?? client?.businessNo ?? '', address: addressOf(client), contact, email: contacts.find((c) => c.name === contact)?.email || email, contacts };
  };
  const sold = party(e.customer, e.contact, e.email, find(e.customer, e.clientId));
  const billSame = e.billToSame !== false;
  const raw = itemsOf(e);
  const proofs = new Set(raw.flatMap((it) => (it.components ?? []).map((c) => c.prepress?.proof)));
  return {
    estimate: e,
    approvalMethod: proofs.has('physical') ? 'Épreuve physique' : proofs.has('digital') ? 'Épreuve numérique' : '',
    items: raw.map((it) => fileItem(it, ctx)),
    soldTo: sold,
    billTo: billSame ? sold : party(e.billToCustomer ?? '', e.billToContact ?? '', '', find(e.billToCustomer ?? '', e.billToClientId)),
  };
}

/** The party of a file that has no estimate yet: its client is looked up by name among the saved clients (Business Central ones included). */
export function partyOfClient(name: string, contact: string, clients: EstClient[]): Party {
  const c = clients.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
  const contacts = (c?.contacts ?? []).map((x) => ({ name: x.name, email: x.email ?? '' }));
  if (contact && !contacts.some((x) => x.name === contact)) contacts.unshift({ name: contact, email: '' });
  return { name, code: c?.dynamicsNo ?? c?.businessNo ?? '', address: addressOf(c), contact, email: contacts.find((x) => x.name === contact)?.email || c?.email || '', contacts };
}

/** Item of the estimate a work order is about: the one the order is named after, else the first. */
export function itemOfOrder(f: EstimateFile, wo: WorkOrder): FileItem | undefined {
  return f.items.find((i) => (wo.itemNames ?? []).includes(i.name)) ?? f.items[0];
}

/* ---------------------------------------------------------------- docket sync */

const sum = (xs: string[]) => xs.reduce((s, x) => s + num(x), 0);

/**
 * Lines of the docket that come from the estimate: the title, client, quantity, description, processes, the purchase and
 * production rows, the packaging and the transport. What people enter (checks, dates, PO, real hours…) is kept, matched by `key`.
 */
export function syncDocket(prev: Docket, wo: WorkOrder, f: EstimateFile): Docket {
  const items = f.items;
  const qty = items.reduce((s, i) => s + i.qty, 0) || wo.quantity;
  const named = items.length > 1 ? items.map((i) => i.name).join(' + ') : '';
  const materials = items.flatMap((i) => i.materialRows);
  const production = items.flatMap((i) => i.prodRows);
  const keep = <T extends { key?: string }>(old: T[], now: T[], isBlank: (r: T) => boolean): T[] => {
    const merged = now.map((n) => {
      const o = old.find((r) => r.key === n.key);
      if (!o) return n;
      const out = { ...o } as Record<string, unknown>;
      for (const [k, v] of Object.entries(n)) if (v !== '' && v !== undefined) out[k] = v;
      return out as unknown as T;
    });
    // Rows added by hand stay (the blank starter rows go).
    return [...merged, ...old.filter((r) => !r.key && !isBlank(r))];
  };
  const blankMat = (r: DocketMaterialRow) => !Object.values(r).some((v) => typeof v === 'string' && v.trim());
  const blankProd = (r: DocketProdRow) => !Object.values(r).some((v) => typeof v === 'string' && v.trim());
  const locked: string[] = [];
  const take = <K extends keyof Docket>(k: K, v: Docket[K]) => {
    if (typeof v === 'string' ? v.trim() : Array.isArray(v) ? v.length : v) locked.push(String(k));
    return v;
  };
  const ship = items.flatMap((i) => i.shipments);
  const pickup = items.length > 0 && items.every((i) => i.pickup);
  const dueIso = wo.dueDate || f.estimate.dueDate || '';
  const price = items.reduce((s, i) => s + (i.price?.price ?? 0), 0);
  const carriers = [...new Set(ship.map((s) => s.method).filter((x): x is string => !!x))];
  const matched = METHODS.filter((m) => carriers.some((c) => c.toLowerCase() === m.toLowerCase()));
  const hours = production.reduce((s, r) => s + num(r.hoursAllocated), 0);
  const next: Docket = {
    ...prev,
    title: take('title', wo.project || prev.title) as string,
    client: take('client', f.estimate.customer || prev.client) as string,
    qty: take('qty', qty ? String(qty) : prev.qty) as string,
    spec: take('spec', [f.estimate.projectDescription?.trim(), ...items.map((i) => `${i.name} (${i.qty ? plain(i.qty) : '—'}) — ${i.lines.slice(-2).join(' — ')}`)].filter(Boolean).join(' · ') || prev.spec) as string,
    processes: take('processes', [...new Set(items.flatMap((i) => i.processes))].join(', ') || prev.processes) as string,
    materials: keep(prev.materials, materials, blankMat),
    production: keep(prev.production, production, blankProd),
    packaging: take('packaging', items.flatMap((i) => i.packaging.map((p) => p.text)).join(' · ') || prev.packaging) as string,
    delivery: take('delivery', dueIso ? longDay(dueIso) : prev.delivery) as string,
    clientBudget: take('clientBudget', price > 0 ? plain(r2(price)) : prev.clientBudget) as string,
    carrier: take('carrier', carriers.join(', ') || prev.carrier) as string,
    totalHours: take('totalHours', hours > 0 ? plain(r2(hours)) : prev.totalHours) as string,
    method: pickup ? ['Ramassage client'] : matched.length ? matched : prev.method,
    address: take('address', ship.length ? ship.map((s) => s.text).join(' · ') : f.soldTo.address.join(', ') || prev.address) as string,
    transportCost: take('transportCost', ship.length ? plain(sum(ship.map((s) => String(s.cost)))) : prev.transportCost) as string,
  };
  // First time the docket reads its estimate: what the estimate already settles is ticked, once (people may change it after).
  if (!prev.link) {
    const names = items.flatMap((i) => i.materialNames).join(' ');
    const certs = [/fsc/i.test(names) && 'FSC', /recycl/i.test(names) && 'Recyclé'].filter((x): x is string => !!x);
    if (certs.length && !next.certification.length) next.certification = certs;
    const day = longDay((f.estimate.updatedAt || '').slice(0, 10));
    const tick = (list: DocketCheck[], label: string, on: boolean) => list.map((c) => (c.label === label && on && !c.done ? { ...c, done: true, date: day } : c));
    next.prepCommercial = tick(tick(next.prepCommercial, 'Estimation', true), 'Liste des matières premières', materials.length > 0);
    next.prepStudio = tick(next.prepStudio, 'Die line pour prototype', items.some((i) => i.dielines));
    if (!next.notes.trim() && f.estimate.quoteNotes?.trim()) next.notes = f.estimate.quoteNotes.trim();
  }
  if (materials.length) locked.push('materials');
  if (production.length) locked.push('production');
  void named;
  next.link = { estimateId: f.estimate.id, no: f.estimate.no, locked, sig: JSON.stringify([next.title, next.client, next.qty, next.spec, next.processes, next.materials.map((r) => [r.key, r.budget, r.total]), next.production.map((r) => [r.key, r.budget, r.hoursAllocated]), next.packaging, next.address, next.transportCost, next.delivery, next.clientBudget, next.carrier, next.totalHours]) };
  return next;
}
