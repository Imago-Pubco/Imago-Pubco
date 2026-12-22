/**
 * Accounts (customers and prospects): one permanent record each, in `est.clients`.
 *
 * The rules kept here, whatever screen or import writes:
 *  - an account is never deleted, only archived, and its id never changes;
 *  - a Business Central number belongs to one active account only, and does not change once set;
 *  - records are tied to an account by a person's confirmation, can be untied, and keep the name typed at the time.
 * Business Central is only read.
 */
import { randomBytes } from 'node:crypto';
import type { Request, Response, Router } from 'express';
import type { Estimate } from '../src/modules/estimating/types.ts';
import {
  buildMatching, buildOverview, idsOf, isActive, LINKABLE, mergeRefusal, normName, pairKey, resolveAccount, type Account, type Linkable, type MatchData,
} from '../src/modules/sales/accounts.ts';
import type { Quote, SalesRequest } from '../src/modules/sales/types.ts';
import type { WorkOrder } from '../src/modules/workorders/types.ts';
import type { AuthInfo } from './auth.ts';
import * as bcCustomers from './bcCustomers.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';

export const ACCOUNTS = 'est.clients';
const NOT_DUPLICATES = 'crm.notDuplicates';
const now = () => new Date().toISOString();
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** Lets a null clear a key in the JSON merge (undefined would be dropped). */
const CLEAR = null as unknown as undefined;

/** Fields of an account that only the routes below write. */
export const ACCOUNT_SERVER_FIELDS = ['archived', 'archivedAt', 'mergedInto'];

const accountMap = async () => new Map((await db.listDocs<Account>(ACCOUNTS)).map((a) => [a.id, a]));

export async function accountByNumber(no: string): Promise<Account | undefined> {
  const r = await db.pool.query(
    `select data from docs where collection = $1 and data->>'dynamicsNo' = $2 and coalesce(data->>'archived','') <> 'true' order by seq limit 1`,
    [ACCOUNTS, no],
  );
  return r.rows[0]?.data as Account | undefined;
}

/** The active account a browser may tie a new record to; undefined for an unknown or archived one. */
export async function usableAccount(id: unknown): Promise<Account | undefined> {
  const key = str(id, 120);
  const a = key ? resolveAccount(await accountMap(), key) : undefined;
  return a && isActive(a) ? a : undefined;
}

/** Why a write to an account through the generic record API is refused (undefined: allowed). */
export async function refuseAccountWrite(id: string, body: Record<string, unknown>, existing?: Account): Promise<{ status: number; error: string } | undefined> {
  if ('name' in body && !str(body.name)) return { status: 400, error: 'A client needs a name.' };
  if (existing?.archived) return { status: 409, error: 'Ce compte est archivé. / This account is archived.' };
  if (!('dynamicsNo' in body)) return undefined;
  const no = str(body.dynamicsNo, 40);
  if (existing?.dynamicsNo && no !== existing.dynamicsNo) return { status: 409, error: 'Le numéro Business Central d’un compte ne change pas. / An account keeps its Business Central number.' };
  body.dynamicsNo = no || undefined;
  const holder = no ? await accountByNumber(no) : undefined;
  if (holder && holder.id !== id) return { status: 409, error: numberTaken(no) };
  return undefined;
}
export const numberTaken = (no = '') => `Le numéro Business Central ${no} appartient déjà à un autre compte. / Business Central number ${no} already belongs to another account.`;

/** The account of a BC customer, created the first time with its number and name only. */
async function ensureAccount(no: string, name: string): Promise<{ account: Account; created: boolean }> {
  const found = await accountByNumber(no);
  if (found) return { account: found, created: false };
  const taken = await db.getDoc<Account>(ACCOUNTS, `bc-${no}`);
  const doc: Account = { id: taken ? `cli_${randomBytes(8).toString('hex')}` : `bc-${no}`, name: name || no, contacts: [], syncDynamics: 'synced', dynamicsNo: no, createdAt: now() };
  try {
    await db.insertDoc(ACCOUNTS, doc);
    return { account: doc, created: true };
  } catch (e) {
    // Opened twice at the same moment: the other call created it.
    const again = (e as { code?: string }).code === '23505' ? await accountByNumber(no) : undefined;
    if (again) return { account: again, created: false };
    throw e;
  }
}

