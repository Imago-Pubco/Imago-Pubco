/**
 * The activity log (collection `crm.activities`): what happened with each customer, kept for good.
 *
 *  - Most entries are derived from records that already keep their own dates (stages, notes, quotes, closing dates). Their id
 *    is fixed by the record and the date, so reading the records again never makes a second one: the first run after a
 *    deployment recovers the past, the next ones only add what is new.
 *  - What a record overwrites without a trace (blocker removed, owner changed, each opening of a quote) is written as it happens.
 *  - People add calls, e-mails, meetings and notes. Nothing is changed or deleted afterwards.
 *  - No amount is written here: the log is read by everyone who may read the request.
 */
import { randomBytes } from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import { idsOf, type Account } from '../src/modules/sales/accounts.ts';
import type { Deal } from '../src/modules/sales/opportunities.ts';
import { ACTIVITY_MANUAL, type Activity } from '../src/modules/sales/activities.ts';
import type { CustomerContact } from '../src/modules/sales/customerTypes.ts';
import type { Quote, SalesRequest } from '../src/modules/sales/types.ts';
import type { AuthInfo } from './auth.ts';
import { ACCOUNTS, usableAccount } from './accounts.ts';
import * as db from './db.ts';
import { broadcast, onChange } from './events.ts';
import { mailSource, mayReadSource, sharedFor } from './m365.ts';
import { MailRef } from './tasks.ts';

export const ACTIVITIES = 'crm.activities';
const cut = (s: string | undefined, n = 500) => (s ?? '').trim().slice(0, n);

/** The history the records themselves hold. */
export function derived(requests: SalesRequest[], quotes: Quote[], deals: Deal[]): Activity[] {
  const out: Activity[] = [];
  const byId = new Map(requests.map((r) => [r.id, r]));
  const add = (r: SalesRequest, id: string, at: string, by: string, kind: Activity['kind'], more: Partial<Activity> = {}) => {
    if (at) out.push({ id: `${r.id}:${id}`, at, by, kind, accountId: r.accountId ?? null, requestId: r.id, ...more });
  };
  for (const r of requests) {
    add(r, 'created', r.createdAt, r.createdBy, 'request_created', { text: r.source });
    for (const e of r.history ?? []) if (e.from) add(r, `work:${e.at}`, e.at, e.by, 'work_stage', { from: e.from, to: e.to, ...(e.note ? { text: cut(e.note) } : {}) });
    for (const e of r.commercialHistory ?? []) if (e.from) add(r, `sale:${e.at}`, e.at, e.by, 'sale_stage', { from: e.from, to: e.to, ...(e.note ? { text: cut(e.note) } : {}) });
    for (const n of r.notes ?? []) if (n.kind !== 'system') add(r, `note:${n.id}`, n.at, n.userId, n.kind === 'followup' ? 'followup' : 'note', { text: cut(n.text, 2000), ...(n.dueAt ? { to: n.dueAt } : {}) });
    if (r.blocker) add(r, `blocker:${r.blocker.since}`, r.blocker.since, r.blocker.userId, 'blocker_set', { to: r.blocker.kind, text: cut(r.blocker.note) });
  }
  for (const q of quotes) {
    const r = byId.get(q.requestId);
    if (!r) continue;
    const more = { quoteId: q.id, to: q.no };
    add(r, `quote:${q.id}:sent`, q.sentAt, q.sentBy, 'quote_sent', more);
    if (q.viewedAt) add(r, `quote:${q.id}:view:${q.viewedAt.slice(0, 13)}`, q.viewedAt, 'client', 'quote_viewed', more);
    if (q.response) add(r, `quote:${q.id}:answer`, q.response.at, 'client', 'quote_answered', { ...more, from: q.response.decision, text: cut(q.response.reason || q.response.comments, 2000) });
  }
  for (const d of deals) {
    const r = byId.get(d.id);
    if (r) for (const c of d.closeHistory ?? []) add(r, `closing:${c.at}`, c.at, c.by, 'closing_date', { from: c.from, to: c.to });
  }
  return out;
}

