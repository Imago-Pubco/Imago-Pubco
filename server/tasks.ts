/**
 * Tasks (src/modules/tasks) and My day.
 *
 *  - One collection for every task, `pm.tasks`. The project screens go on using the generic record address, which only knows
 *    the tasks of a project; the others leave only through the routes below.
 *  - Who sees a task: the people assigned, its author, whoever handed it over, and managers for their department or all.
 *  - A linked record shows its name only to somebody who may read it.
 *  - Nothing here sends an e-mail, changes a sale or writes to Business Central.
 */
import { randomBytes } from 'node:crypto';
import type { User } from '../src/data/types.ts';
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import {
  applyChange, bucketOf, LINK_FIELDS, nextOccurrence, NOTICE_KINDS, PERIOD_DAYS, postponedCount, TIME_ZONE, todayIn, addDays, teamStats, weekday,
  type Approval, type LinkField, type LinkView, type MailToday, type Meeting, type MyDay, type Notice, type Person, type TaskDetail, type TaskView,
} from '../src/modules/tasks/model.ts';
import { PmTaskSchema, type Project, type Task, type TaskComment, type TaskEvent, type TaskFile } from '../src/modules/tools/pm/schemas.ts';
import type { EventView } from '../src/modules/workspace/model.ts';
import type { AlignHuddle } from '../src/modules/align/schemas.ts';
import { ACCOUNTS, usableAccount } from './accounts.ts';
import { logActivity } from './activities.ts';
import type { AuthInfo } from './auth.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { listPeople, norm, reportsOf } from './identity.ts';
import { listEvents, mailSource, mailState, mayReadSource, sharedFor } from './m365.ts';
import { HttpError } from './ms.ts';
import { NOTICES, notify, noticesOf, prefsOf, savePrefs, taskTitle } from './notices.ts';
import { storeUpload } from './sales.ts';
import { recommendationsFor } from './taskRules.ts';
import { mailDigest } from './workspace.ts';

export const TASKS = 'pm.tasks';
const now = () => new Date().toISOString();
type Rec = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');

/* ---------- people and departments ---------- */

/** The people whose tasks this person may see as a manager; null = everybody, empty = nobody. */
async function teamOf(a: AuthInfo, people?: Person[]): Promise<Set<string> | null> {
  if (a.can('tasks.team.all')) return null;
  if (!a.can('tasks.team')) return new Set();
  const all = people ?? (await listPeople());
  const mine = all.find((p) => p.id === a.user.id)?.department;
  // Their department, and whoever reports to them elsewhere.
  return new Set([...(mine ? all.filter((p) => p.department === mine).map((p) => p.id) : []), ...reportsOf(all, a.user.id)]);
}

/* ---------- rights ---------- */

const concerned = (t: Task, id: string) => t.assigneeIds.includes(id) || t.createdBy === id || !!t.followerIds?.includes(id);
const inTeam = (t: Task, team: Set<string> | null) => team === null || t.assigneeIds.some((id) => team.has(id));
const maySee = (t: Task, a: AuthInfo, team: Set<string> | null) => concerned(t, a.user.id) || inTeam(t, team) || (!!t.projectId && a.can('tools.pm.access'));
const mayEdit = (t: Task, a: AuthInfo, team: Set<string> | null) => t.assigneeIds.includes(a.user.id) || t.createdBy === a.user.id || (a.can('tasks.team.edit') && inTeam(t, team));

/* ---------- linked records ---------- */

