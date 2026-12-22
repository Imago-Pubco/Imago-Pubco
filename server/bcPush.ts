/**
 * "Push to Business Central": the ONLY place Imago writes to BC.
 *
 * Rules:
 *  - nothing here runs by itself: every write starts from a person's click, on records they ticked;
 *  - the server recomputes the plan (a read of BC) at the moment of writing, never trusting a plan sent by the browser;
 *  - writes need the `bc.push` right and BC_WRITE_ENABLED=true; they go through `msFetchWrite`, the only function that may send a non-GET to BC;
 *  - every record written is added to the audit log;
 *  - invoices are only ever created as drafts: posting stays a BC action.
 */
import { randomBytes } from 'node:crypto';
import type { Invoice } from '../src/modules/accounting/types.ts';
import type { PoRecord } from '../src/modules/accounting/orders.ts';
import type { EstClient, Material, ProductDef } from '../src/modules/estimating/types.ts';
import { bcCompany, bcGet, bcLit, findSalesOrderByCustomerPo, getPurchaseOrder, assertBc } from './bc.ts';
import { accountByNumber } from './accounts.ts';
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { HttpError, msFetchWrite } from './ms.ts';
import { diffFields, type Change } from './bcDiff.ts';
import { CUSTOMER_EDIT_FIELDS, CustomerEditSchema, type CustomerEdit, type CustomerFieldChange, type CustomerPushPreview, type CustomerPushResult } from '../src/modules/sales/customerEdit.ts';

export { diffFields, type Change };

const SCOPE = 'https://api.businesscentral.dynamics.com/.default';
const now = () => new Date().toISOString();

export type PushKind = 'materials' | 'products' | 'customers' | 'purchaseInvoices' | 'salesInvoices';
export const PUSH_KINDS: PushKind[] = ['materials', 'products', 'customers', 'purchaseInvoices', 'salesInvoices'];

export interface PushCandidate {
  id: string;
  label: string;
  detail: string;
}
export interface PushPlan {
  id: string;
  label: string;
  action: 'create' | 'update' | 'none' | 'blocked';
  changes: Change[];
  note?: string;
}
export interface PushResult extends PushPlan {
  ok: boolean;
  bcNo?: string;
  error?: string;
  /** The name went through but BC refused the cost: the item already has ledger entries (BC's own rule). */
  costLocked?: boolean;
  /** With costLocked: the cost Imago holds and the cost BC keeps. */
  imagoCost?: number;
  bcCost?: number;
}

/** Whether pushing is possible at all, and why not. */
export function pushStatus() {
  return { enabled: config.bc.enabled && config.bc.writeEnabled, configured: config.bc.enabled, writeEnabled: config.bc.writeEnabled, environment: config.bc.environment };
}
function assertPush() {
  assertBc();
  if (!config.bc.writeEnabled) throw new HttpError(403, 'Writing to Business Central is switched off on this server (BC_WRITE_ENABLED=true in .env turns it on).');
}

type Raw = Record<string, unknown>;
async function bcFind(entity: string, field: string, value: string): Promise<Raw | undefined> {
  const r = await bcGet<{ value: Raw[] }>(`${bcCompany()}/${entity}?$top=1&$filter=${encodeURIComponent(`${field} eq ${bcLit(value)}`)}`);
  return r.value[0];
}
async function bcSend<T = Raw>(method: 'POST' | 'PATCH', url: string, body: unknown): Promise<T> {
  const res = await msFetchWrite(SCOPE, url, { method, body: JSON.stringify(body), ...(method === 'PATCH' ? { headers: { 'If-Match': '*' } } : {}) });
  return (await res.json()) as T;
}

/* ---------- items: Estimation materials and packaging products ---------- */

interface ItemWish {
  number: string;
  name: string;
  /** Cost per unit to write; undefined = leave BC's cost alone. */
  cost?: number;
}

const materialWish = (m: Material): ItemWish => ({ number: (m.bcNo ?? m.code).trim(), name: m.name, cost: m.bcNo ? m.bcUnitCost : undefined });
const productWish = (p: ProductDef): ItemWish => ({ number: (p.bcNo ?? p.code).trim(), name: p.description, cost: p.unitCost });

