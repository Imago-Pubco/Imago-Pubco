/**
 * A person's own Outlook mailbox and calendar, read with their consent (Microsoft Graph, delegated permissions).
 *
 *  - Imago reads as the person: Microsoft refuses whatever they could not open in Outlook themselves.
 *  - Read only: no permission to write, send or delete is asked for, and only GET requests exist here.
 *  - Nothing read is stored. Messages stay a minute in memory; what a person turns into a task keeps its address in Outlook.
 *  - Only the refresh token is kept, encrypted (secretBox.ts), in `m365.grants`. Access tokens stay in memory.
 *  - M365_MODE: `off` (default), `demo` (fictitious mailboxes, refused in production), `live` (each person signs in and consents)
 *    or `app` (the application of the shared mailboxes reads the own mailbox of the few people listed in M365_APP_USERS; nobody else).
 */
import { createHash, randomBytes } from 'node:crypto';
import { TIME_ZONE, addDays, todayIn } from '../src/modules/tasks/model.ts';
import type { EventView, Identity, MailFolder, MailSource, MailState, MailView, MicrosoftIdentity, SharedMailbox } from '../src/modules/workspace/model.ts';
import type { User } from '../src/data/types.ts';
import type { AuthInfo } from './auth.ts';
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { GUID, hasLeft, IDENTITIES, identityOf, listStaff, saveIdentity } from './identity.ts';
import { DEMO_TENANT, demoAccount, demoGraph } from './m365Demo.ts';
import { HttpError, msToken } from './ms.ts';
import { seal, unseal, type SealedSecret } from './secretBox.ts';

export const GRANTS = 'm365.grants';
export const SHARED = 'm365.shared';
/** `id` = the user. Never served, never exported. */
interface Grant { id: string; refresh: SealedSecret | null; scope: string; at: string }

const cfg = () => config.m365;
export const demo = () => cfg().mode === 'demo';
const app = () => cfg().mode === 'app';
/** The mailbox a person may open in `app` mode: their own address, and only when it is on the list. */
const appAddress = (u: Pick<User, 'email'> | null | undefined) => {
  const a = (u?.email ?? '').trim().toLowerCase();
  return a && cfg().appUsers.includes(a) ? a : '';
};
const boxName = (userId: string) => `m365.refresh:${userId}`;

/* ---------- consent ---------- */

const SCOPES = 'openid profile offline_access User.Read Mail.Read Calendars.Read';
/** A shared mailbox somebody asks to see in Imago. */
export interface NewBox { address: string; name: string }
interface Pending { userId: string; sessionId: string; verifier: string; nonce: string; at: number; box?: NewBox }
const pending = new Map<string, Pending>();
const redirectUri = () => `${config.appUrl}/api/workspace/microsoft/callback`;

/** Where to send the person's browser; '' when the demonstration mailbox is connected at once. `box`: the shared mailbox to add on the way back. */
export async function startConsent(a: AuthInfo, box?: NewBox): Promise<string> {
  if (cfg().mode === 'off') throw new HttpError(503, 'microsoft_off');
  if (app()) return '';
  const i = await identityOf(a.user.id);
  if (i?.noMailbox) throw new HttpError(409, 'no_mailbox');
  if (demo()) {
    const who = await demoAccount(a.user);
    if (!i?.microsoft) await link(a.user.id, { ...who, tenantId: DEMO_TENANT, source: 'demo' }, a.user.id);
    await saveGrant({ id: a.user.id, refresh: null, scope: 'demo', at: new Date().toISOString() });
    return '';
  }
  for (const [k, p] of pending) if (Date.now() - p.at > 600_000 || p.userId === a.user.id) pending.delete(k);
  const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url'), nonce = randomBytes(24).toString('base64url');
  pending.set(state, { userId: a.user.id, sessionId: a.sessionId, verifier, nonce, at: Date.now(), box });
  const shared = !!box || (await sharedFor(a.user.id)).length > 0;
  const q = new URLSearchParams({
    client_id: cfg().clientId, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query', state, nonce,
    scope: SCOPES + (shared ? ' Mail.Read.Shared' : ''), code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    ...(i?.microsoft ? { login_hint: i.microsoft.upn } : {}),
  });
  return `${cfg().authority}/${cfg().tenantId}/oauth2/v2.0/authorize?${q}`;
}

