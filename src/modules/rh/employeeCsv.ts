/** RH → Employés: CSV import (payroll / Excel export, French or English headers) and export. */
type Lang = 'fr' | 'en';
import { EMPTY_EMPLOYEE, EmployeeSchema, GRADES, type Address, type Employee, type EmployeeInput } from './employeeSchema';
import { DEPARTMENTS, DIPLOMA_LABEL, EMPLOYMENT_LABEL, END_REASON_LABEL, GENDER_LABEL, RATING_LABEL } from './employees';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** A column: a field of the record, or a part of the home address. */
type Col = keyof EmployeeInput | `addr.${keyof Address}`;
/** Header (normalised) → column. */
const HEADERS: Record<string, Col> = {};
const add = (field: Col, ...names: string[]) => names.forEach((n) => (HEADERS[norm(n)] = field));
add('number', 'matricule', 'no employe', 'numero employe', 'no', 'numero', 'employee number', 'employee no', 'employee id', 'id employe', 'emp id');
add('firstName', 'prenom', 'first name', 'firstname', 'given name');
add('lastName', 'nom', 'nom de famille', 'last name', 'lastname', 'surname', 'family name');
add('email', 'courriel', 'email', 'e mail', 'adresse courriel', 'work email');
add('phone', 'telephone', 'tel', 'phone', 'phone number', 'cellulaire', 'mobile');
add('gender', 'genre', 'sexe', 'gender', 'sex');
add('birthDate', 'date de naissance', 'naissance', 'birth date', 'date of birth', 'dob', 'birthdate');
add('department', 'departement', 'service', 'department', 'dept');
add('jobRole', 'poste', 'titre', 'titre du poste', 'fonction', 'job role', 'job title', 'title', 'position', 'role');
add('manager', 'gestionnaire', 'superieur', 'superieur immediat', 'manager', 'supervisor');
add('addr.line1', 'adresse', 'adresse personnelle', 'adresse domicile', 'rue', 'address', 'home address', 'street');
add('addr.line2', 'appartement', 'app', 'adresse 2', 'address 2', 'apartment', 'unit');
add('addr.city', 'ville', 'city', 'municipalite');
add('addr.province', 'province', 'state', 'etat');
add('addr.postalCode', 'code postal', 'postal code', 'zip', 'zip code');
add('addr.country', 'pays', 'country');
add('employmentType', 'type d emploi', 'statut d emploi', 'employment type', 'type');
add('education', 'diplome', 'niveau d etudes', 'scolarite', 'domaine d etudes', 'domaine', 'education level', 'education', 'diploma', 'degree');
add('hireDate', 'date d embauche', 'embauche', 'hire date', 'date of hire', 'start date', 'date d entree');
add('annualSalary', 'salaire annuel', 'salaire', 'annual salary', 'salary', 'base salary');
add('jobSatisfaction', 'satisfaction', 'satisfaction au travail', 'job satisfaction');
add('performanceGrade', 'rendement', 'evaluation', 'evaluation du rendement', 'top grading', 'grade', 'cote', 'performance', 'performance rating');
add('endDate', 'date de depart', 'depart', 'date de fin', 'end date', 'termination date', 'date of termination');
add('endReason', 'motif', 'motif du depart', 'raison', 'reason', 'termination reason', 'end reason');
add('notes', 'notes', 'note', 'commentaires', 'comments');

