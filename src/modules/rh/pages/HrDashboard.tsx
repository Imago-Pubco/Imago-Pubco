import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FilterX, UsersRound } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { useCollection } from '@/data/db';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { DIPLOMAS, type Employee } from '../employeeSchema';
import { Masked } from './Employees';
import '../rh.css';
import { AGE_GROUPS, ageGroup, departmentList, ageOf, DIPLOMA_LABEL, GENDER_LABEL, isActive, RATING_LABEL, SALARY_BANDS, salaryBand, employees, yearsOf } from '../employees';

/**
 * RH → Tableau de bord: headcount, departures (attrition) and their breakdowns, computed from the employee records.
 * Click a bar, a slice or a cell to filter the whole dashboard on it (like a BI report); the chips at the top undo it.
 */

type Period = '12m' | 'year' | 'all';
type Measure = 'left' | 'active';
type Field = 'education' | 'ageGroup' | 'years' | 'salaryBand' | 'jobRole' | 'gender' | 'satisfaction';
interface Sel { field: Field; value: string }

const today = () => new Date().toISOString().slice(0, 10);
function periodStart(p: Period): string {
  const d = new Date();
  if (p === 'year') return `${d.getFullYear()}-01-01`;
  if (p === '12m') { d.setFullYear(d.getFullYear() - 1); return d.toISOString().slice(0, 10); }
  return '0000-01-01';
}
const groupOf = (e: Employee, f: Field): string => {
  switch (f) {
    case 'education': return e.education ?? '';
    case 'ageGroup': return ageGroup(ageOf(e));
    case 'years': { const y = yearsOf(e); return y === null ? '' : String(Math.min(y, 20)); }
    case 'salaryBand': return salaryBand(e.annualSalary ?? null);
    case 'jobRole': return e.jobRole;
    case 'gender': return e.gender;
    case 'satisfaction': return e.jobSatisfaction ? String(e.jobSatisfaction) : '';
  }
};
const count = (list: Employee[], f: Field) => {
  const m = new Map<string, number>();
  for (const e of list) { const k = groupOf(e, f); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
};
const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

export function HrDashboard() {
  const { t, lang, fmtNum, fmtMoney } = useI18n();
  const { can } = useAuth();
  const { rows, loading } = useCollection(employees);
  const [period, setPeriod] = useState<Period>('12m');
  const [measure, setMeasure] = useState<Measure>('left');
  const [dept, setDept] = useState('');
  const [sel, setSel] = useState<Sel[]>([]);

  const departments = useMemo(() => departmentList(rows), [rows]);
  /** Fixed colour per education field (alphabetical over all records), so a filter never repaints a slice. */
  /** Fixed colour per diploma (its place in the list), so a filter never repaints a slice. */
  const fields = DIPLOMAS.filter(Boolean) as string[];
  const seeSalary = can('rh.employees.salary');
  const diploma = (k: string) => DIPLOMA_LABEL[k]?.[lang] ?? k;

  const from = periodStart(period);
  const to = today();
  const base = useMemo(() => rows.filter((e) => (!dept || e.department === dept) && sel.every((s) => groupOf(e, s.field) === s.value)), [rows, dept, sel]);
  const active = useMemo(() => base.filter(isActive), [base]);
  const left = useMemo(() => base.filter((e) => !isActive(e) && e.endDate >= from && e.endDate <= to), [base, from, to]);
  const shown = measure === 'left' ? left : active;
  const rate = active.length + left.length ? (left.length / (active.length + left.length)) * 100 : null;

  const toggle = (field: Field, value: string) =>
    setSel((s) => (s.some((x) => x.field === field && x.value === value) ? s.filter((x) => !(x.field === field && x.value === value)) : [...s.filter((x) => x.field !== field), { field, value }]));
  const isSel = (field: Field, value: string) => sel.some((x) => x.field === field && x.value === value);
  const valueLabel = (f: Field, v: string) => (f === 'education' ? DIPLOMA_LABEL[v]?.[lang] ?? v : f === 'gender' ? GENDER_LABEL[v]?.[lang] ?? v : f === 'satisfaction' ? RATING_LABEL[Number(v)]?.[lang] ?? v : f === 'years' ? `${v === '20' ? '20+' : v} ${t('an(s)', 'yr(s)')}` : v);
  const FIELD_LABEL: Record<Field, string> = {
    education: t('Diplôme', 'Diploma'), ageGroup: t('Âge', 'Age'), years: t('Ancienneté', 'Service'), salaryBand: t('Salaire', 'Salary'),
    jobRole: t('Poste', 'Role'), gender: t('Genre', 'Gender'), satisfaction: t('Satisfaction', 'Satisfaction'),
  };
  const what = measure === 'left' ? t('Départs', 'Departures') : t('Effectif actif', 'Active headcount');
  const listLink = (extra = '') => `/rh/employes?status=${measure === 'left' ? 'left' : 'active'}${extra}`;

  if (!loading && !rows.length) {
    return (
      <Page wide>
        <PageHeader eyebrow={t('Ressources humaines', 'Human resources')} title={t('Tableau de bord RH', 'HR dashboard')} />
        <div className="card">
          <Empty icon={<UsersRound size={32} />} title={t('Aucun employé pour l’instant', 'No employees yet')}>
            {t('Le tableau de bord se calcule à partir des fiches employés. ', 'The dashboard is computed from the employee records. ')}
            {can('rh.employees.edit') && <Link to="/rh/employes">{t('Ajouter ou importer les employés', 'Add or import employees')}</Link>}
          </Empty>
        </div>
      </Page>
    );
  }

  const g = count(shown, 'gender');
  const male = g.get('M') ?? 0, female = g.get('F') ?? 0, other = g.get('X') ?? 0;

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Ressources humaines', 'Human resources')}
        title={t('Tableau de bord RH', 'HR dashboard')}
        subtitle={t('Effectif et départs, calculés à partir des fiches employés. Cliquez une barre, une part ou une case pour filtrer.', 'Headcount and departures, computed from the employee records. Click a bar, a slice or a cell to filter.')}
        actions={<Link className="btn btn-sm" to={listLink()}>{t('Voir les employés', 'See the employees')}</Link>}
      />

      <div className="hr-filters">
        <div className="cd-seg" role="group" aria-label={t('Département', 'Department')}>
          <button type="button" className={!dept ? 'on' : ''} aria-pressed={!dept} onClick={() => setDept('')}>{t('Tous', 'All')}</button>
          {departments.map((d) => <button key={d} type="button" className={dept === d ? 'on' : ''} aria-pressed={dept === d} onClick={() => setDept(dept === d ? '' : d)}>{d}</button>)}
        </div>
        <span className="spacer" />
        <div className="cd-seg" role="group" aria-label={t('Période des départs', 'Departure period')}>
          {([['12m', t('12 derniers mois', 'Last 12 months')], ['year', t('Cette année', 'This year')], ['all', t('Depuis toujours', 'All time')]] as const).map(([v, l]) => (
            <button key={v} type="button" className={period === v ? 'on' : ''} aria-pressed={period === v} onClick={() => setPeriod(v)}>{l}</button>
          ))}
        </div>
        <div className="cd-seg" role="group" aria-label={t('Graphiques', 'Charts')}>
          <button type="button" className={measure === 'left' ? 'on' : ''} aria-pressed={measure === 'left'} onClick={() => setMeasure('left')}>{t('Départs', 'Departures')}</button>
          <button type="button" className={measure === 'active' ? 'on' : ''} aria-pressed={measure === 'active'} onClick={() => setMeasure('active')}>{t('Effectif', 'Headcount')}</button>
        </div>
      </div>
      {sel.length > 0 && (
        <div className="or-rules">
          {sel.map((s) => (
            <span key={s.field} className="badge or-rule">{FIELD_LABEL[s.field]} = {valueLabel(s.field, s.value)}
              <button type="button" aria-label={t('Retirer ce filtre', 'Remove this filter')} onClick={() => toggle(s.field, s.value)}><FilterX size={12} /></button>
            </span>
          ))}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSel([])}>{t('Retirer les filtres', 'Clear filters')}</button>
        </div>
      )}

      <div className="hr-kpis">
        <Kpi label={t('Employés actifs', 'Active employees')} value={fmtNum(active.length)} to={`/rh/employes?status=active`} />
        <Kpi label={t('Départs', 'Departures')} value={fmtNum(left.length)} sub={period === 'all' ? t('depuis toujours', 'all time') : period === 'year' ? t('cette année', 'this year') : t('12 derniers mois', 'last 12 months')} to={`/rh/employes?status=left`} />
        <Kpi label={t('Taux de roulement', 'Attrition rate')} value={rate === null ? '—' : `${fmtNum(rate, 1)} %`} sub={t('départs ÷ (actifs + départs)', 'departures ÷ (active + departures)')} />
        <Kpi label={t('Âge moyen', 'Average age')} value={fmtOpt(avg(active.map(ageOf)), (n) => fmtNum(n, 0))} sub={t('employés actifs', 'active employees')} />
        <Kpi label={t('Salaire annuel moyen', 'Average annual salary')} masked={!seeSalary} value={fmtOpt(avg(active.map((e) => e.annualSalary ?? null)), (n) => fmtMoney(Math.round(n / 100) * 100).replace(/[,.]00(?=\s|$)/, ''))} sub={t('employés actifs', 'active employees')} />
        <Kpi label={t('Ancienneté moyenne', 'Average years of service')} value={fmtOpt(avg(active.map(yearsOf)), (n) => `${fmtNum(n, 1)} ${t('ans', 'yrs')}`)} sub={t('employés actifs', 'active employees')} />
      </div>

      <div className="hr-grid">
        <Chart title={`${what} · ${t('genre', 'gender')}`}>
          <GenderSplit
            parts={[['M', male, 'var(--viz-1)'], ['F', female, 'var(--viz-5)'], ['X', other, 'var(--viz-7)']]}
            label={(k) => GENDER_LABEL[k][lang]}
            selected={(k) => isSel('gender', k)}
            onPick={(k) => toggle('gender', k)}
          />
        </Chart>
        <Chart title={`${what} · ${t('diplôme', 'diploma')}`} empty={!shown.some((e) => e.education)}>
          <Donut data={count(shown, 'education')} order={fields} label={diploma} selected={(k) => isSel('education', k)} onPick={(k) => toggle('education', k)} fmt={fmtNum} />
        </Chart>
        <Chart title={`${what} · ${t('groupe d’âge', 'age group')}`} empty={!shown.some((e) => e.birthDate)}>
          <VBars data={AGE_GROUPS.map((k) => [k, count(shown, 'ageGroup').get(k) ?? 0])} selected={(k) => isSel('ageGroup', k)} onPick={(k) => toggle('ageGroup', k)} />
        </Chart>
        <Chart title={`${what} · ${t('années de service', 'years of service')}`} empty={!shown.some((e) => e.hireDate)} wide>
          <Area data={(() => { const m = count(shown, 'years'); const max = Math.max(5, ...[...m.keys()].map(Number)); return Array.from({ length: max + 1 }, (_, i) => [String(i), m.get(String(i)) ?? 0] as [string, number]); })()}
            selected={(k) => isSel('years', k)} onPick={(k) => toggle('years', k)} unit={t('an(s) de service', 'year(s) of service')} />
        </Chart>
        <Chart title={`${what} · ${t('salaire annuel', 'annual salary')}`} empty={seeSalary && !shown.some((e) => e.annualSalary != null)}>
          {!seeSalary ? <div className="rh-restricted"><Masked /><p className="small muted">{t('Accès restreint : le niveau 2 du module RH (voir les salaires) est nécessaire.', 'Restricted: level 2 of the HR module (see salaries) is needed.')}</p></div> : <HBars data={SALARY_BANDS.map((k) => [k, count(shown, 'salaryBand').get(k) ?? 0])} selected={(k) => isSel('salaryBand', k)} onPick={(k) => toggle('salaryBand', k)} />}
        </Chart>
        <Chart title={`${what} · ${t('poste', 'job role')}`} empty={!shown.some((e) => e.jobRole)}>
          <HBars data={[...count(shown, 'jobRole')].sort((a, b) => b[1] - a[1]).slice(0, 8)} selected={(k) => isSel('jobRole', k)} onPick={(k) => toggle('jobRole', k)} />
        </Chart>
        <Chart title={`${what} · ${t('poste et satisfaction au travail', 'role and job satisfaction')}`} empty={!shown.some((e) => e.jobRole)} wide>
          <Matrix list={shown} isSel={isSel} onPick={toggle} t={t} lang={lang} />
        </Chart>
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>
        {t('Un départ = une fiche avec une date de départ dans la période. Les moyennes portent sur les employés actifs. ', 'A departure = a record with an end date in the period. Averages cover active employees. ')}
        <Link to={listLink(sel.length === 1 ? `&field=${listField(sel[0].field)}&value=${encodeURIComponent(sel[0].value)}` : '')}>{t('Voir ces employés dans la liste', 'See these employees in the list')}</Link>
      </p>
    </Page>
  );
}

