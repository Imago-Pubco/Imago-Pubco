/**
 * Runs the follow-up rules (src/modules/tasks/rules.ts): creates, updates and closes automatic tasks and recommendations.
 *
 *  - Off until somebody with the right `tasks.rules` turns it on, after seeing how many follow-ups it would create.
 *  - One open task per subject (unique index), so a person never gets the same reminder twice.
 *  - A condition that is no longer true closes its task, even when its rule was turned off since.
 *  - A source that cannot be read (Business Central) is skipped: nothing is created or closed from missing data.
 */
import { randomBytes } from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import type { User } from '../src/data/types.ts';
import type { Account } from '../src/modules/sales/accounts.ts';
import type { Identity } from '../src/modules/workspace/model.ts';
import { IDENTITIES } from './identity.ts';
import type { SalesRep } from '../src/modules/sales/customerTypes.ts';
import type { Deal } from '../src/modules/sales/opportunities.ts';
import { decide, LIVE, mayPropose, type Decision, type Recommendation } from '../src/modules/sales/recommendations.ts';
import type { Quote, SalesRequest } from '../src/modules/sales/types.ts';
import { addDays, PRIORITY_RANK, SYSTEM, todayIn, weekday } from '../src/modules/tasks/model.ts';
import { DEFAULT_RULES, evaluate, RULE_INFO, RULE_KEYS, type Candidate, type RuleData, type RulesConfig } from '../src/modules/tasks/rules.ts';
import { TASK_PRIORITY, type Task } from '../src/modules/tools/pm/schemas.ts';
import { ACCOUNTS } from './accounts.ts';
import type { AuthInfo } from './auth.ts';
import { customerReps, orderBook } from './bcCustomers.ts';
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast, onChange } from './events.ts';
import { notify } from './notices.ts';
import { changeTask, createTask, TASKS } from './tasks.ts';

const RECOMMENDATIONS = 'crm.recommendations';
const META = 'tasks.rules';
const now = () => new Date().toISOString();

export async function rulesConfig(): Promise<RulesConfig> {
  const saved = await db.getMeta<Partial<RulesConfig>>(META);
  return { ...DEFAULT_RULES, ...saved, rules: { ...DEFAULT_RULES.rules, ...saved?.rules } };
}

/** Last order and salesperson per customer number; null when Business Central is off or cannot be read. */
async function fromBc(): Promise<{ orders: Map<string, string>; reps: Map<string, string> } | null> {
  if (!config.bc.enabled) return null;
  try {
    const [book, reps] = await Promise.all([orderBook(), customerReps()]);
    const orders = new Map<string, string>();
    for (const o of book) if (o.date > (orders.get(o.customerNo) ?? '')) orders.set(o.customerNo, o.date);
    // An empty answer is a failed reading, not a company without orders.
    return orders.size ? { orders, reps } : null;
  } catch (e) {
    console.error('[rules] Business Central:', e instanceof Error ? e.message : e);
    return null;
  }
}

async function loadData(): Promise<RuleData> {
  const [requests, quotes, deals, accounts, users, reps, contacts, bc] = await Promise.all([
    db.listDocs<SalesRequest>('sales.requests'), db.listDocs<Quote>('sales.quotes'), db.listDocs<Deal>('crm.deals'), db.listDocs<Account>(ACCOUNTS),
    db.listDocs<User>('users'), db.listDocs<SalesRep>('sales.reps'),
    db.pool.query(`select data->>'accountId' as id, max(data->>'at') as at from docs where collection = 'crm.activities' and data->>'accountId' is not null and data->>'kind' in ('call', 'email', 'meeting', 'note', 'followup_done', 'quote_answered') group by 1`),
    fromBc(),
  ]);
  const codes = new Map((await db.listDocs<Identity>(IDENTITIES)).filter((i) => i.salesCode).map((i) => [i.salesCode!, i.id]));
  const active = users.filter((u) => u.active);
  const byMail = new Map(active.filter((u) => u.email).map((u) => [u.email.trim().toLowerCase(), u.id]));
  const byCode = new Map(reps.filter((r) => r.active).map((r) => [r.code, byMail.get((r.email ?? '').trim().toLowerCase()) ?? '']));
  // The code confirmed on a person's identity wins over the e-mail of the representatives' list.
  for (const [code, id] of codes) byCode.set(code, active.some((u) => u.id === id) ? id : '');
  return {
    requests, quotes, deals, accounts, lastOrders: bc?.orders ?? null,
    lastContacts: new Map(contacts.rows.map((r) => [r.id as string, todayIn(r.at as string)])),
    repOf: new Map([...(bc?.reps ?? [])].map(([no, code]) => [no, byCode.get(code) ?? ''])),
    activeUsers: new Set(active.map((u) => u.id)),
  };
}

