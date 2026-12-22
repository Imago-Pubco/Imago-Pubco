/**
 * Accounts: one permanent record per customer or prospect (`est.clients`; its id is the accountId and never changes).
 * With a Business Central number it is a customer, without one a prospect. Pure functions, shared by the server and the browser demo.
 */
import type { EstClient, Estimate } from '../estimating/types.ts';
import type { WorkOrder } from '../workorders/types.ts';
import type { CustomerContact } from './customerTypes.ts';
import type { Quote, SalesRequest } from './types.ts';

export type Account = EstClient;
export type AccountKind = 'customer' | 'prospect';
export const kindOf = (a: Pick<Account, 'dynamicsNo'>): AccountKind => (a.dynamicsNo ? 'customer' : 'prospect');
export const isActive = (a: Pick<Account, 'archived'>) => !a.archived;

/** Company name without accents, punctuation or legal form, to compare names typed by different people. */
export function normName(name: string): string {
  const words = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' et ').replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
  const LEGAL = new Set(['inc', 'incorporated', 'incorporee', 'ltee', 'ltd', 'limited', 'limitee', 'corp', 'corporation', 'llc', 'llp', 'senc', 'sencrl', 'enr']);
  while (words.length > 1 && LEGAL.has(words[words.length - 1])) words.pop();
  return words.join(' ');
}

const PUBLIC_MAIL = /^(gmail|googlemail|hotmail|outlook|live|yahoo|ymail|icloud|me|mac|aol|videotron|bell|sympatico|msn|rogers|shaw|telus|protonmail|proton)\./;
const cleanMail = (e?: string) => (e ?? '').trim().toLowerCase();
export function companyDomain(email?: string): string {
  const d = cleanMail(email).split('@')[1] ?? '';
  return d && !PUBLIC_MAIL.test(d) ? d : '';
}

/** The account an id leads to today: itself, or the one it was merged into. */
export function resolveAccount<T extends Pick<Account, 'id' | 'mergedInto'>>(accounts: Map<string, T>, id: string | null | undefined): T | undefined {
  let a = id ? accounts.get(id) : undefined;
  for (let i = 0; a?.mergedInto && i < 20; i++) a = accounts.get(a.mergedInto);
  return a?.mergedInto ? undefined : a;
}

/** The account's id and those merged into it: records keep the id they were given, so all of them are read. */
export function idsOf(accounts: Map<string, Pick<Account, 'id' | 'mergedInto'>>, id: string): string[] {
  return [id, ...[...accounts.keys()].filter((k) => k !== id && resolveAccount(accounts, k)?.id === id)];
}

/* ---------- matching ---------- */

export const LINKABLE = ['sales.requests', 'est.estimates', 'wo.orders'] as const;
export type Linkable = (typeof LINKABLE)[number];
/** certain: someone already chose this client on a linked record. probable: an exact e-mail, company domain or name. */
export type MatchLevel = 'certain' | 'probable' | 'none';
export type MatchReason = 'estimate' | 'request' | 'email' | 'domain' | 'name' | 'several' | '';

export interface MatchRow {
  collection: Linkable;
  id: string;
  no: string;
  customer: string;
  email: string;
  project: string;
  createdAt: string;
  level: MatchLevel;
  reason: MatchReason;
  /** The account proposed first, then the others when several fit. */
  candidates: { id: string; name: string; dynamicsNo?: string }[];
}
export interface DuplicatePair {
  /** The one proposed to keep (the BC customer when there is one). */
  keep: { id: string; name: string; dynamicsNo?: string };
  other: { id: string; name: string; dynamicsNo?: string };
}
export interface LinkedRow {
  collection: Linkable;
  id: string;
  no: string;
  customer: string;
  at: string;
  account: { id: string; name: string; dynamicsNo?: string };
}
export interface Matching {
  rows: MatchRow[];
  duplicates: DuplicatePair[];
  /** Links confirmed in the review, latest first: each can be undone. */
  linked: LinkedRow[];
}

type RequestDoc = Pick<SalesRequest, 'id' | 'no' | 'customer' | 'email' | 'project' | 'createdAt' | 'estimateId' | 'accountId' | 'accountLink'>;
type EstimateDoc = Pick<Estimate, 'id' | 'no' | 'customer' | 'email' | 'project' | 'createdAt' | 'requestId' | 'clientId' | 'accountLink'>;
type FileDoc = Pick<WorkOrder, 'id' | 'no' | 'customer' | 'project' | 'createdAt' | 'requestId' | 'estimateId' | 'accountId' | 'accountLink'>;
type ContactDoc = Pick<CustomerContact, 'customerNo' | 'accountId' | 'email' | 'otherEmails'>;
export interface MatchData {
  accounts: Account[];
  contacts: ContactDoc[];
  requests: RequestDoc[];
  estimates: EstimateDoc[];
  workOrders: FileDoc[];
  /** Pairs a person said are not the same company ("idA|idB", ids in order). */
  notDuplicates: string[];
}