const listField = (f: Field) => f;
const fmtOpt = (n: number | null, f: (n: number) => string) => (n === null ? '—' : f(n));

function Kpi({ label, value, sub, to, masked }: { label: string; value: string; sub?: string; to?: string; masked?: boolean }) {
  const body = <><span className="cd-kpi-l">{label}</span><strong>{masked ? <Masked /> : value}</strong>{sub && <span className="cd-kpi-s">{sub}</span>}</>;
  return to ? <Link to={to} className="cd-kpi cd-click hr-kpi">{body}</Link> : <div className="cd-kpi hr-kpi">{body}</div>;
}

function Chart({ title, children, empty, wide }: { title: string; children: ReactNode; empty?: boolean; wide?: boolean }) {
  const { t } = useI18n();
  return (
    <section className={`card hr-chart ${wide ? 'hr-wide' : ''}`}>
      <h3>{title}</h3>
      {empty ? <p className="small muted">{t('Pas de donnée : ce champ n’est pas rempli dans les fiches.', 'No data: this field is not filled in on the records.')}</p> : children}
    </section>
  );
}

/* ---------------- charts (SVG, one series, values labelled, click = filter) ---------------- */

function VBars({ data, selected, onPick }: { data: [string, number][]; selected: (k: string) => boolean; onPick: (k: string) => void }) {
  const max = Math.max(1, ...data.map((d) => d[1]));
  const W = 300, H = 170, pad = 22, bw = (W - 20) / data.length;
  const any = data.some(([k]) => selected(k));
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} className="hr-svg" role="img">
      <line x1={10} x2={W - 10} y1={H} y2={H} className="hr-axis" />
      {data.map(([k, v], i) => {
        const h = (v / max) * (H - pad - 8);
        const x = 10 + i * bw + bw * 0.18;
        return (
          <g key={k} className="hr-hit" onClick={() => onPick(k)} role="button" tabIndex={0} aria-pressed={selected(k)} aria-label={`${k}: ${v}`} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(k)}>
            <title>{`${k} : ${v}`}</title>
            <rect x={10 + i * bw} y={0} width={bw} height={H + 24} fill="transparent" />
            {v > 0 && <path d={topRounded(x, H - h, bw * 0.64, h)} className={`hr-bar ${any && !selected(k) ? 'hr-dim' : ''}`} />}
            <text x={x + bw * 0.32} y={H - h - 6} textAnchor="middle" className="hr-val">{v}</text>
            <text x={x + bw * 0.32} y={H + 16} textAnchor="middle" className="hr-lbl">{k}</text>
          </g>
        );
      })}
    </svg>
  );
}