export interface RunResult { created: number; updated: number; closed: number; /** Waiting for a next day (daily limit). */ waiting: number; /** True but nobody to give it to. */ nobody: number; /** Closed recently by a person: not proposed again yet. */ quiet: number; /** Rules that could not be checked. */ skipped: string[]; byRule: Record<string, number>; at: string }

/** A day somebody works. */
const workday = (day: string) => { let d = day; while (weekday(d) % 6 === 0) d = addDays(d, 1); return d; };

/** What must change today. `write` false only counts (the preview before turning the rules on). */
export async function runRules(cfg: RulesConfig, write: boolean): Promise<RunResult> {
  const today = todayIn();
  const { candidates, checked } = evaluate(await loadData(), cfg, today);
  const wanted = new Map(candidates.map((c) => [c.key, c]));
  const res: RunResult = { created: 0, updated: 0, closed: 0, waiting: 0, nobody: 0, quiet: 0, skipped: RULE_KEYS.filter((k) => !checked.has(k)), byRule: {}, at: now() };

  const auto = (await db.pool.query(`select data from docs where collection = '${TASKS}' and data->'auto'->>'key' is not null order by seq`)).rows.map((r) => r.data as Task);
  const recs = await db.listDocs<Recommendation>(RECOMMENDATIONS);
  const live = new Map(auto.filter((t) => t.status !== 'done').map((t) => [t.auto!.key, t]));
  const closed = new Map(auto.filter((t) => t.status === 'done').map((t) => [t.auto!.key, t]));

  for (const [key, t] of live) {
    const c = wanted.get(key);
    if (!c) {
      if (!checked.has(t.auto!.rule as Candidate['rule'])) continue;
      res.closed++;
      if (write) await changeTask(t, { status: 'done', outcome: 'obsolete' }, SYSTEM, undefined, 'open');
    } else if (c.rule !== t.auto!.rule || c.title.fr !== t.auto!.title.fr) {
      // The same subject became more pressing (a quote now about to expire): the task is brought up to date, not doubled.
      res.updated++;
      if (!write) continue;
      const s = cfg.rules[c.rule], due = workday(addDays(today, s.dueIn));
      await changeTask(t, {
        auto: { ...t.auto!, rule: c.rule, version: cfg.version, title: c.title, since: c.since },
        ...(t.name === t.auto!.title.fr ? { name: c.title.fr } : {}),
        ...(PRIORITY_RANK[s.priority] < PRIORITY_RANK[t.priority] ? { priority: s.priority } : {}),
        ...(!t.dueDate || due < t.dueDate ? { dueDate: due } : {}),
      }, SYSTEM, undefined, 'open');
    }
  }
  for (const r of recs) {
    if (!LIVE.includes(r.status) || !(RULE_KEYS as readonly string[]).includes(r.rule)) continue;
    const over = r.expiresAt < today;
    if (!over && (wanted.has(r.key) || !checked.has(r.rule as Candidate['rule']))) continue;
    res.closed++;
    const next = decide(r, { to: 'expired', by: SYSTEM, at: now() });
    if (write && typeof next !== 'string') await db.updateDoc<Recommendation>(RECOMMENDATIONS, r.id, next);
  }

  if (cfg.on) {
    const given = new Map<string, number>();
    const count = (id: string, at?: string) => { if (at && todayIn(at) === today) given.set(id, (given.get(id) ?? 0) + 1); };
    for (const t of auto) for (const id of t.assigneeIds) count(id, t.createdAt);
    for (const r of recs) count(r.ownerId, r.createdAt);
    const rank = (c: Candidate) => PRIORITY_RANK[cfg.rules[c.rule].priority];
    for (const c of candidates.filter((x) => cfg.rules[x.rule].on).sort((a, b) => rank(a) - rank(b) || a.since.localeCompare(b.since))) {
      const s = cfg.rules[c.rule];
      const asTask = RULE_INFO[c.rule].output === 'task';
      const same = recs.filter((r) => r.key === c.key);
      if (asTask ? live.has(c.key) : same.some((r) => LIVE.includes(r.status))) continue;
      if (!c.ownerId) { res.nobody++; continue; }
      const last = closed.get(c.key);
      const tooSoon = asTask ? !!last && last.outcome !== 'obsolete' && !!last.completedAt && todayIn(last.completedAt) > addDays(today, -s.quiet) : !mayPropose(same, now(), s.quiet);
      if (tooSoon) { res.quiet++; continue; }
      if ((given.get(c.ownerId) ?? 0) >= cfg.perDay) { res.waiting++; continue; }
      given.set(c.ownerId, (given.get(c.ownerId) ?? 0) + 1);
      res.created++;
      res.byRule[c.rule] = (res.byRule[c.rule] ?? 0) + 1;
      if (!write) continue;
      if (asTask) {
        try {
          await createTask({ ...c.links, name: c.title.fr, assigneeIds: [c.ownerId], priority: s.priority, dueDate: workday(addDays(today, s.dueIn)), auto: { key: c.key, rule: c.rule, version: cfg.version, title: c.title, since: c.since } }, SYSTEM);
        } catch (e) {
          // Another copy of the server made it at the same moment.
          if ((e as { code?: string }).code !== '23505') throw e;
        }
      } else await recommend(c, cfg);
    }
  }
  if (write) { await db.setMeta('tasks.rules.last', res); if (res.closed || res.byRule.customer_inactive) broadcast(RECOMMENDATIONS); }
  return res;
}