/** A plan plus what apply needs to write it (never sent to the browser). */
interface Planned extends PushPlan {
  wish?: unknown;
  bcId?: string;
  bcNo?: string;
  vendorNo?: string;
  /** Unit cost BC holds today (items). */
  bcCost?: number;
  order?: NonNullable<Awaited<ReturnType<typeof findSalesOrderByCustomerPo>>>;
}

async function planItem(id: string, label: string, w: ItemWish): Promise<Planned> {
  if (!w.number) return { id, label, action: 'blocked', changes: [], note: 'No code: give it a code first.', wish: w };
  if (!w.name.trim()) return { id, label, action: 'blocked', changes: [], note: 'No name.', wish: w };
  const cur = await bcFind('items', 'number', w.number);
  if (!cur) {
    const changes: Change[] = [{ field: 'Item no.', from: '—', to: w.number }, { field: 'Name', from: '—', to: w.name }];
    if (w.cost !== undefined) changes.push({ field: 'Unit cost', from: '—', to: String(w.cost) });
    return { id, label, action: 'create', changes, wish: w };
  }
  const changes = diffFields({ displayName: cur.displayName, unitCost: cur.unitCost }, { displayName: w.name, unitCost: w.cost }, { displayName: 'Name', unitCost: 'Unit cost' });
  return { id, label, action: changes.length ? 'update' : 'none', changes, wish: w, bcId: String(cur.id), bcCost: typeof cur.unitCost === 'number' ? cur.unitCost : undefined };
}

/** BC refuses to change the Unit Cost of an item that already has ledger entries (its costing is driven by those entries). */
export const isCostLocked = (e: unknown) => {
  const text = e instanceof HttpError ? `${e.message} ${e.body}` : e instanceof Error ? e.message : String(e);
  return /ledger entr/i.test(text) && /unit cost/i.test(text);
};

async function applyItem(p: Planned): Promise<{ no: string; costLocked: boolean }> {
  const w = p.wish as ItemWish;
  const body = { displayName: w.name, ...(w.cost !== undefined ? { unitCost: w.cost } : {}) };
  if (p.action === 'create') {
    const r = await bcSend<{ number: string }>('POST', `${bcCompany()}/items`, { number: w.number, type: 'Inventory', ...body });
    return { no: r.number ?? w.number, costLocked: false };
  }
  const costLocked = await patchItem(bcSend, `${bcCompany()}/items(${p.bcId})`, w.name, w.cost);
  return { no: w.number, costLocked };
}

/**
 * Updates an item. If BC refuses the cost (ledger entries), the name alone is sent and true is returned; any other error stays an error.
 */
export async function patchItem(send: (method: 'PATCH', url: string, body: unknown) => Promise<unknown>, url: string, name: string, cost?: number): Promise<boolean> {
  try {
    await send('PATCH', url, { displayName: name, ...(cost !== undefined ? { unitCost: cost } : {}) });
    return false;
  } catch (e) {
    if (cost === undefined || !isCostLocked(e)) throw e;
    await send('PATCH', url, { displayName: name });
    return true;
  }
}

/* ---------- customers: Imago clients ---------- */

function customerWish(c: EstClient) {
  const contact = c.contacts?.find((x) => x.email) ?? c.contacts?.[0];
  return {
    displayName: c.name,
    email: contact?.email,
    phoneNumber: contact?.phone,
    addressLine1: c.street,
    city: c.city,
    state: c.province,
    postalCode: c.postalCode,
    ...(c.country && /^[A-Za-z]{2}$/.test(c.country.trim()) ? { country: c.country.trim().toUpperCase() } : {}),
  } as Record<string, string | undefined>;
}
const CUSTOMER_LABELS = { displayName: 'Name', email: 'E-mail', phoneNumber: 'Phone', addressLine1: 'Address', city: 'City', state: 'Province', postalCode: 'Postal code', country: 'Country' };

/* ---------- invoices ---------- */

