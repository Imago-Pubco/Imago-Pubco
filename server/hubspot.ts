/**
 * HubSpot contacts → Imago leads, STRICTLY READ-ONLY on the HubSpot side.
 *
 * Every call to HubSpot goes through `hsGet()` below, which can only send a GET with the private app token from
 * HUBSPOT_TOKEN or saved in Administration › Système (encrypted, see secretBox.ts). Nothing in this file creates, changes or deletes anything in HubSpot. The import copies all contacts
 * (with their company, owner and lead details) into Imago's own database, replacing the previous copy.
 *
 * The private app needs these read scopes: crm.objects.contacts.read, crm.objects.companies.read and, for the owner
 * names, crm.objects.owners.read (optional: without it the owner column stays empty).
 */
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { HttpError } from './ms.ts';
import { canSeal, seal, unseal, type SealedSecret } from './secretBox.ts';
import type { HubspotKeyStatus, Lead, LeadsImportResult, LeadsStatus } from '../src/modules/sales/leadTypes.ts';

const API = 'https://api.hubapi.com';
export const COLLECTION = 'hubspotLeads';
const META_LAST = 'hubspot.lastImport';
const META_KEY = 'hubspot.key';

/** The contact properties copied into Imago. */
const CONTACT_PROPS = [
  'firstname',
  'lastname',
  'email',
  'phone',
  'mobilephone',
  'jobtitle',
  'company',
  'website',
  'address',
  'city',
  'state',
  'zip',
  'country',
  'lifecyclestage',
  'hs_lead_status',
  'hubspot_owner_id',
  'hs_analytics_source',
  'createdate',
  'lastmodifieddate',
  'notes_last_contacted',
  'num_associated_deals',
];
const COMPANY_PROPS = ['name', 'domain', 'industry', 'city', 'state', 'country', 'phone'];