async function recommend(c: Candidate, cfg: RulesConfig) {
  const at = now(), s = cfg.rules[c.rule];
  const source = { kind: c.fact?.code === 'last_order' ? ('bc.order' as const) : ('activity' as const), ids: [], readAt: at };
  const r: Recommendation = {
    id: `rec_${randomBytes(9).toString('hex')}`, key: c.key, pillar: 'grow', rule: c.rule, ruleVersion: cfg.version, subject: { kind: 'account', id: c.links.accountId! }, accountId: c.links.accountId!,
    ownerId: c.ownerId, priority: s.priority === 'low' ? 3 : s.priority === 'normal' ? 2 : 1, confidence: c.fact?.code === 'last_order' ? 'high' : 'medium',
    evidence: c.fact ? [{ code: c.fact.code, value: c.fact.date, unit: 'date', source }, { code: 'days_quiet', value: c.fact.days, unit: 'days', source }] : [],
    action: 'call', status: 'open', expiresAt: addDays(todayIn(), Math.max(1, s.dueIn)), history: [{ at, by: SYSTEM, from: null, to: 'open' }], createdAt: at, updatedAt: at,
  };
  if ((await db.insertNew(RECOMMENDATIONS, [r])).length) await notify([r.ownerId], { kind: 'recommendation', title: c.title, by: SYSTEM });
}

/* ---------- when it runs ---------- */

let running: Promise<unknown> = Promise.resolve();
/** One run at a time in this server. */
const oneAtATime = <T>(fn: () => Promise<T>): Promise<T> => { const p = running.then(fn, fn); running = p.catch(() => undefined); return p; };
const tick = () => void oneAtATime(async () => runRules(await rulesConfig(), true)).catch((e) => console.error('[rules]', e instanceof Error ? e.message : e));

export function startRules() {
  let timer: NodeJS.Timeout | undefined;
  onChange((c) => {
    if (!['sales.requests', 'sales.quotes'].includes(c)) return;
    clearTimeout(timer);
    timer = setTimeout(tick, 4000);
  });
  setTimeout(tick, 45_000);
  setInterval(tick, 10 * 60_000);
}

/* ---------- routes ---------- */

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: (e?: unknown) => void) => void;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
  audit: (userId: string, action: string, detail: string, ip: string) => Promise<void>;
}
const count = (max: number, min = 0) => z.number().int().min(min).max(max);
const Rule = z.strictObject({ on: z.boolean(), days: count(1000, 1), priority: z.enum(TASK_PRIORITY), dueIn: count(90), quiet: count(730) });
const Config = z.strictObject({ on: z.boolean(), perDay: count(50, 1), fallbackUserId: z.string().max(200), rules: z.strictObject(Object.fromEntries(RULE_KEYS.map((k) => [k, Rule])) as Record<(typeof RULE_KEYS)[number], typeof Rule>) });

/** One recommendation as its reader sees it: the customer only when they may open customers. */
export async function recommendationsFor(a: AuthInfo): Promise<(Pick<Recommendation, 'id' | 'rule' | 'priority' | 'evidence' | 'expiresAt'> & { account: { id: string; name: string } | null })[]> {
  if (!a.can('sales.access')) return [];
  const today = todayIn();
  const mine = (await db.pool.query(`select data from docs where collection = $1 and data->>'ownerId' = $2 and data->>'status' = any($3::text[])`, [RECOMMENDATIONS, a.user.id, LIVE])).rows.map((r) => r.data as Recommendation)
    .filter((r) => r.expiresAt >= today && !(r.status === 'postponed' && (r.postponedUntil ?? '') > today));
  const accounts = new Map((await db.getDocs<Account>(ACCOUNTS, mine.flatMap((r) => r.accountId ?? []))).map((x) => [x.id, x]));
  return mine.sort((x, y) => x.priority - y.priority || x.expiresAt.localeCompare(y.expiresAt)).slice(0, 5)
    // Nothing with an amount is produced by these rules; anything that needs a right stays out until a screen checks it (forReader).
    .map((r) => ({ id: r.id, rule: r.rule, priority: r.priority, evidence: r.evidence.filter((e) => !e.needs), expiresAt: r.expiresAt, account: r.accountId && accounts.has(r.accountId) ? { id: r.accountId, name: accounts.get(r.accountId)!.name } : null }));
}