/** Splits CSV text into rows (quotes, doubled quotes, ; or , picked from the header line). */
export function splitCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : first.includes('\t') && !first.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** yyyy-mm-dd from 2024-03-07, 2024/03/07, 07/03/2024 (day first) or an Excel serial day. */
function toDay(v: string): string | null {
  const s = v.trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000).toISOString().slice(0, 10);
  return null;
}
const toNumber = (v: string) => {
  const s = v.replace(/[\s$  ]/g, '').replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '');
  return s === '' ? null : Number(s);
};
/** A code from its code or one of its labels (Homme, Male, M…). */
function fromLabels(v: string, labels: Record<string, { fr: string; en: string }>, extra: Record<string, string> = {}): string | null {
  const s = norm(v);
  if (!s) return '';
  if (extra[s] !== undefined) return extra[s];
  for (const [code, l] of Object.entries(labels)) if (norm(code) === s || norm(l.fr) === s || norm(l.en) === s) return code;
  return null;
}
const rating = (v: string, labels: Record<number, { fr: string; en: string }>) => {
  const s = v.trim();
  if (!s) return 0;
  const n = Number(s.match(/^\d/)?.[0]);
  if (n >= 1 && n <= 4 && labels[n]) return n;
  const code = fromLabels(s, labels as unknown as Record<string, { fr: string; en: string }>);
  return code ? Number(code) : null;
};

export function parseEmployeeCsv(text: string): { ok: EmployeeInput[]; errors: string[]; unknown: string[] } {
  const rows = splitCsv(text);
  if (rows.length < 2) return { ok: [], errors: ['Aucune ligne de données / No data rows'], unknown: [] };
  const cols = rows[0].map((h) => HEADERS[norm(h)] ?? null);
  const unknown = rows[0].filter((_, i) => !cols[i]).map((h) => h.trim()).filter(Boolean);
  const ok: EmployeeInput[] = [];
  const errors: string[] = [];
  rows.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const raw: Partial<Record<Col, string>> = {};
    cols.forEach((f, i) => { if (f) raw[f] = (r[i] ?? '').trim(); });
    const e: Record<string, unknown> = { ...EMPTY_EMPLOYEE, homeAddress: { ...EMPTY_EMPLOYEE.homeAddress } };
    const bad: string[] = [];
    for (const [k, v] of Object.entries(raw) as [Col, string][]) {
      if (k.startsWith('addr.')) { (e.homeAddress as Record<string, string>)[k.slice(5)] = v; continue; }
      switch (k) {
        case 'birthDate': case 'hireDate': case 'endDate': { const d = toDay(v); if (d === null) bad.push(`${k} « ${v} »`); else e[k] = d; break; }
        case 'annualSalary': { const n = toNumber(v); if (n !== null && !Number.isFinite(n)) bad.push(`${k} « ${v} »`); else e[k] = n; break; }
        case 'gender': { const g = fromLabels(v, GENDER_LABEL, { h: 'M', homme: 'M', masculin: 'M', male: 'M', man: 'M', femme: 'F', feminin: 'F', female: 'F', woman: 'F', autre: 'X', other: 'X' }); if (g === null) bad.push(`${k} « ${v} »`); else e[k] = g; break; }
        case 'employmentType': { const x = fromLabels(v, EMPLOYMENT_LABEL, { 'temps plein': 'fullTime', permanent: 'fullTime', 'full time': 'fullTime', 'temps partiel': 'partTime', 'part time': 'partTime', contrat: 'contract' }); if (x === null) bad.push(`${k} « ${v} »`); else e[k] = x; break; }
        case 'endReason': { const x = fromLabels(v, END_REASON_LABEL, { volontaire: 'voluntary', demission: 'voluntary', resignation: 'voluntary', congediement: 'involuntary', licenciement: 'involuntary', 'mise a pied': 'involuntary', termination: 'involuntary', retraite: 'retirement', 'fin de contrat': 'endOfContract' }); e[k] = x ?? 'other'; break; }
        case 'education': { const x = fromLabels(v, DIPLOMA_LABEL, { aucun: 'none', nil: 'none', nul: 'none', 'aucun diplome': 'none', secondaire: 'sec5', 'sec 5': 'sec5', 'secondaire 5': 'sec5', des: 'sec5', 'high school': 'sec5', college: 'dec', cegep: 'dec', baccalaureat: 'bac', bachelor: 'bac', master: 'maitrise', doctorat: 'phd', doctorate: 'phd', 'ph d': 'phd' }); if (x === null) bad.push(`${k} « ${v} »`); else e[k] = x; break; }
        case 'performanceGrade': { const g = v.trim().toUpperCase().replace(/^A\+$/, 'A*'); if (g && !(GRADES as readonly string[]).includes(g)) bad.push(`${k} « ${v} »`); else e[k] = g; break; }
        case 'jobSatisfaction': { const n = rating(v, RATING_LABEL); if (n === null) bad.push(`${k} « ${v} »`); else e[k] = n; break; }
        // A department written differently ("production", "Comptabilite", "Entrepot") is matched to the list; another value is kept as is.
        case 'department': e[k] = DEPARTMENTS.find((x) => norm(x) === norm(v)) ?? (norm(v) === 'warehouse' ? 'Entrepôt' : norm(v) === 'sales' ? 'Ventes' : norm(v) === 'accounting' ? 'Comptabilité' : v); break;
        default: e[k] = v;
      }
    }
    if (bad.length) { errors.push(`Ligne ${line} : ${bad.join(', ')}`); return; }
    const p = EmployeeSchema.safeParse(e);
    if (!p.success) { errors.push(`Ligne ${line} : ${p.error.issues.slice(0, 2).map((i) => `${String(i.path[0] ?? '')} ${i.message}`).join(', ')}`); return; }
    ok.push(p.data);
  });
  return { ok, errors, unknown };
}

