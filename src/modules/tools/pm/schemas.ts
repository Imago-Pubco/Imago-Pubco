/**
 * Data model of Tools → Gestion de projet (project management, time tracking and job costing, modelled on what
 * FunctionFox offers: client > project > task, time booked on tasks, budgets vs actuals, availability, reports).
 * Zod schemas: the server validates every write against them (strict: unknown fields are refused) and stamps
 * createdBy/createdAt/updatedBy/updatedAt itself. The screens' types are derived from them.
 */
import { z } from 'zod';
import type { MailSource } from '../../workspace/model';

const id = z.string().min(1).max(100);
const ref = id.nullable();
/** A real calendar date (2026-02-31 is refused). */
const realDate = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y <= 2100 && x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(realDate, 'invalid date');
/** A date or empty (= not set). */
const optDate = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).refine((v) => v === '' || realDate(v), 'invalid date');
const unique = <T>(xs: T[]) => new Set(xs).size === xs.length;
const txt = (max: number) => z.string().max(max);
const money = z.number().finite().min(0).max(100_000_000);
const hours = z.number().finite().min(0).max(100_000);

const stamps = {
  createdBy: z.string().max(100).optional(),
  createdAt: z.string().max(40).optional(),
  updatedBy: z.string().max(100).optional(),
  updatedAt: z.string().max(40).optional(),
};

export const PROJECT_STATUS = ['planning', 'active', 'onhold', 'completed', 'archived'] as const;
export const BILLING_TYPES = ['hourly', 'fixed', 'retainer', 'internal'] as const;
export const TASK_STATUS = ['todo', 'doing', 'review', 'done'] as const;
export const TASK_PRIORITY = ['low', 'normal', 'high', 'urgent'] as const;
export const TASK_NATURE = ['action', 'commitment', 'waiting'] as const;
export const ENTRY_STATUS = ['draft', 'submitted', 'approved', 'rejected'] as const;
export const TIME_OFF_TYPES = ['vacation', 'sick', 'holiday', 'other'] as const;

/** A customer (or an internal department). */
export const ClientSchema = z.strictObject({
  id,
  name: z.string().min(1).max(120),
  contact: txt(120),
  email: txt(200),
  phone: txt(40),
  notes: txt(4000),
  archived: z.boolean(),
  ...stamps,
});