/** Ids already written, so that only what is new goes to the database. */
let known: Set<string> | null = null;
let running = false;
let again = false;

export async function syncActivities(): Promise<number> {
  known ??= new Set((await db.pool.query('select id from docs where collection = $1', [ACTIVITIES])).rows.map((r) => r.id as string));
  const [requests, quotes, deals] = await Promise.all([db.listDocs<SalesRequest>('sales.requests'), db.listDocs<Quote>('sales.quotes'), db.listDocs<Deal>('crm.deals')]);
  const fresh = derived(requests, quotes, deals).filter((a) => !known!.has(a.id));
  for (let i = 0; i < fresh.length; i += 500) await db.insertNew(ACTIVITIES, fresh.slice(i, i + 500));
  for (const a of fresh) known.add(a.id);
  if (fresh.length) broadcast(ACTIVITIES);
  return fresh.length;
}

const failed = (e: unknown) => console.error('[activities]', e instanceof Error ? e.message : e);
async function run() {
  if (running) { again = true; return; }
  running = true;
  try { do { again = false; await syncActivities(); } while (again); } catch (e) { failed(e); } finally { running = false; }
}

/** At the start, then a moment after each change of a request, a quote or a deal. */
export function startActivities() {
  let timer: NodeJS.Timeout | undefined;
  onChange((c) => {
    if (c !== 'sales.requests' && c !== 'sales.quotes') return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(), 1500);
  });
  void run();
}

/** An event no record keeps. A failure here never stops what the person was doing. */
export function logActivity(a: Omit<Activity, 'id' | 'at'> & { id?: string; at?: string }): void {
  const at = a.at ?? new Date().toISOString();
  const doc: Activity = { ...a, id: a.id ?? `x_${randomBytes(10).toString('hex')}`, at };
  db.insertNew(ACTIVITIES, [doc]).then((r) => { if (r.length) { known?.add(doc.id); broadcast(ACTIVITIES); } }, failed);
}

/** What a direct change of a request would overwrite without a trace. */
export function logRequestChange(before: SalesRequest, after: SalesRequest, by: string) {
  const base = { by, requestId: after.id, accountId: after.accountId ?? null };
  if (before.blocker && before.blocker.since !== after.blocker?.since) logActivity({ ...base, kind: 'blocker_removed', from: before.blocker.kind, text: cut(before.blocker.note) });
  if ((before.ownerId ?? '') !== (after.ownerId ?? '')) logActivity({ ...base, kind: 'owner_changed', from: before.ownerId ?? '', to: after.ownerId ?? '' });
  if ((before.dueDate ?? '') !== (after.dueDate ?? '')) logActivity({ ...base, kind: 'need_date', from: before.dueDate ?? '', to: after.dueDate ?? '' });
  const kept = new Map((after.notes ?? []).map((n) => [n.id, n]));
  for (const n of before.notes ?? []) if (n.kind === 'followup' && !n.done && kept.get(n.id)?.done) logActivity({ ...base, kind: 'followup_done', text: cut(n.text) });
}

/** One entry per hour at most for the same quote: a refreshed page is not a new visit. */
export function logQuoteView(q: Quote, request: SalesRequest | undefined) {
  const at = new Date().toISOString();
  logActivity({ id: `${q.requestId}:quote:${q.id}:view:${at.slice(0, 13)}`, at, by: 'client', kind: 'quote_viewed', requestId: q.requestId, accountId: request?.accountId ?? null, quoteId: q.id, to: q.no });
}

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: (e?: unknown) => void) => void;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
}
const ref = z.string().min(1).max(200).optional();
const Entry = z.strictObject({ kind: z.enum(ACTIVITY_MANUAL), text: z.string().trim().min(1).max(4000), at: z.iso.datetime().optional(), direction: z.enum(['in', 'out']).optional(), accountId: ref, requestId: ref, contactId: ref, mail: z.unknown().optional() });