async function matchData(): Promise<MatchData> {
  const [accounts, contacts, requests, estimates, workOrders, notDuplicates] = await Promise.all([
    db.listDocs<Account>(ACCOUNTS),
    db.listDocs<MatchData['contacts'][number]>('sales.customerContacts'),
    db.listDocs<SalesRequest>('sales.requests'),
    db.listDocs<Estimate>('est.estimates'),
    db.listDocs<WorkOrder>('wo.orders'),
    db.getMeta<string[]>(NOT_DUPLICATES),
  ]);
  return { accounts, contacts, requests, estimates, workOrders, notDuplicates: notDuplicates ?? [] };
}

/** The records tied to these accounts, directly or through their request or estimate (all found by index). */
async function relatedDocs(ids: string[]) {
  const q = async <T>(collection: string, where: string, list: string[]) =>
    list.length ? ((await db.pool.query(`select data from docs where collection = $1 and ${where} = any($2::text[])`, [collection, list])).rows.map((r) => r.data as T)) : [];
  const merge = <T extends { id: string }>(...lists: T[][]) => [...new Map(lists.flat().map((x) => [x.id, x])).values()];
  const byAccount = await q<SalesRequest>('sales.requests', "data->>'accountId'", ids);
  const reqIds = byAccount.map((r) => r.id);
  const estimates = merge(await q<Estimate>('est.estimates', "data->>'clientId'", ids), await q<Estimate>('est.estimates', "data->>'requestId'", reqIds));
  const workOrders = merge(
    await q<WorkOrder>('wo.orders', "data->>'accountId'", ids),
    await q<WorkOrder>('wo.orders', "data->>'requestId'", reqIds),
    await q<WorkOrder>('wo.orders', "data->>'estimateId'", estimates.map((e) => e.id)),
  );
  // The request of an estimate or file found by its own client, to know which account the request itself follows.
  const missing = [...estimates, ...workOrders].map((x) => x.requestId).filter((x): x is string => !!x && !reqIds.includes(x));
  const requests = merge(byAccount, await q<SalesRequest>('sales.requests', 'id', [...new Set(missing)]));
  return { requests, estimates, workOrders, quotes: await q<Quote>('sales.quotes', "data->>'requestId'", reqIds) };
}

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: (e?: unknown) => void) => void;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
  audit: (userId: string, action: string, detail?: string, ip?: string) => Promise<void>;
}