/** The only way this file talks to HubSpot. GET only: there is no function here that can write. */
async function hsGet<T>(path: string, token = config.hubspot.token): Promise<T> {
  const res = await fetch(`${API}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let msg = body;
    try {
      msg = (JSON.parse(body) as { message?: string }).message ?? body;
    } catch {
      /* not JSON */
    }
    const hint = res.status === 401 ? ' (check the HubSpot key)' : res.status === 403 ? ' (the private app is missing a read scope)' : '';
    throw new HttpError(res.status === 401 || res.status === 403 ? 502 : res.status, `HubSpot ${res.status}${hint}: ${msg.slice(0, 300)}`);
  }
  return res.json() as Promise<T>;
}

interface Page<T> {
  results: T[];
  paging?: { next?: { after: string } };
}
interface HsObject {
  id: string;
  properties: Record<string, string | null>;
  associations?: { companies?: { results: { id: string }[] } };
}

/** Reads every page of a HubSpot list (100 at a time). */
async function all<T>(path: (after: string) => string): Promise<T[]> {
  const out: T[] = [];
  let after = '';
  for (let guard = 0; guard < 2000; guard++) {
    const page = await hsGet<Page<T>>(path(after));
    out.push(...page.results);
    after = page.paging?.next?.after ?? '';
    if (!after) break;
  }
  return out;
}

export function assertHubspot() {
  if (!config.hubspot.enabled) throw new HttpError(503, 'HubSpot is not configured (Administration › Système, or HUBSPOT_TOKEN in .env).');
}

/* ---------- The key saved in Administration › Système: encrypted in the database, never sent back to a browser ---------- */

interface SavedKey {
  box: SealedSecret;
  at: string;
  by: string;
}
const envToken = config.hubspot.token;
let saved: Omit<SavedKey, 'box'> | null = null;
let unreadable = false;

/** At startup: the key saved in Imago wins over the one in .env. */
export async function loadHubspotKey(): Promise<void> {
  const row = await db.getMeta<SavedKey | null>(META_KEY);
  if (!row) return;
  try {
    config.hubspot.token = unseal(META_KEY, row.box);
    saved = { at: row.at, by: row.by };
  } catch {
    unreadable = true;
    console.error('[hubspot] the saved key cannot be read (the server secret changed): type it again in Administration › Système');
  }
}

export function keyStatus(): HubspotKeyStatus {
  return { source: saved ? 'imago' : envToken ? 'env' : null, savedAt: saved?.at ?? null, savedBy: saved?.by ?? '', unreadable, canSave: canSeal() };
}

/** Checks the key with HubSpot (two small reads), then saves it encrypted and uses it at once. */
export async function saveKey(input: unknown, by: string): Promise<HubspotKeyStatus> {
  const token = typeof input === 'string' ? input.trim() : '';
  if (!/^[\w-]{20,200}$/.test(token)) throw new HttpError(400, 'invalid_key');
  if (!canSeal()) throw new HttpError(503, 'no_server_secret');
  for (const kind of ['contacts', 'companies']) {
    try {
      await hsGet(`/crm/v3/objects/${kind}?limit=1`, token);
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      if (m.startsWith('HubSpot 401')) throw new HttpError(400, 'key_refused');
      if (m.startsWith('HubSpot 403')) throw new HttpError(400, `missing_scope:crm.objects.${kind}.read`);
      throw new HttpError(502, 'hubspot_unreachable');
    }
  }
  const at = new Date().toISOString();
  await db.setMeta(META_KEY, { box: seal(META_KEY, token), at, by } satisfies SavedKey);
  config.hubspot.token = token;
  saved = { at, by };
  unreadable = false;
  if (config.hubspot.syncHours > 0) void backgroundImport('key saved');
  return keyStatus();
}

/** Forgets the saved key; the one in .env, if any, is used again. The imported contacts stay. */
export async function removeKey(): Promise<HubspotKeyStatus> {
  await db.setMeta(META_KEY, null);
  config.hubspot.token = envToken;
  saved = null;
  unreadable = false;
  return keyStatus();
}

export async function status(): Promise<LeadsStatus> {
  return {
    enabled: config.hubspot.enabled,
    syncHours: config.hubspot.enabled ? config.hubspot.syncHours : 0,
    lastImport: (await db.getMeta<LeadsStatus['lastImport']>(META_LAST)) ?? null,
    count: await db.countDocs(COLLECTION),
  };
}

const s = (v: string | null | undefined) => (v ?? '').trim();
const n = (v: string | null | undefined) => (v == null || v === '' ? null : Number(v));

let running: Promise<LeadsImportResult> | null = null;

/** Copies all HubSpot contacts into Imago's leads (replacing the previous copy). Reads HubSpot only. A click during an automatic run shares that run. */
export function importAll(): Promise<LeadsImportResult> {
  if (!running) running = runImport().finally(() => { running = null; });
  return running;
}

const backgroundImport = (why: string) =>
  importAll()
    .then((r) => { console.log(`[hubspot] ${why}: ${r.count} contacts, ${r.companies} companies in ${r.seconds}s`); broadcast(COLLECTION); })
    .catch((e: Error) => console.error(`[hubspot] ${why} failed:`, e.message));

/**
 * The automatic sync (HUBSPOT_SYNC_HOURS, 6 by default; 0 turns it off): a first copy two minutes after the server starts
 * when there has never been one or the last one is older than the interval, then every N hours.
 * It also covers a key typed later in Administration › Système: without a key, a run does nothing.
 */
export function startHubspotTimer() {
  if (config.hubspot.syncHours <= 0) return;
  const every = config.hubspot.syncHours * 3600_000;
  const run = (why: string) => (config.hubspot.enabled ? backgroundImport(why) : undefined);
  setTimeout(async () => {
    const last = await db.getMeta<LeadsStatus['lastImport']>(META_LAST).catch(() => null);
    if (!last || Date.now() - new Date(last.at).getTime() > every) void run('first sync');
  }, 120_000).unref();
  setInterval(() => void run('scheduled sync'), every).unref();
}

async function runImport(): Promise<LeadsImportResult> {
  assertHubspot();
  const started = Date.now();
  const q = (after: string) => (after ? `&after=${encodeURIComponent(after)}` : '');

  const contacts = await all<HsObject>((a) => `/crm/v3/objects/contacts?limit=100&archived=false&properties=${CONTACT_PROPS.join(',')}&associations=companies${q(a)}`);
  const companies = await all<HsObject>((a) => `/crm/v3/objects/companies?limit=100&archived=false&properties=${COMPANY_PROPS.join(',')}${q(a)}`);
  const companyById = new Map(companies.map((c) => [c.id, c.properties]));

  // Owner names need their own scope; without it the leads are still imported.
  let owners = new Map<string, string>();
  let ownersNote = '';
  try {
    const list = await all<{ id: string; firstName?: string; lastName?: string; email?: string }>((a) => `/crm/v3/owners?limit=100${q(a)}`);
    owners = new Map(list.map((o) => [o.id, `${o.firstName ?? ''} ${o.lastName ?? ''}`.trim() || o.email || o.id]));
  } catch (e) {
    ownersNote = e instanceof Error ? e.message : String(e);
  }

  const portal = config.hubspot.portalId;
  const leads: Lead[] = contacts.map((c) => {
    const p = c.properties;
    const companyId = c.associations?.companies?.results?.[0]?.id ?? '';
    const co = companyId ? companyById.get(companyId) : undefined;
    const name = `${s(p.firstname)} ${s(p.lastname)}`.trim();
    return {
      id: `hs-${c.id}`,
      hubspotId: c.id,
      name: name || s(p.email) || `#${c.id}`,
      firstName: s(p.firstname),
      lastName: s(p.lastname),
      email: s(p.email),
      phone: s(p.phone),
      mobile: s(p.mobilephone),
      jobTitle: s(p.jobtitle),
      company: s(co?.name) || s(p.company),
      companyDomain: s(co?.domain),
      industry: s(co?.industry),
      website: s(p.website),
      address: s(p.address),
      city: s(p.city) || s(co?.city),
      province: s(p.state) || s(co?.state),
      postalCode: s(p.zip),
      country: s(p.country) || s(co?.country),
      lifecycleStage: s(p.lifecyclestage),
      leadStatus: s(p.hs_lead_status),
      owner: owners.get(s(p.hubspot_owner_id)) ?? '',
      source: s(p.hs_analytics_source),
      deals: n(p.num_associated_deals),
      lastContacted: s(p.notes_last_contacted) || null,
      createdAt: s(p.createdate) || null,
      updatedAt: s(p.lastmodifieddate) || null,
      hubspotUrl: portal ? `https://app.hubspot.com/contacts/${encodeURIComponent(portal)}/record/0-1/${encodeURIComponent(c.id)}` : '',
    };
  });

  await db.replaceAll(COLLECTION, leads);
  const last = { at: new Date().toISOString(), count: leads.length, companies: companies.length };
  await db.setMeta(META_LAST, last);
  return { ...last, seconds: Math.round((Date.now() - started) / 100) / 10, ownersNote };
}