export function registerActivityRoutes(r: Router, { wrap, me, forbid }: Helpers) {
  /** By customer (its merged accounts and all its requests) or by request, newest first. */
  r.get('/crm/activities', wrap(async (req, res) => {
    if (!me(req).can('sales.access')) return forbid(res);
    const requestId = String(req.query.requestId ?? ''), accountId = String(req.query.accountId ?? '');
    if (!requestId && !accountId) return res.status(400).json({ error: 'account_or_request' });
    let ids: string[] = [], requests = [requestId];
    if (!requestId) {
      ids = idsOf(new Map((await db.listDocs<Account>(ACCOUNTS)).map((a) => [a.id, a])), accountId);
      requests = (await db.pool.query(`select id from docs where collection = 'sales.requests' and data->>'accountId' = any($1::text[])`, [ids])).rows.map((x) => x.id as string);
    }
    // Requests linked to another customer since then take their history with them.
    const q = await db.pool.query(
      `select data from docs where collection = $1 and (data->>'requestId' = any($2::text[]) or (data->>'requestId' is null and data->>'accountId' = any($3::text[])))
       order by data->>'at' desc limit 300`, [ACTIVITIES, requests, ids]);
    const a = me(req), rows = q.rows.map((x) => x.data as Activity);
    const shared = new Set(rows.some((x) => x.email) ? (await sharedFor(a.user.id)).map((b) => b.id) : []);
    res.json(rows.map((x) => (x.email && (x.email === true || !mayReadSource(x.email, a, shared)) ? { ...x, email: true } : x)));
  }));

  r.post('/crm/activities', wrap(async (req, res) => {
    const a = me(req);
    if (!a.canAny('sales.edit', 'sales.opportunities.edit')) return forbid(res);
    const p = Entry.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'invalid_activity' });
    const { at: when, requestId, contactId, mail, ...rest } = p.data;
    const from = mail === undefined ? undefined : MailRef.safeParse(mail);
    if (from && (!from.success || rest.kind !== 'email')) return res.status(400).json({ error: 'invalid_activity' });
    // Date and direction are those of the message, read at Microsoft.
    const email = from?.success ? await mailSource(a, from.data.box, from.data.id, from.data.folder) : undefined;
    const at = email?.at ?? when ?? new Date().toISOString();
    if (Date.parse(at) > Date.now() + 5 * 60_000) return res.status(400).json({ error: 'activity_in_future' });
    const request = requestId ? await db.getDoc<SalesRequest>('sales.requests', requestId) : undefined;
    if (requestId && !request) return res.status(404).json({ error: 'not_found' });
    const account = request?.accountId ? { id: request.accountId } : await usableAccount(rest.accountId);
    if (!request && !account) return res.status(400).json({ error: 'account_or_request' });
    const contact = contactId ? await db.getDoc<CustomerContact>('sales.customerContacts', contactId) : undefined;
    if (contactId && (!contact || (contact.accountId && contact.accountId !== account?.id))) return res.status(400).json({ error: 'contact_other_account' });
    const doc: Activity = { ...rest, ...(email ? { email, direction: email.folder === 'sent' ? ('out' as const) : ('in' as const) } : {}), id: email ? `mail_${email.key}_${account?.id ?? request!.id}` : `m_${randomBytes(10).toString('hex')}`, at, by: a.user.id, accountId: account?.id ?? null, ...(request ? { requestId: request.id } : {}), ...(contactId ? { contactId } : {}), loggedAt: new Date().toISOString() };
    if (!(await db.insertNew(ACTIVITIES, [doc])).length) return res.status(409).json({ error: 'already_processed' });
    known?.add(doc.id);
    broadcast(ACTIVITIES);
    res.status(201).json(doc);
  }));
}