async function planPurchaseInvoice(inv: Invoice): Promise<Planned> {
  const label = `${inv.vendorName} #${inv.invoiceNo}`;
  if (inv.stage === 'posted' || inv.bcInvoiceNo) return { id: inv.id, label, action: 'blocked', changes: [], note: `Already sent (${inv.bcInvoiceNo ?? 'BC'}).` };
  const po = inv.poNo ? await getPurchaseOrder(inv.poNo) : undefined;
  const vendorNo = inv.vendorNo ?? po?.vendorNo;
  if (!vendorNo) return { id: inv.id, label, action: 'blocked', changes: [], note: 'Vendor number unknown: link the invoice to a BC vendor first.' };
  return {
    id: inv.id, label, action: 'create', vendorNo,
    changes: [
      { field: 'Vendor', from: '—', to: `${vendorNo} ${inv.vendorName}` },
      { field: 'Vendor invoice no.', from: '—', to: inv.invoiceNo },
      { field: 'Invoice date', from: '—', to: inv.invoiceDate },
      { field: 'Total', from: '—', to: `${inv.total} ${inv.currency}` },
      { field: 'Lines', from: '—', to: String(inv.lines.length) },
    ],
    note: 'Created as a draft purchase invoice in BC; posting stays in BC.',
  };
}

async function createPurchaseInvoice(inv: Invoice, vendorNo: string): Promise<string> {
  const header = {
    vendorNumber: vendorNo,
    vendorInvoiceNumber: inv.invoiceNo,
    invoiceDate: inv.invoiceDate,
    ...(inv.dueDate ? { dueDate: inv.dueDate } : {}),
    ...(inv.currency && inv.currency !== config.bc.localCurrency ? { currencyCode: inv.currency } : {}),
  };
  const created = await bcSend<{ id: string; number: string }>('POST', `${bcCompany()}/purchaseInvoices`, header);
  for (const l of inv.lines) {
    await bcSend('POST', `${bcCompany()}/purchaseInvoices(${created.id})/purchaseInvoiceLines`, {
      lineType: 'Item', lineObjectNumber: l.itemNo, description: l.description, quantity: l.quantity, directUnitCost: l.unitPrice,
      ...(l.uom ? { unitOfMeasureCode: l.uom } : {}),
    });
  }
  return created.number;
}

async function planSalesInvoice(po: PoRecord): Promise<Planned> {
  const label = `${po.partyName} PO ${po.poNo}`;
  if (po.stage === 'invoiced' || po.bcInvoiceNo) return { id: po.id, label, action: 'blocked', changes: [], note: `Already invoiced (${po.bcInvoiceNo ?? 'BC'}).` };
  const order = await findSalesOrderByCustomerPo(po.poNo);
  if (!order) return { id: po.id, label, action: 'blocked', changes: [], note: `No BC sales order found for PO ${po.poNo}.` };
  return {
    id: po.id, label, action: 'create', order,
    changes: [
      { field: 'Customer', from: '—', to: `${order.customerNo} ${order.customerName}` },
      { field: 'External document no.', from: '—', to: po.poNo },
      { field: 'Total', from: '—', to: `${po.total} ${po.currency}` },
      { field: 'Lines', from: '—', to: String(po.lines.length) },
    ],
    note: `Created as a draft sales invoice in BC (order ${order.no}); posting stays in BC.`,
  };
}

async function createSalesInvoice(po: PoRecord, order: NonNullable<Awaited<ReturnType<typeof findSalesOrderByCustomerPo>>>): Promise<{ id: string; no: string }> {
  const header = {
    customerNumber: order.customerNo,
    externalDocumentNumber: po.poNo,
    invoiceDate: now().slice(0, 10),
    ...(order.currency && order.currency !== config.bc.localCurrency ? { currencyCode: order.currency } : {}),
  };
  const created = await bcSend<{ id: string; number: string }>('POST', `${bcCompany()}/salesInvoices`, header);
  for (const l of po.lines) {
    await bcSend('POST', `${bcCompany()}/salesInvoices(${created.id})/salesInvoiceLines`, {
      lineType: 'Item', lineObjectNumber: l.itemNo, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice,
      ...(l.uom ? { unitOfMeasureCode: l.uom } : {}),
    });
  }
  return { id: created.id, no: created.number };
}

/* ---------- candidates, plan, apply ---------- */

