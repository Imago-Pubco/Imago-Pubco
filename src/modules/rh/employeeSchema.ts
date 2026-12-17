/**
 * RH → Employés: one document per employee (collection `rh.employees`). The server validates every write against this
 * schema (strict: unknown fields are refused) and stamps createdBy/createdAt/updatedBy/updatedAt itself.
 * An employee has left when `endDate` is set: that is what the HR dashboard counts as a departure (attrition).
 */
import { z } from 'zod';

/** A real calendar day, or '' (not filled in). */
const day = z.union([
  z.literal(''),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => {
    const x = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d;
  }, 'invalid date'),
]);
const txt = (max: number) => z.string().trim().max(max);

export const GENDERS = ['M', 'F', 'X', ''] as const;
export const EMPLOYMENT_TYPES = ['fullTime', 'partTime', 'contract', 'seasonal', 'intern', ''] as const;
export const END_REASONS = ['voluntary', 'involuntary', 'retirement', 'endOfContract', 'other', ''] as const;
/** Highest diploma ('' = not filled in, 'none' = no diploma). */
export const DIPLOMAS = ['', 'none', 'sec5', 'dep', 'dec', 'bac', 'maitrise', 'phd'] as const;
/** Top Grading of the performance review, best first ('' = not graded). */
export const GRADES = ['', 'A*', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D'] as const;

/** A personal address. */
export const AddressSchema = z.object({ line1: txt(160), line2: txt(160), city: txt(80), province: txt(80), postalCode: txt(20), country: txt(80) }).strict();
export type Address = z.infer<typeof AddressSchema>;

export const EmployeeSchema = z.object({
  number: txt(40),
  firstName: txt(80).min(1),
  lastName: txt(80).min(1),
  email: z.union([z.literal(''), z.string().trim().email().max(160)]),
  phone: txt(40),
  gender: z.enum(GENDERS),
  birthDate: day,
  department: txt(80),
  jobRole: txt(120),
  manager: txt(120),
  homeAddress: AddressSchema,
  employmentType: z.enum(EMPLOYMENT_TYPES),
  education: z.enum(DIPLOMAS),
  hireDate: day,
  /** Annual base salary in CAD; null = not filled in. The server leaves it out for people without the rh.employees.salary right. */
  annualSalary: z.number().min(0).max(10_000_000).nullable(),
  /** 1 (low) to 4 (very high); 0 = not filled in. */
  jobSatisfaction: z.number().int().min(0).max(4),
  performanceGrade: z.enum(GRADES),
  /** Set when the employee has left. */
  endDate: day,
  endReason: z.enum(END_REASONS),
  notes: txt(4000),
}).strict();

export type EmployeeInput = z.infer<typeof EmployeeSchema>;
export interface Employee extends Omit<EmployeeInput, 'annualSalary'> {
  id: string;
  /** Absent when the server hid it (no rh.employees.salary right). */
  annualSalary?: number | null;
  /** True when the server hid the salary. */
  salaryHidden?: boolean;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export const RH_SCHEMAS = { 'rh.employees': EmployeeSchema } as const;

export const EMPTY_EMPLOYEE: EmployeeInput = {
  number: '', firstName: '', lastName: '', email: '', phone: '', gender: '', birthDate: '', department: '', jobRole: '', manager: '',
  homeAddress: { line1: '', line2: '', city: '', province: '', postalCode: '', country: '' }, employmentType: '', education: '', hireDate: '',
  annualSalary: null, jobSatisfaction: 0, performanceGrade: '', endDate: '', endReason: '', notes: '',
};

/** The record's own fields only (older records may carry fields that were removed, which the server would refuse). */
export function editableFields(e: Partial<Employee>): EmployeeInput {
  const out = { ...EMPTY_EMPLOYEE } as Record<string, unknown>;
  for (const k of Object.keys(EMPTY_EMPLOYEE)) if (k in e && (e as Record<string, unknown>)[k] !== undefined) out[k] = (e as Record<string, unknown>)[k];
  out.homeAddress = { ...EMPTY_EMPLOYEE.homeAddress, ...((e.homeAddress as object | undefined) ?? {}) };
  return out as EmployeeInput;
}
