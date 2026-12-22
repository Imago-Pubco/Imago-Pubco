/**
 * Follow-up rules: one engine, whose results are tasks (something was promised or is late) or recommendations (an idea to
 * consider). Pure: `evaluate` says what is true today, server/taskRules.ts creates, updates and closes.
 * Calculated from records only. No AI.
 */
import { isOpenStage, type Deal } from '../sales/opportunities.ts';
import type { Account } from '../sales/accounts';
import type { Quote, SalesRequest } from '../sales/types';
import type { TaskPriorityKey } from '../tools/pm/schemas';
import { addDays, daysBetween, todayIn, type TaskLinks } from './model.ts';

type Bi = { fr: string; en: string };
export const RULE_KEYS = ['quote_unanswered', 'quote_expiring', 'opportunity_overdue', 'blocker', 'commitment', 'customer_inactive'] as const;
export type RuleKey = (typeof RULE_KEYS)[number];
export interface RuleSettings { on: boolean; /** Meaning given by RULE_INFO.days. */ days: number; priority: TaskPriorityKey; /** Days given to act. */ dueIn: number; /** Days without a new one after somebody closed it. */ quiet: number }
export interface RulesConfig {
  /** The whole engine. Off until somebody with the right turns it on. */
  on: boolean;
  /** +1 at each change: every task keeps the version that made it. */
  version: number;
  /** New tasks and recommendations per person per day, most urgent first; the rest wait. */
  perDay: number;
  /** Who receives what has no owner; '' = nobody, it is only counted. */
  fallbackUserId: string;
  rules: Record<RuleKey, RuleSettings>;
  updatedAt?: string;
  updatedBy?: string;
}
export const DEFAULT_RULES: RulesConfig = {
  on: false, version: 1, perDay: 5, fallbackUserId: '',
  rules: {
    quote_unanswered: { on: true, days: 5, priority: 'normal', dueIn: 1, quiet: 10 },
    quote_expiring: { on: true, days: 5, priority: 'high', dueIn: 0, quiet: 10 },
    opportunity_overdue: { on: true, days: 1, priority: 'high', dueIn: 1, quiet: 14 },
    blocker: { on: true, days: 7, priority: 'high', dueIn: 0, quiet: 7 },
    commitment: { on: true, days: 1, priority: 'urgent', dueIn: 0, quiet: 7 },
    customer_inactive: { on: true, days: 180, priority: 'normal', dueIn: 30, quiet: 180 },
  },
};
export const RULE_INFO: Record<RuleKey, { output: 'task' | 'recommendation'; name: Bi; when: Bi; days: Bi; ends: Bi }> = {
  quote_unanswered: {
    output: 'task', name: { fr: 'Soumission sans réponse', en: 'Quote without an answer' },
    when: { fr: 'Le client n’a pas répondu à la soumission envoyée.', en: 'The customer has not answered the quote sent.' },
    days: { fr: 'Jours après l’envoi', en: 'Days after sending' }, ends: { fr: 'Le client répond, ou la vente est conclue ou perdue.', en: 'The customer answers, or the sale is won or lost.' },
  },
  quote_expiring: {
    output: 'task', name: { fr: 'Soumission qui expire', en: 'Quote about to expire' },
    when: { fr: 'La soumission sans réponse arrive à sa fin. Remplace le suivi précédent.', en: 'The unanswered quote is about to end. Replaces the previous follow-up.' },
    days: { fr: 'Jours avant la fin', en: 'Days before the end' }, ends: { fr: 'Le client répond, ou la vente est conclue ou perdue.', en: 'The customer answers, or the sale is won or lost.' },
  },
  opportunity_overdue: {
    output: 'task', name: { fr: 'Opportunité en retard', en: 'Overdue opportunity' },
    when: { fr: 'La date de clôture prévue est passée et la vente est toujours ouverte.', en: 'The expected closing date has passed and the sale is still open.' },
    days: { fr: 'Jours de retard', en: 'Days late' }, ends: { fr: 'La date est mise à jour, ou la vente est conclue ou perdue.', en: 'The date is updated, or the sale is won or lost.' },
  },
  blocker: {
    output: 'task', name: { fr: 'Blocage non résolu', en: 'Unresolved blocker' },
    when: { fr: 'La date de suivi du blocage est arrivée, ou il dure sans date de suivi.', en: 'The blocker’s follow-up date has come, or it lasts without one.' },
    days: { fr: 'Jours, sans date de suivi', en: 'Days, without a follow-up date' }, ends: { fr: 'Le blocage est retiré ou sa date est repoussée.', en: 'The blocker is removed or its date is pushed back.' },
  },
  commitment: {
    output: 'task', name: { fr: 'Engagement manqué', en: 'Missed commitment' },
    when: { fr: 'Un suivi promis sur une demande n’a pas été fait à la date prévue.', en: 'A follow-up promised on a request was not done on its date.' },
    days: { fr: 'Jours de retard', en: 'Days late' }, ends: { fr: 'Le suivi est coché sur la demande.', en: 'The follow-up is ticked on the request.' },
  },
  customer_inactive: {
    output: 'recommendation', name: { fr: 'Client inactif', en: 'Inactive customer' },
    when: { fr: 'Aucune commande, demande, soumission ou échange, et aucune vente ouverte.', en: 'No order, request, quote or exchange, and no open sale.' },
    days: { fr: 'Jours sans activité', en: 'Days without activity' }, ends: { fr: 'Le client redevient actif.', en: 'The customer becomes active again.' },
  },
};