interface LinkDef { collection: string; /** Right needed to open the page. */ page: string; label: (d: Rec) => string; url: (d: Rec) => string }
const join = (...v: unknown[]) => v.map(s).filter(Boolean).join(' · ');
const e = (v: unknown) => encodeURIComponent(s(v));
export const LINKS: Record<LinkField, LinkDef> = {
  accountId: { collection: ACCOUNTS, page: 'sales.access', label: (d) => s(d.name), url: (d) => `/sales/accounts/${e(d.id)}` },
  contactId: { collection: 'sales.customerContacts', page: 'sales.access', label: (d) => s(d.name), url: (d) => (d.accountId ? `/sales/accounts/${e(d.accountId)}` : `/sales/customers/${e(d.customerNo)}`) },
  requestId: { collection: 'sales.requests', page: 'sales.access', label: (d) => join(d.no, d.project), url: (d) => `/sales?r=${e(d.id)}` },
  quoteId: { collection: 'sales.quotes', page: 'sales.access', label: (d) => s(d.no), url: (d) => `/sales?r=${e(d.requestId)}` },
  estimateId: { collection: 'est.estimates', page: 'estimating.access', label: (d) => join(d.no, d.project), url: (d) => `/estimating/${e(d.id)}` },
  projectId: { collection: 'pm.projects', page: 'tools.pm.access', label: (d) => join(d.code, d.name), url: (d) => `/tools/pm/projects/${e(d.id)}` },
  workOrderId: { collection: 'wo.orders', page: 'workorders.access', label: (d) => join(d.no, d.project), url: (d) => `/workorders/dossier/${e(d.id)}` },
};

/* ---------- meetings ---------- */

/** The Align huddles of a person, for each of these days. */
export async function alignMeetings(a: AuthInfo, days: string[]): Promise<Meeting[][]> {
  if (!a.can('align.access')) return days.map(() => []);
  const mine = (await db.listDocs<AlignHuddle & db.Doc>('align.huddles')).filter((h) => h.active && (h.ownerId === a.user.id || h.memberIds.includes(a.user.id)));
  return days.map((d) => mine.filter((h) => (h.cadence === 'daily' ? weekday(d) % 6 !== 0 : h.dayOfWeek === weekday(d)))
    .map((h) => ({ id: h.id, name: h.name, start: h.startTime, end: h.endTime, url: `/align/huddles/${e(h.id)}`, video: h.videoUrl, source: 'align' as const, unsure: h.cadence === 'monthly' })));
}
/** Align and Outlook on one day; the same meeting in both is one line. */
export function meetingsOn(day: string, align: Meeting[], events: EventView[]): Meeting[] {
  const rows = events.filter((x) => x.day <= day && x.endDay >= day && !(x.endDay === day && x.day < day && x.end === '00:00' && !x.allDay))
    .map((x): Meeting => ({ id: x.id, name: x.name, start: x.allDay || x.day < day ? '00:00' : x.start, end: x.allDay || x.endDay > day ? '24:00' : x.end, url: x.url, video: x.join, source: 'outlook', unsure: x.tentative, private: x.private, allDay: x.allDay }))
    .filter((m) => m.private || !align.some((x) => x.start === m.start && norm(x.name) === norm(m.name)));
  return [...align, ...rows].sort((x, y) => x.start.localeCompare(y.start));
}

/* ---------- routes ---------- */

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: (e?: unknown) => void) => void;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
  /** The read rule of the record API. */
  reads: (a: AuthInfo, collection: string) => boolean;
}

/** Appends to the lists of a task and merges the rest, in one statement: two people at once lose nothing. */
async function write(id: string, patch: Partial<Task>, add: { events?: TaskEvent[]; comments?: TaskComment[]; files?: TaskFile[] } = {}, onlyIf: 'open' | 'done' | '' = ''): Promise<Task | undefined> {
  const r = await db.pool.query(
    `update docs set updated_at = now(), data = data || $2::jsonb
       || jsonb_build_object('history', coalesce(data->'history', '[]'::jsonb) || $3::jsonb)
       || jsonb_build_object('comments', coalesce(data->'comments', '[]'::jsonb) || $4::jsonb)
       || jsonb_build_object('attachments', coalesce(data->'attachments', '[]'::jsonb) || $5::jsonb)
     where collection = '${TASKS}' and id = $1 and ($6 = '' or ($6 = 'done') = (data->>'status' = 'done')) returning data`,
    [id, patch, JSON.stringify(add.events ?? []), JSON.stringify(add.comments ?? []), JSON.stringify(add.files ?? []), onlyIf],
  );
  return r.rows[0]?.data as Task | undefined;
}

