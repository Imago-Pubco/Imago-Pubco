import { collection } from '@/data/db';
import { applyOpWork } from '../workorders/OperationsTable';
import { changeWorkOrder, workOrders } from '../workorders/stores';
import type { WorkOrder } from '../workorders/types';
import { uploadPhoto } from '../nonconformity/stores';
import { MOVE_REASONS, isOpen, openCard, placeName, stateAfterMove, stateOf, stepId, toOpWork, type Entry, type FloorPerson, type Move, type Place, type State, type StepState, type TimeCard } from './model';
import type { FloorStep } from './steps';

export const cards = collection<TimeCard>('dev.floorCards');
export const entries = collection<Entry>('dev.floorEntries');
export const people = collection<FloorPerson>('dev.floorPeople');
export const stepStates = collection<StepState>('dev.floorSteps');

export interface Worker {
  id: string;
  name: string;
}
type Ref = { woId: string; opKey: string };
const same = (a: Ref) => (b: Ref) => a.woId === b.woId && a.opKey === b.opKey;

/** Adds up a step's cards and counts and writes them on its job card in Projet (the file is read again first: someone else may have changed it). */
export async function sync(r: Ref, w: Worker, opt: { done?: boolean; note?: string; text?: string } = {}) {
  const wo = await workOrders.get(r.woId);
  if (!wo) throw new Error('Dossier introuvable / Docket not found');
  const [c, e] = [(await cards.list()).filter(same(r)), (await entries.list()).filter(same(r))];
  const state = wo.fileState ?? { printed: [], done: [], ordered: [] };
  const old = state.opWork?.[r.opKey] ?? {};
  const work = { ...toOpWork(old, c, e, Date.now()), ...(opt.done ? { finishedAt: new Date().toISOString() } : {}), ...(opt.note ? { note: [old.note, `${w.name} : ${opt.note}`].filter(Boolean).join('\n') } : {}) };
  const patch: Partial<WorkOrder> = { fileState: applyOpWork(state, r.opKey, work, opt.done ? true : undefined) };
  const launch = c.length > 0 && (wo.status === 'new' || wo.status === 'planned');
  if (launch) patch.status = 'in_progress';
  await changeWorkOrder(wo, patch, w.id, [launch && 'Lancé en production (Prod Floor)', opt.text && `Prod Floor : ${opt.text}`].filter(Boolean).join(' · ') || undefined);
}

export async function setState(card: TimeCard, s: State | 'stop', w: Worker, note?: string) {
  const before = stateOf(card);
  if (before === s) return;
  await cards.update(card.id, { events: [...card.events, { s, at: new Date().toISOString(), ...(note ? { note } : {}) }] });
  const where = card.machine || card.center;
  await sync(card, w, { text: s === 'down' ? `bris de machine, ${where}${note ? ` : ${note}` : ''}` : before === 'down' ? `fin du bris, ${where}` : undefined });
}

/** Starts (or resumes) someone on a step. A person is on one step at a time: the card they had open stops. */
export async function startOn(x: FloorStep, w: Worker, place: Place, s: State) {
  const wo = await workOrders.get(x.wo.id);
  if (!wo || wo.status === 'hold' || wo.status === 'cancelled') throw new Error('Dossier en attente ou annulé / Docket on hold or cancelled');
  const other = openCard(await cards.list(), w.id);
  if (other) await setState(other, 'stop', w);
  await cards.insert({ woId: x.wo.id, opKey: x.key, userId: w.id, name: w.name, center: place.center, machine: place.machine, crew: 1, events: [{ s, at: new Date().toISOString() }] });
  await sync({ woId: x.wo.id, opKey: x.key }, w);
}

/** The number of people changes: a new card starts in the same state, so the hours before keep their own count. */
export async function setCrew(card: TimeCard, crew: number, w: Worker) {
  const s = stateOf(card);
  if (s === 'stop' || crew < 1 || crew === card.crew) return;
  const at = new Date().toISOString();
  await cards.update(card.id, { events: [...card.events, { s: 'stop', at }] });
  const { id: _id, ...rest } = card;
  await cards.insert({ ...rest, crew, events: [{ s, at }] });
  await sync(card, w);
}

