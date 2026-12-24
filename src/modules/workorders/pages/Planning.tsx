import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, Factory, Flag, FolderOpen, Layers } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty } from '@/components/ui';
import { ensureEstimatingSeeded, estClients, estOperations, estimates, materials, workCentres } from '@/modules/estimating/stores';
import { useEstSettings } from '@/modules/estimating/ui';
import { Avatar, useUsers } from '../ui';
import { changeWorkOrder, workOrders } from '../stores';
import { DEPARTMENTS, DEPARTMENT_LABEL, isOpen, todayIso, type Department, type WorkOrder } from '../types';
import { estimateFile, type EstimateFile } from '../fromEstimate';
import { buildEntries, centreFinder, isStepId, type PlanEntry } from '../planEntries';
import { MachinePlan } from '../MachinePlan';
import { fileCustomer, fileNo, fileTitle } from './ProductionFiles';

const DAY = 86_400_000;
/** Hours a machine works in a day: the capacity the planning measures the load against. */
const SHIFT_H = 8;

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s: string) => new Date(`${s}T12:00:00`);
/** Monday of the week that holds `s`. */
const mondayOf = (s: string) => {
  const d = fromIso(s);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return iso(d);
};
const addDays = (s: string, n: number) => iso(new Date(fromIso(s).getTime() + n * DAY));
const firstOfMonth = (s: string) => `${s.slice(0, 7)}-01`;
const addMonths = (s: string, n: number) => {
  const d = fromIso(firstOfMonth(s));
  d.setMonth(d.getMonth() + n);
  return iso(d);
};
const lastOfMonth = (s: string) => addDays(addMonths(s, 1), -1);
const isWeekend = (s: string) => [0, 6].includes(fromIso(s).getDay());
const daysBetween = (a: string, b: string) => Math.round((fromIso(b).getTime() - fromIso(a).getTime()) / DAY);

type View = 'week' | '2weeks' | 'month' | '2months' | '3months' | '6months';
const VIEWS: { id: View; fr: string; en: string }[] = [
  { id: 'week', fr: '1 semaine', en: '1 week' },
  { id: '2weeks', fr: '2 semaines', en: '2 weeks' },
  { id: 'month', fr: '1 mois', en: '1 month' },
  { id: '2months', fr: '2 mois', en: '2 months' },
  { id: '3months', fr: '3 mois', en: '3 months' },
  { id: '6months', fr: '6 mois', en: '6 months' },
];
/** How many months a month view shows (0 for the week views). */
const monthCount = (v: View) => ({ month: 1, '2months': 2, '3months': 3, '6months': 6 } as Partial<Record<View, number>>)[v] ?? 0;
const isMonthView = (v: View) => monthCount(v) > 0;
const VIEW_KEY = 'imago:ui:wo-planning-view';
const GROUP_KEY = 'imago:ui:wo-planning-group';

/** How the rows of the calendar are laid out. */
type Group = 'project' | 'dept' | 'centre';
const GROUPS: { id: Group; fr: string; en: string; icon: ReactNode }[] = [
  { id: 'project', fr: 'Par projet', en: 'By project', icon: <FolderOpen size={15} aria-hidden="true" /> },
  { id: 'dept', fr: 'Par département', en: 'By department', icon: <Layers size={15} aria-hidden="true" /> },
  { id: 'centre', fr: 'Par centre de travail', en: 'By work centre', icon: <Factory size={15} aria-hidden="true" /> },
];

interface RowDef {
  key: string;
  label: string;
  sub?: string;
  test: (e: PlanEntry) => boolean;
  /** Department the row stands for (a task dropped on it moves there). */
  dept?: Department;
  /** Hours the row can work in a day (0 = not measured). */
  cap?: number;
}

const fmtH = (h: number) => `${(Math.round(h * 10) / 10).toString().replace('.', ',')} h`;