function HBars({ data, selected, onPick }: { data: [string, number][]; selected: (k: string) => boolean; onPick: (k: string) => void }) {
  if (!data.length) return <p className="small muted">—</p>;
  const max = Math.max(1, ...data.map((d) => d[1]));
  const any = data.some(([k]) => selected(k));
  return (
    <div className="hr-hbars">
      {data.map(([k, v]) => (
        <button key={k} type="button" className={`hr-hrow ${any && !selected(k) ? 'hr-dim' : ''}`} aria-pressed={selected(k)} onClick={() => onPick(k)} title={`${k} : ${v}`}>
          <span className="hr-hlbl">{k}</span>
          <span className="hr-htrack"><span className="hr-hbar" style={{ width: `${(v / max) * 100}%` }} /></span>
          <span className="hr-hval">{v}</span>
        </button>
      ))}
    </div>
  );
}

function Area({ data, selected, onPick, unit }: { data: [string, number][]; selected: (k: string) => boolean; onPick: (k: string) => void; unit: string }) {
  const W = 720, H = 180, top = 22, left = 14, right = 14;
  const max = Math.max(1, ...data.map((d) => d[1]));
  const step = (W - left - right) / Math.max(1, data.length - 1);
  const pts = data.map(([, v], i) => [left + i * step, H - (v / max) * (H - top)] as const);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const peak = data.reduce((m, d, i) => (d[1] > data[m][1] ? i : m), 0);
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} className="hr-svg" role="img">
      <path d={`${line} L${pts[pts.length - 1][0]},${H} L${pts[0][0]},${H} Z`} className="hr-area" />
      <path d={line} className="hr-line" />
      <line x1={left} x2={W - right} y1={H} y2={H} className="hr-axis" />
      {data.map(([k, v], i) => (
        <g key={k} className="hr-hit" onClick={() => onPick(k)} role="button" tabIndex={0} aria-pressed={selected(k)} aria-label={`${k} ${unit}: ${v}`} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(k)}>
          <title>{`${k === '20' ? '20+' : k} ${unit} : ${v}`}</title>
          <rect x={pts[i][0] - step / 2} y={0} width={step} height={H + 24} fill="transparent" />
          <circle cx={pts[i][0]} cy={pts[i][1]} r={selected(k) ? 6 : 4} className={`hr-dot ${selected(k) ? 'on' : ''}`} />
          {(i === peak || selected(k) || data.length <= 12) && v > 0 && <text x={pts[i][0]} y={pts[i][1] - 9} textAnchor="middle" className="hr-val">{v}</text>}
          {(data.length <= 21 || i % 5 === 0) && <text x={pts[i][0]} y={H + 16} textAnchor="middle" className="hr-lbl">{k === '20' ? '20+' : k}</text>}
        </g>
      ))}
    </svg>
  );
}

