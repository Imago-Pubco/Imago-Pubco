/**
 * In-app notifications (collection `tasks.notices`). `notify` is the only door out: Outlook or Teams would be added here as
 * another channel. Nothing leaves Imago today.
 */
import { randomBytes } from 'node:crypto';
import { effectivePermissions, hasPermission } from '../src/auth/permissions.ts';
import type { Group, User } from '../src/data/types.ts';
import { DEFAULT_NOTICES, hourIn, SYSTEM, TIME_ZONE, todayIn, type Notice, type NoticePrefs } from '../src/modules/tasks/model.ts';
import type { Task } from '../src/modules/tools/pm/schemas.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { connectedUsers, listEvents, mailState } from './m365.ts';

export const NOTICES = 'tasks.notices';
/** One document per person: notification choices and the order of their tasks. */
export const TASK_PREFS = 'tasks.prefs';
export interface TaskPrefs { id: string; notices?: Partial<NoticePrefs>; order?: string[] }

export const prefsOf = async (userId: string) => (await db.getDoc<TaskPrefs>(TASK_PREFS, userId)) ?? { id: userId };
export const noticesOf = (p: TaskPrefs): NoticePrefs => ({ ...DEFAULT_NOTICES, ...p.notices });
export async function savePrefs(userId: string, patch: Partial<TaskPrefs>) {
  if (!(await db.updateDoc<TaskPrefs>(TASK_PREFS, userId, patch))) await db.insertNew<TaskPrefs>(TASK_PREFS, [{ ...patch, id: userId }]);
}

export const taskTitle = (t: Pick<Task, 'name' | 'auto'>) => (t.auto && t.name === t.auto.title.fr ? t.auto.title : { fr: t.name, en: t.name });

/** `key` makes a notification unique: the same one is never sent twice, even after a restart. */
export async function notify(userIds: Iterable<string>, n: Omit<Notice, 'id' | 'userId' | 'at'>, key?: string): Promise<void> {
  const at = new Date().toISOString();
  const docs: Notice[] = [];
  for (const userId of new Set(userIds)) {
    if (!userId || userId === SYSTEM || userId === n.by) continue;
    if (noticesOf(await prefsOf(userId))[n.kind]) docs.push({ ...n, id: `${key ?? randomBytes(10).toString('hex')}:${userId}`, userId, at });
  }
  if ((await db.insertNew(NOTICES, docs)).length) broadcast(NOTICES);
}

/** Reminders whose time has come, and in the morning the tasks due that day. */
export async function sendReminders(at = new Date()): Promise<void> {
  const q = await db.pool.query(`select data from docs where collection = 'pm.tasks' and data->>'status' <> 'done' and (data->>'dueDate' = $1 or jsonb_array_length(coalesce(data->'reminders', '[]'::jsonb)) > 0)`, [todayIn(at)]);
  const now = at.toISOString();
  // A reminder older than two days (server stopped, old task) says nothing useful any more.
  const old = new Date(at.getTime() - 2 * 86_400_000).toISOString();
  for (const { data } of q.rows as { data: Task }[]) {
    for (const r of data.reminders ?? []) if (Date.parse(r) <= at.getTime() && r > old) await notify(data.assigneeIds, { kind: 'reminder', taskId: data.id, title: taskTitle(data), by: SYSTEM }, `reminder:${data.id}:${r}`);
    // A task given today was already announced today.
    if (data.dueDate === todayIn(at) && hourIn(at) >= 7 && (!data.createdAt || todayIn(new Date(data.createdAt)) !== data.dueDate)) await notify(data.assigneeIds, { kind: 'due', taskId: data.id, title: taskTitle(data), by: SYSTEM }, `due:${data.id}:${data.dueDate}`);
  }
  await meetingsSoon(at);
  // Read or not, a notification is only a signal: the task keeps the history.
  await db.pool.query(`delete from docs where collection = $1 and data->>'at' < $2`, [NOTICES, new Date(Date.parse(now) - 90 * 86_400_000).toISOString()]);
}

/** Ten minutes before an Outlook meeting, for those who connected their calendar. A private event keeps its name to itself. */
async function meetingsSoon(at: Date): Promise<void> {
  const ids = [...(await connectedUsers())];
  if (!ids.length) return;
  const groups = await db.listDocs<Group>('groups');
  const time = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const today = todayIn(at), from = time(at), to = time(new Date(at.getTime() + 10 * 60_000));
  if (to < from) return; // around midnight
  await Promise.all((await db.getDocs<User>('users', ids)).map(async (user) => {
    const perms = effectivePermissions(user, groups);
    if (!user.active || !noticesOf(await prefsOf(user.id)).meeting || (await mailState({ user, can: (p) => hasPermission(perms, p) })).state !== 'connected') return;
    try {
      for (const e of await listEvents(user.id, today, 1, 5 * 60_000)) {
        if (e.allDay || e.day !== today || e.start < from || e.start > to) continue;
        const title = e.private ? { fr: `${e.start} Événement privé`, en: `${e.start} Private event` } : { fr: `${e.start} ${e.name}`, en: `${e.start} ${e.name}` };
        await notify([user.id], { kind: 'meeting', title, by: SYSTEM, url: '/tasks/calendrier' }, `meeting:${e.id}:${today}T${e.start}`);
      }
    } catch { /* the calendar will be read again in a minute */ }
  }));
  // The subject of a meeting is not kept once it is over.
  await db.pool.query(`delete from docs where collection = $1 and data->>'kind' = 'meeting' and data->>'at' < $2`, [NOTICES, new Date(at.getTime() - 86_400_000).toISOString()]);
}

export function startReminders() {
  const tick = () => void sendReminders().catch((e) => console.error('[tasks] reminders:', e instanceof Error ? e.message : e));
  setTimeout(tick, 20_000);
  setInterval(tick, 60_000);
}