/** What follows a written task: notifications, next occurrence, customer history. Used by the project screens too. */
export async function afterTask(before: Task | undefined, t: Task, by: string): Promise<void> {
  broadcast(TASKS);
  const title = taskTitle(t);
  const added = t.assigneeIds.filter((id) => !before?.assigneeIds.includes(id));
  if (added.length && t.status !== 'done') {
    await notify(added, { kind: 'assigned', taskId: t.id, title, by });
  }
  if (!before || before.status === 'done' || t.status !== 'done') return;
  if (t.outcome === 'obsolete') return notify(t.assigneeIds, { kind: 'obsolete', taskId: t.id, title, by });
  if (t.outcome !== 'done') return;
  await notify([t.createdBy ?? '', ...(t.followerIds ?? [])], { kind: 'completed', taskId: t.id, title, by });
  const next = nextOccurrence(t, todayIn(), now());
  if (next && (await db.insertNew(TASKS, [next])).length) broadcast(TASKS);
  if (t.accountId || t.requestId) logActivity({ id: `task:${t.id}:${t.completedAt}`, at: t.completedAt ?? undefined, by, kind: 'task_done', accountId: t.accountId ?? null, ...(t.requestId ? { requestId: t.requestId } : {}), ...(t.contactId ? { contactId: t.contactId } : {}), taskId: t.id, text: t.auto?.title.fr ?? t.name });
}

/** Closes, moves or reassigns a task on behalf of a person or of the rules. */
export async function changeTask(t: Task, patch: Partial<Task>, by: string, note?: string, onlyIf: 'open' | 'done' | '' = ''): Promise<Task | undefined> {
  const at = now();
  const c = applyChange(t, patch, by, at, note);
  const saved = await write(t.id, { ...c.patch, updatedAt: at, updatedBy: by }, { events: c.events }, onlyIf);
  if (saved) await afterTask(t, saved, by);
  return saved;
}

export async function createTask(input: Partial<Task> & Pick<Task, 'name' | 'assigneeIds'>, by: string): Promise<Task> {
  const at = now();
  const t: Task = {
    id: `t_${randomBytes(9).toString('hex')}`, projectId: null, description: '', status: 'todo', priority: 'normal', startDate: '', dueDate: '', estimateHours: null, rate: 0, dependsOnId: null, order: 0,
    ...input, createdBy: by, createdAt: at, updatedBy: by, updatedAt: at, history: [{ at, by, kind: 'created' }],
  };
  await db.insertDoc(TASKS, t);
  await afterTask(undefined, t, by);
  return t;
}

