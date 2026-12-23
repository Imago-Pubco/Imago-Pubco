/**
 * The personal workspace: identity, connection to one's own Outlook, inbox, calendar, awaited answers, and offboarding.
 * Each person reads only their own mailbox and the shared ones they belong to; managers see tasks, never messages.
 */
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import type { User } from '../src/data/types.ts';
import type { Task } from '../src/modules/tools/pm/schemas.ts';
import type { SalesRep } from '../src/modules/sales/customerTypes.ts';
import { addDays, todayIn } from '../src/modules/tasks/model.ts';
import { answered, detect, reduce, type DirectoryPerson, type Identity, type MailFolder, type MailView, type SharedMailbox, type Suggestion, type Workspace } from '../src/modules/workspace/model.ts';
import { destroyUserSessions, type AuthInfo } from './auth.ts';
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { GUID, hasLeft, IDENTITIES, identityOf, identityRows, listPeople, listStaff, reportsOf, saveIdentity, staffName } from './identity.ts';
import * as m365 from './m365.ts';
import { demoDirectory } from './m365Demo.ts';
import { HttpError } from './ms.ts';
import * as o365 from './o365.ts';
import { alignMeetings, changeTask, meetingsOn, TASKS } from './tasks.ts';

const DISMISSED = 'work.dismissed';

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: (e?: unknown) => void) => void;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
  audit: (userId: string, action: string, detail?: string, ip?: string) => Promise<void>;
  /** True when `a` holds every right the other account holds. */
  mayManage: (a: AuthInfo, u: User) => Promise<boolean>;
}

/** What already came out of these messages: tasks of this person's mailboxes, activities, and requests of the sales mailbox. */
async function markDone(rows: MailView[]): Promise<MailView[]> {
  if (!rows.length) return rows;
  const keys = rows.map((r) => r.key);
  const [tasks, acts, requests] = await Promise.all([
    db.pool.query(`select id, data->'email'->>'key' as key, data->>'status' as status from docs where collection = '${TASKS}' and data->'email'->>'key' = any($1::text[]) order by seq`, [keys]),
    db.pool.query(`select id, data->'email'->>'key' as key from docs where collection = 'crm.activities' and data->'email'->>'key' = any($1::text[])`, [keys]),
    db.pool.query(`select id, data->'emailRef'->>'mark' as key from docs where collection = 'sales.requests' and data->'emailRef'->>'mark' = any($1::text[])`, [rows.flatMap((r) => r.mark ?? [])]),
  ]);
  const by = new Map<string, MailView['done']>();
  for (const x of requests.rows) by.set(x.key, { kind: 'request', id: x.id });
  for (const x of acts.rows) by.set(x.key, { kind: 'activity', id: x.id });
  for (const x of tasks.rows) by.set(x.key, { kind: 'task', id: x.id, closed: x.status === 'done' });
  return rows.map((r) => { const done = by.get(r.key) ?? by.get(r.mark ?? ''); return done ? { ...r, done } : r; });
}

/** Unread count and what to look at, from the person's own mailbox only. */
export async function mailDigest(a: AuthInfo): Promise<{ unread: number; suggestions: Suggestion[] }> {
  const box = await m365.openBox(a, 'me');
  const [received, sent] = await Promise.all([m365.listMail(box, 'received'), m365.listMail(box, 'sent')]);
  const all = await markDone([...received, ...sent]);
  const today = todayIn();
  const [open, gone] = await Promise.all([
    db.pool.query(`select id, data->'email'->>'conversationId' as conversation, data->'email'->>'at' as at from docs where collection = '${TASKS}' and data->>'status' <> 'done' and data->>'nature' = 'waiting' and data->'email'->>'ownerId' = $1 and data->'assigneeIds' ? $1`, [a.user.id]),
    db.pool.query(`select id from docs where collection = $1 and data->>'userId' = $2`, [DISMISSED, a.user.id]),
  ]);
  const hidden = new Set(gone.rows.map((x) => x.id as string)), handled = new Set(all.filter((m) => m.done).map((m) => m.key));
  // A conversation already followed is not proposed a second time.
  const followed = new Set(open.rows.map((x) => x.conversation as string));
  const found = detect(reduce(all, today), today).filter((s) => !handled.has(s.key.slice(s.key.indexOf(':') + 1)) && !(s.kind === 'waiting' && followed.has(all.find((m) => m.id === s.messageId)?.conversationId ?? '')));
  const back = answered(open.rows.map((x) => ({ taskId: x.id as string, conversationId: x.conversation as string, at: x.at as string })), all, today);
  return { unread: received.filter((m) => m.unread).length, suggestions: [...back, ...found].filter((s) => !hidden.has(`${a.user.id}:${s.key}`)) };
}