export async function candidates(kind: PushKind): Promise<PushCandidate[]> {
  switch (kind) {
    case 'materials': {
      const rows = await db.listDocs<Material>('est.materials');
      return rows.filter((m) => !m.bcNo || overridden(m)).map((m) => ({ id: m.id, label: `${m.code} ${m.name}`.trim(), detail: m.bcNo ? 'Imago-override' : 'Imago only' }));
    }
    case 'products': {
      const rows = await db.listDocs<ProductDef>('est.products');
      return rows.filter((p) => !p.bcNo || p.description !== p.bc?.description || p.unitCost !== p.bc?.unitCost).map((p) => ({ id: p.id, label: `${p.code} ${p.description}`.trim(), detail: p.bcNo ? 'Imago-override' : 'Imago only' }));
    }
    case 'customers':
      return (await db.listDocs<EstClient>('est.clients')).filter((c) => !c.archived).map((c) => ({ id: c.id, label: c.name, detail: c.dynamicsNo ? `BC ${c.dynamicsNo}` : 'not in BC yet' }));
    case 'purchaseInvoices':
      return (await db.listDocs<Invoice>('acc.invoices')).filter((i) => i.stage === 'validated').map((i) => ({ id: i.id, label: `${i.vendorName} #${i.invoiceNo}`, detail: `${i.total} ${i.currency}` }));
    case 'salesInvoices':
      return (await db.listDocs<PoRecord>('acc.pos')).filter((p) => p.direction === 'customer' && p.stage === 'matched').map((p) => ({ id: p.id, label: `${p.partyName} PO ${p.poNo}`, detail: `${p.total} ${p.currency}` }));
  }
}

/** Same rule as the screens (bcMaterials.materialSource), kept here without importing client code that needs the DOM. */
function overridden(m: Material): boolean {
  if (!m.bcNo || !m.bc) return false;
  if (m.name !== m.bc.name || (m.bcUnitCost ?? 0) !== m.bc.unitCost) return true;
  const a = ((m.sheetWidthMm ?? 0) * (m.sheetHeightMm ?? 0)) / 1_000_000;
  const expected = a > 0 && (m.bcUnitCost ?? 0) > 0 ? (m.bcUnitCost ?? 0) / a : 0;
  return Math.abs(expected - m.costPerM2) > 0.005;
}

async function planOne(kind: PushKind, id: string): Promise<Planned> {
  const missing = { id, label: id, action: 'blocked' as const, changes: [], note: 'Record not found.' };
  switch (kind) {
    case 'materials': {
      const m = await db.getDoc<Material>('est.materials', id);
      return m ? await planItem(id, `${m.code} ${m.name}`.trim(), materialWish(m)) : missing;
    }
    case 'products': {
      const p = await db.getDoc<ProductDef>('est.products', id);
      return p ? await planItem(id, `${p.code} ${p.description}`.trim(), productWish(p)) : missing;
    }
    case 'customers': {
      const c = await db.getDoc<EstClient>('est.clients', id);
      if (!c) return missing;
      const wish = customerWish(c);
      if (!c.name.trim()) return { id, label: id, action: 'blocked', changes: [], note: 'No name.' };
      const cur = c.dynamicsNo ? await bcFind('customers', 'number', c.dynamicsNo) : await bcFind('customers', 'displayName', c.name);
      if (!cur) {
        const changes = Object.entries(wish).filter(([, v]) => v).map(([k, v]) => ({ field: CUSTOMER_LABELS[k as keyof typeof CUSTOMER_LABELS] ?? k, from: '—', to: String(v) }));
        return { id, label: c.name, action: 'create', changes, wish };
      }
      const holder = await accountByNumber(String(cur.number));
      if (holder && holder.id !== c.id) return { id, label: c.name, action: 'blocked', changes: [], note: `BC customer ${String(cur.number)} already has an account in Imago (${holder.name}): merge the two in Sales → Customers → Matches.` };
      const changes = diffFields(cur, Object.fromEntries(Object.entries(wish).filter(([, v]) => v)), CUSTOMER_LABELS);
      return { id, label: c.name, action: changes.length ? 'update' : 'none', changes, wish, bcId: String(cur.id), bcNo: String(cur.number), note: c.dynamicsNo ? undefined : 'A customer with this name already exists in BC: it will be linked and updated, not duplicated.' };
    }
    case 'purchaseInvoices': {
      const i = await db.getDoc<Invoice>('acc.invoices', id);
      return i ? await planPurchaseInvoice(i) : missing;
    }
    case 'salesInvoices': {
      const p = await db.getDoc<PoRecord>('acc.pos', id);
      return p ? await planSalesInvoice(p) : missing;
    }
  }
}

