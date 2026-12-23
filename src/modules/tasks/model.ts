/**
 * Tasks: what the server and the screens share. Pure (no browser or Node API).
 *
 * A task lives in `pm.tasks`, with or without a project. Days are written yyyy-mm-dd and are Pubco's days (TIME_ZONE),
 * whatever the clock of the server or of the person travelling.
 */
import type { Evidence } from '../sales/recommendations';
import type { MailLink, Suggestion } from '../workspace/model';
import type { TASK_NATURE, Recurrence, Task, TaskEvent, TaskFile, TaskPriorityKey, TaskStatus } from '../tools/pm/schemas';

type Bi = { fr: string; en: string };
export const TIME_ZONE = 'America/Toronto';
export const SYSTEM = 'system';

export const todayIn = (at: Date | string = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
export const hourIn = (at: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(at));
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => { const d = utc(day); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const daysBetween = (from: string, to: string) => Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);
/** 0 = Sunday. */
export const weekday = (day: string) => utc(day).getUTCDay();

/* ---------- records a task can be about ---------- */

export const LINK_FIELDS = ['accountId', 'contactId', 'requestId', 'quoteId', 'estimateId', 'projectId', 'workOrderId'] as const;
export type LinkField = (typeof LINK_FIELDS)[number];
/** null removes a link. */
export type TaskLinks = Partial<Record<LinkField, string | null>>;
export const LINK_LABEL: Record<LinkField, Bi> = {
  accountId: { fr: 'Client', en: 'Customer' },
  contactId: { fr: 'Contact', en: 'Contact' },
  requestId: { fr: 'Opportunité', en: 'Opportunity' },
  quoteId: { fr: 'Soumission', en: 'Quote' },
  estimateId: { fr: 'Estimation', en: 'Estimate' },
  projectId: { fr: 'Projet', en: 'Project' },
  workOrderId: { fr: 'Dossier de production', en: 'Production file' },
};
/** A linked record as one reader may see it: without the right to open it, only its kind. */
export interface LinkView { field: LinkField; id: string; label: string; url: string; hidden?: boolean }

/** The record shown on the page at this address, to link a task created from there. */
export function linkFromPath(pathname: string, search = ''): TaskLinks {
  const id = (re: RegExp) => { const m = re.exec(pathname); return m ? decodeURIComponent(m[1]) : ''; };
  const request = id(/^\/sales\/requests\/(?!new$)([^/]+)$/) || (pathname.startsWith('/sales') ? new URLSearchParams(search).get('r') ?? '' : '');
  if (request) return { requestId: request };
  const account = id(/^\/sales\/accounts\/([^/]+)$/);
  if (account) return { accountId: account };
  const estimate = id(/^\/estimating\/(?!(?:list|new|materials|business-central|settings|ai-quote)$)([^/]+)$/);
  if (estimate) return { estimateId: estimate };
  const file = id(/^\/workorders\/dossier\/([^/]+)/);
  if (file) return { workOrderId: file };
  const project = id(/^\/tools\/pm\/projects\/([^/]+)$/);
  return project ? { projectId: project } : {};
}

/* ---------- what the server sends ---------- */

export interface TaskView {
  id: string;
  name: string;
  /** Set when a rule wrote the name: shown in the reader's language. */
  autoTitle?: Bi;
  rule?: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriorityKey;
  dueDate: string;
  reminders: string[];
  recurrence: Recurrence | null;
  nature: TaskNature;
  counterpart: string;
  email: MailLink | null;
  assigneeIds: string[];
  followerIds: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string;
  completedBy: string;
  outcome: Task['outcome'];
  postponed: number;
  comments: number;
  files: number;
  fromRecommendation: boolean;
  links: LinkView[];
  /** The customer, for the filter: '' when there is none or the reader may not see it. */
  accountId: string;
  mayEdit: boolean;
}
export interface TaskDetail extends TaskView { commentList: NonNullable<Task['comments']>; fileList: TaskFile[]; history: TaskEvent[] }
export interface Person { id: string; name: string; department: string; active: boolean; managerId?: string }

export type TaskNature = (typeof TASK_NATURE)[number];
export const NATURE_LABEL: Record<TaskNature, Bi> = {
  action: { fr: 'À faire', en: 'To do' }, commitment: { fr: 'Engagement que j’ai pris', en: 'Commitment I made' }, waiting: { fr: 'Réponse que j’attends', en: 'Answer I am waiting for' },
};
/** The four sides of a task, seen by one person. */
export type Side = 'mine' | 'commitment' | 'waiting' | 'delegated';
export const sideOf = (x: Pick<TaskView, 'assigneeIds' | 'nature'>, me: string): Side => (!x.assigneeIds.includes(me) ? 'delegated' : x.nature === 'action' ? 'mine' : x.nature);

export type Bucket = 'overdue' | 'today' | 'upcoming' | 'later' | 'undated';
export const UPCOMING_DAYS = 7;
export function bucketOf(dueDate: string, today: string): Bucket {
  if (!dueDate) return 'undated';
  if (dueDate < today) return 'overdue';
  if (dueDate === today) return 'today';
  return dueDate <= addDays(today, UPCOMING_DAYS) ? 'upcoming' : 'later';
}
export const PRIORITY_RANK: Record<TaskPriorityKey, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

/** The person's own order first (what they dragged), then the date, then the priority. */
export function sortTasks<T extends { id: string; dueDate: string; priority: TaskPriorityKey }>(rows: T[], order: string[], today: string): T[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  const bucket: Record<Bucket, number> = { overdue: 0, today: 1, upcoming: 2, later: 3, undated: 4 };
  return [...rows].sort((a, b) =>
    bucket[bucketOf(a.dueDate, today)] - bucket[bucketOf(b.dueDate, today)]
    || (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9)
    || a.dueDate.localeCompare(b.dueDate)
    || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
}

/** A person's order after one task was dropped before another ('' = at the end). */
export function moveBefore(ids: string[], moved: string, before: string): string[] {
  const rest = ids.filter((x) => x !== moved);
  const at = before ? rest.indexOf(before) : -1;
  rest.splice(at < 0 ? rest.length : at, 0, moved);
  return rest;
}

/* ---------- recurrence ---------- */

/** The next date of the series after `due`, never in the past; '' when it has ended. The day of the month is kept (31 -> 28 -> 31). */
export function nextDue(r: Recurrence, due: string, today: string): string {
  const base = r.anchor || due || today;
  const step = (n: number): string => {
    if (r.unit === 'day') return addDays(base, n * r.every);
    if (r.unit === 'week') return addDays(base, n * r.every * 7);
    if (r.unit === 'weekday') {
      let d = base;
      for (let left = n * r.every; left > 0;) { d = addDays(d, 1); if (weekday(d) % 6) left--; }
      return d;
    }
    const d = utc(base);
    const months = n * r.every * (r.unit === 'year' ? 12 : 1);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0));
    last.setUTCDate(Math.min(d.getUTCDate(), last.getUTCDate()));
    return iso(last);
  };
  let n = 1;
  let next = step(n);
  while ((next <= due || next < today) && n < 4000) next = step(++n);
  return r.until && next > r.until ? '' : next;
}

