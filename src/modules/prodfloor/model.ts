/** Prod Floor's rules, without any screen: time cards, counts, places and machine changes. The job itself is a file of Projet. */
import type { OpWork } from '../workorders/types';

/* ---------------- time cards ---------------- */

export const STATES = ['makeready', 'run', 'break', 'lunch', 'down', 'wait'] as const;
export type State = (typeof STATES)[number];
/** Time that counts as work on the job; the rest is a stop. */
export const ACTIVE: State[] = ['makeready', 'run'];

export interface CardEvent {
  s: State | 'stop';
  at: string; // ISO
  note?: string;
}

/** One person's time on one step, from the first button to "stop". Times come from the events, so a tablet that sleeps loses nothing. */
export interface TimeCard {
  id: string;
  woId: string;
  opKey: string;
  userId: string;
  name: string;
  center: string;
  machine: string;
  /** People working on it, this person included. */
  crew: number;
  events: CardEvent[];
}

export const stateOf = (c: TimeCard) => c.events.at(-1)?.s ?? 'stop';
export const isOpen = (c: TimeCard) => stateOf(c) !== 'stop';
export const openCard = (cards: TimeCard[], userId: string) => cards.find((c) => c.userId === userId && isOpen(c));

interface Span {
  s: State;
  from: number;
  to: number;
}
export function spans(c: TimeCard, now: number): Span[] {
  return c.events.flatMap((e, i) => {
    if (e.s === 'stop') return [];
    const from = Date.parse(e.at);
    const to = c.events[i + 1] ? Date.parse(c.events[i + 1].at) : now;
    return to > from ? [{ s: e.s, from, to }] : [];
  });
}

/** Hours covered by at least one of the spans: two operators on the same machine do not count its time twice. */
function covered(list: Span[]): number {
  let ms = 0;
  let end = -Infinity;
  for (const x of [...list].sort((a, b) => a.from - b.from)) {
    ms += Math.max(0, x.to - Math.max(x.from, end));
    end = Math.max(end, x.to);
  }
  return ms / 36e5;
}

export interface Times {
  /** Machine hours in each state. */
  by: Record<State, number>;
  /** Machine hours worked: make-ready + production. */
  machine: number;
  /** Labour: each person's worked hours × the people with them. */
  labour: number;
  crew: number;
}
export function times(cards: TimeCard[], now: number): Times {
  const all = cards.map((c) => ({ c, list: spans(c, now) }));
  const every = all.flatMap((x) => x.list);
  const active = (l: Span[]) => l.filter((x) => ACTIVE.includes(x.s));
  return {
    by: Object.fromEntries(STATES.map((s) => [s, covered(every.filter((x) => x.s === s))])) as Record<State, number>,
    machine: covered(active(every)),
    labour: all.reduce((h, x) => h + active(x.list).reduce((a, b) => a + (b.to - b.from) / 36e5, 0) * x.c.crew, 0),
    crew: Math.max(1, ...cards.map((c) => c.crew)),
  };
}

/** "1:05:09" */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/* ---------------- counts ---------------- */

/** Waste, kept apart by cause. Scrap is expected waste; a reject is a part that came out wrong. */
export const WASTE: { id: string; fr: string; en: string; kind: 'scrap' | 'reject' }[] = [
  { id: 'makeready', fr: 'Mise en train', en: 'Make-ready', kind: 'scrap' },
  { id: 'pull', fr: 'Pull Sheets', en: 'Pull Sheets', kind: 'scrap' },
  { id: 'handling', fr: 'Manutention / dommage', en: 'Handling / damage', kind: 'scrap' },
  { id: 'print', fr: 'Défaut d’impression', en: 'Print defect', kind: 'reject' },
  { id: 'cut', fr: 'Défaut de découpe', en: 'Die cut defect', kind: 'reject' },
  { id: 'material', fr: 'Défaut de matière', en: 'Material defect', kind: 'reject' },
  { id: 'previous', fr: 'Reçu défectueux de l’étape précédente', en: 'Received bad from the step before', kind: 'reject' },
  { id: 'other', fr: 'Autre', en: 'Other', kind: 'reject' },
];

/** Something recorded on a step: a skid of good output, waste, or a pull sheet checked. */
export interface Entry {
  id: string;
  woId: string;
  opKey: string;
  kind: 'good' | 'waste' | 'pull';
  at: string;
  by: string;
  userId: string;
  /** good, waste: how many, in the unit the step counts (sheets before and at the die cut, units after). */
  qty: number;
  /** good: skid number. pull: sheet number in the run. */
  no?: number;
  /** waste: WASTE id. */
  reason?: string;
  /** pull: conforming or not. */
  ok?: boolean;
  note?: string;
  photoIds?: string[];
  /** Machine it was made on: a step can change machine along the way. */
  machine?: string;
}

export function counts(entries: Entry[]) {
  const sum = (l: Entry[]) => l.reduce((n, e) => n + e.qty, 0);
  const waste = entries.filter((e) => e.kind === 'waste');
  const kind = (k: 'scrap' | 'reject') => waste.filter((e) => (WASTE.find((w) => w.id === e.reason)?.kind ?? 'reject') === k);
  return {
    good: sum(entries.filter((e) => e.kind === 'good')),
    scrap: sum(kind('scrap')),
    rejects: sum(kind('reject')),
    pulls: entries.filter((e) => e.kind === 'pull').length,
    rejectReasons: [...new Set(kind('reject').map((e) => WASTE.find((w) => w.id === e.reason)?.fr ?? 'Autre'))].join(', '),
  };
}

