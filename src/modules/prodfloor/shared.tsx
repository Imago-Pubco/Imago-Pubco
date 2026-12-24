import { useEffect, useMemo, useState } from 'react';
import { Coffee, Hourglass, Play, Settings2, Square, Utensils, Wrench, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/db';
import { ensureCatalogs, itemsOf } from '../estimating/items';
import { machineOf } from '../estimating/machine';
import { ensureEstimatingSeeded, estClients, estOperations, estPresses, estimates, materials } from '../estimating/stores';
import { useEstSettings } from '../estimating/ui';
import { photoUrl } from '../nonconformity/stores';
import { estimateFile, itemOfOrder, orderOps } from '../workorders/fromEstimate';
import { workOrders } from '../workorders/stores';
import { AREAS, guessCenter, isCoating } from './areas';
import { KNOWN_MACHINES, machinesIn, type State } from './model';
import { isLive, pressFor, stepsOfFile, type FloorStep } from './steps';
import { cards, entries, people, stepStates } from './stores';

export const PATH = '/prod-floor';
export const cardPath = (woId: string, opKey: string) => `${PATH}/carte/${encodeURIComponent(woId)}/${encodeURIComponent(opKey)}`;

export const STATE_UI: Record<State | 'stop', { fr: string; en: string; icon: LucideIcon; cls: string }> = {
  makeready: { fr: 'Mise en train', en: 'Make-ready', icon: Settings2, cls: 'pfl-makeready' },
  run: { fr: 'Production', en: 'Production', icon: Play, cls: 'pfl-run' },
  break: { fr: 'Pause', en: 'Break', icon: Coffee, cls: 'pfl-break' },
  lunch: { fr: 'Dîner', en: 'Lunch', icon: Utensils, cls: 'pfl-break' },
  down: { fr: 'Bris de machine', en: 'Breakdown', icon: Wrench, cls: 'pfl-down' },
  wait: { fr: 'En attente', en: 'Waiting', icon: Hourglass, cls: 'pfl-wait' },
  stop: { fr: 'Arrêté', en: 'Stopped', icon: Square, cls: 'pfl-stop' },
};

/** The time now, refreshed every second while something is running. */
export function useNow(live: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!live) return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [live]);
  return now;
}

/** Local day, YYYY-MM-DD. */
export const today = () => new Date().toLocaleDateString('en-CA');
export function moveDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00`);
  do d.setDate(d.getDate() + n);
  while (d.getDay() % 6 === 0);
  return d.toLocaleDateString('en-CA');
}

/** Projet's live files (or the one asked for, even finished) read as steps, with the cards, counts, assignments and machines, plus the signed-in person. */
export function useFloor(woId?: string) {
  const { user, can } = useAuth();
  const wos = useCollection(workOrders);
  const ests = useCollection(estimates);
  const mats = useCollection(materials);
  const clients = useCollection(estClients);
  const defs = useCollection(estOperations);
  const prs = useCollection(estPresses);
  const settings = useEstSettings();
  const c = useCollection(cards);
  const e = useCollection(entries);
  const ppl = useCollection(people);
  const st = useCollection(stepStates);
  useEffect(() => {
    void ensureEstimatingSeeded().then(ensureCatalogs);
  }, []);
  const machines = useMemo(() => {
    const seen = new Map<string, { name: string; area: string; rate?: number }>();
    for (const d of defs.rows) {
      const name = machineOf(d);
      if (!name || d.active === false || d.kind === 'external' || seen.has(name)) continue;
      const own = guessCenter(name);
      seen.set(name, { name, area: own === 'Autre' ? guessCenter(`${d.name} ${d.family}`) : own, rate: d.costRate });
    }
    // The estimate's list of presses, for those the operations do not name.
    const known = new Set([...seen.keys()].map((n) => n.toLowerCase()));
    for (const p of prs.rows) if (p.name && !known.has(p.name.toLowerCase())) seen.set(p.name, { name: p.name, area: 'Impression' });
    return [...seen.values()];
  }, [defs.rows, prs.rows]);
  const steps = useMemo(() => {
    const machineById = new Map(defs.rows.map((d) => [d.id, machineOf(d)]));
    const tec = machines.find((m) => /tec\s?h?\s?-?light/i.test(m.name))?.name ?? '';
    const presses = new Map(prs.rows.map((p) => [p.id, p.name]));
    const states = new Map(st.rows.map((x) => [x.id, x]));
    return wos.rows.filter((wo) => (woId ? wo.id === woId : isLive(wo))).flatMap((wo) => {
      const est = ests.rows.find((x) => x.id === wo.estimateId);
      if (!est) return [];
      const file = estimateFile(est, { materials: mats.rows, settings, clients: clients.rows });
      const item = itemOfOrder(file, wo);
      const comps = itemsOf(est).find((i) => i.id === item?.id)?.components ?? [];
      return item ? stepsOfFile(wo, item, orderOps(item.ops, wo.fileState?.opOrder), (o) => machineById.get(o.defId ?? '') || (isCoating(o.label) ? tec : pressFor(o, comps, presses)), states) : [];
    });
  }, [wos.rows, ests.rows, mats.rows, clients.rows, defs.rows, prs.rows, settings, st.rows, machines, woId]);
  const centers = useMemo(() => {
    const used = new Set([...steps.map((x) => x.place.center), ...machines.map((m) => m.area), ...KNOWN_MACHINES.map((k) => k.center)]);
    return AREAS.filter((a) => used.has(a));
  }, [steps, machines]);
  const machinesOf = (center: string) => machinesIn(center, [...machines.filter((m) => m.area === center).map((m) => m.name), ...steps.filter((x) => x.place.center === center && x.place.machine).map((x) => x.place.machine)]);
  return {
    steps, centers, machinesOf,
    /** Nobody has said on which machine: not the estimate, not the planner, not the shop floor. */
    needsMachine: (x: FloorStep) => !x.place.machine && x.status !== 'done' && machinesOf(x.place.center).length > 0 && !c.rows.some((k) => k.woId === x.wo.id && k.opKey === x.key),
    rateOf: (name: string) => machines.find((m) => m.name.toLowerCase() === name.toLowerCase())?.rate || undefined,
    me: { id: user?.id ?? '', name: user?.displayName ?? '' }, supervisor: can('floor.supervise'),
    cards: c.rows, entries: e.rows, people: ppl.rows,
    loading: wos.loading || ests.loading,
  };
}
export type Floor = ReturnType<typeof useFloor>;

export function Photo({ id, alt }: { id: string; alt: string }) {
  const url = photoUrl(id);
  return url ? <a href={url} target="_blank" rel="noreferrer"><img className="pfl-photo" src={url} alt={alt} /></a> : null;
}

/** What a step counts. */
export const UNIT: Record<'sheets' | 'pieces', [string, string]> = { sheets: ['FE', 'SH'], pieces: ['UN', 'UN'] };