export const pairKey = (a: string, b: string) => [a, b].sort().join('|');
const brief = (a: Account) => ({ id: a.id, name: a.name, ...(a.dynamicsNo ? { dynamicsNo: a.dynamicsNo } : {}) });
const push = (m: Map<string, Set<string>>, k: string, id: string) => {
  if (k) m.set(k, (m.get(k) ?? new Set()).add(id));
};

/** Every record without an account, with the account proposed. Nothing is linked here: a person confirms. */
export function buildMatching(d: MatchData): Matching {
  const byId = new Map(d.accounts.map((a) => [a.id, a]));
  const active = d.accounts.filter(isActive);
  const byBc = new Map(active.filter((a) => a.dynamicsNo).map((a) => [a.dynamicsNo!, a.id]));
  const emails = new Map<string, Set<string>>();
  const domains = new Map<string, Set<string>>();
  const names = new Map<string, Set<string>>();
  const addMail = (e: string | undefined, id: string) => {
    push(emails, cleanMail(e), id);
    push(domains, companyDomain(e), id);
  };
  for (const a of active) {
    push(names, normName(a.name), a.id);
    addMail(a.email, a.id);
    for (const c of a.contacts ?? []) addMail(c.email, a.id);
  }
  for (const c of d.contacts) {
    const id = resolveAccount(byId, c.accountId)?.id ?? byBc.get(c.customerNo ?? '');
    if (id) for (const e of [c.email, ...(c.otherEmails ?? [])]) addMail(e, id);
  }

  const propose = (chosen: { id?: string; reason: MatchReason }[], email: string, customer: string): Pick<MatchRow, 'level' | 'reason' | 'candidates'> => {
    for (const c of chosen) {
      const a = resolveAccount(byId, c.id);
      // Older estimates may still carry the previous client after the name was retyped: then a person looks at it.
      if (a && isActive(a)) return { level: normName(a.name) === normName(customer) ? 'certain' : 'probable', reason: c.reason, candidates: [brief(a)] };
    }
    let several: Set<string> | undefined;
    for (const [reason, found] of [['email', emails.get(cleanMail(email))], ['domain', domains.get(companyDomain(email))], ['name', names.get(normName(customer))]] as const) {
      if (found?.size === 1) return { level: 'probable', reason, candidates: [brief(byId.get([...found][0])!)] };
      if (found?.size) several ??= found;
    }
    return several ? { level: 'none', reason: 'several', candidates: [...several].slice(0, 8).map((id) => brief(byId.get(id)!)) } : { level: 'none', reason: '', candidates: [] };
  };

  const estimates = new Map(d.estimates.map((e) => [e.id, e]));
  const requests = new Map(d.requests.map((r) => [r.id, r]));
  const rows: MatchRow[] = [];
  const row = (collection: Linkable, x: { id: string; no: string; customer: string; email?: string; project: string; createdAt: string }, chosen: { id?: string; reason: MatchReason }[]) =>
    rows.push({ collection, id: x.id, no: x.no, customer: x.customer, email: x.email ?? '', project: x.project, createdAt: x.createdAt, ...propose(chosen, x.email ?? '', x.customer) });

  for (const r of d.requests) if (!resolveAccount(byId, r.accountId)) row('sales.requests', r, [{ id: estimates.get(r.estimateId ?? '')?.clientId, reason: 'estimate' }]);
  // An estimate or a production file that belongs to a request follows that request: only the others are listed.
  for (const e of d.estimates) if (!resolveAccount(byId, e.clientId) && !requests.has(e.requestId ?? '')) row('est.estimates', e, []);
  for (const w of d.workOrders) {
    const e = estimates.get(w.estimateId);
    if (resolveAccount(byId, w.accountId) || requests.has(w.requestId)) continue;
    row('wo.orders', { ...w, email: e?.email }, [{ id: e?.clientId, reason: 'estimate' }]);
  }
  const order: Record<MatchLevel, number> = { certain: 0, probable: 1, none: 2 };
  rows.sort((a, b) => order[a.level] - order[b.level] || b.createdAt.localeCompare(a.createdAt));

  const no = new Set(d.notDuplicates);
  const duplicates: DuplicatePair[] = [];
  for (const ids of names.values()) {
    if (ids.size < 2) continue;
    const list = [...ids].map((id) => byId.get(id)!).sort((a, b) => Number(!!b.dynamicsNo) - Number(!!a.dynamicsNo) || a.createdAt.localeCompare(b.createdAt));
    // Two BC customers stay two accounts: only accounts without a BC number are proposed for merging.
    for (const other of list.slice(1)) if (!other.dynamicsNo && !no.has(pairKey(list[0].id, other.id))) duplicates.push({ keep: brief(list[0]), other: brief(other) });
  }

  const linked: LinkedRow[] = [];
  const done = (collection: Linkable, x: { id: string; no: string; customer: string; accountLink?: { at: string } | null }, id?: string | null) => {
    const a = resolveAccount(byId, id);
    if (x.accountLink && a) linked.push({ collection, id: x.id, no: x.no, customer: x.customer, at: x.accountLink.at, account: brief(a) });
  };
  for (const r of d.requests) done('sales.requests', r, r.accountId);
  for (const e of d.estimates) done('est.estimates', e, e.clientId);
  for (const w of d.workOrders) done('wo.orders', w, w.accountId);
  linked.sort((a, b) => b.at.localeCompare(a.at));
  return { rows, duplicates, linked: linked.slice(0, 200) };
}

