/**
 * The personal workspace: who an Imago user is in the company and at Microsoft, and what Imago shows from Outlook.
 * Pure (no browser or Node API). Outlook stays the e-mail system: messages and events are read, shown and forgotten.
 */
import { addDays, daysBetween, todayIn, weekday } from '../tasks/model.ts';

/* ---------- identity ---------- */

export interface MicrosoftIdentity {
  /** Microsoft Entra tenant and object id: neither ever changes, unlike an address or a name. */
  tenantId: string;
  objectId: string;
  upn: string;
  mail: string;
  source: 'demo' | 'directory' | 'signin';
  linkedAt: string;
  linkedBy: string;
}
/** Collection `core.identities`, one document per Imago user (same id). Written only by server/identity.ts. */
export interface Identity {
  id: string;
  employeeId?: string | null;
  managerId?: string | null;
  /** Business Central salesperson code. */
  salesCode?: string | null;
  microsoft?: MicrosoftIdentity | null;
  /** This person has no mailbox of their own (production, shared workstation). */
  noMailbox?: boolean;
  history?: { at: string; by: string; what: string }[];
}
export interface DirectoryPerson { objectId: string; tenantId: string; name: string; upn: string; mail: string; enabled: boolean }

export type MailState = 'off' | 'none' | 'unlinked' | 'disconnected' | 'expired' | 'connected' | 'unavailable';
export interface Workspace {
  demo: boolean;
  state: MailState;
  address: string;
  name: string; title: string; department: string; manager: string; salesCode: string;
  shared: { id: string; name: string; address: string }[];
  /** This person may add shared mailboxes themselves (Microsoft confirms each one). */
  canAdd: boolean;
}
/** Collection `m365.shared`: a departmental mailbox and who may open it in Imago (Microsoft must allow it too). */
export interface SharedMailbox { id: string; name: string; address: string; memberIds: string[]; active: boolean }

export interface IdentityRow {
  id: string; name: string; email: string; active: boolean;
  employeeId: string; employee: string; department: string; title: string;
  managerId: string; salesCode: string; noMailbox: boolean;
  microsoft: { address: string; objectId: string; tenantId: string; source: MicrosoftIdentity['source'] } | null;
  connected: boolean;
  /** What Imago thinks it found: nothing is linked before somebody confirms. */
  found: { employeeId?: string; managerId?: string; salesCode?: string; objectId?: string };
  alerts: ('left' | 'disabled' | 'employee_gone')[];
}

/* ---------- mail ---------- */

export type MailFolder = 'received' | 'sent';
/** What a screen receives of a message. Never its body or attachments: those open in Outlook. */
export interface MailView {
  id: string;
  key: string;
  /** Fingerprint of the e-mail itself, the same in every mailbox that received it. */
  mark?: string;
  conversationId: string;
  folder: MailFolder;
  subject: string;
  who: string;
  address: string;
  at: string;
  preview: string;
  unread: boolean;
  important: boolean;
  private: boolean;
  url: string;
  /** Already turned into something in Imago. */
  done?: { kind: 'task' | 'activity' | 'request'; id: string; closed?: boolean };
}
/** What a task keeps of its e-mail (`task.email`, server only): enough to find it again, no content. */
export interface MailSource {
  /** Same message in the same mailbox, whatever window or colleague handles it. */
  key: string;
  /** The mailbox: a person, or a shared mailbox. */
  ownerId?: string;
  sharedId?: string;
  messageId: string;
  conversationId: string;
  subject: string;
  who: string;
  at: string;
  folder: MailFolder;
  url: string;
}
/** The e-mail of a task as one reader may see it. */
export interface MailLink { hidden: boolean; subject: string; who: string; at: string; url: string }

export interface EventView { id: string; name: string; /** yyyy-mm-dd and HH:mm at Pubco. */ day: string; start: string; end: string; endDay: string; allDay: boolean; private: boolean; tentative: boolean; place: string; join: string; url: string }

/* ---------- suggestions ---------- */

export const SUGGESTION_KINDS = ['reply', 'waiting', 'commitment', 'answered'] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];
/** Something found in the person's own mailbox. It becomes a task, or closes one, only when they say so. */
export interface Suggestion {
  key: string;
  kind: SuggestionKind;
  /** `ai` is reserved: no AI reads a mailbox today. */
  origin: 'rule' | 'ai';
  messageId: string;
  subject: string;
  who: string;
  at: string;
  days: number;
  /** The few words it relies on. */
  quote: string;
  dueDate: string;
  url: string;
  taskId?: string;
}
/** A detector receives messages already reduced by `reduce`; an AI one would be added next to `detect`. */
export type Detector = (messages: MailView[], today: string) => Suggestion[];

const ROBOT = /(no-?reply|do-?not-?reply|ne-?pas-?repondre|mailer-daemon|postmaster|notification|newsletter|infolettre)/i;
export const isRobot = (address: string) => ROBOT.test(address);

