/**
 * Recommendations (collection `crm.recommendations`): the record behind the sales intelligence described in
 * docs/crm/AI-SALES-INTELLIGENCE.md. Pure. Nothing creates one yet: this file fixes what a recommendation is, who may see
 * its figures and which decisions are possible, so that the records made now (requests, tasks, AI calls) can point to it.
 *
 *  - Figures are calculated by the server and stored as evidence, each with its source. A text written by AI is kept apart
 *    (`text`), with the call that wrote it, and never replaces a figure.
 *  - A person decides. A recommendation changes no price, sends nothing and moves no sale by itself.
 *  - One live recommendation per rule and subject (`key`, unique index in server/db.ts).
 */
import { seesAmounts, type Sight } from './opportunities.ts';

export const PILLARS = ['identify', 'focus', 'engage', 'manage', 'grow'] as const;
export type Pillar = (typeof PILLARS)[number];
export const RECOMMENDATION_STATUS = ['open', 'accepted', 'postponed', 'dismissed', 'converted', 'expired'] as const;
export type RecommendationStatus = (typeof RECOMMENDATION_STATUS)[number];
/** Still in front of somebody: only one of these per key. */
export const LIVE: RecommendationStatus[] = ['open', 'accepted', 'postponed'];

export type SubjectKind = 'account' | 'request' | 'quote' | 'lead';
/** One calculated fact. The words come from `code`, in the reader's language. */
export interface Evidence {
  code: string;
  value: number | string;
  unit?: 'cad' | 'percent' | 'days' | 'count' | 'date';
  /** What a person must be allowed to see to read it. */
  needs?: 'amounts' | 'costs';
  source: { kind: 'bc.invoice' | 'bc.order' | 'request' | 'quote' | 'deal' | 'activity' | 'lead'; ids: string[]; readAt: string };
}

export interface Recommendation {
  id: string;
  key: string;
  pillar: Pillar;
  rule: string;
  /** The version of the rule and its thresholds, to compare results after a change. */
  ruleVersion: number;
  subject: { kind: SubjectKind; id: string };
  /** The permanent account; null only for a prospect without an account yet. */
  accountId: string | null;
  requestId?: string;
  ownerId: string;
  /** 1 is the most urgent. */
  priority: 1 | 2 | 3;
  confidence: 'low' | 'medium' | 'high';
  evidence: Evidence[];
  action: 'call' | 'email' | 'task' | 'opportunity' | 'review';
  /** Written by AI from the evidence; `callId` is the record in `ai.calls`. */
  text?: { fr: string; en: string; needs?: 'amounts' | 'costs'; callId: string };
  status: RecommendationStatus;
  /** yyyy-mm-dd */
  expiresAt: string;
  postponedUntil?: string;
  dismissReason?: string;
  /** What it became. */
  taskId?: string;
  resultRequestId?: string;
  /** Only the result: its amounts are always read from the opportunity, never copied here. */
  outcome?: { result: 'won' | 'lost' | 'ordered' | 'no_effect'; at: string; by: string };
  history: { at: string; by: string; from: RecommendationStatus | null; to: RecommendationStatus; note?: string }[];
  createdAt: string;
  updatedAt: string;
}

export const recommendationKey = (rule: string, subject: Recommendation['subject']) => `${rule}:${subject.kind}:${subject.id}`;

const NEXT: Record<RecommendationStatus, RecommendationStatus[]> = {
  open: ['accepted', 'postponed', 'dismissed', 'converted', 'expired'],
  postponed: ['open', 'accepted', 'dismissed', 'converted', 'expired'],
  accepted: ['postponed', 'dismissed', 'converted', 'expired'],
  dismissed: [], converted: [], expired: [],
};
export type Decision = { to: RecommendationStatus; by: string; at: string; note?: string; until?: string; taskId?: string; requestId?: string };
export type DecisionProblem = 'invalid_move' | 'reason_required' | 'date_required' | 'link_required';

/** The recommendation after a decision, or why the decision is refused. */
export function decide(r: Recommendation, d: Decision): Recommendation | DecisionProblem {
  if (!NEXT[r.status].includes(d.to)) return 'invalid_move';
  const note = d.note?.trim();
  if (d.to === 'dismissed' && !note) return 'reason_required';
  if (d.to === 'postponed' && !(d.until && d.until > d.at.slice(0, 10) && d.until <= r.expiresAt)) return 'date_required';
  if (d.to === 'converted' && !d.taskId && !d.requestId) return 'link_required';
  return {
    ...r,
    status: d.to,
    postponedUntil: d.to === 'postponed' ? d.until : undefined,
    ...(d.to === 'dismissed' ? { dismissReason: note } : {}),
    ...(d.to === 'converted' ? { taskId: d.taskId ?? r.taskId, resultRequestId: d.requestId } : {}),
    history: [...r.history, { at: d.at, by: d.by, from: r.status, to: d.to, ...(note ? { note } : {}) }],
    updatedAt: d.at,
  };
}

/** False while one is live, and for `quietDays` after the last one was closed: a dismissed idea does not come back the next day. */
export function mayPropose(sameKey: Pick<Recommendation, 'status' | 'updatedAt'>[], now: string, quietDays: number): boolean {
  return sameKey.every((r) => !LIVE.includes(r.status) && Date.parse(now) - Date.parse(r.updatedAt) >= quietDays * 86_400_000);
}

/** What this person may read: figures and texts beyond their rights are removed, and `hidden` says so. */
export function forReader(r: Recommendation, sight: Sight): Recommendation & { hidden: boolean } {
  const amounts = seesAmounts(sight, r.ownerId);
  const may = (needs?: 'amounts' | 'costs') => !needs || (amounts && (needs === 'amounts' || sight.costs));
  const evidence = r.evidence.filter((e) => may(e.needs));
  const text = r.text && may(r.text.needs) ? r.text : undefined;
  return { ...r, evidence, text, hidden: evidence.length < r.evidence.length || (!!r.text && !text) };
}