const strip = (p: Planned): PushPlan => ({ id: p.id, label: p.label, action: p.action, changes: p.changes, note: p.note });

/** What a push would do, record by record. Reads BC only. */
export async function preview(kind: PushKind, ids: string[]): Promise<PushPlan[]> {
  assertBc();
  const out: PushPlan[] = [];
  for (const id of ids.slice(0, 200)) out.push(strip(await planOne(kind, id)));
  return out;
}

async function audit(userId: string, kind: PushKind, detail: string) {
  await db.insertDoc('audit', { id: 'a_' + randomBytes(8).toString('hex'), at: now(), userId, action: `bc.push.${kind}`, detail, ip: '' });
  broadcast('audit');
}

/** Writes the ticked records to BC, one by one. A failure on one record does not stop the others. */
export async function apply(kind: PushKind, ids: string[], userId: string): Promise<PushResult[]> {
  assertPush();
  const results: PushResult[] = [];
  for (const id of ids.slice(0, 200)) {
    const plan = await planOne(kind, id); // recomputed now, from BC and from Imago
    const base = strip(plan);
    if (plan.action === 'blocked' || plan.action === 'none') {
      results.push({ ...base, ok: plan.action === 'none' });
      continue;
    }
    try {
      let bcNo = '';
      let locked: Pick<PushResult, 'costLocked' | 'imagoCost' | 'bcCost'> | undefined;
      if (kind === 'materials' || kind === 'products') {
        const done = await applyItem(plan);
        bcNo = done.no;
        const t = now();
        if (kind === 'materials') {
          const m = (await db.getDoc<Material>('est.materials', id))!;
          const w = materialWish(m);
          // Cost locked: the Imago cost stays as an override and BC keeps its own, so the row still reads "Imago-override".
          const synced = done.costLocked ? (plan.bcCost ?? m.bc?.unitCost ?? 0) : (w.cost ?? m.bcUnitCost ?? 0);
          await db.updateDoc<Material>('est.materials', id, { bcNo, bcCategory: m.bcCategory ?? '', bcUnitCost: w.cost ?? m.bcUnitCost, bc: { name: m.name, unitCost: synced, syncedAt: t } });
          if (done.costLocked) locked = { costLocked: true, imagoCost: w.cost, bcCost: plan.bcCost };
        } else {
          const p = (await db.getDoc<ProductDef>('est.products', id))!;
          const synced = done.costLocked ? (plan.bcCost ?? p.bc?.unitCost ?? 0) : p.unitCost;
          await db.updateDoc<ProductDef>('est.products', id, { bcNo, bcCategory: p.bcCategory ?? '', bc: { description: p.description, unitCost: synced, syncedAt: t } });
          if (done.costLocked) locked = { costLocked: true, imagoCost: p.unitCost, bcCost: plan.bcCost };
        }
      } else if (kind === 'customers') {
        const c = (await db.getDoc<EstClient>('est.clients', id))!;
        const wish = Object.fromEntries(Object.entries(plan.wish as Record<string, string | undefined>).filter(([, v]) => v));
        if (plan.action === 'create') {
          bcNo = (await bcSend<{ number: string }>('POST', `${bcCompany()}/customers`, wish)).number;
        } else {
          await bcSend('PATCH', `${bcCompany()}/customers(${String(plan.bcId)})`, wish);
          bcNo = String(plan.bcNo ?? c.dynamicsNo ?? '');
        }
        await db.updateDoc<EstClient>('est.clients', id, { dynamicsNo: bcNo, syncDynamics: 'synced' });
      } else if (kind === 'purchaseInvoices') {
        const inv = (await db.getDoc<Invoice>('acc.invoices', id))!;
        bcNo = await createPurchaseInvoice(inv, String(plan.vendorNo));
        await db.updateDoc<Invoice>('acc.invoices', id, {
          stage: 'posted', bcInvoiceNo: bcNo, postedAt: now(), approvedBy: userId, approvedAt: now(),
          history: [...inv.history, { at: now(), userId, action: 'posted', note: `BC draft ${bcNo}` }],
        });
        broadcast('acc.invoices');
      } else {
        const po = (await db.getDoc<PoRecord>('acc.pos', id))!;
        const order = plan.order!;
        const created = await createSalesInvoice(po, order);
        bcNo = created.no;
        await db.updateDoc<PoRecord>('acc.pos', id, {
          stage: 'invoiced', bcOrderId: order.id, bcOrderNo: order.no, bcInvoiceId: created.id, bcInvoiceNo: created.no, approvedBy: userId, approvedAt: now(),
          history: [...po.history, { at: now(), userId, action: 'invoiced', note: `BC draft ${created.no}` }],
        });
        broadcast('acc.pos');
      }
      await audit(userId, kind, `${plan.action} ${base.label} -> ${bcNo} (${config.bc.environment})${locked ? ' [name only: BC refused the cost, the item has ledger entries]' : ''}`);
      results.push({ ...base, ok: true, bcNo, ...locked });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await audit(userId, kind, `FAILED ${plan.action} ${base.label}: ${error}`);
      results.push({ ...base, ok: false, error });
    }
  }
  broadcast(kind === 'materials' ? 'est.materials' : kind === 'products' ? 'est.products' : kind === 'customers' ? 'est.clients' : 'acc');
  return results;
}