export function registerTaskRuleRoutes(r: Router, { wrap, me, forbid, audit }: Helpers) {
  r.get('/tasks/rules', wrap(async (req, res) => {
    if (!me(req).can('tasks.rules')) return forbid(res);
    res.json({ config: await rulesConfig(), last: (await db.getMeta<RunResult>('tasks.rules.last')) ?? null, bc: config.bc.enabled });
  }));
  const parse = async (req: Request, res: Response): Promise<z.infer<typeof Config> | undefined> => {
    if (!me(req).can('tasks.rules')) { forbid(res); return undefined; }
    const p = Config.safeParse(req.body);
    if (!p.success) { res.status(400).json({ error: 'invalid_rules' }); return undefined; }
    if (p.data.fallbackUserId && !(await db.getDoc<User>('users', p.data.fallbackUserId))?.active) { res.status(400).json({ error: 'assignee_unknown' }); return undefined; }
    return p.data;
  };
  /** What these settings would do now. Writes nothing. */
  r.post('/tasks/rules/preview', wrap(async (req, res) => {
    const c = await parse(req, res);
    if (c) res.json(await runRules({ ...c, on: true, version: 0 }, false));
  }));
  r.put('/tasks/rules', wrap(async (req, res) => {
    const c = await parse(req, res);
    if (!c) return;
    const a = me(req);
    const next: RulesConfig = { ...c, version: (await rulesConfig()).version + 1, updatedAt: now(), updatedBy: a.user.id };
    await db.setMeta(META, next);
    await audit(a.user.id, 'tasks.rules', c.on ? `on v${next.version}` : `off v${next.version}`, req.ip ?? '');
    res.json({ config: next, last: await oneAtATime(() => runRules(next, true)), bc: config.bc.enabled });
  }));

  /** A person decides: make it a task, look at it later, or say why not. */
  r.post('/recommendations/:id/decide', wrap(async (req, res) => {
    const a = me(req);
    const rec = await db.getDoc<Recommendation>(RECOMMENDATIONS, String(req.params.id));
    if (!rec || rec.ownerId !== a.user.id || !a.can('sales.access')) return res.status(404).json({ error: 'not_found' });
    const to = req.body?.to as 'converted' | 'postponed' | 'dismissed';
    if (!['converted', 'postponed', 'dismissed'].includes(to)) return res.status(400).json({ error: 'invalid_move' });
    const at = now(), today = todayIn();
    const taskId = `t_${rec.id}`;
    const later = addDays(today, 7);
    const d: Decision = { to, by: a.user.id, at, note: typeof req.body?.note === 'string' ? req.body.note.slice(0, 500) : undefined, ...(to === 'converted' ? { taskId } : {}), ...(to === 'postponed' ? { until: later < rec.expiresAt ? later : rec.expiresAt } : {}) };
    const next = decide(rec, d);
    if (typeof next === 'string') return res.status(400).json({ error: next });
    // Only from the state it was read in: two clicks make one task.
    const q = await db.pool.query(`update docs set data = $3::jsonb, updated_at = now() where collection = $1 and id = $2 and data->>'updatedAt' = $4 returning id`, [RECOMMENDATIONS, rec.id, next, rec.updatedAt]);
    if (!q.rowCount) return res.status(409).json({ error: 'changed' });
    if (to === 'converted') {
      const title = RULE_TITLE[rec.rule] ?? { fr: 'Recommandation à suivre', en: 'Recommendation to follow up' };
      await createTask({ id: taskId, name: req.body?.lang === 'en' ? title.en : title.fr, assigneeIds: [a.user.id], dueDate: workday(addDays(today, 1)), recommendationId: rec.id, ...(rec.accountId ? { accountId: rec.accountId } : {}) }, a.user.id);
    }
    broadcast(RECOMMENDATIONS);
    res.json({ ok: true, ...(to === 'converted' ? { taskId } : {}) });
  }));
}
const RULE_TITLE: Record<string, { fr: string; en: string }> = { customer_inactive: { fr: 'Reprendre contact avec le client', en: 'Get back in touch with the customer' } };