export async function addEntry(e: Omit<Entry, 'id' | 'at' | 'by' | 'userId' | 'photoIds'>, w: Worker, photos: File[] = []) {
  const photoIds: string[] = [];
  for (const p of photos) photoIds.push((await uploadPhoto(p)).id);
  await entries.insert({ ...e, at: new Date().toISOString(), by: w.name, userId: w.id, ...(photoIds.length ? { photoIds } : {}) });
  await sync(e, w);
}
export async function removeEntry(e: Entry, w: Worker) {
  await entries.remove(e.id);
  await sync(e, w);
}

/** The step is finished: everyone's time on it stops, then it is ticked in Projet. */
export async function finish(x: FloorStep, w: Worker, note: string, missed = '') {
  const r = { woId: x.wo.id, opKey: x.key };
  const at = new Date().toISOString();
  for (const c of (await cards.list()).filter((c) => same(r)(c) && isOpen(c))) await cards.update(c.id, { events: [...c.events, { s: 'stop', at }] });
  if (x.state?.ask || missed) await saveStep(x.id, { ask: undefined, ...(missed ? { missed } : {}) });
  await sync(r, w, { done: true, note, text: `${x.op.label} terminée${missed && ` · ${missed}`}` });
}

async function saveStep(id: string, patch: Partial<StepState>) {
  // null, not undefined: JSON drops undefined, and the server would keep the old value.
  const clean = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === undefined ? null : v])) as Partial<StepState>;
  if (await stepStates.get(id)) await stepStates.update(id, clean);
  else await stepStates.insert({ ...clean, id });
}

/** The planner names the machine of a step not started yet. Kept on the docket, beside the estimate's. */
export async function planMachine(x: FloorStep, to: Place, reason: string, w: Worker) {
  if ((await cards.list()).some(same({ woId: x.wo.id, opKey: x.key }))) throw new Error('Étape déjà commencée : changez la machine sur la carte / Step already started: change the machine on the job card');
  const wo = await workOrders.get(x.wo.id);
  if (!wo) throw new Error('Dossier introuvable / Docket not found');
  const state = wo.fileState ?? { printed: [], done: [], ordered: [] };
  const why = MOVE_REASONS.find((r) => r.id === reason)?.fr;
  await changeWorkOrder(wo, { fileState: { ...state, opMachines: { ...state.opMachines, [x.key]: { ...to, by: w.name, at: new Date().toISOString(), ...(reason ? { reason } : {}) } } } }, w.id, `Machine — ${x.op.label} : ${placeName(to)}${why ? ` (${why})` : ''}`);
}

type Why = { reason: string; note?: string };

/** The step goes on on another machine. The time so far stays on the old one; open cards stop there and start on the new one. */
export async function moveStep(x: FloorStep, to: Place, why: Why, w: Worker, asked?: { by: string; okBy: string }) {
  const r = { woId: x.wo.id, opKey: x.key };
  const at = new Date().toISOString();
  for (const c of (await cards.list()).filter((c) => same(r)(c) && isOpen(c))) {
    const s = stateOf(c) as State;
    await cards.update(c.id, { events: [...c.events, { s: 'stop', at }] });
    const { id: _id, ...rest } = c;
    await cards.insert({ ...rest, ...to, events: [{ s: stateAfterMove(s), at }] });
  }
  const move: Move = { from: x.place, to, ...why, by: asked?.by ?? w.name, at, ...(asked ? { okBy: asked.okBy } : {}) };
  const saved = await stepStates.get(stepId(r.woId, r.opKey));
  await saveStep(x.id, { place: to, moves: [...(saved?.moves ?? []), move], ask: undefined });
  await sync(r, w, { text: `${x.op.label}, ${placeName(x.place)} → ${placeName(to)}` });
}
export const askMove = (x: FloorStep, to: Place, why: Why, w: Worker) => saveStep(x.id, { ask: { from: x.place, to, ...why, by: w.name, userId: w.id, at: new Date().toISOString() } });
export async function answerMove(x: FloorStep, how: 'ok' | 'no' | 'cancel', w: Worker) {
  const ask = (await stepStates.get(x.id))?.ask;
  if (!ask) return;
  const { userId: _u, ...m } = ask;
  if (how === 'ok') return moveStep(x, m.to, { reason: m.reason, ...(m.note ? { note: m.note } : {}) }, w, { by: m.by, okBy: w.name });
  await saveStep(x.id, { ask: undefined, ...(how === 'no' ? { moves: [...(x.state?.moves ?? []), { ...m, okBy: w.name, refused: true }] } : {}) });
}