/** Up to 7 slices + "Autre", colours fixed per field (from `order`). */
function Donut({ data, order, selected, onPick, fmt, label = (k) => k }: { data: Map<string, number>; order: string[]; selected: (k: string) => boolean; onPick: (k: string) => void; fmt: (n: number, d?: number) => string; label?: (k: string) => string }) {
  const { t } = useI18n();
  const sorted = [...data].sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 7);
  const rest = sorted.slice(7).reduce((s, d) => s + d[1], 0);
  const parts: [string, number, string][] = top.map(([k, v]) => [k, v, `var(--viz-${(order.indexOf(k) % 7) + 1})`]);
  if (rest) parts.push([t('Autre', 'Other'), rest, 'var(--viz-other)']);
  const total = parts.reduce((s, p) => s + p[1], 0) || 1;
  const R = 70, r = 44, cx = 90, cy = 90;
  let a0 = -Math.PI / 2;
  const any = parts.some(([k]) => selected(k));
  return (
    <div className="hr-donut">
      <svg viewBox="0 0 180 180" className="hr-svg" role="img" style={{ maxWidth: 190 }}>
        {parts.map(([k, v, c]) => {
          const a1 = a0 + (v / total) * Math.PI * 2;
          const d = arc(cx, cy, R, r, a0, a1 - (parts.length > 1 ? 0.02 : 0));
          a0 = a1;
          const other = k === t('Autre', 'Other') && rest > 0;
          return (
            <path key={k} d={d} fill={c} className={`hr-slice ${any && !selected(k) ? 'hr-dim' : ''}`} onClick={other ? undefined : () => onPick(k)}>
              <title>{`${label(k)} : ${v} (${fmt((v / total) * 100, 0)} %)`}</title>
            </path>
          );
        })}
        <text x={cx} y={cy + 6} textAnchor="middle" className="hr-total">{parts.reduce((s, p) => s + p[1], 0)}</text>
      </svg>
      <ul className="hr-legend">
        {parts.map(([k, v, c]) => (
          <li key={k}>
            <button type="button" aria-pressed={selected(k)} onClick={() => k !== t('Autre', 'Other') && onPick(k)} className={any && !selected(k) ? 'hr-dim' : ''}>
              <i style={{ background: c }} />{label(k)}<span className="muted">{fmt((v / total) * 100, 0)} % · {v}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GenderSplit({ parts, label, selected, onPick }: { parts: [string, number, string][]; label: (k: string) => string; selected: (k: string) => boolean; onPick: (k: string) => void }) {
  const shown = parts.filter((p) => p[1] > 0);
  const total = shown.reduce((s, p) => s + p[1], 0);
  if (!total) return <p className="small muted">{'—'}</p>;
  const any = shown.some(([k]) => selected(k));
  return (
    <div className="hr-gender">
      {shown.map(([k, v, c]) => (
        <button key={k} type="button" style={{ flexGrow: v, background: c }} className={any && !selected(k) ? 'hr-dim' : ''} aria-pressed={selected(k)} onClick={() => onPick(k)} title={`${label(k)} : ${v}`}>
          <span>{label(k)}</span>
          <strong>{v}</strong>
          <small>{Math.round((v / total) * 100)} %</small>
        </button>
      ))}
    </div>
  );
}

/** Job role × job satisfaction (1-4): counts, darker = more; click a cell, a row or a column to filter. */
function Matrix({ list, isSel, onPick, t, lang }: { list: Employee[]; isSel: (f: Field, v: string) => boolean; onPick: (f: Field, v: string) => void; t: (fr: string, en: string) => string; lang: 'fr' | 'en' }) {
  const roles = [...new Set(list.map((e) => e.jobRole).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const cell = (role: string, s: number) => list.filter((e) => e.jobRole === role && e.jobSatisfaction === s).length;
  const max = Math.max(1, ...roles.flatMap((r) => [1, 2, 3, 4].map((s) => cell(r, s))));
  const col = (s: number) => list.filter((e) => e.jobRole && e.jobSatisfaction === s).length;
  const none = (role: string) => list.filter((e) => e.jobRole === role && !e.jobSatisfaction).length;
  return (
    <div className="table-wrap">
      <table className="table hr-matrix">
        <thead>
          <tr>
            <th>{t('Poste', 'Job role')}</th>
            {[1, 2, 3, 4].map((s) => <th key={s} className="num"><button type="button" className="sl-sort" aria-pressed={isSel('satisfaction', String(s))} onClick={() => onPick('satisfaction', String(s))} title={RATING_LABEL[s][lang]}>{s}</button></th>)}
            <th className="num" title={t('Satisfaction non remplie', 'Satisfaction not filled in')}>—</th>
            <th className="num">{t('Total', 'Total')}</th>
          </tr>
        </thead>
        <tbody>
          {roles.map((r) => (
            <tr key={r}>
              <td><button type="button" className="sl-sort" aria-pressed={isSel('jobRole', r)} onClick={() => onPick('jobRole', r)}>{r}</button></td>
              {[1, 2, 3, 4].map((s) => {
                const v = cell(r, s);
                return (
                  <td key={s} className="num hr-cell" style={{ ['--hr-heat' as string]: v / max }} onClick={() => v && (onPick('jobRole', r), onPick('satisfaction', String(s)))} title={`${r} · ${RATING_LABEL[s][lang]} : ${v}`}>
                    {v || <span className="faint">0</span>}
                  </td>
                );
              })}
              <td className="num faint">{none(r) || ''}</td>
              <td className="num"><strong>{list.filter((e) => e.jobRole === r).length}</strong></td>
            </tr>
          ))}
          <tr className="hr-total-row">
            <td><strong>{t('Total', 'Total')}</strong></td>
            {[1, 2, 3, 4].map((s) => <td key={s} className="num"><strong>{col(s)}</strong></td>)}
            <td className="num faint">{roles.reduce((n, r) => n + none(r), 0) || ''}</td>
            <td className="num"><strong>{list.filter((e) => e.jobRole).length}</strong></td>
          </tr>
        </tbody>
      </table>
      <p className="small muted" style={{ margin: '6px 0 0' }}>{t('Satisfaction : 1 faible · 2 moyenne · 3 élevée · 4 très élevée.', 'Satisfaction: 1 low · 2 medium · 3 high · 4 very high.')}</p>
    </div>
  );
}

function topRounded(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}
function arc(cx: number, cy: number, R: number, r: number, a0: number, a1: number) {
  if (a1 - a0 >= Math.PI * 2 - 0.001) a1 = a0 + Math.PI * 2 - 0.001;
  const p = (rad: number, a: number) => `${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(R, a0)} A${R},${R} 0 ${large} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${large} 0 ${p(r, a0)} Z`;
}

