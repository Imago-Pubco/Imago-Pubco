import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Download, FilterX, Lock, Pencil, Plus, Search, Trash2, Upload, UsersRound } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n, type L } from '@/i18n';
import { useCollection } from '@/data/db';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { DIPLOMAS, editableFields, EMPTY_EMPLOYEE, EmployeeSchema, END_REASONS, EMPLOYMENT_TYPES, GENDERS, GRADES, type Employee, type EmployeeInput } from '../employeeSchema';
import {
  ageGroup, ageOf, departmentList, DIPLOMA_LABEL, EMPLOYMENT_LABEL, END_REASON_LABEL, employees, fullName, GENDER_LABEL, isActive, RATING_LABEL, salaryBand, yearsOf,
} from '../employees';
import { exportCsv, parseEmployeeCsv } from '../employeeCsv';
import '../rh.css';

type SortKey = 'number' | 'name' | 'department' | 'jobRole' | 'hireDate' | 'age' | 'years' | 'salary';
type Status = 'active' | 'left' | 'all';

/**
 * RH → Employés: every employee with what the HR dashboard uses (age, gender, department, role, education, hire date,
 * salary, satisfaction, departure). Add, edit, import from a CSV (HR system / Excel export), export.
 */
export function Employees() {
  const { t, lang, fmtMoney } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const edit = can('rh.employees.edit');
  const { rows, loading } = useCollection(employees);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Status>((params.get('status') as Status) || 'active');
  const [dept, setDept] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const field = params.get('field') ?? '';
  const value = params.get('value') ?? '';

  const departments = useMemo(() => departmentList(rows), [rows]);
  const label = (m: Record<string | number, L>, k: string | number) => m[k]?.[lang] ?? '';

  /** The value of a dashboard filter for one employee (same groups as the charts). */
  const groupOf = (e: Employee, f: string): string => {
    switch (f) {
      case 'department': return e.department;
      case 'gender': return e.gender;
      case 'education': return e.education ?? '';
      case 'ageGroup': return ageGroup(ageOf(e));
      case 'salaryBand': return salaryBand(e.annualSalary ?? null);
      case 'jobRole': return e.jobRole;
      case 'years': { const y = yearsOf(e); return y === null ? '' : String(Math.min(y, 20)); }
      case 'satisfaction': return String(e.jobSatisfaction);
      default: return '';
    }
  };

  const list = useMemo(() => {
    const words = q.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean);
    const out = rows.filter((e) => {
      if (status === 'active' && !isActive(e)) return false;
      if (status === 'left' && isActive(e)) return false;
      if (dept && e.department !== dept) return false;
      if (field && value && groupOf(e, field) !== value) return false;
      if (!words.length) return true;
      const hay = [e.number, e.firstName, e.lastName, e.email, e.department, e.jobRole, e.manager].join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      return words.every((w) => hay.includes(w));
    });
    const val = (e: Employee): string | number =>
      sort.key === 'name' ? `${e.lastName} ${e.firstName}`.toLowerCase()
        : sort.key === 'age' ? ageOf(e) ?? -1
        : sort.key === 'years' ? yearsOf(e) ?? -1
        : sort.key === 'salary' ? (e.salaryHidden ? -1 : e.annualSalary ?? -1)
        : (e[sort.key] || '').toLowerCase();
    return [...out].sort((a, b) => {
      const x = val(a), y = val(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return c * sort.dir;
    });
  }, [rows, q, status, dept, field, value, sort]);

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const th = (key: SortKey, text: string, num = false) => (
    <th className={num ? 'num' : ''} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="sl-sort" onClick={() => toggleSort(key)}>
        {text} {sort.key === key ? (sort.dir === 1 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />) : null}
      </button>
    </th>
  );

  const remove = async (e: Employee) => {
    if (!window.confirm(t(`Supprimer la fiche de ${fullName(e)} ? Pour un départ, indiquez plutôt la date de départ : la fiche reste dans les statistiques.`, `Delete ${fullName(e)}'s record? For a departure, set the end date instead: the record stays in the statistics.`))) return;
    try {
      await employees.remove(e.id);
      toast(t('Fiche supprimée', 'Record deleted'));
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'err');
    }
  };

  const filterLabel = field ? `${t('Filtre du tableau de bord', 'Dashboard filter')} : ${field === 'gender' ? label(GENDER_LABEL, value) : field === 'satisfaction' ? label(RATING_LABEL, Number(value)) : field === 'years' ? `${value} ${t('an(s) de service', 'year(s) of service')}` : value}` : '';

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Ressources humaines', 'Human resources')}
        title={t('Employés', 'Employees')}
        subtitle={t('Une fiche par employé : poste, formation, embauche, salaire, satisfaction et départ', 'One record per employee: role, education, hiring, salary, satisfaction and departure')}
        actions={
          <>
            <button className="btn btn-sm" onClick={() => exportCsv(list, lang)} disabled={!list.length}><Download size={14} aria-hidden="true" /> {t('Exporter (CSV)', 'Export (CSV)')}</button>
            {edit && <button className="btn btn-sm" onClick={() => setImporting(true)}><Upload size={14} aria-hidden="true" /> {t('Importer', 'Import')}</button>}
            {edit && <button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}><Plus size={14} aria-hidden="true" /> {t('Nouvel employé', 'New employee')}</button>}
          </>
        }
      />

      <div className="sl-toolbar">
        <div className="cd-seg" role="group" aria-label={t('Statut', 'Status')}>
          {([['active', t('Actifs', 'Active')], ['left', t('Partis', 'Left')], ['all', t('Tous', 'All')]] as const).map(([v, text]) => (
            <button key={v} type="button" className={status === v ? 'on' : ''} aria-pressed={status === v} onClick={() => setStatus(v)}>{text}</button>
          ))}
        </div>
        <select className="select" value={dept} onChange={(e) => setDept(e.target.value)} aria-label={t('Département', 'Department')} style={{ width: 'auto' }}>
          <option value="">{t('Tous les départements', 'All departments')}</option>
          {departments.map((d) => <option key={d}>{d}</option>)}
        </select>
        {filterLabel && (
          <span className="badge or-rule">{filterLabel}
            <button type="button" aria-label={t('Retirer ce filtre', 'Remove this filter')} onClick={() => { params.delete('field'); params.delete('value'); setParams(params); }}><FilterX size={12} /></button>
          </span>
        )}
        <span className="spacer" />
        <span className="small muted">{list.length} {t('employé(s)', 'employee(s)')}</span>
        <div className="sl-search">
          <Search size={16} aria-hidden="true" />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Nom, matricule, poste, courriel…', 'Name, number, role, email…')} aria-label={t('Rechercher un employé', 'Search an employee')} />
        </div>
      </div>

      <div className="card">
        {loading ? <div className="card-pad muted">{t('Chargement…', 'Loading…')}</div> : list.length ? (
          <div className="table-wrap">
            <table className="table sl-table">
              <thead>
                <tr>
                  {th('number', t('Matricule', 'No.'))}
                  {th('name', t('Nom', 'Name'))}
                  {th('department', t('Département', 'Department'))}
                  {th('jobRole', t('Poste', 'Role'))}
                  {th('hireDate', t('Embauche', 'Hired'))}
                  {th('years', t('Ancienneté', 'Service'), true)}
                  {th('age', t('Âge', 'Age'), true)}
                  {th('salary', t('Salaire annuel', 'Annual salary'), true)}
                  <th>{t('Statut', 'Status')}</th>
                  {edit && <th aria-label={t('Actions', 'Actions')} />}
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} className={edit ? 'clickable' : ''} onClick={edit ? () => setEditing(e) : undefined}>
                    <td className="mono">{e.number || '—'}</td>
                    <td><strong>{fullName(e)}</strong>{e.email && <div className="small muted">{e.email}</div>}</td>
                    <td>{e.department || '—'}</td>
                    <td>{e.jobRole || '—'}</td>
                    <td className="nowrap">{e.hireDate || '—'}</td>
                    <td className="num">{yearsOf(e) ?? '—'}</td>
                    <td className="num">{ageOf(e) ?? '—'}</td>
                    <td className="num">{e.salaryHidden ? <Masked /> : e.annualSalary == null ? '—' : fmtMoney(e.annualSalary)}</td>
                    <td>{isActive(e) ? <span className="badge badge-ok">{t('Actif', 'Active')}</span> : <span className="badge" title={label(END_REASON_LABEL, e.endReason)}>{t('Parti le', 'Left')} {e.endDate}</span>}</td>
                    {edit && (
                      <td className="nowrap" onClick={(ev) => ev.stopPropagation()}>
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Modifier', 'Edit')} onClick={() => setEditing(e)}><Pencil size={14} /></button>
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Supprimer', 'Delete')} onClick={() => remove(e)}><Trash2 size={14} /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={<UsersRound size={28} />} title={rows.length ? t('Aucun employé ne correspond', 'No employee matches') : t('Aucun employé', 'No employees yet')}>
            {rows.length ? t('Changez la recherche ou les filtres.', 'Change the search or the filters.') : edit ? t('Ajoutez les employés un à un ou importez-les d’un fichier CSV (export de la paie ou d’Excel).', 'Add employees one by one or import them from a CSV file (payroll or Excel export).') : t('Personne n’a encore saisi d’employé.', 'No employee has been entered yet.')}
          </Empty>
        )}
      </div>

      {editing && <EmployeeEditor employee={editing === 'new' ? null : editing} departments={departments} rows={rows} onClose={() => setEditing(null)} />}
      {importing && <EmployeeImport rows={rows} onClose={() => setImporting(false)} />}
    </Page>
  );
}