async function directory(a: AuthInfo): Promise<DirectoryPerson[]> {
  if (m365.demo()) return demoDirectory(await db.listDocs<User>('users'));
  if (config.m365.mode !== 'live' || !config.o365.enabled || !a.can('o365.access')) return [];
  try {
    return (await o365.listUsers(config.m365.tenantId)).map((u) => ({ objectId: u.id.toLowerCase(), tenantId: config.m365.tenantId, name: u.displayName, upn: u.userPrincipalName, mail: u.mail ?? '', enabled: (u as { accountEnabled?: boolean }).accountEnabled !== false }));
  } catch { return []; }
}

const id = z.string().min(1).max(200);
const Link = z.strictObject({ employeeId: id.nullable().optional(), managerId: id.nullable().optional(), salesCode: z.string().trim().max(20).nullable().optional(), noMailbox: z.boolean().optional(), objectId: z.string().regex(GUID).nullable().optional(), reason: z.string().trim().max(300).optional() });
const Shared = z.strictObject({ name: z.string().trim().min(1).max(100), address: z.string().trim().toLowerCase().email().max(200), memberIds: z.array(id).max(300), active: z.boolean() });
const NewBox = z.strictObject({ address: z.string().trim().toLowerCase().email().max(200), name: z.string().trim().max(100) });