export function registerAccountRoutes(r: Router, { wrap, me, forbid, audit }: Helpers) {
  const mayRead = (a: AuthInfo) => a.canAny('sales.access', 'sales.customers', 'sales.accounts.match');
  const mayEdit = (a: AuthInfo) => a.can('sales.edit');
  const mayMatch = (a: AuthInfo) => a.can('sales.accounts.match');

  /** The account of a BC customer number, created on first use. 404 when BC does not know it (or cannot be read). */
  r.post('/crm/accounts/by-number', wrap(async (req, res) => {
    if (!me(req).can('sales.customers')) return forbid(res);
    const no = str(req.body?.no, 40);
    if (!no) return res.status(400).json({ error: 'number_required' });
    const found = await accountByNumber(no);
    if (found) return res.json(found);
    const card = await bcCustomers.getCustomer(no, false, 'base');
    const data = card?.standard.state === 'ok' ? card.standard.data : undefined;
    if (!data) return res.status(404).json({ error: 'not_found' });
    // The number as BC writes it, not as it was typed in the address.
    const { account, created } = await ensureAccount(String(data.number ?? no), String(data.displayName ?? ''));
    if (created) {
      broadcast(ACCOUNTS);
      await audit(me(req).user.id, 'crm.account.create', `${account.name} (BC ${account.dynamicsNo})`, req.ip ?? '');
    }
    res.json(account);
  }));

  /** Gives an account to every BC customer that has none. Reads BC, writes in Imago only. */
  let syncing = false;
  r.post('/crm/accounts/sync-bc', wrap(async (req, res) => {
    const a = me(req);
    if (!mayMatch(a) || !a.can('sales.customers')) return forbid(res);
    if (syncing) return res.status(409).json({ error: 'already_running' });
    syncing = true;
    try {
      let read = 0;
      let created = 0;
      for (let skip = 0; skip < 100_000; ) {
        const page = await bcCustomers.listCustomers('', skip, 200);
        for (const c of page.rows) {
          read++;
          if ((await ensureAccount(c.number, c.name)).created) created++;
        }
        skip += page.rows.length;
        if (!page.hasMore || !page.rows.length) break;
      }
      if (created) broadcast(ACCOUNTS);
      await audit(a.user.id, 'crm.accounts.sync', `${created} / ${read}`, req.ip ?? '');
      res.json({ read, created });
    } finally {
      syncing = false;
    }
  }));

  /** A new prospect. When one with the same name exists it is shown first; `force` creates it anyway. */
  r.post('/crm/accounts', wrap(async (req, res) => {
    const a = me(req);
    if (!mayEdit(a)) return forbid(res);
    const b = (req.body ?? {}) as Record<string, unknown>;
    const name = str(b.name);
    if (!name) return res.status(400).json({ error: 'name_required' });
    const same = [...(await accountMap()).values()].filter((x) => isActive(x) && normName(x.name) === normName(name));
    if (same.length && b.force !== true) return res.status(409).json({ error: 'similar_account', accounts: same.slice(0, 5).map((x) => ({ id: x.id, name: x.name, dynamicsNo: x.dynamicsNo })) });
    const contacts = (Array.isArray(b.contacts) ? b.contacts : []).slice(0, 50).map((c) => c as Record<string, unknown>).filter((c) => str(c?.name) || str(c?.email))
      .map((c) => ({ id: `ct_${randomBytes(6).toString('hex')}`, name: str(c.name), email: str(c.email, 254) || undefined, phone: str(c.phone, 60) || undefined, role: str(c.role) || undefined }));
    const text = Object.fromEntries(['street', 'city', 'province', 'postalCode', 'country', 'businessNo', 'phone', 'email'].map((k) => [k, str(b[k], 300)]).filter(([, v]) => v));
    const doc: Account = { ...text, id: `cli_${randomBytes(8).toString('hex')}`, name, contacts, syncDynamics: 'none', createdAt: now() };
    await db.insertDoc(ACCOUNTS, doc);
    broadcast(ACCOUNTS);
    await audit(a.user.id, 'crm.account.create', name, req.ip ?? '');
    res.status(201).json(doc);
  }));

  r.get('/crm/accounts/:id/overview', wrap(async (req, res) => {
    const a = me(req);
    if (!mayRead(a)) return forbid(res);
    const accounts = await accountMap();
    const account = resolveAccount(accounts, String(req.params.id));
    if (!account) return res.status(404).json({ error: 'not_found' });
    const ids = idsOf(accounts, account.id);
    res.json(buildOverview(account, ids, await relatedDocs(ids), {
      requests: a.canAny('sales.access', 'estimating.access', 'workorders.access'),
      estimates: a.can('estimating.access'),
      quotes: a.can('sales.access'),
      workOrders: a.canAny('workorders.access', 'sales.access'),
    }));
  }));

  r.post('/crm/accounts/:id/archive', wrap(async (req, res) => {
    const a = me(req);
    if (!a.canAny('sales.edit', 'estimating.edit')) return forbid(res);
    const account = await db.getDoc<Account>(ACCOUNTS, String(req.params.id));
    if (!account) return res.status(404).json({ error: 'not_found' });
    const archived = req.body?.archived !== false;
    if (account.mergedInto) return res.status(409).json({ error: 'account_merged' });
    // A BC customer is blocked in BC; archiving it here would only hide it, and it would come back.
    if (archived && account.dynamicsNo) return res.status(409).json({ error: 'bc_customer_stays' });
    const doc = await db.updateDoc<Account>(ACCOUNTS, account.id, { archived: archived || CLEAR, archivedAt: archived ? now() : CLEAR });
    broadcast(ACCOUNTS);
    await audit(a.user.id, archived ? 'crm.account.archive' : 'crm.account.restore', account.name, req.ip ?? '');
    res.json(doc);
  }));

  /** A duplicate goes into the account kept. Nothing is rewritten: its records are read through `mergedInto`, so it can be undone. */
  r.post('/crm/accounts/:id/merge', wrap(async (req, res) => {
    const a = me(req);
    if (!mayMatch(a)) return forbid(res);
    const from = await db.getDoc<Account>(ACCOUNTS, String(req.params.id));
    const into = await db.getDoc<Account>(ACCOUNTS, str(req.body?.into, 120));
    const refusal = mergeRefusal(from, into);
    if (refusal || !from || !into) return res.status(refusal === 'account_not_found' ? 404 : 409).json({ error: refusal });
    await db.updateDoc<Account>(ACCOUNTS, from.id, { mergedInto: into.id, archived: true, archivedAt: now() });
    broadcast(ACCOUNTS);
    await audit(a.user.id, 'crm.account.merge', `${from.name} (${from.id}) → ${into.name} (${into.id})`, req.ip ?? '');
    res.json({ ok: true });
  }));

  r.post('/crm/accounts/:id/unmerge', wrap(async (req, res) => {
    const a = me(req);
    if (!mayMatch(a)) return forbid(res);
    const from = await db.getDoc<Account>(ACCOUNTS, String(req.params.id));
    if (!from?.mergedInto) return res.status(409).json({ error: 'not_merged' });
    await db.updateDoc<Account>(ACCOUNTS, from.id, { mergedInto: CLEAR, archived: CLEAR, archivedAt: CLEAR });
    broadcast(ACCOUNTS);
    await audit(a.user.id, 'crm.account.unmerge', `${from.name} (${from.id})`, req.ip ?? '');
    res.json({ ok: true });
  }));

  r.get('/crm/matching', wrap(async (req, res) => {
    if (!mayMatch(me(req))) return forbid(res);
    res.json(buildMatching(await matchData()));
  }));

  r.post('/crm/matching/not-duplicate', wrap(async (req, res) => {
    const a = me(req);
    if (!mayMatch(a)) return forbid(res);
    const [x, y] = [str(req.body?.a, 120), str(req.body?.b, 120)];
    if (!x || !y || x === y) return res.status(400).json({ error: 'two_accounts_required' });
    await db.setMeta(NOT_DUPLICATES, [...new Set([...((await db.getMeta<string[]>(NOT_DUPLICATES)) ?? []), pairKey(x, y)])]);
    await audit(a.user.id, 'crm.account.distinct', pairKey(x, y), req.ip ?? '');
    res.json({ ok: true });
  }));

  /**
   * Ties records to an account, or unties them (accountId null). Only the link is written. A salesperson may do it for a
   * request; estimates and production files need the right to confirm matches.
   */
  r.post('/crm/matching/link', wrap(async (req, res) => {
    const a = me(req);
    const links = (Array.isArray(req.body?.links) ? req.body.links : []) as { collection?: unknown; id?: unknown; accountId?: unknown; reason?: unknown }[];
    if (!links.length || links.length > 500) return res.status(400).json({ error: 'invalid_links' });
    if (!links.every((l) => LINKABLE.includes(l?.collection as Linkable))) return res.status(400).json({ error: 'invalid_links' });
    if (!mayMatch(a) && !(mayEdit(a) && links.every((l) => l.collection === 'sales.requests'))) return forbid(res);
    const accounts = await accountMap();
    const at = now();
    const done: string[] = [];
    const refused: { id: string; error: string }[] = [];
    for (const l of links) {
      const col = l.collection as Linkable;
      const id = str(l.id, 120);
      const field = col === 'est.estimates' ? 'clientId' : 'accountId';
      const doc = await db.getDoc<db.Doc & { no: string; accountLink?: unknown }>(col, id);
      const account = l.accountId === null ? null : resolveAccount(accounts, str(l.accountId, 120));
      if (!doc || account === undefined || (account && !isActive(account))) {
        refused.push({ id, error: doc ? 'account_not_found' : 'not_found' });
        continue;
      }
      // An estimate's client chosen by the estimator is not the review's to remove.
      if (col === 'est.estimates' && !account && !doc.accountLink) {
        refused.push({ id, error: 'not_linked_here' });
        continue;
      }
      await db.updateDoc<db.Doc & Record<string, unknown>>(col, id, { [field]: account?.id ?? null, accountLink: account ? { by: a.user.id, at, reason: str(l.reason, 20) } : null });
      done.push(`${doc.no} → ${account ? `${account.name} (${account.id})` : '—'}`);
    }
    for (const c of new Set(links.map((l) => String(l.collection)))) broadcast(c);
    for (let i = 0; i < done.length; i += 20) await audit(a.user.id, 'crm.match.link', done.slice(i, i + 20).join('; '), req.ip ?? '');
    res.json({ linked: done.length, refused });
  }));
}