/** Live clock of the control room, and the time left before the next delivery. */
function MissionClock({ nextDue }: { nextDue?: string }) {
  const { t, lang } = useI18n();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const loc = lang === 'fr' ? 'fr-CA' : 'en-CA';
  const left = nextDue ? Math.max(0, fromIso(nextDue).getTime() + 12 * 3_600_000 - now.getTime()) : 0;
  const d = Math.floor(left / DAY);
  const h = Math.floor((left % DAY) / 3_600_000);
  return (
    <div className="pl-clock" aria-label={t('Horloge du centre de pilotage', 'Control room clock')}>
      <div className="pl-clock-time mono">{now.toLocaleTimeString(loc, { hour12: false })}</div>
      <div className="pl-clock-date">{now.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
      {nextDue && (
        <div className="pl-clock-next">
          <span className="pl-led is-ok" /> {t('Prochaine livraison dans', 'Next delivery in')} <strong className="mono">{d} {t('j', 'd')} {pad(h)} h</strong>
        </div>
      )}
    </div>
  );
}

/**
 * Planning, as a control room: the clock and the telemetry of the shop (today, late, to schedule, load, overloads, deliveries),
 * the alerts, and the calendar. The calendar's rows are the projects, the departments or the work centres; each cell adds up the
 * planned hours and measures them against what the work centre can do in a day. Managers drag a task or an operation of the
 * estimate to another day (and, by department, to another department) to re-plan it.
 */
export function Planning() {
  const { t, lang, fmtNum } = useI18n();
  const nav = useNavigate();
  const { user, can } = useAuth();
  const canManage = can('workorders.manage');
  const { rows, loading } = useCollection(workOrders);
  const { byId } = useUsers();
  // What the operations of the files are made of: their estimates, and the work centres that run them.
  const { rows: ests } = useCollection(estimates);
  const { rows: mats } = useCollection(materials);
  const { rows: clients } = useCollection(estClients);
  const { rows: centres } = useCollection(workCentres);
  const { rows: defs } = useCollection(estOperations);
  const settings = useEstSettings();
  useEffect(() => {
    void ensureEstimatingSeeded();
  }, []);
  const today = todayIso();
  const [view, setViewState] = useState<View>(() => {
    const v = localStorage.getItem(VIEW_KEY);
    return VIEWS.some((x) => x.id === v) ? (v as View) : 'week';
  });
  const [group, setGroupState] = useState<Group>(() => {
    const g = localStorage.getItem(GROUP_KEY);
    return GROUPS.some((x) => x.id === g) ? (g as Group) : 'project';
  });
  const [anchor, setAnchor] = useState(() => (isMonthView(view) ? firstOfMonth(today) : mondayOf(today)));
  const [over, setOver] = useState<string | null>(null);
  const [hideDone, setHideDone] = useState(true);
  const loc = lang === 'fr' ? 'fr-CA' : 'en-CA';

  const setView = (v: View) => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
    // from a week view, the month is the one the middle of the week falls in (a week starting on the 30th is mostly next month)
    setAnchor(isMonthView(v) ? firstOfMonth(isMonthView(view) ? anchor : addDays(anchor, 3)) : mondayOf(anchor));
  };
  const setGroup = (g: Group) => {
    setGroupState(g);
    localStorage.setItem(GROUP_KEY, g);
  };

  /** Weeks shown, each a list of 7 consecutive days starting on a Monday. */
  const weeks = useMemo(() => {
    let start: string;
    let end: string;
    if (view === 'week') {
      start = anchor;
      end = addDays(anchor, 6);
    } else if (view === '2weeks') {
      start = anchor;
      end = addDays(anchor, 13);
    } else {
      const months = monthCount(view);
      start = mondayOf(firstOfMonth(anchor));
      end = addDays(mondayOf(lastOfMonth(addMonths(anchor, months - 1))), 6);
    }
    const out: string[][] = [];
    for (let s = start; s <= end; s = addDays(s, 7)) out.push(Array.from({ length: 7 }, (_, i) => addDays(s, i)));
    return out;
  }, [view, anchor]);
  const rangeStart = weeks[0][0];
  const rangeEnd = weeks[weeks.length - 1][6];

  const open = useMemo(() => rows.filter(isOpen), [rows]);
  // The estimate of a file is read once, even for several files.
  const fileOf = useMemo(() => {
    const cache = new Map<string, EstimateFile | null>();
    return (wo: WorkOrder): EstimateFile | null => {
      if (!wo.estimateId) return null;
      if (!cache.has(wo.estimateId)) {
        const e = ests.find((x) => x.id === wo.estimateId);
        cache.set(wo.estimateId, e ? estimateFile(e, { materials: mats, settings, clients }) : null);
      }
      return cache.get(wo.estimateId) ?? null;
    };
  }, [ests, mats, settings, clients]);
  const centreOf = useMemo(() => centreFinder(centres, defs), [centres, defs]);
  const entries = useMemo<PlanEntry[]>(() => buildEntries(open, { fileOf, centreOf }), [open, fileOf, centreOf]);
  const visible = (e: PlanEntry) => !hideDone || e.task.status !== 'done';

  const unscheduled = entries.filter((e) => !e.task.dueAt && e.task.status !== 'done');
  const late = entries.filter((e) => e.task.dueAt && e.task.dueAt < today && e.task.status !== 'done');
  const dueOrders = open.filter((wo) => wo.dueDate && wo.dueDate >= rangeStart && wo.dueDate <= rangeEnd);

  const fmt = (s: string, o: Intl.DateTimeFormatOptions) => fromIso(s).toLocaleDateString(loc, o);
  const dayLabel = (s: string) => fmt(s, { weekday: 'short', day: 'numeric', month: 'short' });
  const rangeLabel = isMonthView(view)
    ? monthCount(view) === 1
      ? fmt(anchor, { month: 'long', year: 'numeric' })
      : `${fmt(anchor, { month: 'long', year: 'numeric' })} – ${fmt(addMonths(anchor, monthCount(view) - 1), { month: 'long', year: 'numeric' })}`
    : `${fmt(rangeStart, { day: 'numeric', month: 'long' })} – ${fmt(rangeEnd, { day: 'numeric', month: 'long', year: 'numeric' })}`;

  const step = (dir: 1 | -1) => {
    if (view === 'week') setAnchor(addDays(anchor, 7 * dir));
    else if (view === '2weeks') setAnchor(addDays(anchor, 14 * dir));
    else setAnchor(addMonths(anchor, monthCount(view) * dir));
  };
  const goToday = () => setAnchor(isMonthView(view) ? firstOfMonth(today) : mondayOf(today));
  const atToday = anchor === (isMonthView(view) ? firstOfMonth(today) : mondayOf(today));

  /* ---------------------------------------------------------------- rows */

  const projectLabel = (wo: WorkOrder) => `${fileNo(wo)} · ${fileTitle(wo)}`;
  const centreRows = useMemo(() => centres.filter((c) => c.active !== false).sort((a, b) => a.name.localeCompare(b.name)), [centres]);
  const capOf = (name: string) => {
    const c = centreRows.find((x) => x.name === name);
    return c ? SHIFT_H * Math.max(1, c.equipment.length) : 0;
  };

  /** The rows of one week, by project, department or work centre. */
  const rowsFor = (days: string[]): RowDef[] => {
    const inWeek = (e: PlanEntry) => !!e.task.dueAt && days.includes(e.task.dueAt) && visible(e);
    if (group === 'dept') {
      return DEPARTMENTS.map((dept) => ({ key: dept, label: t(DEPARTMENT_LABEL[dept]), dept, test: (e) => e.dept === dept }));
    }
    if (group === 'centre') {
      const out: RowDef[] = centreRows.map((c) => ({ key: c.id, label: c.name, sub: c.equipment.join(', '), cap: capOf(c.name), test: (e) => e.centre === c.name }));
      if (entries.some((e) => !e.centre && inWeek(e))) out.push({ key: 'none', label: t('Sans centre de travail', 'No work centre'), test: (e) => !e.centre });
      return out;
    }
    const wos = open
      .filter((wo) => entries.some((e) => e.wo.id === wo.id && inWeek(e)) || (wo.dueDate && days.includes(wo.dueDate)))
      .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || fileNo(a).localeCompare(fileNo(b)));
    return wos.map((wo) => ({ key: wo.id, label: projectLabel(wo), sub: fileCustomer(wo), test: (e) => e.wo.id === wo.id }));
  };

  /** Label shown on a chip next to the number of its file: what the row does not already say. */
  const ctxLabel = (e: PlanEntry): string => (group === 'dept' ? e.centre || '' : group === 'centre' ? fileCustomer(e.wo) : e.centre || t(DEPARTMENT_LABEL[e.dept]));

  const move = (key: string, day: string, dept?: Department) => {
    const [woId, taskId] = key.split('|');
    const wo = rows.find((r) => r.id === woId);
    if (!wo || !user) return;
    if (isStepId(taskId)) {
      const opKey = taskId.slice(3);
      const fs = wo.fileState ?? { printed: [], done: [], ordered: [] };
      if (fs.opDates?.[opKey] === day) return;
      changeWorkOrder(wo, { fileState: { ...fs, opDates: { ...(fs.opDates ?? {}), [opKey]: day } } }, user.id, t(`Opération planifiée le ${day}`, `Operation scheduled on ${day}`));
      return;
    }
    const task = wo.tasks.find((x) => x.id === taskId);
    if (!task) return;
    const nextDept = dept ?? task.department;
    if (task.dueAt === day && task.department === nextDept) return;
    const tasks = wo.tasks.map((x) => (x.id === taskId ? { ...x, dueAt: day, department: nextDept } : x));
    changeWorkOrder(wo, { tasks }, user.id, t(`Tâche « ${task.title} » planifiée le ${day}`, `Task “${task.title}” scheduled on ${day}`));
  };

  const drop = (e: React.DragEvent, day: string, dept?: Department) => {
    e.preventDefault();
    setOver(null);
    const key = e.dataTransfer.getData('text/plain');
    if (canManage && key.includes('|')) move(key, day, dept);
  };

  const dropProps = (key: string, day: string, dept?: Department) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!canManage) return;
      e.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver((cur) => (cur === key ? null : cur)),
    onDrop: (e: React.DragEvent) => drop(e, day, dept),
  });

  const chip = (e: PlanEntry, withCtx = true) => {
    const who = e.task.assigneeId ? byId.get(e.task.assigneeId) : undefined;
    const lateTask = !!e.task.dueAt && e.task.dueAt < today && e.task.status !== 'done';
    const go = () => nav(e.isStep ? `/workorders/dossier/${e.wo.id}` : `/workorders/${e.wo.id}`);
    const ctx = withCtx ? ctxLabel(e) : '';
    return (
      <div
        key={`${e.wo.id}${e.task.id}`}
        className={`pl-chip is-${e.task.status} ${lateTask ? 'is-late' : ''}`}
        draggable={canManage}
        role="button"
        tabIndex={0}
        title={`${projectLabel(e.wo)} — ${e.task.title}${e.hours ? ` (${fmtH(e.hours)})` : ''}`}
        onDragStart={(ev) => ev.dataTransfer.setData('text/plain', `${e.wo.id}|${e.task.id}`)}
        onClick={go}
        onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && go()}
      >
        <span className="pl-chip-no mono">{group === 'project' && withCtx ? ctx : fileNo(e.wo)}{group !== 'project' && ctx ? ` · ${ctx}` : ''}</span>
        <span className="pl-chip-h mono">{e.hours ? fmtH(e.hours) : ''}</span>
        <span className="pl-chip-title">{e.task.title}</span>
        {who && <Avatar user={who} size={18} />}
      </div>
    );
  };

  const dueChip = (wo: WorkOrder) => (
    <button key={wo.id} type="button" className="pl-due" onClick={() => nav(`/workorders/dossier/${wo.id}`)} title={projectLabel(wo)}>
      <Flag size={10} /> <span className="mono">{fileNo(wo)}</span> {fileCustomer(wo)}
    </button>
  );

  /* ---------------------------------------------------------------- telemetry */

  const range = entries.filter((e) => e.task.dueAt && e.task.dueAt >= rangeStart && e.task.dueAt <= rangeEnd && e.task.status !== 'done');
  const rangeHours = range.reduce((s, e) => s + e.hours, 0);
  const todayCount = entries.filter((e) => e.task.dueAt === today && e.task.status !== 'done').length;
  const todayHours = entries.filter((e) => e.task.dueAt === today && e.task.status !== 'done').reduce((s, e) => s + e.hours, 0);
  const soon = open.filter((wo) => wo.dueDate && wo.dueDate >= today && daysBetween(today, wo.dueDate) <= 7);
  const nextDue = open.map((wo) => wo.dueDate).filter((d): d is string => !!d && d >= today).sort()[0];
  /** Work-centre days where the planned hours go over what the centre can do. */
  const overloads = useMemo(() => {
    const out: { centre: string; day: string; hours: number; cap: number }[] = [];
    for (const c of centreRows) {
      const cap = capOf(c.name);
      const byDay = new Map<string, number>();
      for (const e of entries) if (e.centre === c.name && e.task.dueAt && e.task.status !== 'done') byDay.set(e.task.dueAt, (byDay.get(e.task.dueAt) ?? 0) + e.hours);
      for (const [day, hours] of byDay) if (hours > cap && !isWeekend(day) && day >= today) out.push({ centre: c.name, day, hours, cap });
    }
    return out.sort((a, b) => a.day.localeCompare(b.day));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, centreRows, today]);
  /** Files due within three days that still have work to do. */
  const atRisk = open
    .filter((wo) => wo.dueDate && wo.dueDate >= today && daysBetween(today, wo.dueDate) <= 3)
    .map((wo) => ({ wo, left: entries.filter((e) => e.wo.id === wo.id && e.task.status !== 'done').length }))
    .filter((x) => x.left > 0);

  const tile = (label: string, value: string, led: 'ok' | 'warn' | 'bad' | 'off', hint?: string) => (
    <div className="pl-tile">
      <span className="pl-tile-label"><span className={`pl-led is-${led}`} /> {label}</span>
      <strong className="pl-tile-value mono">{value}</strong>
      {hint && <span className="pl-tile-hint">{hint}</span>}
    </div>
  );

  /* ---------------------------------------------------------------- calendars */

  /** One week: the rows (projects, departments or work centres) by day. */
  const weekGrid = (days: string[]) => {
    const defsRows = rowsFor(days);
    return (
      <div key={days[0]} className="pl-grid" style={{ gridTemplateColumns: '170px repeat(7, minmax(120px, 1fr))' }}>
        <div className="pl-corner" />
        {days.map((d) => (
          <div key={d} className={`pl-dayhead ${d === today ? 'is-today' : ''} ${isWeekend(d) ? 'is-weekend' : ''}`}>{dayLabel(d)}</div>
        ))}

        <div className="pl-rowhead pl-rowhead-due"><Flag size={14} /> {t('Échéances', 'Due dates')}</div>
        {days.map((d) => (
          <div key={`due-${d}`} className={`pl-cell pl-cell-due ${d === today ? 'is-today' : ''}`}>
            {dueOrders.filter((wo) => wo.dueDate === d).map(dueChip)}
          </div>
        ))}

        {!defsRows.length && <div className="pl-none">{t('Rien de planifié cette semaine.', 'Nothing planned this week.')}</div>}
        {defsRows.map((r) => (
          <Row key={r.key} label={r.label} sub={r.sub}>
            {days.map((d) => {
              const key = `${r.key}|${d}`;
              const list = entries.filter((e) => r.test(e) && e.task.dueAt === d && visible(e));
              const hrs = list.filter((e) => e.task.status !== 'done').reduce((s, e) => s + e.hours, 0);
              const cap = r.cap && !isWeekend(d) ? r.cap : 0;
              const pct = cap ? hrs / cap : 0;
              return (
                <div key={key} className={`pl-cell ${d === today ? 'is-today' : ''} ${over === key ? 'is-over' : ''} ${pct > 1 ? 'is-overload' : ''}`} {...dropProps(key, d, r.dept)}>
                  {hrs > 0 && <span className={`pl-hrs mono ${pct > 1 ? 'is-over' : pct >= 0.75 ? 'is-high' : ''}`}>{fmtH(hrs)}{cap ? ` / ${cap} h` : ''}</span>}
                  {list.map((e) => chip(e))}
                  {cap > 0 && <i className={`pl-load ${pct > 1 ? 'is-over' : pct >= 0.75 ? 'is-high' : ''}`} style={{ height: `${Math.min(100, pct * 100)}%` }} />}
                </div>
              );
            })}
          </Row>
        ))}
      </div>
    );
  };

  /** Month calendar: one row per week, day numbers, tasks and due dates inside each day. */
  const monthGrid = () => {
    const monthOf = (d: string) => d.slice(0, 7);
    const shown = new Set(Array.from({ length: monthCount(view) }, (_, i) => monthOf(addMonths(anchor, i))));
    const head = weeks[0];
    return (
      <div className="pl-month">
        <div className="pl-month-head">
          {head.map((d) => <div key={d} className="pl-dayhead">{fmt(d, { weekday: 'short' })}</div>)}
        </div>
        {weeks.map((days) => (
          <div key={days[0]} className="pl-month-week">
            {days.map((d) => {
              const key = `m|${d}`;
              const dayEntries = entries.filter((e) => e.task.dueAt === d && visible(e));
              const dayDue = dueOrders.filter((wo) => wo.dueDate === d);
              const hrs = dayEntries.filter((e) => e.task.status !== 'done').reduce((s, e) => s + e.hours, 0);
              return (
                <div
                  key={d}
                  className={`pl-mday ${d === today ? 'is-today' : ''} ${shown.has(monthOf(d)) ? '' : 'is-out'} ${over === key ? 'is-over' : ''}`}
                  {...dropProps(key, d)}
                >
                  <span className="pl-mnum">{d.slice(8) === '01' ? fmt(d, { day: 'numeric', month: 'short' }) : Number(d.slice(8))}{hrs > 0 && <em className="mono"> {fmtH(hrs)}</em>}</span>
                  {dayDue.map(dueChip)}
                  {dayEntries.map((e) => chip(e))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  };

  const sevenDays = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const dayLoad = sevenDays.map((d) => entries.filter((e) => e.task.dueAt === d && e.task.status !== 'done').reduce((s, e) => s + e.hours, 0));
  const maxLoad = Math.max(1, ...dayLoad);

  return (
    <Page wide>
      <div className="pl-ctl">
        <header className="pl-hero">
          <div>
            <div className="pl-eyebrow">{t('PRODUCTION · CENTRE DE PILOTAGE', 'PRODUCTION · CONTROL ROOM')}</div>
            <h1>{t('Planification', 'Planning')}</h1>
          </div>
          <MissionClock nextDue={nextDue} />
        </header>

        <div className="pl-telemetry" role="group" aria-label={t('Télémétrie', 'Telemetry')}>
          {tile(t('Aujourd’hui', 'Today'), String(todayCount), todayCount ? 'ok' : 'off', todayHours ? fmtH(todayHours) : t('rien de prévu', 'nothing planned'))}
          {tile(t('En retard', 'Late'), String(late.length), late.length ? 'bad' : 'ok', late.length ? t('à rattraper', 'to catch up') : t('aucun retard', 'on time'))}
          {tile(t('À planifier', 'To schedule'), String(unscheduled.length), unscheduled.length ? 'warn' : 'ok', t('sans date', 'no date'))}
          {tile(t('Charge de la période', 'Period load'), fmtH(rangeHours), 'ok', `${fmtNum(range.length)} ${t('tâches', 'tasks')}`)}
          {tile(t('Surcharges', 'Overloads'), String(overloads.length), overloads.length ? 'bad' : 'ok', t('jours de centre > capacité', 'centre days over capacity'))}
          {tile(t('Livraisons 7 jours', 'Deliveries 7 days'), String(soon.length), atRisk.length ? 'warn' : 'ok', atRisk.length ? t(`${atRisk.length} à risque`, `${atRisk.length} at risk`) : t('sous contrôle', 'under control'))}
          <div className="pl-tile pl-tile-chart" aria-label={t('Charge des 7 prochains jours', 'Load of the next 7 days')}>
            <span className="pl-tile-label">{t('Charge 7 jours', '7-day load')}</span>
            <div className="pl-spark">
              {dayLoad.map((h, i) => (
                <span key={sevenDays[i]} className="pl-spark-col" title={`${dayLabel(sevenDays[i])} : ${fmtH(h)}`}>
                  <i style={{ height: `${Math.max(4, (h / maxLoad) * 100)}%` }} className={h > 0 ? 'on' : ''} />
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="row row-wrap pl-bar">
          <div className="fu-views" role="group" aria-label={t('Regrouper le calendrier', 'Group the calendar')}>
            {GROUPS.map((g) => (
              <button key={g.id} type="button" className={group === g.id ? 'is-on' : ''} aria-pressed={group === g.id} disabled={isMonthView(view)} title={isMonthView(view) ? t('Le calendrier mensuel montre tout ensemble : passez en semaines pour regrouper.', 'The month calendar shows everything together: switch to weeks to group.') : undefined} onClick={() => setGroup(g.id)}>
                {g.icon} {lang === 'fr' ? g.fr : g.en}
              </button>
            ))}
          </div>
          <button className="btn btn-icon" aria-label={t('Période précédente', 'Previous period')} onClick={() => step(-1)}><ChevronLeft size={18} /></button>
          <button className="btn" disabled={atToday} onClick={goToday}>{t('Aujourd’hui', 'Today')}</button>
          <button className="btn btn-icon" aria-label={t('Période suivante', 'Next period')} onClick={() => step(1)}><ChevronRight size={18} /></button>
          <strong className="pl-range">{rangeLabel}</strong>
          <span className="spacer" />
          <div className="pl-views" role="group" aria-label={t('Vue', 'View')}>
            {VIEWS.map((v) => (
              <button key={v.id} type="button" className={view === v.id ? 'on' : ''} aria-pressed={view === v.id} onClick={() => setView(v.id)}>{lang === 'fr' ? v.fr : v.en}</button>
            ))}
          </div>
          <label className="row small muted" style={{ gap: 6 }}>
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> {t('Masquer les tâches faites', 'Hide done tasks')}
          </label>
        </div>

        <MachinePlan canManage={canManage} />

        {!open.length ? (
          <div className="card"><Empty icon={<CalendarClock size={36} />} title={loading ? t('Chargement…', 'Loading…') : t('Aucun ordre de travail à planifier', 'No work order to plan')} /></div>
        ) : (
          <div className="pl-layout">
            <div className="card pl-cal">
              {isMonthView(view) ? monthGrid() : weeks.map((days) => weekGrid(days))}
            </div>

            <aside className="pl-side">
              <section className="card pl-tray pl-alerts">
                <h3><AlertTriangle size={15} aria-hidden="true" /> {t('Alertes', 'Alerts')} <span className={`badge ${overloads.length + atRisk.length ? 'badge-err' : ''}`}>{overloads.length + atRisk.length}</span></h3>
                {overloads.length + atRisk.length === 0 && <p className="faint small" style={{ margin: 0 }}>{t('Aucune alerte : le plan tient.', 'No alert: the plan holds.')}</p>}
                <ul>
                  {overloads.slice(0, 6).map((o) => (
                    <li key={`${o.centre}${o.day}`}><span className="pl-led is-bad" /> <strong>{o.centre}</strong> {dayLabel(o.day)} : <span className="mono">{fmtH(o.hours)} / {o.cap} h</span></li>
                  ))}
                  {atRisk.map(({ wo, left }) => (
                    <li key={wo.id}><span className="pl-led is-warn" /> <button type="button" className="fu-link" onClick={() => nav(`/workorders/dossier/${wo.id}`)}>{fileNo(wo)}</button> {t(`livre dans ${daysBetween(today, wo.dueDate)} j, ${left} étape${left > 1 ? 's' : ''} à faire`, `due in ${daysBetween(today, wo.dueDate)} d, ${left} step${left > 1 ? 's' : ''} left`)}</li>
                  ))}
                </ul>
              </section>
              <section className="card pl-tray">
                <h3>{t('À planifier', 'To schedule')} <span className="badge">{unscheduled.length}</span></h3>
                {unscheduled.length ? (
                  <>
                    <p className="faint small" style={{ margin: '0 0 8px' }}>{canManage ? t('Glisse une tâche sur un jour du calendrier.', 'Drag a task onto a day of the calendar.') : t('Tâches sans date.', 'Tasks without a date.')}</p>
                    <div className="pl-tray-list">{unscheduled.map((e) => chip(e))}</div>
                  </>
                ) : (
                  <p className="faint small" style={{ margin: 0 }}>{t('Toutes les tâches ont une date.', 'Every task has a date.')}</p>
                )}
              </section>
              <section className="card pl-tray">
                <h3>{t('En retard', 'Late')} <span className={`badge ${late.length ? 'badge-err' : ''}`}>{late.length}</span></h3>
                {late.length ? (
                  <div className="pl-tray-list">{late.map((e) => chip(e))}</div>
                ) : (
                  <p className="faint small" style={{ margin: 0 }}>{t('Aucune tâche en retard.', 'No late task.')}</p>
                )}
              </section>
            </aside>
          </div>
        )}
      </div>
    </Page>
  );
}

/** A row of the week grid: its header cell, then its seven day cells. */
function Row({ label, sub, children }: { label: string; sub?: string; children: ReactNode }) {
  return (
    <>
      <div className="pl-rowhead"><span>{label}{sub && <small>{sub}</small>}</span></div>
      {children}
    </>
  );
}