/** The waste recorded on a step, in words: one line per entry, for the nonconformity report. */
export const wasteText = (entries: Entry[], lang: 'fr' | 'en') =>
  entries.filter((e) => e.kind === 'waste').map((e) => {
    const w = WASTE.find((x) => x.id === e.reason);
    return `${w?.[lang] ?? (lang === 'fr' ? 'Rebut' : 'Waste')} : ${e.qty}${e.note ? ` — ${e.note}` : ''}`;
  }).join('\n');

/* ---------------- who works where ---------------- */

/** Machines known before BC's list is loaded; once BC has one under its own name (`match`), BC's is used. */
export const KNOWN_MACHINES: { center: string; name: string; match: RegExp }[] = [
  { center: 'Montage', name: 'Mario Mounter', match: /mario/i },
  { center: 'Montage', name: 'Blackline', match: /black\s?line/i },
  { center: 'Collage', name: 'Dynatec', match: /d[yi]na-?\s?te[ck]/i },
];
/** The machines of an area: those the catalog and the dossiers name, plus the known ones they do not. */
export function machinesIn(center: string, named: string[]): string[] {
  const known = KNOWN_MACHINES.filter((k) => k.center === center && !named.some((n) => k.match.test(n))).map((k) => k.name);
  return [...new Set([...named, ...known])].sort((a, b) => a.localeCompare(b));
}

export interface Place {
  center: string;
  machine: string;
}
export const placeName = (p: Place) => (p.machine ? `${p.machine} (${p.center})` : p.center);
export interface FloorPerson {
  id: string; // Imago user id
  centers: string[];
  /** Usual machine, and exceptions by day (YYYY-MM-DD). */
  usual?: Place;
  days?: Record<string, Place>;
}
export const placeFor = (p: FloorPerson | undefined, day: string): Place | undefined => p?.days?.[day] ?? p?.usual;

/* ---------------- another machine than planned ---------------- */

export const MOVE_REASONS: { id: string; fr: string; en: string }[] = [
  { id: 'down', fr: 'Machine en panne', en: 'Machine down' },
  { id: 'busy', fr: 'Machine occupée', en: 'Machine busy' },
  { id: 'quality', fr: 'Meilleure qualité', en: 'Better quality' },
  { id: 'faster', fr: 'Plus rapide', en: 'Faster' },
  { id: 'fit', fr: 'Format ou matériel ne convient pas', en: 'Size or material does not fit' },
  { id: 'process', fr: 'Procédé changé', en: 'Process changed' },
  { id: 'other', fr: 'Autre', en: 'Other' },
];
export const sameArea = (a: Place, b: Place) => a.center === b.center;
/** Another machine of the area is the operator's call; another area is another process, for a supervisor to confirm. */
export const needsOk = (from: Place, to: Place, supervisor: boolean) => !supervisor && !sameArea(from, to);

/** People at work go on with the new machine's make-ready; a break stays a break. */
export const stateAfterMove = (s: State): State => (s === 'break' || s === 'lunch' ? s : 'makeready');

/** Hours and counts of a step, machine by machine, in the order they were used. */
export function byMachine(cards: TimeCard[], entries: Entry[], now: number) {
  const names = [...new Set([...cards].sort((a, b) => a.events[0].at.localeCompare(b.events[0].at)).map((c) => c.machine))];
  for (const e of entries) if (e.machine !== undefined && !names.includes(e.machine)) names.push(e.machine);
  return names.map((machine, i) => ({
    machine,
    time: times(cards.filter((c) => c.machine === machine), now),
    // Counts recorded before machines were noted belong to the first one.
    count: counts(entries.filter((e) => (e.machine ?? names[0]) === names[i])),
  }));
}
/** One change of machine, with its reason. */
export interface Move {
  from: Place;
  to: Place;
  reason: string;
  note?: string;
  by: string;
  at: string;
  /** Another area: the supervisor who answered. */
  okBy?: string;
  refused?: boolean;
}

/** What the shop floor changes on a step of Projet: where it is done, and the changes asked for. Id: `stepId`. */
export interface StepState {
  id: string;
  place?: Place;
  moves?: Move[];
  /** Why Pull Sheets were missing when the step was finished. */
  missed?: string;
  ask?: Omit<Move, 'okBy' | 'refused'> & { userId: string };
}
export const stepId = (woId: string, opKey: string) => `${woId}|${opKey}`;

/** What a step's cards and counts say to its job card in Projet. Time already typed there by someone else is kept. */
export function toOpWork(old: OpWork, cards: TimeCard[], entries: Entry[], now: number): Partial<OpWork> {
  const t = times(cards, now);
  const c = counts(entries);
  const live = cards.filter(isOpen);
  const working = live.some((x) => ACTIVE.includes(stateOf(x) as State));
  const outside = Math.max(0, (old.spentH ?? 0) - (old.floor?.hours ?? 0));
  const first = [...live].sort((a, b) => STATES.indexOf(stateOf(a) as State) - STATES.indexOf(stateOf(b) as State))[0];
  const last = [...cards].sort((a, b) => a.events.at(-1)!.at.localeCompare(b.events.at(-1)!.at)).at(-1);
  return {
    spentH: outside + t.machine,
    startedAt: working ? new Date(now).toISOString() : undefined,
    ...(cards.length ? { crew: live.length ? live.reduce((n, x) => n + x.crew, 0) : t.crew } : {}),
    ...(entries.some((e) => e.kind === 'waste') || old.floor ? { rejects: c.scrap + c.rejects } : {}),
    floor: { state: first ? stateOf(first) : 'stop', machine: (first ?? last)?.machine ?? '', by: live.map((x) => x.name).join(', '), good: c.good, hours: t.machine },
  };
}
