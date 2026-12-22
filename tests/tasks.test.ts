import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyChange, bucketOf, linkFromPath, moveBefore, nextDue, nextOccurrence, postponedCount, sortTasks, teamStats, todayIn } from '../src/modules/tasks/model.ts';
import { MY_DAY, withMyDay } from '../src/pages/dashboard/myDay.ts';
import { DEFAULT_RULES, evaluate, type RuleData, type RulesConfig } from '../src/modules/tasks/rules.ts';
import type { Task } from '../src/modules/tools/pm/schemas.ts';

const T = '2026-06-15'; // a Monday
const task = (o: Partial<Task> = {}): Task => ({ id: 't1', projectId: null, name: 'Rappeler', description: '', assigneeIds: ['ana'], status: 'todo', priority: 'normal', startDate: '', dueDate: T, estimateHours: null, rate: 0, dependsOnId: null, order: 0, createdBy: 'bob', ...o });

test('days are those of Pubco, not of the server', () => {
  assert.equal(todayIn('2026-06-16T02:30:00Z'), T); // 22:30 the day before in Montreal
  assert.equal(todayIn('2026-12-16T04:30:00Z'), '2026-12-15');
});

test('recurrence: never in the past, keeps the day of the month, skips weekends, ends', () => {
  assert.equal(nextDue({ unit: 'week', every: 2, until: '' }, T, T), '2026-06-29');
  assert.equal(nextDue({ unit: 'day', every: 1, until: '' }, '2026-06-01', T), T);
  assert.equal(nextDue({ unit: 'weekday', every: 1, until: '' }, '2026-06-19', '2026-06-19'), '2026-06-22');
  assert.equal(nextDue({ unit: 'month', every: 1, until: '' }, '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(nextDue({ unit: 'month', every: 1, until: '' }, '2026-01-31', '2026-03-01'), '2026-03-31');
  assert.equal(nextDue({ unit: 'year', every: 1, until: '' }, '2028-02-29', '2028-02-29'), '2029-02-28');
  assert.equal(nextDue({ unit: 'week', every: 1, until: '2026-06-20' }, T, T), '');
});

test('the next occurrence is a clean copy, always the same one', () => {
  const done = task({ status: 'done', outcome: 'done', recurrence: { unit: 'week', every: 1, until: '' }, comments: [{ id: 'c', at: '', by: 'a', text: 'x' }], reminders: ['2026-06-15T13:00:00.000Z'], completedAt: 'x', history: [{ at: '', by: '', kind: 'due', from: 'a', to: 'b' }] });
  const n = nextOccurrence(done, T, 'now')!;
  assert.equal(n.id, 't1_2026-06-22');
  assert.equal(nextOccurrence({ ...n, status: 'done', outcome: 'done' }, T, 'now')!.id, 't1_2026-06-29');
  assert.deepEqual([n.status, n.comments, n.completedAt, n.reminders, n.history!.length], ['todo', undefined, undefined, ['2026-06-22T13:00:00.000Z'], 1]);
  assert.equal(nextOccurrence({ ...done, outcome: 'cancelled' }, T, 'now'), null);
});

test('postponing one occurrence does not move the series, and the 31st comes back after February', () => {
  const weekly = { unit: 'week', every: 1, until: '', anchor: T } as const;
  assert.equal(nextDue(weekly, '2026-06-17', '2026-06-17'), '2026-06-22');
  assert.equal(nextDue(weekly, '2026-06-22', '2026-06-18'), '2026-06-29');
  const feb = nextOccurrence(task({ dueDate: '2026-01-31', status: 'done', outcome: 'done', recurrence: { unit: 'month', every: 1, until: '' } }), '2026-01-31', 'now')!;
  assert.equal(feb.dueDate, '2026-02-28');
  assert.equal(nextOccurrence({ ...feb, status: 'done', outcome: 'done' }, '2026-02-28', 'now')!.dueDate, '2026-03-31');
});

test('handing a task over keeps it in sight, and everything leaves a trace', () => {
  const c = applyChange(task(), { assigneeIds: ['cy'], dueDate: '2026-06-20' }, 'ana', 'now', 'Je suis absente');
  assert.deepEqual(c.patch.followerIds, ['ana']);
  assert.deepEqual(c.events.map((e) => e.kind), ['assigned', 'due']);
  assert.equal(c.events[0].note, 'Je suis absente');
  assert.equal(postponedCount({ history: c.events }), 1);
  assert.deepEqual(applyChange(task({ assigneeIds: ['cy'], followerIds: ['ana'] }), { assigneeIds: ['ana'] }, 'cy', 'now').patch.followerIds, ['cy']);
  assert.deepEqual(applyChange(task(), { assigneeIds: ['cy'] }, 'bob', 'now').patch.followerIds, []); // the author already sees it
});

test('completing and reopening', () => {
  const done = applyChange(task(), { status: 'done' }, 'ana', 'now');
  assert.deepEqual([done.patch.outcome, done.patch.completedBy, done.events[0].kind], ['done', 'ana', 'completed']);
  const back = applyChange(task({ status: 'done', outcome: 'done' }), { status: 'todo' }, 'ana', 'now');
  assert.deepEqual([back.patch.outcome, back.patch.completedAt, back.events[0].kind], [null, null, 'reopened']);
  assert.equal(applyChange(task(), { name: 'Rappeler', dueDate: T }, 'ana', 'now').events.length, 0);
});

test('order: late first, then what the person dragged, then date and priority', () => {
  const rows = [task({ id: 'a' }), task({ id: 'b', priority: 'urgent' }), task({ id: 'c', dueDate: '2026-06-01' }), task({ id: 'd', dueDate: '' })];
  assert.deepEqual(sortTasks(rows, [], T).map((r) => r.id), ['c', 'b', 'a', 'd']);
  assert.deepEqual(sortTasks(rows, moveBefore(['b', 'a'], 'a', 'b'), T).map((r) => r.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(moveBefore(['a', 'b', 'c'], 'a', ''), ['b', 'c', 'a']);
  assert.deepEqual(['2026-06-14', T, '2026-06-22', '2026-06-23', ''].map((d) => bucketOf(d, T)), ['overdue', 'today', 'upcoming', 'later', 'undated']);
});

test('the record on screen is linked to the task created from it', () => {
  assert.deepEqual(linkFromPath('/sales', '?r=r_1'), { requestId: 'r_1' });
  assert.deepEqual(linkFromPath('/sales/accounts/a1'), { accountId: 'a1' });
  assert.deepEqual(linkFromPath('/estimating/list'), {});
  assert.deepEqual(linkFromPath('/estimating/e_1'), { estimateId: 'e_1' });
  assert.deepEqual(linkFromPath('/workorders/dossier/w1/docket'), { workOrderId: 'w1' });
  assert.deepEqual(linkFromPath('/sales/requests/new'), {});
});

test('team figures: useless tasks do not count, a shared task counts once per department', () => {
  const people = [{ id: 'ana', name: 'Ana', department: 'Ventes', active: true }, { id: 'cy', name: 'Cy', department: 'Ventes', active: true }];
  const s = teamStats([
    task({ dueDate: '2026-06-10', assigneeIds: ['ana', 'cy'] }), task({ dueDate: '2026-06-12', status: 'done', outcome: 'done', completedAt: '2026-06-12T15:00:00Z' }),
    task({ dueDate: '2026-06-11', status: 'done', outcome: 'done', completedAt: '2026-06-14T15:00:00Z' }), task({ dueDate: '2026-06-01', status: 'done', outcome: 'obsolete', completedAt: '2026-06-02T15:00:00Z' }),
  ], people, T);
  const ana = s.people.find((p) => p.key === 'ana')!;
  assert.deepEqual([ana.open, ana.overdue, ana.lateDays, ana.done, ana.due, ana.dueDone, ana.onTime], [1, 1, 5, 2, 3, 2, 1]);
  assert.equal(s.departments[0].overdue, 1);
  // One task shared by two people is one commitment.
  assert.equal(s.total.open, 1);
});

test('my day joins layouts saved before it existed, unless the person hid it', () => {
  const old = [{ id: 'core.modules', size: 2 as const }, { id: 'core.welcome', size: 2 as const }, { id: 'core.notes', size: 1 as const }];
  assert.deepEqual(withMyDay(old, undefined).map((i) => i.id), ['core.modules', 'core.welcome', MY_DAY, 'core.notes']);
  assert.deepEqual(withMyDay(old.slice(2), false).map((i) => i.id), [MY_DAY, 'core.notes']);
  assert.equal(withMyDay(old, true), old);
  const kept = [{ id: MY_DAY, size: 1 as const }];
  assert.equal(withMyDay(kept, false), kept);
});

/* ---------- rules ---------- */

const req = (o: object = {}) => ({ id: 'r1', no: 'REQ-1', stage: 'with_client', commercialStage: 'proposal_sent', ownerId: 'ana', accountId: 'a1', notes: [], createdAt: '2026-05-01T12:00:00Z', ...o }) as unknown as RuleData['requests'][number];
const quote = (o: object = {}) => ({ id: 'q1', no: 'Q-1-R1', requestId: 'r1', revision: 1, status: 'sent', sentAt: '2026-06-08T14:00:00Z', validUntil: '2026-07-08', ...o }) as RuleData['quotes'][number];
const acc = (o: object = {}) => ({ id: 'a1', name: 'Client A', dynamicsNo: 'C1', ...o }) as unknown as RuleData['accounts'][number];
const data = (o: Partial<RuleData> = {}): RuleData => ({ requests: [req()], quotes: [quote()], deals: [], accounts: [acc()], lastOrders: new Map(), lastContacts: new Map(), repOf: new Map([['C1', 'rep']]), activeUsers: new Set(['ana', 'rep', 'boss']), ...o });
const rules = (d: RuleData, cfg: RulesConfig = DEFAULT_RULES, today = T) => evaluate(d, cfg, today).candidates;
const keys = (d: RuleData, cfg?: RulesConfig, today?: string) => rules(d, cfg, today).map((c) => `${c.rule}|${c.key}|${c.ownerId}`);

test('one follow-up per quote: unanswered, then expiring, then nothing once answered or the sale closed', () => {
  assert.deepEqual(keys(data()), ['quote_unanswered|quote:q1|ana']);
  assert.deepEqual(keys(data({ quotes: [quote({ validUntil: '2026-06-18' })] })), ['quote_expiring|quote:q1|ana']);
  assert.deepEqual(keys(data({ quotes: [quote({ sentAt: '2026-06-12T14:00:00Z' })] })), []);
  assert.deepEqual(keys(data({ quotes: [quote({ status: 'accepted' })] })), []);
  assert.deepEqual(keys(data({ requests: [req({ commercialStage: 'lost' })] })), []);
  assert.deepEqual(keys(data({ quotes: [quote({ status: 'superseded' }), quote({ id: 'q2', revision: 2, sentAt: '2026-06-14T14:00:00Z' })] })), []);
});

test('titles never name the customer: not everybody who sees a task may see it', () => {
  const all = rules(data({ deals: [{ id: 'r1', closeDate: '2026-06-01' }], requests: [req({ customer: 'Client A', blocker: { kind: 'client', note: 'Client A', since: '2026-05-01T12:00:00Z', userId: 'ana' }, notes: [{ id: 'n', kind: 'followup', text: 'Client A', dueAt: '2026-06-01', userId: 'ana' }] })] }));
  assert.equal(all.length, 4);
  assert.ok(all.every((c) => !/Client A/.test(c.title.fr + c.title.en) && c.links.accountId === 'a1'));
});

test('overdue sale, blocker and promise start and stop with their dates', () => {
  const q = { quotes: [] };
  assert.deepEqual(keys(data({ ...q, deals: [{ id: 'r1', closeDate: T }] })), []);
  assert.deepEqual(keys(data({ ...q, deals: [{ id: 'r1', closeDate: '2026-06-14' }] })), ['opportunity_overdue|closing:r1|ana']);
  const blocked = (b: object) => keys(data({ ...q, requests: [req({ blocker: { kind: 'x', note: '', since: '2026-06-10T12:00:00Z', userId: 'ana', ...b } })] }));
  assert.equal(blocked({}).length, 0);
  assert.equal(blocked({ followUpAt: T }).length, 1);
  assert.equal(blocked({ followUpAt: '2026-06-16', since: '2026-01-01T12:00:00Z' }).length, 0);
  const note = (n: object) => keys(data({ ...q, requests: [req({ notes: [{ id: 'n1', kind: 'followup', text: '', userId: 'rep', dueAt: '2026-06-14', ...n }] })] }));
  assert.deepEqual(note({}), ['commitment|commitment:r1:n1|rep']);
  assert.equal(note({ done: true }).length, 0);
  assert.equal(note({ dueAt: T }).length, 0);
});

test('who receives it: the owner, else the customer’s representative, else the fallback, else nobody', () => {
  const owner = (d: RuleData, cfg?: RulesConfig) => rules(d, cfg)[0].ownerId;
  assert.equal(owner(data({ requests: [req({ ownerId: 'left' })] })), 'rep');
  assert.equal(owner(data({ requests: [req({ ownerId: 'left' })], repOf: new Map() })), '');
  assert.equal(owner(data({ requests: [req({ ownerId: 'left' })], repOf: new Map() }), { ...DEFAULT_RULES, fallbackUserId: 'boss' }), 'boss');
});

test('inactive customer: not guessed when BC cannot be read, not when something is going on', () => {
  const base = { requests: [], quotes: [], lastOrders: new Map([['C1', '2025-06-01']]) };
  const c = rules(data(base));
  assert.deepEqual([c[0].rule, c[0].ownerId, c[0].fact], ['customer_inactive', 'rep', { code: 'last_order', date: '2025-06-01', days: 379 }]);
  const unread = evaluate(data({ ...base, lastOrders: null }), DEFAULT_RULES, T);
  assert.deepEqual([unread.candidates.length, unread.checked.has('customer_inactive')], [0, false]);
  assert.equal(rules(data({ ...base, lastContacts: new Map([['old', '2026-05-01']]), accounts: [acc(), acc({ id: 'old', dynamicsNo: undefined, archived: true, mergedInto: 'a1' })] })).length, 0);
  assert.equal(rules(data({ ...base, requests: [req()] })).length, 0);
  assert.equal(rules(data({ ...base, lastOrders: new Map() })).length, 0); // never bought: a prospect, not an inactive customer
});
