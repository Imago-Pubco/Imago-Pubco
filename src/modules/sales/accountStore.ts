/**
 * Accounts in the browser: the server's routes (server/accounts.ts), or the same rules on this browser's data in the demo.
 */
import { API_MODE, ApiError, api, collection, uid } from '@/data/db';
import { estClients, estimates } from '../estimating/stores';
import { workOrders } from '../workorders/stores';
import { buildMatching, buildOverview, idsOf, isActive, mergeRefusal, normName, pairKey, resolveAccount, type Account, type AccountOverview, type Linkable, type Matching } from './accounts';
import { getCustomer } from './customers';
import type { CustomerContact } from './customerTypes';
import { salesRequests } from './stores';
import type { Quote } from './types';

const quotes = collection<Quote>('sales.quotes');

const enc = encodeURIComponent;
const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
const now = () => new Date().toISOString();
const CLEAR = null as unknown as undefined;
const KEY = 'imago:notDuplicates';
const distinct = (): string[] => JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[];
const accountMap = async () => new Map((await estClients.list()).map((a) => [a.id, a]));

export type SimilarAccount = Pick<Account, 'id' | 'name' | 'dynamicsNo'>;
/** Creates a prospect; when one with the same name exists, gives it back instead (unless `force`). */
export async function createAccount(draft: Account, force = false): Promise<{ account?: Account; similar?: SimilarAccount[] }> {
  if (!force) {
    const similar = (await estClients.list()).filter((a) => isActive(a) && normName(a.name) === normName(draft.name));
    if (similar.length) return { similar };
  }
  if (API_MODE) return { account: await post<Account>('/crm/accounts', { ...draft, force }) };
  return { account: await estClients.insert({ ...draft, id: uid('cli_'), syncDynamics: 'none', createdAt: now() }) };
}

/** The account behind a BC customer number, created on first use; undefined when BC does not know the number. */
export async function accountByNumber(no: string): Promise<Account | undefined> {
  if (API_MODE) {
    try {
      return await post<Account>('/crm/accounts/by-number', { no });
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return undefined;
      throw e;
    }
  }
  const find = async () => (await estClients.list()).find((a) => isActive(a) && a.dynamicsNo === no);
  const found = await find();
  if (found) return found;
  const card = await getCustomer(no);
  if (!card) return undefined;
  return (await find()) ?? estClients.insert({ id: `bc-${no}`, name: String(card.standard.data?.displayName ?? no), contacts: [], syncDynamics: 'synced', dynamicsNo: no, createdAt: now() });
}

export async function accountOverview(id: string): Promise<AccountOverview> {
  if (API_MODE) return api(`/crm/accounts/${enc(id)}/overview`);
  const accounts = await accountMap();
  const account = resolveAccount(accounts, id);
  if (!account) throw new Error('not_found');
  const [r, e, q, w] = await Promise.all([salesRequests.list(), estimates.list(), quotes.list(), workOrders.list()]);
  return buildOverview(account, idsOf(accounts, account.id), { requests: r, estimates: e, quotes: q, workOrders: w }, { requests: true, estimates: true, quotes: true, workOrders: true });
}

export async function archiveAccount(id: string, archived: boolean): Promise<void> {
  if (API_MODE) await post(`/crm/accounts/${enc(id)}/archive`, { archived });
  else await estClients.update(id, { archived: archived || CLEAR, archivedAt: archived ? now() : CLEAR });
}

export async function getMatching(): Promise<Matching> {
  if (API_MODE) return api('/crm/matching');
  const [accounts, contacts, r, e, w] = await Promise.all([estClients.list(), collection<CustomerContact>('sales.customerContacts').list(), salesRequests.list(), estimates.list(), workOrders.list()]);
  return buildMatching({ accounts, contacts, requests: r, estimates: e, workOrders: w, notDuplicates: distinct() });
}

export interface LinkInput { collection: Linkable; id: string; accountId: string | null; reason?: string }
export async function linkRecords(links: LinkInput[], by = ''): Promise<{ linked: number; refused: { id: string; error: string }[] }> {
  if (API_MODE) {
    const total = { linked: 0, refused: [] as { id: string; error: string }[] };
    for (let i = 0; i < links.length; i += 200) {
      const r = await post<typeof total>('/crm/matching/link', { links: links.slice(i, i + 200) });
      total.linked += r.linked;
      total.refused.push(...r.refused);
    }
    return total;
  }
  for (const l of links) {
    const accountLink = l.accountId ? { by, at: now(), reason: l.reason ?? '' } : null;
    if (l.collection === 'est.estimates') await estimates.update(l.id, { clientId: l.accountId ?? CLEAR, accountLink });
    else if (l.collection === 'wo.orders') await workOrders.update(l.id, { accountId: l.accountId, accountLink });
    else await salesRequests.update(l.id, { accountId: l.accountId, accountLink });
  }
  return { linked: links.length, refused: [] };
}

export async function mergeAccounts(from: string, into: string): Promise<void> {
  if (API_MODE) return void (await post(`/crm/accounts/${enc(from)}/merge`, { into }));
  const refusal = mergeRefusal(await estClients.get(from), await estClients.get(into));
  if (refusal) throw new Error(refusal);
  await estClients.update(from, { mergedInto: into, archived: true, archivedAt: now() });
}
export async function unmergeAccount(id: string): Promise<void> {
  if (API_MODE) await post(`/crm/accounts/${enc(id)}/unmerge`);
  else await estClients.update(id, { mergedInto: CLEAR, archived: CLEAR, archivedAt: CLEAR });
}
export async function markDistinct(a: string, b: string): Promise<void> {
  if (API_MODE) await post('/crm/matching/not-duplicate', { a, b });
  else localStorage.setItem(KEY, JSON.stringify([...new Set([...distinct(), pairKey(a, b)])]));
}
export const syncBcAccounts = () => post<{ read: number; created: number }>('/crm/accounts/sync-bc');