/** Why two accounts cannot be merged, or '' when they can. `from` disappears into `into`. */
export function mergeRefusal(from: Account | undefined, into: Account | undefined): string {
  if (!from || !into) return 'account_not_found';
  if (from.id === into.id) return 'same_account';
  if (from.archived || into.archived) return 'account_archived';
  if (from.dynamicsNo) return 'keep_the_bc_customer';
  return '';
}

/* ---------- the account's page ---------- */

export interface AccountOverview {
  account: Account;
  /** Lists the person may not read are absent. */
  requests?: Pick<SalesRequest, 'id' | 'no' | 'project' | 'stage' | 'createdAt' | 'dueDate' | 'ownerId' | 'estimateId'>[];
  estimates?: { id: string; no: string; project: string; status: Estimate['status']; createdAt: string }[];
  quotes?: { id: string; no: string; requestId: string; project: string; status: Quote['status']; total: number; quantity: number; currency: string; sentAt: string; answeredAt?: string }[];
  workOrders?: { id: string; no: string; project: string; status: WorkOrder['status']; total: number; dueDate: string; createdAt: string }[];
}

/** Everything recorded in Imago for an account. `d` holds at least the records tied to it; costs and margins are left out. */
export function buildOverview(
  account: Account,
  ids: string[],
  d: { requests: SalesRequest[]; estimates: Estimate[]; quotes: Quote[]; workOrders: WorkOrder[] },
  may: { requests: boolean; estimates: boolean; quotes: boolean; workOrders: boolean },
): AccountOverview {
  const mine = new Set(ids);
  const has = (id?: string | null) => !!id && mine.has(id);
  const requests = d.requests.filter((r) => has(r.accountId));
  const reqIds = new Set(requests.map((r) => r.id));
  // A record tied to a request follows the request's account, even if its own client differs.
  const byId = new Map(d.requests.map((r) => [r.id, r]));
  const follows = (requestId: string | undefined, own?: string | null) => {
    const r = requestId ? byId.get(requestId) : undefined;
    return r?.accountId ? reqIds.has(r.id) : has(own);
  };
  const estimates = d.estimates.filter((e) => follows(e.requestId, e.clientId));
  const estIds = new Set(estimates.map((e) => e.id));
  const quotes = d.quotes.filter((q) => reqIds.has(q.requestId));
  const workOrders = d.workOrders.filter((w) => follows(w.requestId, w.accountId) || (!w.requestId && !w.accountId && estIds.has(w.estimateId)));
  const recent = <T,>(rows: T[], at: (r: T) => string) => rows.sort((a, b) => at(b).localeCompare(at(a)));
  return {
    account,
    ...(may.requests ? { requests: recent(requests, (r) => r.createdAt).map((r) => ({ id: r.id, no: r.no, project: r.project, stage: r.stage, createdAt: r.createdAt, dueDate: r.dueDate, ownerId: r.ownerId, estimateId: r.estimateId })) } : {}),
    ...(may.estimates ? { estimates: recent(estimates, (e) => e.createdAt).map((e) => ({ id: e.id, no: e.no, project: e.project, status: e.status, createdAt: e.createdAt })) } : {}),
    ...(may.quotes
      ? {
          quotes: recent(quotes, (q) => q.sentAt).map((q) => {
            const line = q.lines.find((l) => l.quantity === q.response?.quantity) ?? q.lines[0];
            return { id: q.id, no: q.no, requestId: q.requestId, project: q.project, status: q.status, total: line?.total ?? 0, quantity: line?.quantity ?? 0, currency: q.currency, sentAt: q.sentAt, answeredAt: q.response?.at };
          }),
        }
      : {}),
    ...(may.workOrders ? { workOrders: recent(workOrders, (w) => w.createdAt).map((w) => ({ id: w.id, no: w.no, project: w.project, status: w.status, total: w.total, dueDate: w.dueDate, createdAt: w.createdAt })) } : {}),
  };
}
