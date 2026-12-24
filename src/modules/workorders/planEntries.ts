/**
 * What the planning calendar plans: the tasks of the open production files and, for the files built from an estimate, each
 * operation of the estimate (a step with its planned hours, put on a day from the calendar). Each entry also knows its
 * department and its work centre, so the same entries can be laid out by project, by department or by work centre.
 */
import type { OperationDef, WorkCentre } from '@/modules/estimating/types';
import { columnOf } from './stepMatrix';
import { stepsOf, type EstimateFile, type FileStep } from './fromEstimate';
import type { Department, WorkOrder, WorkOrderTask } from './types';

export interface PlanEntry {
  wo: WorkOrder;
  /** A task of the file, or (id `op:<key>`) an operation of its estimate dressed as one. */
  task: WorkOrderTask;
  /** Name of the work centre ('' when none is found). */
  centre: string;
  dept: Department;
  /** Planned hours (0 when unknown). */
  hours: number;
  isStep: boolean;
}

export const isStepId = (taskId: string) => taskId.startsWith('op:');

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Department of a kind of work (the columns of the tracking matrix). */
const DEPT_OF_COLUMN: Record<string, Department> = {
  purchase: 'other', design: 'prepress', graphics: 'prepress', primer: 'printing', print: 'printing', varnish: 'finishing', lamination: 'finishing',
  uv: 'finishing', foil: 'finishing', diecut: 'diecutting', gluing: 'assembly', mactac: 'finishing', blister: 'finishing', assembly: 'assembly', other: 'other',
};

export function deptOfStep(s: FileStep): Department {
  if (/exp[ée]dition|livraison|transport|ramassage/i.test(s.label)) return 'shipping';
  return DEPT_OF_COLUMN[columnOf(s)] ?? 'other';
}

/** Finds the work centre of an operation: by its catalog id, else by a name (centre, machine or operation) found in the text. */
export function centreFinder(centres: WorkCentre[], defs: OperationDef[]) {
  const active = centres.filter((c) => c.active !== false);
  const names = active.map((c) => ({
    centre: c.name,
    ops: new Set(c.operationIds),
    words: [c.name, ...c.equipment, ...defs.filter((d) => c.operationIds.includes(d.id)).map((d) => d.name)].map(fold).filter((w) => w.length >= 4),
  }));
  return (text: string, defId?: string): string => {
    if (defId) {
      const hit = names.find((n) => n.ops.has(defId));
      if (hit) return hit.centre;
    }
    const f = fold(text);
    // A centre named "Impression numérique" also runs a step called "Impression".
    return names.find((n) => n.words.some((w) => f.includes(w) || (f.length >= 5 && w.includes(f))))?.centre ?? '';
  };
}

export interface PlanContext {
  fileOf: (wo: WorkOrder) => EstimateFile | null;
  centreOf: (text: string, defId?: string) => string;
}

export function buildEntries(open: WorkOrder[], ctx: PlanContext): PlanEntry[] {
  const out: PlanEntry[] = [];
  for (const wo of open) {
    for (const task of wo.tasks) {
      out.push({ wo, task, centre: ctx.centreOf(task.title), dept: task.department, hours: task.hours ?? 0, isStep: false });
    }
    const file = ctx.fileOf(wo);
    const { steps, fromEstimate } = stepsOf(wo, file);
    if (!fromEstimate) continue;
    for (const s of steps) {
      const w = wo.fileState?.opWork?.[s.key];
      const planned = wo.fileState?.opMachines?.[s.key]?.machine;
      const started = !!w?.startedAt || (w?.spentH ?? 0) > 0;
      const task: WorkOrderTask = {
        id: `op:${s.key}`,
        title: s.label,
        department: deptOfStep(s),
        assigneeId: '',
        status: s.done ? 'done' : started ? 'doing' : 'todo',
        dueAt: wo.fileState?.opDates?.[s.key],
        hours: s.hours,
      };
      out.push({ wo, task, centre: (planned && ctx.centreOf(planned)) || ctx.centreOf(s.label, s.defId), dept: task.department, hours: s.hours ?? 0, isStep: true });
    }
  }
  return out;
}
