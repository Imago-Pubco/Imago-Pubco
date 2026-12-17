/** RH → Employés: the collection and what the list and the dashboard compute from it (age, years of service, groups). */
import { collection } from '@/data/db';
import type { L } from '@/i18n';
import type { Employee } from './employeeSchema';

export const employees = collection<Employee>('rh.employees');

const today = () => new Date().toISOString().slice(0, 10);

/** Whole years between two yyyy-mm-dd days. */
export function yearsBetween(from: string, to: string): number | null {
  if (!from || !to || to < from) return null;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return ty - fy - (tm < fm || (tm === fm && td < fd) ? 1 : 0);
}
export const isActive = (e: Employee) => !e.endDate || e.endDate > today();
/** Age today, or on the day they left. */
export const ageOf = (e: Employee) => yearsBetween(e.birthDate, isActive(e) ? today() : e.endDate);
/** Years of service, up to today or the day they left. */
export const yearsOf = (e: Employee) => yearsBetween(e.hireDate, isActive(e) ? today() : e.endDate);
export const fullName = (e: Employee) => `${e.firstName} ${e.lastName}`.trim();

/** Pubco's departments (the drop-down of the employee record). */
export const DEPARTMENTS = ['Administration', 'Production', 'Studio', 'Comptabilité', 'Entrepôt', 'Ventes'] as const;
/** The six departments, then any other value found on older or imported records. */
export const departmentList = (rows: Employee[]) => [...DEPARTMENTS, ...[...new Set(rows.map((e) => e.department).filter((d) => d && !(DEPARTMENTS as readonly string[]).includes(d)))].sort((a, b) => a.localeCompare(b))];

export const AGE_GROUPS = ['18-25', '26-35', '36-45', '46-55', '55+'] as const;
export function ageGroup(age: number | null): string {
  if (age === null) return '';
  return age <= 25 ? '18-25' : age <= 35 ? '26-35' : age <= 45 ? '36-45' : age <= 55 ? '46-55' : '55+';
}

/** Annual salary bands (CAD). */
export const SALARY_BANDS = ['< 40 k$', '40-60 k$', '60-80 k$', '80-100 k$', '100 k$ +'] as const;
export function salaryBand(s: number | null): string {
  if (s === null) return '';
  return s < 40000 ? SALARY_BANDS[0] : s < 60000 ? SALARY_BANDS[1] : s < 80000 ? SALARY_BANDS[2] : s < 100000 ? SALARY_BANDS[3] : SALARY_BANDS[4];
}

export const GENDER_LABEL: Record<string, L> = { M: { fr: 'Homme', en: 'Male' }, F: { fr: 'Femme', en: 'Female' }, X: { fr: 'Autre / non précisé', en: 'Other / not stated' } };
export const EMPLOYMENT_LABEL: Record<string, L> = {
  fullTime: { fr: 'Temps plein', en: 'Full time' }, partTime: { fr: 'Temps partiel', en: 'Part time' }, contract: { fr: 'Contractuel', en: 'Contract' },
  seasonal: { fr: 'Saisonnier', en: 'Seasonal' }, intern: { fr: 'Stagiaire', en: 'Intern' },
};
export const END_REASON_LABEL: Record<string, L> = {
  voluntary: { fr: 'Départ volontaire', en: 'Voluntary' }, involuntary: { fr: 'Fin d’emploi (involontaire)', en: 'Involuntary' },
  retirement: { fr: 'Retraite', en: 'Retirement' }, endOfContract: { fr: 'Fin de contrat', en: 'End of contract' }, other: { fr: 'Autre', en: 'Other' },
};
/** Highest diploma, in order (the drop-down and the dashboard). */
export const DIPLOMA_LABEL: Record<string, L> = {
  none: { fr: 'Aucun diplôme', en: 'No diploma' }, sec5: { fr: 'Sec. 5 (DES)', en: 'High school (Sec. 5)' }, dep: { fr: 'DEP', en: 'DEP (vocational)' },
  dec: { fr: 'DEC', en: 'DEC (college)' }, bac: { fr: 'BAC', en: 'Bachelor' }, maitrise: { fr: 'Maîtrise', en: 'Master' }, phd: { fr: 'PhD', en: 'PhD' },
};
export const RATING_LABEL: Record<number, L> = { 1: { fr: '1 · Faible', en: '1 · Low' }, 2: { fr: '2 · Moyenne', en: '2 · Medium' }, 3: { fr: '3 · Élevée', en: '3 · High' }, 4: { fr: '4 · Très élevée', en: '4 · Very high' } };