/* ---------- one Business Central customer, edited on its card (Ventes → Clients → Modifier) ---------- */

/**
 * The customer card's "Push to BC": only the fields of CUSTOMER_EDIT_FIELDS, validated by CustomerEditSchema. The plan is
 * recomputed from BC each time (preview and apply), and the write carries the ETag read just before, so a change made in
 * BC in the meantime makes BC refuse the write instead of being overwritten.
 */
async function planCustomerEdit(no: string, raw: unknown): Promise<{ preview: CustomerPushPreview; cur?: Raw; wish: CustomerEdit }> {
  assertBc();
  const parsed = CustomerEditSchema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, `Invalid customer fields: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  const wish = parsed.data as CustomerEdit;
  if (typeof wish.country === 'string' && wish.country) wish.country = wish.country.trim().toUpperCase();
  const cur = await bcFind('customers', 'number', no);
  if (!cur) throw new HttpError(404, `Customer ${no} not found in Business Central.`);
  const show = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  const changes: CustomerFieldChange[] = [];
  for (const f of CUSTOMER_EDIT_FIELDS) {
    if (!(f.key in wish)) continue;
    const to = wish[f.key];
    const from = cur[f.key];
    const same = typeof to === 'number' ? Number(from ?? 0) === to : show(from).trim() === show(to).trim();
    if (!same) changes.push({ key: f.key, from: show(from), to: show(to) });
  }
  return {
    preview: { number: no, name: show(cur.displayName), environment: config.bc.environment, changes, writeEnabled: config.bc.writeEnabled },
    cur,
    wish,
  };
}

/** What the push would change on this customer. Reads BC only. */
export async function previewCustomerEdit(no: string, raw: unknown): Promise<CustomerPushPreview> {
  return (await planCustomerEdit(no, raw)).preview;
}

/** Writes the changed fields of one customer to BC (needs bc.push and BC_WRITE_ENABLED=true), and logs it. */
export async function applyCustomerEdit(no: string, raw: unknown, userId: string): Promise<CustomerPushResult> {
  assertPush();
  const { preview, cur, wish } = await planCustomerEdit(no, raw); // recomputed now, from BC
  if (!preview.changes.length) return { ...preview, ok: true };
  const body = Object.fromEntries(preview.changes.map((c) => [c.key, wish[c.key]]));
  const etag = typeof cur?.['@odata.etag'] === 'string' ? (cur['@odata.etag'] as string) : '*';
  const summary = preview.changes.map((c) => `${c.key}: "${c.from}" -> "${c.to}"`).join('; ');
  try {
    const res = await msFetchWrite(SCOPE, `${bcCompany()}/customers(${String(cur!.id)})`, { method: 'PATCH', body: JSON.stringify(body), headers: { 'If-Match': etag } });
    await res.text();
    await audit(userId, 'customers', `update BC customer ${no} ${preview.name} (${config.bc.environment}): ${summary}`);
    return { ...preview, ok: true };
  } catch (e) {
    const conflict = e instanceof HttpError && (e.status === 409 || e.status === 412);
    const error = conflict ? 'This customer was changed in Business Central in the meantime: reload the card and try again.' : e instanceof Error ? e.message : String(e);
    await audit(userId, 'customers', `FAILED update BC customer ${no} ${preview.name}: ${error}`);
    return { ...preview, ok: false, error };
  }
}
