import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ChevronRight, Flag } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { Avatar, useUsers } from '../ui';
import { changeWorkOrder, workOrders } from '../stores';
import { DEPARTMENTS, DEPARTMENT_LABEL, isOpen, todayIso, type Department, type WorkOrder, type WorkOrderTask } from '../types';

const DAY = 86_400_000;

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

interface Entry {
  wo: WorkOrder;
  task: WorkOrderTask;
}

/**
 * Planning: the shop's calendar. One or two weeks show departments (rows) by day (columns); one or two months show a
 * classic month calendar. Each task sits on the day it is due. Managers drag a task to another day (in the week views,
 * another department too) to re-plan it, and pull unscheduled tasks from the tray onto the calendar. Order due dates
 * are flagged in red.
 */
export function Planning() {
  const { t, lang } = useI18n();
  const nav = useNavigate();
  const { user, can } = useAuth();
  const canManage = can('workorders.manage');
  const { rows, loading } = useCollection(workOrders);
  const { byId } = useUsers();
  const today = todayIso();
  const [view, setViewState] = useState<View>(() => {
    const v = localStorage.getItem(VIEW_KEY);
    return VIEWS.some((x) => x.id === v) ? (v as View) : 'week';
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
  const entries = useMemo<Entry[]>(() => open.flatMap((wo) => wo.tasks.map((task) => ({ wo, task }))), [open]);
  const visible = (e: Entry) => !hideDone || e.task.status !== 'done';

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

  const move = (key: string, day: string, dept?: Department) => {
    const [woId, taskId] = key.split('|');
    const wo = rows.find((r) => r.id === woId);
    const task = wo?.tasks.find((x) => x.id === taskId);
    if (!wo || !task || !user) return;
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

  const chip = (e: Entry, showDept = false) => {
    const who = e.task.assigneeId ? byId.get(e.task.assigneeId) : undefined;
    const lateTask = !!e.task.dueAt && e.task.dueAt < today && e.task.status !== 'done';
    return (
      <div
        key={`${e.wo.id}${e.task.id}`}
        className={`pl-chip is-${e.task.status} ${lateTask ? 'is-late' : ''}`}
        draggable={canManage}
        role="button"
        tabIndex={0}
        title={`${e.wo.no} · ${e.wo.project || ''} — ${e.task.title}`}
        onDragStart={(ev) => ev.dataTransfer.setData('text/plain', `${e.wo.id}|${e.task.id}`)}
        onClick={() => nav(`/workorders/${e.wo.id}`)}
        onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && nav(`/workorders/${e.wo.id}`)}
      >
        <span className="pl-chip-no mono">{e.wo.no}{showDept ? ` · ${t(DEPARTMENT_LABEL[e.task.department])}` : ''}</span>
        <span className="pl-chip-title">{e.task.title}</span>
        {who && <Avatar user={who} size={18} />}
      </div>
    );
  };

  const dueChip = (wo: WorkOrder) => (
    <button key={wo.id} type="button" className="pl-due" onClick={() => nav(`/workorders/${wo.id}`)} title={wo.project}>
      <Flag size={10} /> <span className="mono">{wo.no}</span> {wo.customer}
    </button>
  );

  /** One week as departments (rows) by day (columns). */
  const weekGrid = (days: string[]) => (
    <div key={days[0]} className="pl-grid" style={{ gridTemplateColumns: '120px repeat(7, minmax(120px, 1fr))' }}>
      <div className="pl-corner" />
      {days.map((d) => (
        <div key={d} className={`pl-dayhead ${d === today ? 'is-today' : ''} ${[0, 6].includes(fromIso(d).getDay()) ? 'is-weekend' : ''}`}>{dayLabel(d)}</div>
      ))}

      <div className="pl-rowhead pl-rowhead-due"><Flag size={14} /> {t('Échéances', 'Due dates')}</div>
      {days.map((d) => (
        <div key={`due-${d}`} className={`pl-cell pl-cell-due ${d === today ? 'is-today' : ''}`}>
          {dueOrders.filter((wo) => wo.dueDate === d).map(dueChip)}
        </div>
      ))}

      {DEPARTMENTS.map((dept) => (
        <Row key={dept} label={t(DEPARTMENT_LABEL[dept])}>
          {days.map((d) => {
            const key = `${dept}|${d}`;
            return (
              <div key={key} className={`pl-cell ${d === today ? 'is-today' : ''} ${over === key ? 'is-over' : ''}`} {...dropProps(key, d, dept)}>
                {entries.filter((e) => e.task.department === dept && e.task.dueAt === d && visible(e)).map((e) => chip(e))}
              </div>
            );
          })}
        </Row>
      ))}
    </div>
  );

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
              return (
                <div
                  key={d}
                  className={`pl-mday ${d === today ? 'is-today' : ''} ${shown.has(monthOf(d)) ? '' : 'is-out'} ${over === key ? 'is-over' : ''}`}
                  {...dropProps(key, d)}
                >
                  <span className="pl-mnum">{d.slice(8) === '01' ? fmt(d, { day: 'numeric', month: 'short' }) : Number(d.slice(8))}</span>
                  {dayDue.map(dueChip)}
                  {dayEntries.map((e) => chip(e, true))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  };

  return (
    <Page wide>
      <PageHeader eyebrow={t('Production', 'Production')} title={t('Planification', 'Planning')} />

      <div className="row row-wrap pl-bar">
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

      {!open.length ? (
        <div className="card"><Empty icon={<CalendarClock size={36} />} title={loading ? t('Chargement…', 'Loading…') : t('Aucun ordre de travail à planifier', 'No work order to plan')} /></div>
      ) : (
        <div className="pl-layout">
          <div className="card pl-cal">
            {isMonthView(view) ? monthGrid() : weeks.map((days) => weekGrid(days))}
          </div>

          <aside className="pl-side">
            <section className="card pl-tray">
              <h3>{t('À planifier', 'To schedule')} <span className="badge">{unscheduled.length}</span></h3>
              {unscheduled.length ? (
                <>
                  <p className="faint small" style={{ margin: '0 0 8px' }}>{canManage ? t('Glisse une tâche sur un jour du calendrier.', 'Drag a task onto a day of the calendar.') : t('Tâches sans date.', 'Tasks without a date.')}</p>
                  <div className="pl-tray-list">{unscheduled.map((e) => chip(e, true))}</div>
                </>
              ) : (
                <p className="faint small" style={{ margin: 0 }}>{t('Toutes les tâches ont une date.', 'Every task has a date.')}</p>
              )}
            </section>
            <section className="card pl-tray">
              <h3>{t('En retard', 'Late')} <span className={`badge ${late.length ? 'badge-err' : ''}`}>{late.length}</span></h3>
              {late.length ? (
                <div className="pl-tray-list">{late.map((e) => chip(e, true))}</div>
              ) : (
                <p className="faint small" style={{ margin: 0 }}>{t('Aucune tâche en retard.', 'No late task.')}</p>
              )}
            </section>
          </aside>
        </div>
      )}
    </Page>
  );
}

/** A department row of the week grid: its header cell, then its seven day cells. */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <div className="pl-rowhead">{label}</div>
      {children}
    </>
  );
}