/* ---------------- editor ---------------- */

function EmployeeEditor({ employee, departments, rows, onClose }: { employee: Employee | null; departments: string[]; rows: Employee[]; onClose: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const { can } = useAuth();
  const seeSalary = can('rh.employees.salary');
  const start: EmployeeInput = employee ? editableFields(employee) : EMPTY_EMPLOYEE;
  const [d, setD] = useState<EmployeeInput>(start);
  const [salary, setSalary] = useState(start.annualSalary == null ? '' : String(start.annualSalary));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = <K extends keyof EmployeeInput>(k: K, v: EmployeeInput[K]) => setD((x) => ({ ...x, [k]: v }));
  const setAddr = (k: keyof EmployeeInput['homeAddress'], v: string) => setD((x) => ({ ...x, homeAddress: { ...x.homeAddress, [k]: v } }));
  const options = (key: 'jobRole' | 'manager') => [...new Set(rows.map((e) => e[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  const save = async () => {
    const n = !seeSalary || salary.trim() === '' ? null : Number(salary.replace(/[\s\u00a0$]/g, '').replace(',', '.'));
    const parsed = EmployeeSchema.safeParse({ ...d, annualSalary: n });
    if (!parsed.success) {
      const i = parsed.error.issues[0];
      setErr(`${String(i.path[0] ?? '')} : ${i.message}`);
      return;
    }
    if (parsed.data.number && rows.some((e) => e.number === parsed.data.number && e.id !== employee?.id)) {
      setErr(t('Ce matricule est déjà utilisé.', 'This employee number is already used.'));
      return;
    }
    setBusy(true);
    setErr('');
    try {
      // Without the salary right, the salary is not sent: the server keeps the stored one (and refuses to change it anyway).
      const { annualSalary, ...rest } = parsed.data;
      const body = seeSalary ? parsed.data : rest;
      if (employee) await employees.update(employee.id, body);
      else await employees.insert({ ...rest, annualSalary: seeSalary ? annualSalary : null });
      toast(t('Fiche enregistrée', 'Record saved'));
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const text = (k: 'number' | 'firstName' | 'lastName' | 'email' | 'phone', lbl: string, type = 'text') => (
    <label className="field"><span>{lbl}</span><input className="input" type={type} value={d[k]} onChange={(e) => set(k, e.target.value)} /></label>
  );
  const date = (k: 'birthDate' | 'hireDate' | 'endDate', lbl: string) => (
    <label className="field"><span>{lbl}</span><input className="input" type="date" value={d[k]} onChange={(e) => set(k, e.target.value)} /></label>
  );
  const listed = (k: 'jobRole' | 'manager', lbl: string, opts: string[]) => (
    <label className="field">
      <span>{lbl}</span>
      <input className="input" list={`rh-${k}`} value={d[k]} onChange={(e) => set(k, e.target.value)} />
      <datalist id={`rh-${k}`}>{opts.map((o) => <option key={o} value={o} />)}</datalist>
    </label>
  );
  const pick = <K extends 'gender' | 'employmentType' | 'endReason' | 'education' | 'performanceGrade'>(k: K, lbl: string, values: readonly string[], labels: Record<string, L>) => (
    <label className="field">
      <span>{lbl}</span>
      <select className="select" value={d[k]} onChange={(e) => set(k, e.target.value as EmployeeInput[K])}>
        {values.map((v) => <option key={v} value={v}>{v ? labels[v]?.[lang] ?? v : '—'}</option>)}
      </select>
    </label>
  );
  const rating = (k: 'jobSatisfaction', lbl: string, labels: Record<number, L>) => (
    <label className="field">
      <span>{lbl}</span>
      <select className="select" value={d[k]} onChange={(e) => set(k, Number(e.target.value) as never)}>
        <option value={0}>—</option>
        {Object.entries(labels).map(([v, l]) => <option key={v} value={v}>{l[lang]}</option>)}
      </select>
    </label>
  );

  return (
    <Modal open onClose={onClose} large title={employee ? fullName(employee) : t('Nouvel employé', 'New employee')}
      footer={
        <>
          {err && <span className="small" role="alert" style={{ color: 'var(--danger)', marginRight: 'auto' }}>{err}</span>}
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={save}>{t('Enregistrer', 'Save')}</button>
        </>
      }>
      <h4 className="rh-sec">{t('Identité', 'Identity')}</h4>
      <div className="form-grid">
        {text('number', t('Matricule', 'Employee no.'))}
        {text('firstName', t('Prénom *', 'First name *'))}
        {text('lastName', t('Nom *', 'Last name *'))}
        {pick('gender', t('Genre', 'Gender'), GENDERS, GENDER_LABEL)}
        {date('birthDate', t('Date de naissance', 'Birth date'))}
        {text('email', t('Courriel', 'Email'), 'email')}
        {text('phone', t('Téléphone', 'Phone'), 'tel')}
      </div>
      <h4 className="rh-sec">{t('Poste', 'Position')}</h4>
      <div className="form-grid">
        <label className="field">
          <span>{t('Département', 'Department')}</span>
          <select className="select" value={d.department} onChange={(e) => set('department', e.target.value)}>
            <option value="">—</option>
            {departments.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        {listed('jobRole', t('Poste', 'Job role'), options('jobRole'))}
        {listed('manager', t('Gestionnaire', 'Manager'), options('manager'))}
        {pick('employmentType', t('Type d’emploi', 'Employment type'), EMPLOYMENT_TYPES, EMPLOYMENT_LABEL)}
        {date('hireDate', t('Date d’embauche', 'Hire date'))}
        {seeSalary ? (
          <label className="field"><span>{t('Salaire annuel (CAD)', 'Annual salary (CAD)')}</span><input className="input" inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} /></label>
        ) : (
          <div className="field"><span>{t('Salaire annuel (CAD)', 'Annual salary (CAD)')}</span><div className="input rh-masked-input" aria-label={t('Salaire : accès restreint', 'Salary: restricted')}><Masked /></div></div>
        )}
      </div>
      <h4 className="rh-sec">{t('Adresse personnelle', 'Home address')}</h4>
      <div className="form-grid">
        <label className="field span-2"><span>{t('Adresse', 'Address')}</span><input className="input" value={d.homeAddress.line1} onChange={(e) => setAddr('line1', e.target.value)} /></label>
        <label className="field"><span>{t('Appartement', 'Apartment')}</span><input className="input" value={d.homeAddress.line2} onChange={(e) => setAddr('line2', e.target.value)} /></label>
        <label className="field"><span>{t('Ville', 'City')}</span><input className="input" value={d.homeAddress.city} onChange={(e) => setAddr('city', e.target.value)} /></label>
        <label className="field"><span>{t('Province', 'Province')}</span><input className="input" value={d.homeAddress.province} onChange={(e) => setAddr('province', e.target.value)} /></label>
        <label className="field"><span>{t('Code postal', 'Postal code')}</span><input className="input" value={d.homeAddress.postalCode} onChange={(e) => setAddr('postalCode', e.target.value)} /></label>
        <label className="field"><span>{t('Pays', 'Country')}</span><input className="input" value={d.homeAddress.country} onChange={(e) => setAddr('country', e.target.value)} /></label>
      </div>
      <h4 className="rh-sec">{t('Formation et évaluation', 'Education and review')}</h4>
      <div className="form-grid">
        {pick('education', t('Diplôme (niveau d’études)', 'Diploma (education level)'), DIPLOMAS, DIPLOMA_LABEL)}
        {rating('jobSatisfaction', t('Satisfaction au travail', 'Job satisfaction'), RATING_LABEL)}
        {pick('performanceGrade', t('Évaluation du rendement (Top Grading)', 'Performance (Top Grading)'), GRADES, {})}
      </div>
      <h4 className="rh-sec">{t('Départ', 'Departure')}</h4>
      <div className="form-grid">
        {date('endDate', t('Date de départ', 'End date'))}
        {pick('endReason', t('Motif du départ', 'Reason'), END_REASONS, END_REASON_LABEL)}
      </div>
      <label className="field" style={{ marginTop: 14 }}>
        <span>{t('Notes', 'Notes')}</span>
        <textarea className="input" rows={3} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
      </label>
    </Modal>
  );
}

/* ---------------- import ---------------- */

function EmployeeImport({ rows, onClose }: { rows: Employee[]; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ReturnType<typeof parseEmployeeCsv> | null>(null);
  const [busy, setBusy] = useState(false);

  const read = async (f: File) => setParsed(parseEmployeeCsv(await f.text()));
  /** Same employee: same number, else same email. */
  const match = (e: EmployeeInput) => rows.find((r) => (e.number && r.number === e.number) || (!e.number && e.email && r.email.toLowerCase() === e.email.toLowerCase()));

  const run = async () => {
    if (!parsed) return;
    setBusy(true);
    let added = 0, updated = 0;
    const failed: string[] = [];
    for (const e of parsed.ok) {
      try {
        const m = match(e);
        if (m) { await employees.update(m.id, e); updated++; } else { await employees.insert(e); added++; }
      } catch (err) {
        failed.push(`${e.firstName} ${e.lastName}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    setBusy(false);
    toast(t(`${added} ajouté(s), ${updated} mis à jour${failed.length ? `, ${failed.length} en erreur` : ''}`, `${added} added, ${updated} updated${failed.length ? `, ${failed.length} failed` : ''}`), failed.length ? 'err' : undefined);
    if (!failed.length) onClose();
  };

  const updates = parsed ? parsed.ok.filter((e) => match(e)).length : 0;
  return (
    <Modal open onClose={onClose} large title={t('Importer des employés', 'Import employees')}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={!parsed?.ok.length || busy} onClick={run}>
            {parsed?.ok.length ? t(`Importer ${parsed.ok.length} employé(s)`, `Import ${parsed.ok.length} employee(s)`) : t('Importer', 'Import')}
          </button>
        </>
      }>
      <p className="small muted" style={{ marginTop: 0 }}>
        {t('Un fichier CSV (export de la paie ou d’Excel « CSV UTF-8 »), séparé par des virgules ou des points-virgules, avec une ligne d’en-têtes. Colonnes reconnues (français ou anglais) : matricule, prénom, nom, courriel, téléphone, genre, date de naissance, département, adresse, ville, province, code postal, pays, poste, gestionnaire, type d’emploi, diplôme (Sec. 5, DEP, DEC, BAC, Maîtrise, PhD, aucun), date d’embauche, salaire annuel, satisfaction, rendement (A*, B+, B, B-, C+, C, C-, D), date de départ, motif, notes. Un employé dont le matricule (ou à défaut le courriel) existe déjà est mis à jour.', 'A CSV file (payroll or Excel “CSV UTF-8” export), comma or semicolon separated, with a header row. Recognised columns (French or English): number, first name, last name, email, phone, gender, birth date, department, address, city, province, postal code, country, job role, manager, employment type, diploma (Sec. 5, DEP, DEC, BAC, Master, PhD, none), hire date, annual salary, satisfaction, performance (A*, B+, B, B-, C+, C, C-, D), end date, reason, notes. An employee whose number (or else email) already exists is updated.')}
      </p>
      <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
      <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={14} aria-hidden="true" /> {t('Choisir le fichier CSV', 'Choose the CSV file')}</button>
      {parsed && (
        <div style={{ marginTop: 14 }}>
          <p className="small"><strong>{parsed.ok.length}</strong> {t('employé(s) prêt(s)', 'employee(s) ready')} ({parsed.ok.length - updates} {t('nouveau(x)', 'new')}, {updates} {t('mise(s) à jour', 'update(s)')}).
            {parsed.unknown.length > 0 && <> {t('Colonnes ignorées', 'Ignored columns')} : {parsed.unknown.join(', ')}.</>}</p>
          {parsed.errors.length > 0 && (
            <div className="cu-warn small" role="status">
              <strong>{parsed.errors.length} {t('ligne(s) ignorée(s)', 'row(s) skipped')} :</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{parsed.errors.slice(0, 8).map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** A salary the user may not see: shaded, with a lock. */
export function Masked() {
  const { t } = useI18n();
  return (
    <span className="rh-masked" title={t('Accès restreint : le droit « RH niveau 2 — voir les salaires » est nécessaire.', 'Restricted: the “HR level 2 — see salaries” right is needed.')}>
      <Lock size={12} aria-hidden="true" /><span aria-hidden="true">••••••</span><span className="sr-only">{t('Accès restreint', 'Restricted')}</span>
    </span>
  );
}
