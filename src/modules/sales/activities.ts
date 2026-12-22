/** The customer activity log (collection `crm.activities`, written by server/activities.ts only). Pure types and labels. */
import type { MailSource } from '../workspace/model';

type Bi = { fr: string; en: string };
export const ACTIVITY_MANUAL = ['call', 'email', 'meeting', 'note'] as const;
export type ActivityKind =
  | (typeof ACTIVITY_MANUAL)[number]
  | 'request_created' | 'work_stage' | 'sale_stage' | 'followup' | 'followup_done' | 'blocker_set' | 'blocker_removed' | 'owner_changed' | 'need_date'
  | 'quote_sent' | 'quote_viewed' | 'quote_answered' | 'closing_date' | 'task_done';

export interface Activity {
  id: string;
  at: string;
  /** User id, 'client', 'public' or 'system'. */
  by: string;
  kind: ActivityKind;
  accountId: string | null;
  requestId?: string;
  contactId?: string;
  quoteId?: string;
  taskId?: string;
  /** Before and after (stages, dates, people), or the number of the quote. */
  from?: string;
  to?: string;
  text?: string;
  direction?: 'in' | 'out';
  /** Made from an e-mail: only whoever may open that mailbox receives more than `true`. */
  email?: MailSource | true;
  /** Typed in by a person: when it was written, `at` being when it happened. */
  loggedAt?: string;
}

export const ACTIVITY_LABEL: Record<ActivityKind, Bi> = {
  call: { fr: 'Appel', en: 'Call' }, email: { fr: 'Courriel', en: 'E-mail' }, meeting: { fr: 'Rencontre', en: 'Meeting' }, note: { fr: 'Note', en: 'Note' },
  request_created: { fr: 'Demande créée', en: 'Request created' },
  work_stage: { fr: 'Travail', en: 'Work' }, sale_stage: { fr: 'Vente', en: 'Sale' },
  followup: { fr: 'Suivi promis', en: 'Follow-up promised' }, followup_done: { fr: 'Suivi fait', en: 'Follow-up done' },
  blocker_set: { fr: 'Blocage', en: 'Blocker' }, blocker_removed: { fr: 'Blocage retiré', en: 'Blocker removed' },
  owner_changed: { fr: 'Responsable changé', en: 'Owner changed' }, need_date: { fr: 'Date demandée changée', en: 'Requested date changed' },
  quote_sent: { fr: 'Soumission envoyée', en: 'Quote sent' }, quote_viewed: { fr: 'Soumission consultée', en: 'Quote opened' }, quote_answered: { fr: 'Réponse du client', en: 'Customer’s answer' },
  closing_date: { fr: 'Date de clôture', en: 'Closing date' }, task_done: { fr: 'Tâche terminée', en: 'Task completed' },
};
