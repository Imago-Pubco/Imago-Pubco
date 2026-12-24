/** End of a job: each step as estimated against what the shop floor did, and where they differ. Pure. */
import { byMachine, counts, isOpen, times, type Entry, type TimeCard } from './model.ts';
import type { FloorStep } from './steps.ts';
import { pullsFor } from '../workorders/pullSheets.ts';

export type LineId = 'hours' | 'makeready' | 'good' | 'waste' | 'pulls' | 'cost';
export interface Line {
  id: LineId;
  /** undefined: the estimate does not say, or nothing tells what was really done. */
  est?: number;
  real?: number;
  diff?: number;
  /** The difference goes the wrong way. */
  bad: boolean;
}
export interface Stop {
  kind: 'down' | 'wait';
  hours: number;
  note?: string;
  machine: string;
}
export interface StepAnalysis {
  x: FloorStep;
  done: boolean;
  /** Something was recorded, on the shop floor or on the job card of Projet. */
  touched: boolean;
  /** Machines that did the work, in order; the current one while nothing says so. */
  machines: string[];
  machineChanged: boolean;
  lines: Line[];
  stops: Stop[];
  labour: number;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
const more: LineId[] = ['hours', 'makeready', 'waste', 'cost'];
function line(id: LineId, est: number | undefined, real: number | undefined): Line {
  const diff = est === undefined || real === undefined ? undefined : near(est, real) ? 0 : real - est;
  return { id, est, real, diff, bad: !!diff && (more.includes(id) ? diff > 0 : diff < 0) };
}

/** `rateOf`: a machine's cost per hour; absent when the reader may not see costs. */
export function analyseStep(x: FloorStep, allCards: TimeCard[], allEntries: Entry[], now: number, rateOf?: (machine: string) => number | undefined): StepAnalysis {
  const own = (r: { woId: string; opKey: string }) => r.woId === x.wo.id && r.opKey === x.key;
  const cards = allCards.filter(own);
  const entries = allEntries.filter(own);
  const t = times(cards, now);
  const c = counts(entries);
  const per = byMachine(cards, entries, now);
  const done = x.status === 'done';
  const touched = done || cards.length > 0 || entries.length > 0 || (x.work.spentH ?? 0) > 0;
  // Hours typed on the job card in Projet count too: `spentH` holds both.
  const typed = Math.max(0, (x.work.spentH ?? 0) - (x.work.floor?.hours ?? 0));
  const worked = cards.length > 0 || typed > 0;
  const hours = worked ? t.machine + typed : undefined;
  const counted = entries.some((e) => e.kind !== 'pull');
  const waste = counted ? c.scrap + c.rejects : x.work.rejects;
  const names = per.map((m) => m.machine).filter(Boolean);
  const machines = names.length ? names : x.place.machine ? [x.place.machine] : [];
  const estRate = rateOf?.(x.planned.machine);
  const rates = per.map((m) => (m.time.machine ? rateOf?.(m.machine) : 0));
  const typedRate = typed ? rateOf?.(x.place.machine) : 0;
  const real = rateOf && hours !== undefined && !rates.includes(undefined) && typedRate !== undefined ? per.reduce((n, m, i) => n + m.time.machine * (rates[i] ?? 0), typed * typedRate) : undefined;
  const stops = cards.flatMap((k) => k.events.flatMap((e, i): Stop[] => {
    if (e.s !== 'down' && e.s !== 'wait') return [];
    const to = k.events[i + 1] ? Date.parse(k.events[i + 1].at) : isOpen(k) ? now : Date.parse(e.at);
    return [{ kind: e.s, hours: Math.max(0, to - Date.parse(e.at)) / 36e5, machine: k.machine || k.center, ...(e.note ? { note: e.note } : {}) }];
  }));
  const est = x.hours > 0 ? x.hours : undefined;
  return {
    x, done, touched, machines,
    machineChanged: !!x.planned.machine && machines.some((m) => m !== x.planned.machine),
    lines: [
      line('hours', est, hours),
      line('makeready', x.makeready, cards.length ? t.by.makeready : undefined),
      line('good', x.target, counted ? c.good : undefined),
      line('waste', x.op.detail ? x.allowance : undefined, waste),
      ...(x.pull || c.pulls ? [line('pulls', x.pull ? pullsFor(x.pull, counted ? c.good + (waste ?? 0) : x.qtyIn) : undefined, touched ? c.pulls : undefined)] : []),
      ...(rateOf ? [line('cost', est && estRate ? est * estRate : undefined, real)] : []),
    ],
    stops, labour: t.labour,
  };
}

/** Adds one line over the finished steps that have both figures; `missing` counts finished steps left out. */
export function total(steps: StepAnalysis[], id: LineId) {
  const all = steps.filter((s) => s.done).map((s) => s.lines.find((l) => l.id === id));
  const both = all.filter((l): l is Line => l?.diff !== undefined);
  const est = both.reduce((n, l) => n + l.est!, 0);
  const real = both.reduce((n, l) => n + l.real!, 0);
  return { ...line(id, est, real), missing: all.length - both.length, count: both.length };
}