export interface Candidate {
  /** One live task or recommendation per key. Both quote rules share theirs: the second takes over the first. */
  key: string;
  rule: RuleKey;
  /** '' when nobody can receive it. */
  ownerId: string;
  title: Bi;
  links: TaskLinks;
  /** The date that made it true. */
  since: string;
  /** Recommendations: the last known activity and where it comes from. */
  fact?: { code: 'last_order' | 'last_activity'; date: string; days: number };
}

export interface RuleData {
  requests: SalesRequest[];
  quotes: Pick<Quote, 'id' | 'no' | 'requestId' | 'revision' | 'status' | 'sentAt' | 'validUntil'>[];
  deals: Pick<Deal, 'id' | 'closeDate'>[];
  accounts: Account[];
  /** Last BC order per customer number; null when BC could not be read: the customer rule is then skipped, not guessed. */
  lastOrders: Map<string, string> | null;
  /** Conversations recorded in Imago: last day per account. */
  lastContacts: Map<string, string>;
  /** Imago user of the BC salesperson, per customer number. */
  repOf: Map<string, string>;
  activeUsers: Set<string>;
}

const CLOSED_WORK = ['accepted', 'production', 'declined'];
const day = (v: string) => (v.length > 10 ? todayIn(v) : v);

/** Everything true today, whether its rule is on or not, and the rules that could be checked. */
export function evaluate(d: RuleData, cfg: RulesConfig, today: string): { candidates: Candidate[]; checked: Set<RuleKey> } {
  const out: Candidate[] = [];
  const checked = new Set<RuleKey>(RULE_KEYS);
  const s = cfg.rules;
  const accounts = new Map(d.accounts.map((a) => [a.id, a]));
  const keep = (id: string | undefined) => { let a = id ? accounts.get(id) : undefined; for (let i = 0; a?.mergedInto && i < 20; i++) a = accounts.get(a.mergedInto); return a; };
  const active = (id: string | undefined) => (id && d.activeUsers.has(id) ? id : '');
  const ownerOf = (r?: SalesRequest, a?: Account) => active(r?.ownerId) || active(a?.dynamicsNo ? d.repOf.get(a.dynamicsNo) : '') || active(cfg.fallbackUserId);
  const requests = new Map(d.requests.map((r) => [r.id, r]));
  const saleOpen = (r: SalesRequest) => (r.commercialStage ? isOpenStage(r.commercialStage) : !CLOSED_WORK.includes(r.stage));
  const links = (r: SalesRequest, more: TaskLinks = {}): TaskLinks => { const a = keep(r.accountId ?? undefined); return { requestId: r.id, ...(a ? { accountId: a.id } : {}), ...more }; };

  const last = new Map<string, RuleData['quotes'][number]>();
  for (const q of d.quotes) if ((last.get(q.requestId)?.revision ?? -1) < q.revision) last.set(q.requestId, q);
  for (const q of last.values()) {
    const r = requests.get(q.requestId);
    if (!r || q.status !== 'sent' || !saleOpen(r) || CLOSED_WORK.includes(r.stage)) continue;
    const sent = day(q.sentAt), end = day(q.validUntil);
    const base = { key: `quote:${q.id}`, ownerId: ownerOf(r, keep(r.accountId ?? undefined)), links: links(r, { quoteId: q.id }) };
    if (end && today >= addDays(end, -s.quote_expiring.days) && s.quote_expiring.on) {
      out.push({ ...base, rule: 'quote_expiring', since: end, title: end < today ? { fr: `${q.no} est expirée : relancer ou renouveler`, en: `${q.no} has expired: follow up or renew` } : { fr: `${q.no} expire bientôt : relancer le client`, en: `${q.no} expires soon: follow up with the customer` } });
    } else if (sent && daysBetween(sent, today) >= s.quote_unanswered.days) {
      out.push({ ...base, rule: 'quote_unanswered', since: sent, title: { fr: `${q.no} sans réponse : relancer le client`, en: `${q.no} without an answer: follow up with the customer` } });
    }
  }

  const close = new Map(d.deals.map((x) => [x.id, x.closeDate]));
  for (const r of d.requests) {
    const ownerId = ownerOf(r, keep(r.accountId ?? undefined));
    const date = close.get(r.id);
    if (date && isOpenStage(r.commercialStage) && daysBetween(date, today) >= Math.max(1, s.opportunity_overdue.days)) {
      out.push({ key: `closing:${r.id}`, rule: 'opportunity_overdue', ownerId, links: links(r), since: date, title: { fr: `${r.no} : date de clôture dépassée, à confirmer`, en: `${r.no}: closing date passed, to confirm` } });
    }
    // The work can be blocked, and promises are due, after the sale is won too.
    if (r.stage === 'declined' || r.commercialStage === 'lost') continue;
    const b = r.blocker;
    const due = b && (b.followUpAt ? day(b.followUpAt) : addDays(day(b.since), s.blocker.days));
    if (b && due && due <= today) {
      out.push({ key: `blocker:${r.id}:${b.since}`, rule: 'blocker', ownerId, links: links(r), since: day(b.since), title: { fr: `${r.no} : blocage à régler`, en: `${r.no}: blocker to resolve` } });
    }
    for (const n of r.notes ?? []) {
      if (n.kind !== 'followup' || n.done || !n.dueAt || daysBetween(day(n.dueAt), today) < Math.max(1, s.commitment.days)) continue;
      out.push({ key: `commitment:${r.id}:${n.id}`, rule: 'commitment', ownerId: active(n.userId) || ownerId, links: links(r), since: day(n.dueAt), title: { fr: `${r.no} : suivi promis, non fait`, en: `${r.no}: promised follow-up not done` } });
    }
  }

  if (!d.lastOrders) checked.delete('customer_inactive');
  else {
    const seen = new Map<string, { date: string; owner?: SalesRequest }>();
    const busy = new Set<string>();
    for (const r of d.requests) {
      const a = keep(r.accountId ?? undefined);
      if (!a) continue;
      if (saleOpen(r) || r.stage === 'production') busy.add(a.id);
      const q = last.get(r.id);
      const date = [day(r.createdAt), q ? day(q.sentAt) : ''].sort().at(-1)!;
      if (date > (seen.get(a.id)?.date ?? '')) seen.set(a.id, { date, owner: r });
    }
    const contacts = new Map<string, string>();
    for (const [id, date] of d.lastContacts) { const a = keep(id); if (a && date > (contacts.get(a.id) ?? '')) contacts.set(a.id, date); }
    for (const a of d.accounts) {
      if (a.archived || busy.has(a.id)) continue;
      const order = a.dynamicsNo ? d.lastOrders.get(a.dynamicsNo) ?? '' : '';
      const other = [seen.get(a.id)?.date ?? '', contacts.get(a.id) ?? ''].sort().at(-1)!;
      const date = order > other ? order : other;
      if (!date || daysBetween(date, today) < s.customer_inactive.days) continue;
      out.push({
        key: `customer_inactive:account:${a.id}`, rule: 'customer_inactive', ownerId: ownerOf(seen.get(a.id)?.owner, a), links: { accountId: a.id }, since: date,
        title: { fr: 'Client inactif : reprendre contact', en: 'Inactive customer: get back in touch' }, fact: { code: order > other ? 'last_order' : 'last_activity', date, days: daysBetween(date, today) },
      });
    }
  }
  return { candidates: out, checked };
}
