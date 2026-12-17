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
/** 1 secondary school … 5 doctorate (0 = not filled in). */
export const EDUCATION_LEVELS = [0, 1, 2, 3, 4, 5] as const;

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
  location: txt(80),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  educationField: txt(80),
  educationLevel: z.union(EDUCATION_LEVELS.map((n) => z.literal(n)) as [z.ZodLiteral<0>, z.ZodLiteral<1>, ...z.ZodLiteral<number>[]]),
  hireDate: day,
  /** Annual base salary in CAD; null = not filled in. */
  annualSalary: z.number().min(0).max(10_000_000).nullable(),
  /** 1 (low) to 4 (very high); 0 = not filled in. */
  jobSatisfaction: z.number().int().min(0).max(4),
  /** 1 to 4; 0 = not filled in. */
  performanceRating: z.number().int().min(0).max(4),
  /** Set when the employee has left. */
  endDate: day,
  endReason: z.enum(END_REASONS),
  notes: txt(4000),
}).strict();

export type EmployeeInput = z.infer<typeof EmployeeSchema>;
export interface Employee extends EmployeeInput {
  id: string;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export const RH_SCHEMAS = { 'rh.employees': EmployeeSchema } as const;

export const EMPTY_EMPLOYEE: EmployeeInput = {
  number: '', firstName: '', lastName: '', email: '', phone: '', gender: '', birthDate: '', department: '', jobRole: '', manager: '',
  location: '', employmentType: '', educationField: '', educationLevel: 0, hireDate: '', annualSalary: null, jobSatisfaction: 0,
  performanceRating: 0, endDate: '', endReason: '', notes: '',
};