/** A project (a job): belongs to a client, has a manager, a budget and members. */
export const ProjectSchema = z.strictObject({
  id,
  /** Short job number shown everywhere, e.g. "P-2026-014". */
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(160),
  clientId: ref,
  managerId: ref,
  status: z.enum(PROJECT_STATUS),
  billing: z.enum(BILLING_TYPES),
  /** Budgets: hours and/or money (null = none). For `fixed` billing budgetAmount is the fee. */
  budgetHours: hours.nullable(),
  budgetAmount: money.nullable(),
  /** Alert when this share (%) of a budget is used. */
  alertPct: z.number().int().min(1).max(200),
  startDate: optDate,
  endDate: optDate,
  description: txt(4000),
  /** A hex colour only: it ends up in CSS. */
  color: z.string().regex(/^(#[0-9a-fA-F]{3,8})?$/),
  /** People who can book time on it (the manager and managers of the module always can). */
  memberIds: z.array(id).max(300).refine(unique, 'duplicates'),
  /** Nobody can book time while it is closed to time. */
  closedToTime: z.boolean(),
  ...stamps,
});

/** How often a task comes back. The next one is created when this one is completed. */
export const RecurrenceSchema = z.strictObject({
  unit: z.enum(['day', 'weekday', 'week', 'month', 'year']),
  every: z.number().int().min(1).max(52),
  /** Last possible due date ('' = no end). */
  until: optDate,
  /** Date the series is counted from: postponing one occurrence does not move the others. Set by the server. */
  anchor: optDate.optional(),
});

/**
 * A task, the only one in Imago (src/modules/tasks): with a project it is also a service on which time is booked
 * (rate = billing rate per hour, 0 = non-billable); without one it is seen only by the people concerned (server/tasks.ts).
 */
export const PmTaskSchema = z.strictObject({
  id,
  projectId: ref,
  name: z.string().min(1).max(200),
  description: txt(4000),
  assigneeIds: z.array(id).max(50).refine(unique, 'duplicates'),
  status: z.enum(TASK_STATUS),
  priority: z.enum(TASK_PRIORITY),
  startDate: optDate,
  dueDate: optDate,
  estimateHours: hours.nullable(),
  rate: money,
  /** Gantt: this task starts after that one (same project). */
  dependsOnId: ref,
  /** CRM: the account (est.clients) and the opportunity (sales.requests) it is about. */
  accountId: ref.optional(),
  requestId: ref.optional(),
  contactId: ref.optional(),
  quoteId: ref.optional(),
  estimateId: ref.optional(),
  workOrderId: ref.optional(),
  /** What it is for the people assigned: something to do (absent), a promise they made, or an answer they wait for. */
  nature: z.enum(TASK_NATURE).optional(),
  /** Who the promise was made to, or who must answer. */
  counterpart: txt(200).optional(),
  /** Exact moments (UTC) when the people assigned are reminded. */
  reminders: z.array(z.iso.datetime()).max(5).optional(),
  recurrence: RecurrenceSchema.nullable().optional(),
  /** The recommendation it came from: written by the server only. */
  recommendationId: id.optional(),
  order: z.number().int().min(0).max(100000),
  ...stamps,
});

/**
 * Time booked by one person on one project (and optionally a task) for a day. billable and rate are set by the
 * server from the task's rate when the entry is created or its task changes; status moves draft -> submitted ->
 * approved/rejected (only approvers approve or reject; approved entries are locked).
 */
export const TimeEntrySchema = z.strictObject({
  id,
  userId: id,
  projectId: id,
  taskId: ref,
  date,
  hours: z.number().finite().gt(0).max(24),
  note: txt(1000),
  billable: z.boolean(),
  rate: money,
  status: z.enum(ENTRY_STATUS),
  /** Why it was rejected (written by the approver). */
  reviewNote: txt(500),
  reviewedBy: z.string().max(100).optional(),
  reviewedAt: z.string().max(40).optional(),
  ...stamps,
});

/** An external cost on a project: cost = what we pay, fee = cost + markup = what we bill. */
export const ExpenseSchema = z.strictObject({
  id,
  projectId: id,
  date,
  description: z.string().min(1).max(300),
  vendor: txt(120),
  cost: money,
  markupPct: z.number().finite().min(0).max(1000),
  billable: z.boolean(),
  ...stamps,
});

/** Weekly capacity of a person (shown in the availability view). Not confidential. */
export const StaffSchema = z.strictObject({
  /** = the user's id */
  id,
  title: txt(120),
  weeklyHours: z.number().finite().min(0).max(100),
  /** Weekdays worked, 1 = Monday .. 7 = Sunday. */
  workDays: z.array(z.number().int().min(1).max(7)).max(7).refine(unique, 'duplicates'),
  ...stamps,
});

/** What a person costs per hour: confidential, readable only with the reports permission. id = the user's id. */
export const RateSchema = z.strictObject({
  id,
  costRate: money,
  ...stamps,
});

/** Time off (shrinks availability). Anyone writes their own; managers write anyone's. */
export const TimeOffSchema = z.strictObject({
  id,
  userId: id,
  startDate: date,
  endDate: date,
  type: z.enum(TIME_OFF_TYPES),
  note: txt(300),
  ...stamps,
});

export interface TaskEvent { at: string; by: string; kind: 'created' | 'edited' | 'assigned' | 'due' | 'priority' | 'status' | 'completed' | 'reopened' | 'cancelled' | 'obsolete'; from?: string; to?: string; note?: string }
export interface TaskComment { id: string; at: string; by: string; text: string }
export interface TaskFile { id: string; name: string; type: string; at: string; by: string }
/** Never accepted from the browser: the schema above refuses them. */
export interface TaskServerFields {
  /** Every occurrence of a recurring task. */
  seriesId?: string;
  /** People who handed the task to somebody else: they go on seeing it. */
  followerIds?: string[];
  completedAt?: string | null;
  completedBy?: string | null;
  /** Why it is closed: done by a person, no longer needed (closed by its rule), or cancelled. */
  outcome?: 'done' | 'obsolete' | 'cancelled' | null;
  comments?: TaskComment[];
  attachments?: TaskFile[];
  history?: TaskEvent[];
  /** Created by a follow-up rule (src/modules/tasks/rules.ts). One open task per key, unique index in server/db.ts. */
  auto?: { key: string; rule: string; version: number; title: { fr: string; en: string }; since: string };
  /** The e-mail it was made from. Its subject and sender are shown only to whoever may open that mailbox. */
  email?: MailSource;
  /** The same task in Outlook, Planner or Teams. Reserved: nothing writes it yet. */
  external?: { provider: 'outlook' | 'planner' | 'teams'; id: string; syncedAt: string }[];
}

export const PM_SCHEMAS = {
  'pm.clients': ClientSchema,
  'pm.projects': ProjectSchema,
  'pm.tasks': PmTaskSchema,
  'pm.timeEntries': TimeEntrySchema,
  'pm.expenses': ExpenseSchema,
  'pm.staff': StaffSchema,
  'pm.rates': RateSchema,
  'pm.timeOff': TimeOffSchema,
} as const;

export type Client = z.infer<typeof ClientSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type TimeEntry = z.infer<typeof TimeEntrySchema>;
export type Expense = z.infer<typeof ExpenseSchema>;
export type Staff = z.infer<typeof StaffSchema>;
/** A task as stored: what a person writes, plus what only the server writes. */
export interface Task extends z.infer<typeof PmTaskSchema>, TaskServerFields {}
/** A task of a project, the only kind the project screens receive. */
export type PmTask = Task & { projectId: string };
export type TaskPriorityKey = (typeof TASK_PRIORITY)[number];
export type Recurrence = z.infer<typeof RecurrenceSchema>;
export type Rate = z.infer<typeof RateSchema>;
export type TimeOff = z.infer<typeof TimeOffSchema>;
export type ProjectStatus = (typeof PROJECT_STATUS)[number];
export type BillingType = (typeof BILLING_TYPES)[number];
export type TaskStatus = (typeof TASK_STATUS)[number];
export type EntryStatus = (typeof ENTRY_STATUS)[number];