const Input = PmTaskSchema.pick({ name: true, description: true, assigneeIds: true, status: true, priority: true, dueDate: true, reminders: true, recurrence: true, projectId: true, accountId: true, contactId: true, requestId: true, quoteId: true, estimateId: true, workOrderId: true, nature: true, counterpart: true });
/** Which e-mail the task comes from: the server reads it again itself. */
export const MailRef = z.strictObject({ box: z.string().min(1).max(60), id: z.string().min(1).max(600), folder: z.enum(['received', 'sent']) });
const NewTask = Input.partial().required({ name: true, assigneeIds: true }).extend({ mail: MailRef.optional() });
const Patch = Input.omit({ status: true, projectId: true }).partial().extend({ status: z.enum(['todo', 'doing', 'review']).optional(), note: z.string().trim().max(1000).optional() });
const Notices = z.partialRecord(z.enum(NOTICE_KINDS), z.boolean());

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function registerTaskRoutes(r: Router, { wrap, me, forbid, reads }: Helpers) {
  /** Prepares tasks for one reader: linked names in one read per collection, only those they may see. */
  async function views(tasks: Task[], a: AuthInfo, team: Set<string> | null): Promise<TaskView[]> {
    const docs = new Map<string, Rec>();
    const shared = new Set(tasks.some((t) => t.email?.sharedId) ? (await sharedFor(a.user.id)).map((b) => b.id) : []);
    await Promise.all(LINK_FIELDS.map(async (f) => {
      if (!reads(a, LINKS[f].collection)) return;
      const ids = [...new Set(tasks.map((t) => t[f]).filter((x): x is string => !!x))];
      for (const d of await db.getDocs<Rec & { id: string }>(LINKS[f].collection, ids)) docs.set(`${f}:${d.id}`, d);
    }));
    return tasks.map((t) => {
      const links = LINK_FIELDS.flatMap((field): LinkView[] => {
        const id = t[field];
        if (!id) return [];
        if (!reads(a, LINKS[field].collection)) return [{ field, id: '', label: '', url: '', hidden: true }];
        const d = docs.get(`${field}:${id}`);
        return d ? [{ field, id, label: LINKS[field].label(d) || '—', url: a.can(LINKS[field].page) ? LINKS[field].url(d) : '' }] : [];
      });
      const title = taskTitle(t);
      return {
        id: t.id, name: t.name, ...(t.auto && title === t.auto.title ? { autoTitle: t.auto.title } : {}), ...(t.auto ? { rule: t.auto.rule } : {}),
        description: t.description, status: t.status, priority: t.priority, dueDate: t.dueDate, reminders: t.reminders ?? [], recurrence: t.recurrence ?? null,
        nature: t.nature ?? 'action', counterpart: t.counterpart ?? '',
        email: !t.email ? null : mayReadSource(t.email, a, shared) ? { hidden: false, subject: t.email.subject, who: t.email.who, at: t.email.at, url: t.email.url } : { hidden: true, subject: '', who: '', at: '', url: '' },
        assigneeIds: t.assigneeIds, followerIds: t.followerIds ?? [], createdBy: t.createdBy ?? '', createdAt: t.createdAt ?? '', updatedAt: t.updatedAt ?? '',
        completedAt: t.completedAt ?? '', completedBy: t.completedBy ?? '', outcome: t.outcome ?? null, postponed: postponedCount(t),
        comments: t.comments?.length ?? 0, files: t.attachments?.length ?? 0, fromRecommendation: !!t.recommendationId, links,
        accountId: links.find((l) => l.field === 'accountId')?.id ?? '', mayEdit: mayEdit(t, a, team),
      };
    });
  }
  const detail = async (t: Task, a: AuthInfo): Promise<TaskDetail> => ({ ...(await views([t], a, await teamOf(a)))[0], commentList: t.comments ?? [], fileList: t.attachments ?? [], history: t.history ?? [] });

  /** The task when this person may see it (and change it, when asked); otherwise the answer is already sent. */
  async function open(req: Request, res: Response, change = false): Promise<Task | undefined> {
    const a = me(req);
    const t = await db.getDoc<Task>(TASKS, String(req.params.id));
    const team = t && !concerned(t, a.user.id) ? await teamOf(a) : new Set<string>();
    // A task one may not see does not exist.
    if (!t || !maySee(t, a, team)) { res.status(404).json({ error: 'not_found' }); return undefined; }
    if (change && !mayEdit(t, a, team)) { forbid(res); return undefined; }
    return t;
  }

  /** Links must exist and be readable by the person who makes them; the customer is filled in from the record. */
  async function checkLinks(input: Partial<Task>, a: AuthInfo, before?: Task): Promise<string> {
    for (const f of LINK_FIELDS) {
      const id = input[f];
      if (!id || id === before?.[f]) continue;
      if (!reads(a, LINKS[f].collection)) return 'link_forbidden';
      if (f === 'accountId') {
        const account = await usableAccount(id);
        if (!account) return 'link_unknown';
        input.accountId = account.id;
      } else {
        const d = await db.getDoc<Rec & { id: string }>(LINKS[f].collection, id);
        if (!d) return 'link_unknown';
        if (f === 'projectId') {
          const p = d as unknown as Project;
          if (!a.can('tools.pm.manage') && p.managerId !== a.user.id && !p.memberIds.includes(a.user.id)) return 'link_forbidden';
        }
        const account = s(d.accountId) || (f === 'estimateId' ? s(d.clientId) : '');
        if (input.accountId === undefined && !before?.accountId && account && reads(a, ACCOUNTS)) input.accountId = (await usableAccount(account))?.id;
      }
    }
    return '';
  }
  async function checkPeople(ids: string[] | undefined): Promise<string> {
    if (!ids) return '';
    if (!ids.length) return 'assignee_required';
    return (await db.getDocs<User>('users', ids)).filter((u) => u.active).length === ids.length ? '' : 'assignee_unknown';
  }

  /* ----- lists ----- */

  r.get('/tasks/people', wrap(async (_req, res) => res.json((await listPeople()).filter((p) => p.active))));

  /** Tasks this person is concerned with (or their team's), open ones and those closed in the last 90 days. */
  r.get('/tasks', wrap(async (req, res) => {
    const a = me(req);
    const all = req.query.scope === 'team';
    if (all && !a.canAny('tasks.team', 'tasks.team.all')) return forbid(res);
    const team = await teamOf(a);
    const since = addDays(todayIn(), -90);
    const rows = (await db.pool.query(`select data from docs where collection = '${TASKS}' and (data->>'status' <> 'done' or coalesce(data->>'completedAt', data->>'updatedAt', '') >= $1) order by seq`, [since])).rows.map((x) => x.data as Task);
    const [list, prefs] = await Promise.all([views(rows.filter((t) => (all ? inTeam(t, team) : concerned(t, a.user.id))), a, team), prefsOf(a.user.id)]);
    res.json({ today: todayIn(), tasks: list, order: prefs.order ?? [] });
  }));

  /** Records to link a task to: what the person may read, by a few letters. */
  r.get('/tasks/links', wrap(async (req, res) => {
    const a = me(req);
    const field = LINK_FIELDS.find((f) => f === req.query.field);
    if (!field || !reads(a, LINKS[field].collection)) return res.json([]);
    const rows = await db.listDocs<Rec & { id: string }>(LINKS[field].collection);
    const words = norm(String(req.query.q ?? '').slice(0, 100)).split(' ').filter(Boolean);
    const out: { id: string; label: string; sub: string }[] = [];
    for (let i = rows.length - 1; i >= 0 && out.length < 20; i--) {
      const d = rows[i];
      if (d.archived || d.mergedInto) continue;
      const label = LINKS[field].label(d), sub = field === 'accountId' ? s(d.dynamicsNo) : join(d.customer ?? d.company, d.contact);
      const text = norm(`${label} ${sub}`);
      if (label && words.every((w) => text.includes(w))) out.push({ id: d.id, label, sub });
    }
    res.json(out);
  }));

  r.put('/tasks/order', wrap(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 2000 || !ids.every((x) => typeof x === 'string' && x.length <= 200)) return res.status(400).json({ error: 'invalid_order' });
    await savePrefs(me(req).user.id, { order: ids });
    res.json({ ok: true });
  }));

  /* ----- management ----- */

  r.get('/tasks/team', wrap(async (req, res) => {
    const a = me(req);
    if (!a.canAny('tasks.team', 'tasks.team.all')) return forbid(res);
    const people = await listPeople();
    const team = await teamOf(a, people);
    const visible = people.filter((p) => team === null || team.has(p.id));
    const today = todayIn();
    const tasks = (await db.listDocs<Task>(TASKS)).filter((t) => inTeam(t, team));
    const late = tasks.filter((t) => t.status !== 'done' && bucketOf(t.dueDate, today) === 'overdue').sort((x, y) => x.dueDate.localeCompare(y.dueDate)).slice(0, 50);
    res.json({ today, days: PERIOD_DAYS, all: team === null, department: people.find((p) => p.id === a.user.id)?.department ?? '', ...teamStats(tasks, visible, today), late: await views(late, a, team) });
  }));

  /* ----- notifications ----- */

  r.get('/tasks/notices', wrap(async (req, res) => {
    const id = me(req).user.id;
    const q = await db.pool.query(`select data from docs where collection = $1 and data->>'userId' = $2 order by data->>'at' desc limit 60`, [NOTICES, id]);
    const n = await db.pool.query(`select count(*)::int as n from docs where collection = $1 and data->>'userId' = $2 and data->>'readAt' is null`, [NOTICES, id]);
    res.json({ rows: q.rows.map((x) => x.data as Notice), unread: n.rows[0].n, prefs: noticesOf(await prefsOf(id)) });
  }));
  r.post('/tasks/notices/read', wrap(async (req, res) => {
    const one = typeof req.body?.id === 'string' ? req.body.id : '';
    await db.pool.query(`update docs set data = data || $3::jsonb where collection = $1 and data->>'userId' = $2 and data->>'readAt' is null and ($4 = '' or id = $4)`, [NOTICES, me(req).user.id, { readAt: now() }, one]);
    broadcast(NOTICES);
    res.json({ ok: true });
  }));
  r.put('/tasks/notices/prefs', wrap(async (req, res) => {
    const p = Notices.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'invalid_prefs' });
    const prefs = await prefsOf(me(req).user.id);
    await savePrefs(me(req).user.id, { notices: { ...prefs.notices, ...p.data } });
    broadcast(NOTICES);
    res.json({ ok: true });
  }));

  /* ----- my day ----- */

  /** What waits for this person's decision, each read with the right its own page asks for. */
  async function approvals(a: AuthInfo): Promise<Approval[]> {
    const out: Approval[] = [];
    const where = async (collection: string, field: string, values: string[]) => (await db.pool.query(`select data from docs where collection = $1 and data->>$2 = any($3::text[]) order by seq`, [collection, field, values])).rows.map((x) => x.data as Rec);
    if (a.can('accounting.access') && a.can('accounting.invoices.post')) for (const d of await where('acc.invoices', 'stage', ['validated'])) out.push({ kind: 'invoice', id: s(d.id), label: join(d.vendorName, d.invoiceNo), sub: '', url: `/accounting/invoices/${e(d.id)}`, since: s(d.createdAt) });
    if (a.can('accounting.access') && a.can('accounting.po.view') && a.can('accounting.po.approve')) for (const d of await where('acc.pos', 'stage', ['matched', 'mismatch'])) out.push({ kind: 'po', id: s(d.id), label: join(d.poNo, d.partyName), sub: '', url: `/accounting/po/${e(d.id)}`, since: s(d.createdAt) });
    if (a.can('estimating.access') && a.can('estimating.approve')) for (const d of await where('est.estimates', 'status', ['review'])) out.push({ kind: 'estimate', id: s(d.id), label: s(d.no), sub: join(d.customer, d.project), url: `/estimating/${e(d.id)}`, since: s(d.updatedAt) });
    if (a.can('purchasing.access') && a.can('purchasing.approve')) for (const d of await where('pur.requisitions', 'status', ['submitted'])) out.push({ kind: 'requisition', id: s(d.id), label: join(d.no, d.title), sub: s(d.department), url: '/purchasing/requisitions', since: s(d.updatedAt) });
    if (a.can('tools.pm.access') && a.can('tools.pm.approve')) {
      // One line per person: their hours are approved together, never by themselves.
      const rows = (await where('pm.timeEntries', 'status', ['submitted'])).filter((d) => d.userId !== a.user.id);
      const names = new Map((await db.getDocs<User>('users', [...new Set(rows.map((d) => s(d.userId)))])).map((u) => [u.id, u.displayName]));
      for (const id of new Set(rows.map((d) => s(d.userId)))) { const mine = rows.filter((d) => d.userId === id); out.push({ kind: 'time', id, label: names.get(id) ?? '—', sub: `${mine.reduce((h, d) => h + Number(d.hours), 0)} h`, url: '/tools/pm/approvals', since: mine.map((d) => s(d.date)).sort()[0] }); }
    }
    for (const t of await where(TASKS, 'status', ['review'])) if (t.createdBy === a.user.id && !(t.assigneeIds as string[]).includes(a.user.id)) out.push({ kind: 'task', id: s(t.id), label: s(t.name), sub: '', url: '', since: s(t.updatedAt) });
    return out.sort((x, y) => x.since.localeCompare(y.since));
  }

  /** Outlook's part of the day. Slow or refused, it never holds up the rest. */
  async function outlook(a: AuthInfo, today: string): Promise<{ mail: MailToday; events: EventView[] }> {
    const none = { unread: 0, suggestions: [] };
    const { state } = await mailState(a);
    if (state === 'off' || state === 'none') return { mail: { state: 'off', ...none }, events: [] };
    if (state !== 'connected') return { mail: { state: 'connect', ...none }, events: [] };
    const late = new Promise<never>((_ok, no) => setTimeout(() => no(new Error('slow')), 6000).unref());
    try {
      const [digest, events] = await Promise.race([Promise.all([mailDigest(a), listEvents(a.user.id, today, 1)]), late]);
      return {
        mail: { state: 'ok', ...digest },
        events,
      };
    } catch { return { mail: { state: 'failed', ...none }, events: [] }; }
  }


  r.get('/my-day', wrap(async (req, res) => {
    const a = me(req), id = a.user.id, today = todayIn();
    const week = addDays(today, -7);
    const mine = (await db.pool.query(`select data from docs where collection = '${TASKS}' and (data->>'status' <> 'done' or coalesce(data->>'completedAt', '') >= $1)`, [week])).rows.map((x) => x.data as Task).filter((t) => concerned(t, id));
    const openOnes = mine.filter((t) => t.status !== 'done');
    const done = mine.filter((t) => t.status === 'done' && (t.assigneeIds.includes(id) || t.completedBy === id)).sort((x, y) => s(y.completedAt).localeCompare(s(x.completedAt))).slice(0, 8);
    const team = await teamOf(a);
    const [tasks, delegated, completed, waiting, align, prefs, recommendations, out] = await Promise.all([
      views(openOnes.filter((t) => t.assigneeIds.includes(id)), a, team), views(openOnes.filter((t) => !t.assigneeIds.includes(id)), a, team), views(done, a, team),
      approvals(a), alignMeetings(a, [today]), prefsOf(id), recommendationsFor(a), outlook(a, today),
    ]);
    const meet = meetingsOn(today, align[0], out.events);
    let overview: MyDay['team'] = null;
    if (a.canAny('tasks.team', 'tasks.team.all')) {
      const all = (await db.pool.query(`select data from docs where collection = '${TASKS}' and data->>'status' <> 'done'`)).rows.map((x) => x.data as Task).filter((t) => inTeam(t, team));
      const people = new Set(all.flatMap((t) => t.assigneeIds).filter((x) => team === null || team.has(x)));
      overview = { people: people.size, open: all.length, overdue: all.filter((t) => bucketOf(t.dueDate, today) === 'overdue').length };
    }
    const body: MyDay = { today, now: clock.format(new Date()), tasks, delegated, completed, approvals: waiting.slice(0, 8), approvalsMore: Math.max(0, waiting.length - 8), meetings: meet, mail: out.mail, team: overview, recommendations, order: prefs.order ?? [] };
    res.json(body);
  }));

  /* ----- one task ----- */

  r.post('/tasks', wrap(async (req, res) => {
    const a = me(req);
    const p = NewTask.safeParse(req.body);
    if (!p.success || !p.data.name.trim()) return res.status(400).json({ error: 'invalid_task' });
    const { mail, ...given } = p.data;
    const input = { ...given, name: given.name.trim() } as Partial<Task> & Pick<Task, 'name' | 'assigneeIds'>;
    if (input.status === 'done') return res.status(400).json({ error: 'invalid_task' });
    if (input.recurrence && !input.dueDate) return res.status(400).json({ error: 'due_required' });
    if (input.recurrence) input.recurrence.anchor = input.dueDate;
    const problem = (await checkPeople(input.assigneeIds)) || (await checkLinks(input, a));
    if (problem) return res.status(problem === 'link_forbidden' ? 403 : 400).json({ error: problem });
    if (mail) input.email = await mailSource(a, mail.box, mail.id, mail.folder);
    try {
      res.status(201).json(await detail(await createTask(input, a.user.id), a));
    } catch (err) {
      if ((err as { code?: string }).code === '23505' && input.email) throw new HttpError(409, 'already_processed');
      throw err;
    }
  }));

  r.get('/tasks/:id', wrap(async (req, res) => { const t = await open(req, res); if (t) res.json(await detail(t, me(req))); }));

  /** Edit, reassign, postpone, change priority or status (closing has its own route). */
  r.patch('/tasks/:id', wrap(async (req, res) => {
    const a = me(req);
    const t = await open(req, res, true);
    if (!t) return;
    const p = Patch.safeParse(req.body);
    if (!p.success || (p.data.name !== undefined && !p.data.name.trim())) return res.status(400).json({ error: 'invalid_task' });
    const { note, ...patch } = p.data;
    if (t.status === 'done' && !patch.status) return res.status(409).json({ error: 'task_closed' });
    if ((patch.recurrence ?? t.recurrence) && patch.recurrence !== null && (patch.dueDate ?? t.dueDate) === '') return res.status(400).json({ error: 'due_required' });
    const input = { ...patch } as Partial<Task>;
    if (input.recurrence) input.recurrence = { ...input.recurrence, anchor: input.dueDate ?? t.dueDate };
    const problem = (await checkPeople(patch.assigneeIds)) || (await checkLinks(input, a, t));
    if (problem) return res.status(problem === 'link_forbidden' ? 403 : 400).json({ error: problem });
    let saved: Task | undefined;
    try {
      saved = await changeTask(t, input, a.user.id, note);
    } catch (err) {
      // Reopening an automatic task while its rule has already made another one.
      if ((err as { code?: string }).code === '23505') return res.status(409).json({ error: 'another_open' });
      throw err;
    }
    if (saved) res.json(await detail(saved, a)); else res.status(404).json({ error: 'not_found' });
  }));

  r.post('/tasks/:id/close', wrap(async (req, res) => {
    const a = me(req);
    const t = await open(req, res, true);
    if (!t) return;
    const outcome = req.body?.outcome === 'cancelled' ? 'cancelled' : 'done';
    const saved = await changeTask(t, { status: 'done', outcome }, a.user.id, s(req.body?.note).trim().slice(0, 1000) || undefined, 'open');
    if (!saved) return res.status(409).json({ error: 'task_closed' });
    res.json(await detail(saved, a));
  }));

  r.post('/tasks/:id/comments', wrap(async (req, res) => {
    const a = me(req);
    const t = await open(req, res);
    if (!t) return;
    const text = s(req.body?.text).trim();
    if (!text || text.length > 4000) return res.status(400).json({ error: 'invalid_comment' });
    const saved = await write(t.id, { updatedAt: now() }, { comments: [{ id: `c_${randomBytes(8).toString('hex')}`, at: now(), by: a.user.id, text }] });
    await notify([...t.assigneeIds, t.createdBy ?? '', ...(t.followerIds ?? [])], { kind: 'comment', taskId: t.id, title: taskTitle(t), by: a.user.id });
    broadcast(TASKS);
    res.status(201).json(await detail(saved!, a));
  }));

  r.post('/tasks/:id/files', wrap(async (req, res) => {
    const a = me(req);
    const t = await open(req, res, true);
    if (!t) return;
    if ((t.attachments?.length ?? 0) >= 20) return res.status(400).json({ error: 'too_many_files' });
    const out = await storeUpload(req.body, 8 * 1024 * 1024);
    if ('error' in out) return res.status(out.status).json({ error: out.error });
    const f = await db.getFile(out.id);
    const saved = await write(t.id, { updatedAt: now() }, { files: [{ id: out.id, name: f?.name ?? '', type: f?.contentType ?? '', at: now(), by: a.user.id }] });
    broadcast(TASKS);
    res.status(201).json(await detail(saved!, a));
  }));
}

/** A file attached to a task opens for whoever may see the task. */
export async function mayOpenTaskFile(fileId: string, a: AuthInfo): Promise<boolean> {
  const q = await db.pool.query(`select data from docs where collection = '${TASKS}' and data->'attachments' @> $1::jsonb`, [JSON.stringify([{ id: fileId }])]);
  if (!q.rows.length) return false;
  const team = await teamOf(a);
  return q.rows.some((x) => maySee(x.data as Task, a, team));
}