export function registerWorkspaceRoutes(r: Router, { wrap, me, forbid, audit, mayManage }: Helpers) {
  /* ----- the signed-in person ----- */

  r.get('/workspace/me', wrap(async (req, res) => {
    const a = me(req);
    const { state, identity } = await m365.mailState(a);
    const i = identity ?? (await identityOf(a.user.id));
    const [staff, users] = [i?.employeeId ? await listStaff() : [], i?.managerId ? await db.getDocs<User>('users', [i.managerId]) : []];
    const e = staff.find((x) => x.id === i?.employeeId);
    const body: Workspace = {
      demo: m365.demo(), state, address: i?.microsoft?.mail || i?.microsoft?.upn || '', name: a.user.displayName, title: e?.jobRole ?? '', department: e?.department ?? '', manager: users[0]?.displayName ?? '', salesCode: i?.salesCode ?? '',
      shared: state === 'connected' ? (await m365.sharedFor(a.user.id)).map(({ id: k, name, address }) => ({ id: k, name, address })) : [],
      canAdd: state === 'connected' && m365.mayAddBox(),
    };
    res.json(body);
  }));

  r.post('/workspace/microsoft/connect', wrap(async (req, res) => {
    const a = me(req);
    if (!a.can('tasks.mail')) return forbid(res);
    res.json({ url: await m365.startConsent(a) });
  }));

  r.get('/workspace/microsoft/callback', wrap(async (req, res) => {
    const a = me(req);
    if (a.impersonatorId || !a.can('tasks.mail')) return forbid(res);
    let result = 'ok', added = '';
    try {
      const box = await m365.finishConsent(a, String(req.query.state ?? ''), String(req.query.code ?? ''));
      await audit(a.user.id, 'microsoft.connected', '', req.ip ?? '');
      if (box) {
        added = await m365.joinBox(a, box);
        result = 'box_ok';
        await audit(a.user.id, 'mailbox.joined', box.address, req.ip ?? '');
      }
    } catch (e) {
      result = e instanceof HttpError && /^[a-z_]{3,40}$/.test(e.message) ? e.message : 'microsoft_error';
      await audit(a.user.id, 'microsoft.refused', result, req.ip ?? '');
    }
    res.redirect(`/tasks/courriels?connexion=${encodeURIComponent(result)}${added ? `&boite=${encodeURIComponent(added)}` : ''}`);
  }));

  /** A shared mailbox the person may already open in Outlook. Microsoft is asked, as them, before anything is added. */
  r.post('/workspace/mailboxes', wrap(async (req, res) => {
    const a = me(req), p = NewBox.safeParse(req.body);
    if (a.impersonatorId || !a.can('tasks.mail')) return forbid(res);
    if (!p.success) return res.status(400).json({ error: 'box_address' });
    const out = await m365.addBox(a, p.data);
    if ('id' in out) await audit(a.user.id, 'mailbox.joined', p.data.address, req.ip ?? '');
    res.json(out);
  }));

  r.delete('/workspace/mailboxes/:id', wrap(async (req, res) => {
    const a = me(req), key = String(req.params.id);
    if (a.impersonatorId) return forbid(res);
    if (await m365.leaveBox(a.user.id, key)) await audit(a.user.id, 'mailbox.left', key, req.ip ?? '');
    res.json({ ok: true });
  }));

  r.delete('/workspace/microsoft', wrap(async (req, res) => {
    const a = me(req);
    if (await m365.dropGrant(a.user.id)) await audit(a.user.id, 'microsoft.disconnected', '', req.ip ?? '');
    res.json({ ok: true });
  }));

  r.get('/workspace/mail', wrap(async (req, res) => {
    const a = me(req);
    const folder: MailFolder = req.query.folder === 'sent' ? 'sent' : 'received';
    res.json({ rows: await markDone(await m365.listMail(await m365.openBox(a, String(req.query.box ?? 'me')), folder)) });
  }));

  r.get('/workspace/suggestions', wrap(async (req, res) => res.json(await mailDigest(me(req)))));

  r.post('/workspace/suggestions/dismiss', wrap(async (req, res) => {
    const a = me(req), key = String(req.body?.key ?? '');
    if (!/^[a-z]+:[A-Za-z0-9_:-]{1,250}$/.test(key)) return res.status(400).json({ error: 'invalid_key' });
    await db.insertNew(DISMISSED, [{ id: `${a.user.id}:${key}`, userId: a.user.id, at: new Date().toISOString() }]);
    broadcast(IDENTITIES);
    res.json({ ok: true });
  }));

  r.get('/workspace/calendar', wrap(async (req, res) => {
    const a = me(req), from = String(req.query.from ?? todayIn());
    const day = /^\d{4}-\d{2}-\d{2}$/.test(from) && !Number.isNaN(Date.parse(from));
    if (!day) return res.status(400).json({ error: 'invalid_date' });
    const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    const align = await alignMeetings(a, days);
    // Without Outlook, or when it does not answer, Imago's own meetings remain.
    const events = (await m365.mailState(a)).state === 'connected' ? await m365.listEvents(a.user.id, from, 7).catch(() => null) : null;
    res.json({ outlook: !!events, days: days.map((day, i) => ({ day, meetings: meetingsOn(day, align[i], events ?? []) })) });
  }));

  /* ----- administration: who is who ----- */

  r.use('/workspace/admin', (req, res, next) => (me(req).can('admin.users.manage') ? next() : void forbid(res)));

  r.get('/workspace/admin/people', wrap(async (req, res) => {
    const a = me(req);
    const [users, staff, ids, reps, dir, on, shared] = await Promise.all([
      db.listDocs<User>('users'), listStaff(), db.listDocs<Identity>(IDENTITIES), db.listDocs<SalesRep>('sales.reps'), directory(a), m365.connectedUsers(), db.listDocs<SharedMailbox & db.Doc>(m365.SHARED),
    ]);
    const today = todayIn();
    res.json({
      mode: config.m365.mode, today, rows: identityRows(users, staff, ids, reps, dir, on, today),
      staff: staff.filter((e) => !hasLeft(e, today)).map((e) => ({ id: e.id, name: staffName(e), department: e.department })),
      reps: reps.filter((x) => x.active).map(({ code, name }) => ({ code, name })), directory: dir.filter((d) => d.enabled).map(({ objectId, name, upn, mail }) => ({ objectId, name, address: mail || upn })), shared,
    });
  }));

  /** Confirms links of one person. A Microsoft account, once linked, is replaced only by unlinking it first, with a reason. */
  r.put('/workspace/admin/people/:id', wrap(async (req, res) => {
    const a = me(req), p = Link.safeParse(req.body);
    const u = await db.getDoc<User>('users', String(req.params.id));
    if (!u) return res.status(404).json({ error: 'not_found' });
    if (!p.success) return res.status(400).json({ error: 'invalid_identity' });
    if (!(await mayManage(a, u))) return forbid(res);
    const { objectId, reason, ...b } = p.data;
    if (b.employeeId && !(await listStaff()).some((e) => e.id === b.employeeId)) return res.status(400).json({ error: 'employee_unknown' });
    if (b.salesCode && !(await db.listDocs<SalesRep>('sales.reps')).some((x) => x.code === b.salesCode)) return res.status(400).json({ error: 'code_unknown' });
    const before = await identityOf(u.id);
    if (b.managerId) {
      const above = new Map((await db.listDocs<Identity>(IDENTITIES)).map((i) => [i.id, i.managerId]));
      if (!(await db.getDoc<User>('users', b.managerId))) return res.status(400).json({ error: 'manager_unknown' });
      for (let x: string | undefined | null = b.managerId, n = 0; x && n < 100; x = above.get(x), n++) if (x === u.id) return res.status(400).json({ error: 'manager_loop' });
    }
    if (objectId === null && before?.microsoft && !reason) return res.status(400).json({ error: 'reason_required' });
    if (objectId && before?.microsoft && before.microsoft.objectId !== objectId.toLowerCase()) return res.status(409).json({ error: 'unlink_first' });
    try {
      const patch: Partial<Identity> = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));
      if (objectId === null) patch.microsoft = null;
      if (Object.keys(patch).length) await saveIdentity(u.id, patch, a.user.id, `${Object.keys(patch).join(',')}${reason ? `: ${reason}` : ''}`);
      if (objectId === null || b.noMailbox) await m365.dropGrant(u.id);
      if (objectId && !before?.microsoft) {
        const d = (await directory(a)).find((x) => x.objectId === objectId.toLowerCase());
        if (!d) return res.status(400).json({ error: 'account_unknown' });
        await m365.link(u.id, { tenantId: d.tenantId, objectId: d.objectId, upn: d.upn, mail: d.mail, source: m365.demo() ? 'demo' : 'directory' }, a.user.id);
      }
    } catch (e) {
      if ((e as { code?: string }).code === '23505') return res.status(409).json({ error: 'already_linked' });
      throw e;
    }
    await audit(a.user.id, 'identity.changed', `${u.username}: ${Object.keys(p.data).join(', ')}`, req.ip ?? '');
    broadcast(IDENTITIES);
    res.json({ ok: true });
  }));

  r.put('/workspace/admin/shared/:id', wrap(async (req, res) => {
    const p = Shared.safeParse(req.body), key = String(req.params.id);
    if (!p.success || !/^[a-z0-9-]{1,60}$/.test(key) || key === 'me') return res.status(400).json({ error: 'invalid_mailbox' });
    if ((await db.getDocs<User>('users', p.data.memberIds)).length !== new Set(p.data.memberIds).size) return res.status(400).json({ error: 'assignee_unknown' });
    // One entry for each address: members of the same mailbox must share the same marks.
    if ((await db.listDocs<SharedMailbox & db.Doc>(m365.SHARED)).some((b) => b.id !== key && b.address.toLowerCase() === p.data.address)) return res.status(409).json({ error: 'box_exists' });
    const doc: SharedMailbox = { id: key, ...p.data };
    await db.pool.query('insert into docs (collection, id, data) values ($1, $2, $3) on conflict (collection, id) do update set data = excluded.data, updated_at = now()', [m365.SHARED, key, doc]);
    await audit(me(req).user.id, 'mailbox.shared', `${doc.address}: ${doc.memberIds.length}${doc.active ? '' : ' (off)'}`, req.ip ?? '');
    broadcast(IDENTITIES);
    res.json(doc);
  }));

  /* ----- departure ----- */

  const openTasks = async (userId: string) => (await db.pool.query(`select data from docs where collection = '${TASKS}' and data->>'status' <> 'done' and data->'assigneeIds' ? $1`, [userId])).rows.map((x) => x.data as Task);

  r.get('/workspace/admin/departure/:id', wrap(async (req, res) => {
    const key = String(req.params.id);
    const [tasks, on, ids, shared] = await Promise.all([openTasks(key), m365.connectedUsers(), db.listDocs<Identity>(IDENTITIES), db.listDocs<SharedMailbox & db.Doc>(m365.SHARED)]);
    res.json({ tasks: tasks.length, waiting: tasks.filter((t) => t.nature === 'waiting').length, connected: on.has(key), reports: ids.filter((i) => i.managerId === key).length, shared: shared.filter((b) => b.memberIds.includes(key)).map((b) => b.name) });
  }));

  /** Closes the account, withdraws every access, then hands the open tasks and the team over. */
  r.post('/workspace/admin/departure/:id', wrap(async (req, res) => {
    const a = me(req), u = await db.getDoc<User>('users', String(req.params.id)), to = String(req.body?.toId ?? '');
    if (!u) return res.status(404).json({ error: 'not_found' });
    if (u.id === a.user.id) return res.status(400).json({ error: 'not_yourself' });
    if (!(await mayManage(a, u))) return forbid(res);
    const next = to ? await db.getDoc<User>('users', to) : undefined;
    const tasks = await openTasks(u.id);
    const team = (await db.listDocs<Identity>(IDENTITIES)).filter((i) => i.managerId === u.id);
    if ((to || tasks.length || team.length) && (!next?.active || next.id === u.id)) return res.status(400).json({ error: 'successor_required' });
    await db.updateDoc<User>('users', u.id, { active: false });
    await destroyUserSessions(u.id);
    await m365.revokeAccess(u.id, a.user.id);
    for (const t of tasks) await changeTask(t, { assigneeIds: [...new Set(t.assigneeIds.map((x) => (x === u.id ? next!.id : x)))] }, a.user.id);
    // Whoever is above the successor cannot report to them: their manager is left to choose.
    const people = await listPeople();
    for (const i of team) await saveIdentity(i.id, { managerId: i.id === next!.id || reportsOf(people, i.id).has(next!.id) ? null : next!.id }, a.user.id, 'managerId');
    await audit(a.user.id, 'user.departure', `${u.username}: ${tasks.length} -> ${next?.username ?? '-'}`, req.ip ?? '');
    broadcast('users');
    broadcast(IDENTITIES);
    res.json({ ok: true, tasks: tasks.length });
  }));
}