interface TokenAnswer { access_token: string; refresh_token?: string; id_token?: string; expires_in: number; scope?: string }
async function tokenCall(body: Record<string, string>): Promise<TokenAnswer> {
  const res = await fetch(`${cfg().authority}/${cfg().tenantId}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ client_id: cfg().clientId, client_secret: cfg().clientSecret, ...body }),
  });
  const json = (await res.json().catch(() => ({}))) as TokenAnswer & { error?: string };
  // Only the code of the error: Microsoft's text may name the person.
  if (!res.ok || !json.access_token) throw new HttpError(res.status === 200 ? 502 : res.status, json.error ?? 'microsoft_error');
  return json;
}

/** Reads the identity of a token received straight from Microsoft's token address. */
export function readIdToken(token: string, want: { clientId: string; tenantId: string; nonce: string; issuer: string }): { tenantId: string; objectId: string; upn: string } {
  let c: Record<string, unknown>;
  try { c = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')); } catch { throw new HttpError(401, 'bad_token'); }
  const tenantId = String(c.tid ?? '').toLowerCase(), objectId = String(c.oid ?? '').toLowerCase();
  const ok = c.aud === want.clientId && tenantId === want.tenantId.toLowerCase() && String(c.iss).toLowerCase() === want.issuer.toLowerCase() && !!want.nonce && c.nonce === want.nonce
    && typeof c.exp === 'number' && c.exp > Date.now() / 1000 - 60 && GUID.test(objectId);
  if (!ok) throw new HttpError(401, 'bad_token');
  return { tenantId, objectId, upn: String(c.preferred_username ?? '') };
}

/** Microsoft sends the browser back here. The Microsoft account must be the one of the Imago user, or nothing is kept. Returns the shared mailbox still to add. */
export async function finishConsent(a: AuthInfo, state: string, code: string): Promise<NewBox | undefined> {
  const p = pending.get(state);
  pending.delete(state);
  if (cfg().mode !== 'live' || !p || p.userId !== a.user.id || p.sessionId !== a.sessionId || Date.now() - p.at > 600_000) throw new HttpError(400, 'expired_request');
  if (!code) throw new HttpError(400, 'refused');
  const tok = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: p.verifier });
  const who = readIdToken(tok.id_token ?? '', { clientId: cfg().clientId, tenantId: cfg().tenantId, nonce: p.nonce, issuer: `${cfg().authority}/${cfg().tenantId}/v2.0` });
  if (!tok.refresh_token) throw new HttpError(502, 'microsoft_error');
  const i = await identityOf(a.user.id);
  const known = i?.microsoft && i.microsoft.source !== 'demo' ? i.microsoft : undefined;
  if (known) {
    if (known.objectId !== who.objectId || known.tenantId !== who.tenantId) throw new HttpError(403, 'other_account');
  } else {
    const profile = (await fetchGraph(tok.access_token, '/me?$select=mail,userPrincipalName')) as { mail?: string; userPrincipalName?: string };
    const address = (a.user.email ?? '').trim().toLowerCase();
    if (!address || ![profile.mail, profile.userPrincipalName].some((x) => x?.toLowerCase() === address)) throw new HttpError(403, 'not_recognised');
    await link(a.user.id, { ...who, upn: profile.userPrincipalName ?? who.upn, mail: profile.mail ?? '', source: 'signin' }, a.user.id);
  }
  await saveGrant({ id: a.user.id, refresh: seal(boxName(a.user.id), tok.refresh_token), scope: tok.scope ?? '', at: new Date().toISOString() });
  tokens.set(a.user.id, { token: tok.access_token, until: Date.now() + (tok.expires_in - 120) * 1000 });
  return p.box;
}

/** The permanent link. A second user can never hold the same Microsoft account (unique index). */
export async function link(userId: string, m: Omit<MicrosoftIdentity, 'linkedAt' | 'linkedBy'>, by: string) {
  try {
    await saveIdentity(userId, { microsoft: { ...m, tenantId: m.tenantId.toLowerCase(), objectId: m.objectId.toLowerCase(), linkedAt: new Date().toISOString(), linkedBy: by }, noMailbox: false }, by, 'microsoft:linked');
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'already_linked');
    throw e;
  }
  broadcast(IDENTITIES);
}

async function saveGrant(g: Grant) {
  await db.pool.query(`insert into docs (collection, id, data) values ($1, $2, $3) on conflict (collection, id) do update set data = excluded.data, updated_at = now()`, [GRANTS, g.id, g]);
  forget(g.id);
  broadcast(IDENTITIES);
}

/** Forgets the access given by a person: token, memory. Their identity stays. */
export async function dropGrant(userId: string): Promise<boolean> {
  const r = await db.pool.query('delete from docs where collection = $1 and id = $2', [GRANTS, userId]);
  forget(userId);
  broadcast(IDENTITIES);
  return !!r.rowCount;
}
/** Everything that opens a mailbox for this person (deactivated, left, deleted). */
export async function revokeAccess(userId: string, by: string): Promise<void> {
  await dropGrant(userId);
  await db.pool.query(`update docs set updated_at = now(), data = jsonb_set(data, '{memberIds}', (data->'memberIds') - $2::text) where collection = $1 and data->'memberIds' ? $2`, [SHARED, userId]);
  if (await identityOf(userId)) await saveIdentity(userId, {}, by, 'access:revoked');
}
export const connectedUsers = async () => app()
  ? new Set((await db.listDocs<User & db.Doc>('users')).filter((u) => u.active && appAddress(u)).map((u) => u.id))
  : new Set((await db.pool.query('select id from docs where collection = $1', [GRANTS])).rows.map((r) => r.id as string));

/* ---------- reading ---------- */

const tokens = new Map<string, { token: string; until: number }>();
const refreshing = new Map<string, Promise<string>>();
const memory = new Map<string, { at: number; data: unknown }>();
function forget(userId: string) {
  tokens.delete(userId);
  for (const k of memory.keys()) if (k.startsWith(`${userId}|`)) memory.delete(k);
}

async function accessToken(userId: string): Promise<string> {
  const hit = tokens.get(userId);
  if (hit && hit.until > Date.now()) return hit.token;
  let run = refreshing.get(userId);
  if (!run) {
    run = (async () => {
      const g = await db.getDoc<Grant>(GRANTS, userId);
      if (!g?.refresh) throw new HttpError(409, 'disconnected');
      let refresh: string;
      try { refresh = unseal(boxName(userId), g.refresh); } catch { await expire(userId); throw new HttpError(409, 'expired'); }
      try {
        const tok = await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh });
        // Withdrawn while Microsoft was answering: the new token is not kept.
        const kept = await db.pool.query(`update docs set data = data || $3::jsonb, updated_at = now() where collection = $1 and id = $2 and data->>'at' = $4`, [GRANTS, userId, tok.refresh_token ? { refresh: seal(boxName(userId), tok.refresh_token) } : {}, g.at]);
        if (!kept.rowCount) throw new HttpError(409, 'disconnected');
        tokens.set(userId, { token: tok.access_token, until: Date.now() + (tok.expires_in - 120) * 1000 });
        return tok.access_token;
      } catch (e) {
        // Password changed, account disabled or consent withdrawn at Microsoft.
        if (e instanceof HttpError && ['invalid_grant', 'interaction_required'].includes(e.message)) { await expire(userId); throw new HttpError(409, 'expired'); }
        throw e;
      }
    })().finally(() => refreshing.delete(userId));
    refreshing.set(userId, run);
  }
  return run;
}
/** The unusable token goes; what remains says why the person must connect again. */
async function expire(userId: string) {
  await db.updateDoc<Grant>(GRANTS, userId, { refresh: null });
  forget(userId);
}

async function fetchGraph(token: string, path: string): Promise<unknown> {
  const res = await fetch(cfg().graph + path, { signal: AbortSignal.timeout(15_000), headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', Prefer: `IdType="ImmutableId", outlook.timezone="${TIME_ZONE}"` } });
  if (!res.ok) throw new HttpError(res.status, res.status === 403 || res.status === 404 ? 'mailbox_refused' : 'microsoft_error');
  return res.json();
}

async function read<T>(userId: string, path: string, keep = 60_000): Promise<T> {
  const key = `${userId}|${path}`, hit = memory.get(key);
  if (hit && Date.now() - hit.at < keep) return hit.data as T;
  let data: unknown;
  if (app()) {
    // The application reads one address at a time: the person's own (or a shared mailbox they belong to), never anything else.
    const u = await db.getDoc<User>('users', userId);
    if (!appAddress(u)) throw new HttpError(403, 'mailbox_refused');
    data = await fetchGraph(await msToken('https://graph.microsoft.com/.default', config.ms), path.replace(/^\/me(?=[/?]|$)/, `/users/${encodeURIComponent(appAddress(u))}`));
  } else if (demo()) {
    const u = await db.getDoc<User>('users', userId);
    data = await demoGraph(await demoAccount(u!), path);
  } else {
    try { data = await fetchGraph(await accessToken(userId), path); } catch (e) {
      if (!(e instanceof HttpError) || e.status !== 401) throw e;
      tokens.delete(userId);
      data = await fetchGraph(await accessToken(userId), path);
    }
  }
  if (memory.size > 500) for (const [k, v] of memory) if (Date.now() - v.at > 300_000 || memory.size > 1000) memory.delete(k);
  memory.set(key, { at: Date.now(), data });
  return data as T;
}

/** Whether this person's mailbox may be read now. Somebody viewing Imago as them never reads it. */
export async function mailState(a: Pick<AuthInfo, 'user' | 'can' | 'impersonatorId'>): Promise<{ state: MailState; identity?: Identity }> {
  if (cfg().mode === 'off' || a.impersonatorId || !a.can('tasks.mail')) return { state: 'off' };
  if (app()) return appAddress(a.user) ? { state: 'connected', identity: await identityOf(a.user.id) } : { state: 'off' };
  const identity = await identityOf(a.user.id);
  if (identity?.employeeId && hasLeft((await listStaff()).find((e) => e.id === identity.employeeId), todayIn())) return { state: 'off', identity };
  if (identity?.noMailbox) return { state: 'none', identity };
  const g = await db.getDoc<Grant>(GRANTS, a.user.id);
  // A demonstration link means nothing to the real Microsoft, and the reverse.
  if (g && (g.scope === 'demo') !== demo()) return { state: 'disconnected', identity };
  if (g) return { state: demo() || g.refresh ? 'connected' : 'expired', identity };
  return { state: identity?.microsoft ? 'disconnected' : 'unlinked', identity };
}

export const sharedFor = async (userId: string) => (await db.listDocs<SharedMailbox & db.Doc>(SHARED)).filter((b) => b.active && b.memberIds.includes(userId));

/* ---------- shared mailboxes a person adds themselves ---------- */

/** Only where Imago reads as the person: in `app` mode Microsoft would not say what they may open, so an administrator decides. */
export const mayAddBox = () => demo() || cfg().mode === 'live';

/** Somebody's own mailbox stays theirs, even when they let a colleague open it in Outlook. */
async function refusePersonal(address: string) {
  const [users, ids, staff] = await Promise.all([db.listDocs<User & db.Doc>('users'), db.listDocs<Identity & db.Doc>(IDENTITIES), listStaff()]);
  const personal = [...users.map((u) => u.email), ...ids.flatMap((i) => [i.microsoft?.mail, i.microsoft?.upn]), ...staff.map((e) => e.email)];
  if (personal.some((x) => x?.trim().toLowerCase() === address)) throw new HttpError(409, 'box_personal');
}

/** Adds a shared mailbox to a person's list, once Microsoft has opened it to them. Returns its id, or the address where they must agree first. */
export async function addBox(a: AuthInfo, box: NewBox): Promise<{ id: string } | { url: string }> {
  if (!mayAddBox()) throw new HttpError(409, 'box_by_admin');
  const { state } = await mailState(a);
  if (state !== 'connected') throw new HttpError(409, state);
  await refusePersonal(box.address);
  const g = await db.getDoc<Grant>(GRANTS, a.user.id);
  // Asked only now: whoever adds no shared mailbox never grants this.
  if (!demo() && !g?.scope.split(' ').some((s) => s.endsWith('Mail.Read.Shared'))) return { url: await startConsent(a, box) };
  return { id: await joinBox(a, box) };
}

export async function joinBox(a: AuthInfo, box: NewBox): Promise<string> {
  await refusePersonal(box.address);
  try {
    await read(a.user.id, `/users/${encodeURIComponent(box.address)}/mailFolders/inbox/messages?$select=id&$top=1`, 0);
  } catch (e) {
    if (!(e instanceof HttpError) || e.status === 409) throw e;
    throw [400, 403, 404].includes(e.status) ? new HttpError(409, 'box_refused') : new HttpError(502, 'microsoft_error');
  }
  const same = (await db.listDocs<SharedMailbox & db.Doc>(SHARED)).filter((b) => b.address.toLowerCase() === box.address);
  if (same.length && !same.some((b) => b.active)) throw new HttpError(409, 'box_off');
  const id = same.find((b) => b.active)?.id ?? `b-${digest(box.address)}`;
  const doc: SharedMailbox = { id, name: box.name || box.address.split('@')[0], address: box.address, memberIds: [], active: true };
  await db.pool.query('insert into docs (collection, id, data) values ($1, $2, $3) on conflict (collection, id) do nothing', [SHARED, id, doc]);
  await db.pool.query(`update docs set updated_at = now(), data = jsonb_set(data, '{memberIds}', (data->'memberIds') || to_jsonb($3::text)) where collection = $1 and id = $2 and not data->'memberIds' ? $3`, [SHARED, id, a.user.id]);
  broadcast(IDENTITIES);
  return id;
}

/** Takes a shared mailbox off this person's list only. */
export async function leaveBox(userId: string, id: string): Promise<boolean> {
  const r = await db.pool.query(`update docs set updated_at = now(), data = jsonb_set(data, '{memberIds}', (data->'memberIds') - $3::text) where collection = $1 and id = $2 and data->'memberIds' ? $3`, [SHARED, id, userId]);
  forget(userId);
  broadcast(IDENTITIES);
  return !!r.rowCount;
}

/** A mailbox this person may open here: their own, or a shared one they are a member of. Microsoft then decides too. */
export interface Box { userId: string; path: string; ownerId?: string; sharedId?: string }
export async function openBox(a: AuthInfo, box: string): Promise<Box> {
  const { state } = await mailState(a);
  if (state !== 'connected') throw new HttpError(409, state);
  if (!box || box === 'me') return { userId: a.user.id, path: '/me', ownerId: a.user.id };
  const b = (await sharedFor(a.user.id)).find((x) => x.id === box);
  if (!b) throw new HttpError(404, 'not_found');
  return { userId: a.user.id, path: `/users/${encodeURIComponent(b.address)}`, sharedId: b.id };
}

interface GMail { id: string; internetMessageId?: string; conversationId?: string; subject?: string; from?: GAddr; toRecipients?: GAddr[]; receivedDateTime?: string; sentDateTime?: string; bodyPreview?: string; isRead?: boolean; isDraft?: boolean; importance?: string; sensitivity?: string; webLink?: string; parentFolderId?: string }
interface GAddr { emailAddress?: { name?: string; address?: string } }
const FIELDS = 'id,internetMessageId,conversationId,subject,from,toRecipients,receivedDateTime,sentDateTime,bodyPreview,isRead,isDraft,importance,sensitivity,webLink';
const FOLDER: Record<MailFolder, string> = { received: 'inbox', sent: 'sentitems' };
export const digest = (v: string) => createHash('sha256').update(v).digest('hex').slice(0, 24);
const https = (v: string | undefined) => (v && /^https:\/\//i.test(v) ? v : '');

export function mailView(m: GMail, folder: MailFolder, box: Pick<Box, 'ownerId' | 'sharedId'>): MailView {
  const who = (folder === 'sent' ? m.toRecipients?.[0] : m.from)?.emailAddress ?? {};
  const hidden = !!m.sensitivity && m.sensitivity !== 'normal';
  return {
    id: m.id, key: digest(`${box.ownerId ?? box.sharedId}|${m.internetMessageId || m.id}`), mark: m.internetMessageId ? digest(m.internetMessageId) : undefined, conversationId: m.conversationId ?? '', folder, subject: (m.subject ?? '').slice(0, 300),
    who: (who.name || who.address || '').slice(0, 200), address: who.address ?? '', at: new Date((folder === 'sent' ? m.sentDateTime : m.receivedDateTime) ?? 0).toISOString(),
    preview: hidden ? '' : (m.bodyPreview ?? '').slice(0, 255), unread: m.isRead === false, important: m.importance === 'high', private: hidden, url: https(m.webLink),
  };
}

export async function listMail(b: Box, folder: MailFolder): Promise<MailView[]> {
  const r = await read<{ value: GMail[] }>(b.userId, `${b.path}/mailFolders/${FOLDER[folder]}/messages?$select=${FIELDS}&$orderby=${folder === 'sent' ? 'sentDateTime' : 'receivedDateTime'}%20desc&$top=50`);
  return r.value.filter((m) => !m.isDraft).map((m) => mailView(m, folder, b));
}

/** The message a task or an activity is made from, read again at Microsoft: the browser only names it. */
export async function mailSource(a: AuthInfo, box: string, id: string, folder: MailFolder): Promise<MailSource> {
  const b = await openBox(a, box);
  const m = await read<GMail>(b.userId, `${b.path}/messages/${encodeURIComponent(id)}?$select=${FIELDS}`);
  const v = mailView(m, folder, b);
  return { key: v.key, ...(b.ownerId ? { ownerId: b.ownerId } : { sharedId: b.sharedId }), messageId: v.id, conversationId: v.conversationId, subject: v.subject, who: v.who, at: v.at, folder, url: v.url };
}

/* ---------- calendar ---------- */

interface GTime { dateTime: string }
interface GEvent { id: string; subject?: string; start: GTime; end: GTime; isAllDay?: boolean; isCancelled?: boolean; sensitivity?: string; showAs?: string; location?: { displayName?: string }; onlineMeeting?: { joinUrl?: string } | null; webLink?: string; responseStatus?: { response?: string } }

/** The UTC moment a day starts at Pubco, summer or winter. */
export function dayStart(day: string): string {
  const base = Date.parse(`${day}T05:00:00Z`);
  for (const h of [0, -1]) { const d = new Date(base + h * 3_600_000); if (todayIn(d) === day && todayIn(new Date(d.getTime() - 1)) !== day) return d.toISOString(); }
  return new Date(base).toISOString();
}

export function eventView(e: GEvent): EventView {
  const hidden = !!e.sensitivity && e.sensitivity !== 'normal';
  const start = e.start.dateTime, end = e.end.dateTime;
  return {
    id: digest(e.id), name: hidden ? '' : (e.subject ?? '').slice(0, 200), day: start.slice(0, 10), start: start.slice(11, 16), end: end.slice(11, 16),
    // An all-day event ends at midnight of the following day.
    endDay: e.isAllDay ? addDays(end.slice(0, 10), -1) : end.slice(0, 10), allDay: !!e.isAllDay, private: hidden, tentative: e.showAs === 'tentative' || e.responseStatus?.response === 'notResponded',
    place: hidden ? '' : (e.location?.displayName ?? '').slice(0, 120), join: hidden ? '' : https(e.onlineMeeting?.joinUrl), url: https(e.webLink),
  };
}

/** Always the person's own calendar, never somebody else's. */
export async function listEvents(userId: string, from: string, days: number, keep = 60_000): Promise<EventView[]> {
  const q = `startDateTime=${dayStart(from)}&endDateTime=${dayStart(addDays(from, days))}&$select=id,subject,start,end,isAllDay,isCancelled,sensitivity,showAs,location,onlineMeeting,webLink,responseStatus&$orderby=start/dateTime&$top=200`;
  const r = await read<{ value: GEvent[] }>(userId, `/me/calendarView?${q}`, keep);
  return r.value.filter((e) => !e.isCancelled && e.showAs !== 'free' && e.responseStatus?.response !== 'declined').map(eventView);
}

export const mayReadSource = (m: Pick<MailSource, 'ownerId' | 'sharedId'>, a: Pick<AuthInfo, 'user' | 'impersonatorId'>, shared: Set<string>) => !a.impersonatorId && (m.ownerId ? m.ownerId === a.user.id : shared.has(m.sharedId ?? ''));