/* ---------- what a change means ---------- */

export interface Change { patch: Partial<Task>; events: TaskEvent[] }
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Adds to a person's patch what the server keeps itself: trace, completion, people who go on following. */
export function applyChange(before: Task, patch: Partial<Task>, by: string, at: string, note?: string): Change {
  const next: Partial<Task> = { ...patch };
  const events: TaskEvent[] = [];
  const add = (kind: TaskEvent['kind'], from?: string, to?: string) => events.push({ at, by, kind, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}), ...(note && !events.length ? { note } : {}) });
  if (patch.status && patch.status !== before.status) {
    if (patch.status === 'done') {
      const outcome = patch.outcome ?? 'done';
      Object.assign(next, { completedAt: at, completedBy: by, outcome });
      add(outcome === 'done' ? 'completed' : outcome);
    } else {
      if (before.status === 'done') Object.assign(next, { completedAt: null, completedBy: null, outcome: null });
      add(before.status === 'done' ? 'reopened' : 'status', before.status, patch.status);
    }
  }
  if (patch.assigneeIds && !same(patch.assigneeIds, before.assigneeIds)) {
    add('assigned', before.assigneeIds.join(','), patch.assigneeIds.join(','));
    // Whoever hands a task over goes on seeing it; whoever receives it back stops being a follower.
    const followers = new Set(before.followerIds ?? []);
    if (by !== SYSTEM && by !== before.createdBy) followers.add(by);
    for (const id of patch.assigneeIds) followers.delete(id);
    next.followerIds = [...followers];
  }
  if (patch.dueDate !== undefined && patch.dueDate !== before.dueDate) add('due', before.dueDate, patch.dueDate);
  if (patch.priority && patch.priority !== before.priority) add('priority', before.priority, patch.priority);
  const other = (Object.keys(patch) as (keyof Task)[]).filter((k) => !['status', 'outcome', 'assigneeIds', 'dueDate', 'priority', 'id', 'order', 'auto'].includes(k) && !k.startsWith('updated') && !same(patch[k], before[k]));
  if (other.length) add('edited', undefined, other.join(','));
  return { patch: next, events };
}