const FR_DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** The day a sentence promises, counted from the day it was written; '' when it says none. */
export function deadlineIn(text: string, written: string): string {
  const s = text.toLowerCase();
  if (/\b(demain|tomorrow)\b/.test(s)) return addDays(written, 1);
  if (/(aujourd['’]hui|\btoday\b|\btonight\b|ce soir|d['’]ici ce midi)/.test(s)) return written;
  for (let i = 0; i < 7; i++) if (new RegExp(`\\b(${FR_DAYS[i]}|${EN_DAYS[i]})\\b`).test(s)) return addDays(written, ((i - weekday(written) + 7) % 7) || 7);
  if (/(fin de (la )?semaine|cette semaine|end of (the )?week|this week)/.test(s)) return addDays(written, (5 - weekday(written) + 7) % 7);
  if (/(la semaine prochaine|next week)/.test(s)) return addDays(written, ((8 - weekday(written)) % 7) || 7);
  return '';
}

const PROMISE = /(\bje (vous |te |t['’]|leur |lui )?(l['’]|le |la |les )?(envoie|enverrai|reviens|reviendrai|confirme|confirmerai|transmets|transmettrai|prépare|préparerai|rappelle|rappellerai|vérifie|vérifierai|fais parvenir|ferai parvenir)\b|\b(i['’]ll|i will|i am going to|we['’]ll|we will)\s+(send|get back|confirm|prepare|call|check|follow up|share|forward|review)\b)/i;
/** The sentence holding a promise; '' when there is none. */
export function promiseIn(text: string): string {
  return text.split(/(?<=[.!?])\s+|\n+/).find((x) => PROMISE.test(x) && !x.trim().endsWith('?'))?.trim().slice(0, 200) ?? '';
}

/** Removes the quoted message and the signature, and keeps the first words. */
export function ownWords(text: string, max = 255): string {
  const cut = text.search(/(^|\n)\s*(>|-{2,}\s*(\n|$)|_{5,}|(de|from)\s*:\s|le .{5,60} a écrit\s*:|on .{5,60} wrote\s*:)/i);
  return (cut >= 0 ? text.slice(0, cut) : text).replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * The only messages a detector, AI or not, may ever receive: a few recent ones, the person's own words, no private message,
 * no address, no attachment. A whole mailbox never goes through here.
 */
export function reduce(messages: MailView[], today: string, days = 30, max = 100): MailView[] {
  const from = addDays(today, -days);
  return messages.filter((m) => !m.private && todayIn(m.at) >= from && !isRobot(m.address)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, max)
    .map((m) => ({ ...m, address: '', preview: ownWords(m.preview) }));
}

export const WAIT_DAYS = 3;
export const REPLY_DAYS = 2;
/** Fixed rules: unanswered both ways, and promises written by the person. */
export const detect: Detector = (messages, today) => {
  const out: Suggestion[] = [];
  const add = (kind: SuggestionKind, m: MailView, days: number, quote: string, dueDate: string) =>
    out.push({ key: `${kind}:${m.key}`, kind, origin: 'rule', messageId: m.id, subject: m.subject, who: m.who, at: m.at, days, quote, dueDate, url: m.url });
  const threads = new Map<string, MailView[]>();
  for (const m of messages) threads.set(m.conversationId, [...(threads.get(m.conversationId) ?? []), m]);
  for (const rows of threads.values()) {
    const last = rows.reduce((a, b) => (b.at > a.at ? b : a));
    const days = daysBetween(todayIn(last.at), today);
    const asks = last.preview.split(/(?<=[.!?])\s+/).find((x) => x.trim().endsWith('?'))?.trim().slice(0, 200) ?? '';
    if (asks && last.folder === 'received' && days >= REPLY_DAYS) add('reply', last, days, asks, today);
    if (asks && last.folder === 'sent' && days >= WAIT_DAYS) add('waiting', last, days, asks, today);
    for (const m of rows) {
      const said = m.folder === 'sent' && daysBetween(todayIn(m.at), today) <= 14 ? promiseIn(m.preview) : '';
      // Already kept: something was sent in the conversation after the promise.
      if (said && !rows.some((x) => x.folder === 'sent' && x.at > m.at)) add('commitment', m, daysBetween(todayIn(m.at), today), said, deadlineIn(said, todayIn(m.at)));
    }
  }
  const rank: Record<SuggestionKind, number> = { answered: 0, commitment: 1, reply: 2, waiting: 3 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.at.localeCompare(b.at));
};

/** Awaited answers that have come: the person decides whether they settle the matter. */
export function answered(waiting: { taskId: string; conversationId: string; at: string }[], messages: MailView[], today: string): Suggestion[] {
  return waiting.flatMap((w) => {
    const m = messages.filter((x) => x.folder === 'received' && x.conversationId === w.conversationId && x.at > w.at).sort((a, b) => b.at.localeCompare(a.at))[0];
    return m ? [{ key: `answered:${w.taskId}:${m.key}`, kind: 'answered' as const, origin: 'rule' as const, messageId: m.id, subject: m.subject, who: m.who, at: m.at, days: daysBetween(todayIn(m.at), today), quote: m.private ? '' : ownWords(m.preview, 200), dueDate: '', url: m.url, taskId: w.taskId }] : [];
  });
}
