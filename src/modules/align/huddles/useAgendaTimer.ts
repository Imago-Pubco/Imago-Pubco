import { useCallback, useEffect, useMemo, useState } from 'react';
import { cleanRich, hasRichContent, isRichHtml } from '@/components/richtext/sanitize';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import type { AlignHuddle, HuddleWeek } from '../schemas';
import { decorateAgenda, ownersAgenda, parseAgenda, sectionAgenda, type AgendaItem } from './agenda';

/** The agenda shown for a huddle and a week: this week's text; else the latest earlier week's; else the huddle's own. */
export function pickAgenda(huddle: AlignHuddle, week: string, weeks: HuddleWeek[], weekId: string) {
  const current = weeks.find((w) => w.id === weekId);
  const earlier = weeks
    .filter((w) => w.huddleId === huddle.id && w.weekStart < week && hasRichContent(w.description))
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart))[0];
  const shown: { text: string; source: 'week' | 'carried' | 'huddle' | 'none'; from?: string } =
    current && hasRichContent(current.description)
      ? { text: current.description, source: 'week' }
      : earlier
        ? { text: earlier.description, source: 'carried', from: earlier.weekStart }
        : hasRichContent(huddle.description)
          ? { text: huddle.description, source: 'huddle' }
          : { text: '', source: 'none' };
  return { current, shown };
}

/** Every user's name by id (for the person responsible of agenda lines). */
export function useUserNames(): Map<string, string> {
  const { rows } = useCollection(users);
  return useMemo(() => new Map(rows.map((u): [string, string] => [u.id, u.displayName])), [rows]);
}

/** The people offered as responsible for an agenda line: the huddle's members and owner, by name. */
export function useHuddlePeople(huddle: AlignHuddle, names: Map<string, string>) {
  return useMemo(
    () =>
      [...new Set([...huddle.memberIds, ...(huddle.ownerId ? [huddle.ownerId] : [])])]
        .filter((id) => names.has(id))
        .map((id) => ({ id, name: names.get(id)! }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [huddle, names],
  );
}

/** Cleaned agenda HTML, its timed items, and the HTML as shown (time chips, people responsible, sections that open and close). */
export function useAgendaView(text: string, names?: Map<string, string>, memberHref?: (id: string) => string) {
  const rich = isRichHtml(text);
  const clean = useMemo(() => (rich ? cleanRich(text) : ''), [rich, text]);
  const items = useMemo(() => (clean ? parseAgenda(clean) : []), [clean]);
  const decorated = useMemo(() => {
    if (!clean) return '';
    const timed = items.length ? decorateAgenda(clean) : clean;
    return sectionAgenda(names ? ownersAgenda(timed, (id) => names.get(id) ?? null, memberHref) : timed);
  }, [clean, items.length, names, memberHref]);
  return { clean, items, decorated };
}

export const agendaTimerKey = (huddleId: string, week: string) => `agendaTimer:${huddleId}:${week}`;

/** Timer state, kept for the browser tab (sessionStorage): it keeps running while people open member pages. */
interface TimerState {
  index: number;
  elapsed: number[]; // ms spent on each item, not counting the running stretch
  since: number | null; // when the running stretch started (null = paused / not started)
  started: boolean;
}

const EVENT = 'imago:agenda-timer';
const fresh = (n: number): TimerState => ({ index: 0, elapsed: Array(n).fill(0), since: null, started: false });

function load(key: string, n: number): TimerState {
  try {
    const s = JSON.parse(sessionStorage.getItem(key) ?? 'null') as TimerState | null;
    if (s && Array.isArray(s.elapsed)) {
      const elapsed = Array.from({ length: n }, (_, i) => Number(s.elapsed[i]) || 0);
      return { index: Math.min(Math.max(0, s.index | 0), Math.max(0, n - 1)), elapsed, since: s.since ?? null, started: !!s.started };
    }
  } catch {
    /* ignore */
  }
  return fresh(n);
}

/**
 * The agenda timer, shared by every place that shows it (the full dial and the small bar at the top): each change is
 * saved for the tab and announced, so two views of the same huddle and week stay in step.
 */
export function useAgendaTimer(items: AgendaItem[], storageKey: string, lang: string) {
  const n = items.length;
  const [st, setSt] = useState<TimerState>(() => load(storageKey, n));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => setSt(load(storageKey, n)), [storageKey, n]);
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent<string>).detail === storageKey) setSt(load(storageKey, n));
    };
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, [storageKey, n]);
  useEffect(() => {
    if (st.since === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [st.since]);

  /** Change the state, save it and tell the other views. */
  const update = useCallback(
    (fn: (s: TimerState) => TimerState) => {
      const next = fn(load(storageKey, n));
      sessionStorage.setItem(storageKey, JSON.stringify(next));
      setSt(next);
      window.dispatchEvent(new CustomEvent(EVENT, { detail: storageKey }));
    },
    [storageKey, n],
  );

  const running = st.since !== null;
  const spent = (i: number) => (st.elapsed[i] ?? 0) + (i === st.index && st.since !== null ? Math.max(0, now - st.since) : 0);
  const cur = items[st.index];
  const allotted = (cur?.minutes ?? 0) * 60000;
  const left = allotted - spent(st.index);
  const over = left < 0;
  const frac = allotted ? Math.max(0, Math.min(1, left / allotted)) : 0;
  const totalMin = items.reduce((s, x) => s + x.minutes, 0);
  const totalUsed = items.reduce((s, _, i) => s + spent(i), 0);
  // Planned end: what is left of the current item (at least 0) plus the following items' times.
  const restMs = Math.max(0, left) + items.slice(st.index + 1).reduce((s, x) => s + x.minutes * 60000, 0);
  const endAt = new Date((running ? now : Date.now()) + restMs).toLocaleTimeString(lang === 'fr' ? 'fr-CA' : 'en-CA', { hour: '2-digit', minute: '2-digit' });

  const stamp = (s: TimerState, at: number): TimerState => {
    if (s.since === null) return s;
    const elapsed = [...s.elapsed];
    elapsed[s.index] = (elapsed[s.index] ?? 0) + Math.max(0, at - s.since);
    return { ...s, elapsed, since: at };
  };
  const start = () => {
    const at = Date.now();
    setNow(at);
    update((s) => ({ ...s, since: at, started: true }));
  };
  const pause = () => {
    const at = Date.now();
    update((s) => ({ ...stamp(s, at), since: null }));
  };
  const goTo = (i: number) => {
    const at = Date.now();
    setNow(at);
    update((s) => {
      const base = stamp(s, at);
      return { ...base, index: i, since: base.since === null ? null : at };
    });
  };
  const next = () => {
    if (st.index < n - 1) goTo(st.index + 1);
    else pause();
  };
  const reset = () => update(() => fresh(n));

  return { index: st.index, started: st.started, running, spent, cur, left, over, frac, totalMin, totalUsed, endAt, start, pause, goTo, next, reset };
}