/** The next occurrence of a recurring task just completed. Its id is fixed by its date: the same one is never made twice. */
export function nextOccurrence(done: Task, today: string, at: string): Task | null {
  if (!done.recurrence || done.outcome !== 'done') return null;
  const dueDate = nextDue(done.recurrence, done.dueDate, today);
  if (!dueDate) return null;
  const seriesId = done.seriesId ?? done.id;
  const shift = daysBetween(done.dueDate || today, dueDate);
  const { comments: _c, attachments: _a, email: _m, completedAt: _d, completedBy: _b, outcome: _o, external: _e, auto: _r, ...rest } = done;
  return {
    ...rest, recurrence: { ...done.recurrence, anchor: done.recurrence.anchor || done.dueDate || today }, id: `${seriesId.slice(0, 80)}_${dueDate}`, seriesId, dueDate, status: 'todo',
    startDate: done.startDate ? addDays(done.startDate, shift) : '',
    reminders: (done.reminders ?? []).map((r) => new Date(Date.parse(r) + shift * 86_400_000).toISOString()),
    dependsOnId: null, createdAt: at, updatedAt: at, updatedBy: SYSTEM, history: [{ at, by: SYSTEM, kind: 'created', note: seriesId }],
  };
}

/** Times the due date was pushed back. */
export const postponedCount = (t: Pick<Task, 'history'>) => (t.history ?? []).filter((e) => e.kind === 'due' && e.from && e.to && e.to > e.from).length;

/* ---------- notifications ---------- */