/** Downloads the employees as a CSV that the import reads back (French or English headers, ; for Excel FR). */
export function exportCsv(list: Employee[], lang: Lang) {
  const fr = lang === 'fr';
  const cols: [Col, string, string][] = [
    ['number', 'Matricule', 'Employee number'], ['firstName', 'Prénom', 'First name'], ['lastName', 'Nom', 'Last name'], ['email', 'Courriel', 'Email'],
    ['phone', 'Téléphone', 'Phone'], ['gender', 'Genre', 'Gender'], ['birthDate', 'Date de naissance', 'Birth date'], ['department', 'Département', 'Department'],
    ['addr.line1', 'Adresse', 'Address'], ['addr.line2', 'Appartement', 'Apartment'], ['addr.city', 'Ville', 'City'],
    ['addr.province', 'Province', 'Province'], ['addr.postalCode', 'Code postal', 'Postal code'], ['addr.country', 'Pays', 'Country'],
    ['jobRole', 'Poste', 'Job role'], ['manager', 'Gestionnaire', 'Manager'], ['employmentType', 'Type d’emploi', 'Employment type'],
    ['education', 'Diplôme', 'Diploma'], ['hireDate', 'Date d’embauche', 'Hire date'],
    ['annualSalary', 'Salaire annuel', 'Annual salary'], ['jobSatisfaction', 'Satisfaction', 'Job satisfaction'], ['performanceGrade', 'Rendement', 'Performance rating'],
    ['endDate', 'Date de départ', 'End date'], ['endReason', 'Motif du départ', 'End reason'], ['notes', 'Notes', 'Notes'],
  ];
  // Without the salary right the server sent no salaries: no salary column.
  const shown = list.some((e) => e.salaryHidden) ? cols.filter(([k]) => k !== 'annualSalary') : cols;
  const sep = fr ? ';' : ',';
  const val = (e: Employee, k: Col) => (k.startsWith('addr.') ? (e.homeAddress as Record<string, string> | undefined)?.[k.slice(5)] : (e as unknown as Record<string, unknown>)[k]);
  const cell = (v: unknown) => {
    const s = v === null || v === undefined || v === 0 ? '' : String(v);
    return /[";\n,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [shown.map((c) => (fr ? c[1] : c[2])).join(sep), ...list.map((e) => shown.map(([k]) => cell(val(e, k))).join(sep))];
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `employes-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