/** The imported leads, filtered by a search over name, e-mail, company, phone, city and owner. */
export async function list(query: string, skip: number, top: number): Promise<{ rows: Lead[]; total: number; hasMore: boolean }> {
  const all = await db.listDocs<Lead>(COLLECTION);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (l: Lead) => {
    const hay = [l.name, l.email, l.company, l.phone, l.mobile, l.city, l.owner, l.jobTitle].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const rows = (words.length ? all.filter(hit) : all).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  return { rows: rows.slice(skip, skip + top), total: rows.length, hasMore: skip + top < rows.length };
}

/**
 * Imported HubSpot contacts that belong to a customer: e-mail on the domain (anything ending with "@mint.ca"), company
 * domain equal to it, or, without a domain, company name containing the given name. Reads Imago's copy only.
 */
export async function contactsFor(domain: string, company: string): Promise<{ imported: boolean; rows: Lead[] }> {
  const all = await db.listDocs<Lead>(COLLECTION);
  const d = domain.trim().toLowerCase().replace(/^@/, '');
  const c = company.trim().toLowerCase();
  const rows = all.filter((l) => {
    const email = (l.email || '').toLowerCase();
    if (d) return email.endsWith('@' + d) || email.endsWith('.' + d) || (l.companyDomain || '').toLowerCase() === d;
    return !!c && (l.company || '').toLowerCase().includes(c);
  });
  return { imported: all.length > 0, rows: rows.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 2000) };
}