export const NOTICE_KINDS = ['assigned', 'comment', 'completed', 'due', 'reminder', 'meeting', 'obsolete', 'recommendation', 'quality'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
export const NOTICE_LABEL: Record<NoticeKind, Bi> = {
  assigned: { fr: 'Une tâche m’est confiée', en: 'A task is given to me' },
  comment: { fr: 'Un commentaire sur une de mes tâches', en: 'A comment on one of my tasks' },
  completed: { fr: 'Une tâche que j’ai confiée est terminée', en: 'A task I handed over is completed' },
  due: { fr: 'Une tâche est due aujourd’hui (le matin)', en: 'A task is due today (in the morning)' },
  reminder: { fr: 'Mes rappels', en: 'My reminders' },
  meeting: { fr: 'Une réunion Outlook commence bientôt', en: 'An Outlook meeting starts soon' },
  obsolete: { fr: 'Un suivi automatique n’est plus nécessaire', en: 'An automatic follow-up is no longer needed' },
  recommendation: { fr: 'Une nouvelle recommandation', en: 'A new recommendation' },
  quality: { fr: 'Une non-conformité est requise, m’est confiée ou est en retard', en: 'A nonconformity is required, given to me or overdue' },
};
export type NoticePrefs = Record<NoticeKind, boolean>;
export const DEFAULT_NOTICES: NoticePrefs = { assigned: true, comment: true, completed: true, due: true, reminder: true, meeting: true, obsolete: false, recommendation: true, quality: true };
export interface Notice { id: string; userId: string; kind: NoticeKind; taskId?: string; url?: string; title: Bi; by: string; at: string; readAt?: string }

/* ---------- my day ---------- */

export interface Approval { kind: 'invoice' | 'po' | 'estimate' | 'requisition' | 'time' | 'task'; id: string; label: string; sub: string; url: string; since: string }
/** Today's meetings: Align's, and Outlook's when the person connected their calendar. */
export interface Meeting { id: string; name: string; start: string; end: string; url: string; video: string; source: 'align' | 'outlook'; /** Monthly meetings have a weekday but no date in Align. */ unsure: boolean; private?: boolean; allDay?: boolean }
/** 'off' when Outlook is not used; the numbers come from the person's own mailbox. */
export interface MailToday { state: 'off' | 'connect' | 'ok' | 'failed'; unread: number; suggestions: Suggestion[] }
export interface TeamToday { people: number; open: number; overdue: number }
export interface RecommendationView { id: string; rule: string; priority: 1 | 2 | 3; evidence: Evidence[]; expiresAt: string; account: { id: string; name: string } | null }
export interface MyDay { today: string; /** HH:mm at Pubco. */ now: string; recommendations: RecommendationView[]; tasks: TaskView[]; delegated: TaskView[]; completed: TaskView[]; approvals: Approval[]; approvalsMore: number; meetings: Meeting[]; mail: MailToday; team: TeamToday | null; order: string[] }

/* ---------- management ---------- */

export interface LoadRow { key: string; name: string; department: string; open: number; overdue: number; week: number; done: number; /** Of the tasks due in the period, how many were closed. */ due: number; dueDone: number; onTime: number; /** Average days late of the open ones. */ lateDays: number; postponed: number }
export const PERIOD_DAYS = 30;

/** Outstanding work per person and per department. Tasks closed because they were no longer needed are not counted. */
export function teamStats(tasks: Pick<Task, 'assigneeIds' | 'status' | 'dueDate' | 'outcome' | 'completedAt' | 'history'>[], people: Person[], today: string): { total: LoadRow; people: LoadRow[]; departments: LoadRow[] } {
  const from = addDays(today, -PERIOD_DAYS);
  const build = (key: string, name: string, department: string, ids: Set<string>): LoadRow => {
    const r: LoadRow = { key, name, department, open: 0, overdue: 0, week: 0, done: 0, due: 0, dueDone: 0, onTime: 0, lateDays: 0, postponed: 0 };
    let late = 0;
    for (const t of tasks) {
      if (!t.assigneeIds.some((id) => ids.has(id)) || (t.status === 'done' && t.outcome && t.outcome !== 'done')) continue;
      const closed = t.status === 'done' ? (t.completedAt ? todayIn(t.completedAt) : '') : null;
      if (closed === null) {
        r.open++;
        r.postponed += postponedCount(t);
        const b = bucketOf(t.dueDate, today);
        if (b === 'overdue') { r.overdue++; late += daysBetween(t.dueDate, today); }
        if (b === 'today' || b === 'upcoming') r.week++;
      } else if (closed >= from) r.done++;
      // Tasks completed before completion dates were kept cannot be placed: they are left out of the rates.
      if (t.dueDate >= from && t.dueDate < today && closed !== '') {
        r.due++;
        if (closed) { r.dueDone++; if (closed <= t.dueDate) r.onTime++; }
      }
    }
    r.lateDays = r.overdue ? Math.round(late / r.overdue) : 0;
    return r;
  };
  const rows = people.map((p) => build(p.id, p.name, p.department, new Set([p.id])));
  const names = [...new Set(people.map((p) => p.department))].sort();
  return { total: build('', '', '', new Set(people.map((p) => p.id))), people: rows.filter((r) => r.open || r.done || r.due), departments: names.map((d) => build(d, d, d, new Set(people.filter((p) => p.department === d).map((p) => p.id)))).filter((r) => r.open || r.done || r.due) };
}
