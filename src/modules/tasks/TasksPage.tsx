import { useMemo, useState, type DragEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Kanban, List, Plus, Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { useI18n, type L } from '@/i18n';
import { TASK_PRIORITY, TASK_STATUS, type TaskPriorityKey, type TaskStatus } from '@/modules/tools/pm/schemas';
import { DoneButton, Due, LinkChips, Marks, People, PRIORITY_LABEL, QuickActions, STATUS_LABEL, TaskLine, useRun, useTaskText } from './bits';
import { isCustomer, useReorder } from './MyDay';
import { addDays, bucketOf, moveBefore, sideOf, sortTasks, todayIn, weekday, type Bucket, type TaskView } from './model';
import { closeTask, patchTask, reopenTask, saveOrder, useLive, usePeople } from './store';
import { useTasks } from './TaskProvider';

const BUCKETS: [Bucket, L][] = [['overdue', { fr: 'En retard', en: 'Overdue' }], ['today', { fr: 'Aujourd’hui', en: 'Today' }], ['upcoming', { fr: '7 prochains jours', en: 'Next 7 days' }], ['later', { fr: 'Plus tard', en: 'Later' }], ['undated', { fr: 'Sans échéance', en: 'No due date' }]];
type Order = (moved: string, before: string) => void;
interface ViewProps { rows: TaskView[]; today: string; reload: () => void; onMove: Order }

function ListView({ rows, today, reload, onMove, sortable }: ViewProps & { sortable: boolean }) {
  const { t } = useI18n();
  return (
    <>
      {BUCKETS.map(([k, label]) => {
        const some = rows.filter((x) => x.status !== 'done' && bucketOf(x.dueDate, today) === k);
        return some.length ? <Group key={k} title={t(label)} tone={k} rows={some} today={today} reload={reload} onMove={onMove} sortable={sortable} /> : null;
      })}
      {rows.some((x) => x.status === 'done') && <Group title={t('Fermées (90 derniers jours)', 'Closed (last 90 days)')} tone="later" rows={rows.filter((x) => x.status === 'done').sort((a, b) => b.completedAt.localeCompare(a.completedAt))} today={today} reload={reload} onMove={onMove} sortable={false} />}
    </>
  );
}
function Group({ title, tone, rows, today, reload, onMove, sortable }: ViewProps & { title: string; tone: string; sortable: boolean }) {
  const drag = useReorder(rows.map((x) => x.id), onMove);
  return (
    <section className="tk-group">
      <h2 className={tone}>{title} <span className="md-n">{rows.length}</span></h2>
      <ul className="tk-list">{rows.map((x) => <TaskLine key={x.id} task={x} today={today} reload={reload} who drag={sortable ? drag(x.id) : undefined} />)}</ul>
    </section>
  );
}

function BoardView({ rows, today, reload, onMove, by }: ViewProps & { by: 'status' | 'priority' }) {
  const { t } = useI18n();
  const { openTask } = useTasks();
  const { title } = useTaskText();
  const { run } = useRun();
  const [dragged, setDragged] = useState('');
  const [over, setOver] = useState('');
  const cols: { key: string; label: L; rows: TaskView[] }[] = by === 'status'
    ? TASK_STATUS.map((k) => ({ key: k, label: STATUS_LABEL[k], rows: rows.filter((x) => x.status === k) }))
    : TASK_PRIORITY.slice().reverse().map((k) => ({ key: k, label: PRIORITY_LABEL[k], rows: rows.filter((x) => x.status !== 'done' && x.priority === k) }));
  const drop = async (e: DragEvent, col: string, before = '') => {
    e.preventDefault();
    e.stopPropagation();
    const x = rows.find((r) => r.id === dragged);
    setDragged(''); setOver('');
    if (!x || x.id === before) return;
    if (x[by] !== col) {
      if (!x.mayEdit) return;
      const ok = await run(() => (by === 'priority' ? patchTask(x.id, { priority: col as TaskPriorityKey }) : col === 'done' ? closeTask(x.id) : x.status === 'done' && col === 'todo' ? reopenTask(x.id) : patchTask(x.id, { status: col as TaskStatus })));
      if (!ok) return;
      reload();
    }
    onMove(x.id, before);
  };
  return (
    <div className="tk-board">
      {cols.map((c) => (
        <section key={c.key} className={`tk-col ${over === c.key ? 'over' : ''}`} aria-label={t(c.label)} onDragOver={(e) => { if (dragged) { e.preventDefault(); setOver(c.key); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(''); }} onDrop={(e) => void drop(e, c.key)}>
          <h2>{t(c.label)} <span className="md-n">{c.rows.length}</span></h2>
          {c.rows.slice(0, 100).map((x) => (
            <article key={x.id} className={`tk-card ${dragged === x.id ? 'dragging' : ''} ${x.status === 'done' ? 'done' : ''}`} draggable={x.mayEdit} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.id); setDragged(x.id); }} onDragEnd={() => { setDragged(''); setOver(''); }} onDrop={(e) => void drop(e, c.key, x.id)}>
              <div className="tk-card-top"><DoneButton task={x} reload={reload} /><button type="button" className="tk-title" onClick={() => openTask(x.id)}>{title(x)}</button></div>
              <div className="tk-sub"><LinkChips task={x} max={1} /><Marks task={x} /></div>
              <div className="row"><Due task={x} today={today} /><span className="spacer" /><QuickActions task={x} today={today} reload={reload} /><People ids={x.assigneeIds} size={22} /></div>
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}

function CalendarView({ rows, today, reload }: Omit<ViewProps, 'onMove'>) {
  const { t } = useI18n();
  const { format, title } = useTaskText();
  const { openTask, newTask } = useTasks();
  const { run } = useRun();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [dragged, setDragged] = useState('');
  const [over, setOver] = useState('');
  const first = `${month}-01`;
  const start = addDays(first, -((weekday(first) + 6) % 7));
  const step = (n: number) => { const d = new Date(`${first}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); setMonth(d.toISOString().slice(0, 7)); };
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i)).filter((d, i) => i < 35 || d.slice(0, 7) === month || addDays(start, 35).slice(0, 7) === month);
  const byDay = useMemo(() => { const m = new Map<string, TaskView[]>(); for (const x of rows) if (x.dueDate) m.set(x.dueDate, [...(m.get(x.dueDate) ?? []), x]); return m; }, [rows]);
  const drop = async (day: string) => {
    const x = rows.find((r) => r.id === dragged);
    setDragged(''); setOver('');
    if (x && x.dueDate !== day && (await run(() => patchTask(x.id, { dueDate: day }), t(`Déplacée au ${format(day, { day: 'numeric', month: 'long' })}`, `Moved to ${format(day, { day: 'numeric', month: 'long' })}`)))) reload();
  };
  return (
    <div className="tk-cal">
      <div className="row tk-cal-head">
        <button type="button" className="btn btn-icon btn-sm" onClick={() => step(-1)} aria-label={t('Mois précédent', 'Previous month')}><ChevronLeft size={16} /></button>
        <h2>{format(first, { month: 'long', year: 'numeric' })}</h2>
        <button type="button" className="btn btn-icon btn-sm" onClick={() => step(1)} aria-label={t('Mois suivant', 'Next month')}><ChevronRight size={16} /></button>
        {month !== today.slice(0, 7) && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMonth(today.slice(0, 7))}>{t('Aujourd’hui', 'Today')}</button>}
      </div>
      <div className="tk-cal-grid">
        {Array.from({ length: 7 }, (_, i) => <div key={i} className="tk-cal-wd">{format(addDays(start, i), { weekday: 'short' })}</div>)}
        {days.map((d) => {
          const some = byDay.get(d) ?? [];
          return (
            <div key={d} className={`tk-cal-day ${d.slice(0, 7) === month ? '' : 'out'} ${d === today ? 'today' : ''} ${over === d ? 'over' : ''} ${some.length ? '' : 'none'}`} onDragOver={(e) => { if (dragged) { e.preventDefault(); setOver(d); } }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); void drop(d); }}>
              <div className="tk-cal-num"><span>{Number(d.slice(8))}</span><span className="tk-cal-long">{format(d, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                <button type="button" className="tk-cal-add" onClick={() => newTask({ dueDate: d })} aria-label={t(`Nouvelle tâche le ${format(d, { day: 'numeric', month: 'long' })}`, `New task on ${format(d, { day: 'numeric', month: 'long' })}`)}><Plus size={13} /></button></div>
              {some.slice(0, 4).map((x) => <button key={x.id} type="button" className={`tk-cal-item ${x.status === 'done' ? 'done' : bucketOf(x.dueDate, today)} ${x.priority}`} draggable={x.mayEdit && x.status !== 'done'} onDragStart={(e) => { e.dataTransfer.setData('text/plain', x.id); setDragged(x.id); }} onDragEnd={() => setDragged('')} title={title(x)} onClick={() => openTask(x.id)}>{title(x)}</button>)}
              {some.length > 4 && <details className="tk-cal-more"><summary>{t(`${some.length - 4} de plus`, `${some.length - 4} more`)}</summary>{some.slice(4).map((x) => <button key={x.id} type="button" className="tk-cal-item" onClick={() => openTask(x.id)}>{title(x)}</button>)}</details>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const VIEWS = [['liste', List, { fr: 'Liste', en: 'List' }], ['kanban', Kanban, { fr: 'Kanban', en: 'Kanban' }], ['calendrier', CalendarDays, { fr: 'Calendrier', en: 'Calendar' }]] as const;

export function TasksPage() {
  const { t } = useI18n();
  const { user, can } = useAuth();
  const { newTask, openTask } = useTasks();
  const { title } = useTaskText();
  const people = usePeople();
  // Everything is in the address: a filtered view can be kept as a bookmark or sent to a colleague.
  const [q, setQ] = useSearchParams();
  const get = (k: string) => q.get(k) ?? '';
  const set = (k: string, v: string) => setQ((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const view = VIEWS.some(([k]) => k === get('vue')) ? get('vue') : 'liste';
  const mayTeam = can('tasks.team') || can('tasks.team.all');
  const who = get('qui') === 'equipe' && !mayTeam ? '' : get('qui');
  const { data, failed, reload } = useLive<{ today: string; tasks: TaskView[]; order: string[] }>(who === 'equipe' ? '/tasks?scope=team' : '/tasks', 'pm.tasks');
  const [order, setOrder] = useState<string[]>();
  const [text, setText] = useState('');
  const today = data?.today ?? todayIn();
  const department = new Map(people.map((p) => [p.id, p.department]));
  const customers = useMemo(() => [...new Map((data?.tasks ?? []).flatMap((x) => x.links.filter((l) => l.field === 'accountId' && !l.hidden)).map((l) => [l.id, l.label]))].sort((a, b) => a[1].localeCompare(b[1])), [data]);
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const closed = get('etat') === 'fermees';
  const side = (x: TaskView) => sideOf(x, user?.id ?? '');
  const shown = (data?.tasks ?? []).filter((x) =>
    (who === 'equipe' || (who === 'confiees' ? side(x) === 'delegated' : who === 'engagements' ? side(x) === 'commitment' : side(x) !== 'delegated' && (who !== 'suivis' || isCustomer(x))))
    && (view === 'liste' ? (x.status === 'done') === closed : view === 'calendrier' || x.status !== 'done' || x.completedAt.slice(0, 10) >= addDays(today, -7))
    && (!get('personne') || x.assigneeIds.includes(get('personne')))
    && (!get('client') || x.accountId === get('client'))
    && (!get('service') || x.assigneeIds.some((id) => department.get(id) === get('service')))
    && (!get('priorite') || x.priority === get('priorite'))
    && (!get('echeance') || bucketOf(x.dueDate, today) === get('echeance'))
    && fold(`${title(x)} ${x.links.map((l) => l.label).join(' ')}`).includes(fold(text.trim())));
  const rows = data ? sortTasks(shown, order ?? data.order, today) : [];
  const onMove: Order = (moved, before) => {
    // The order covers all my tasks, not only those the filters show.
    const next = moveBefore(sortTasks(data?.tasks ?? [], order ?? data?.order ?? [], today).map((x) => x.id), moved, before);
    setOrder(next);
    void saveOrder(next).catch(() => undefined);
  };
  const filtered = ['personne', 'client', 'service', 'priorite', 'echeance'].some(get) || !!text;
  const pick = (k: string, label: string, options: [string, string][]) => (
    <select className={`select tk-filter ${get(k) ? 'on' : ''}`} value={get(k)} onChange={(e) => set(k, e.target.value)} aria-label={label}><option value="">{label}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  );
  const departments = [...new Set(people.map((p) => p.department).filter(Boolean))].sort();
  return (
    <Page wide>
      <PageHeader title={t('Tâches', 'Tasks')} actions={<button type="button" className="btn btn-primary" onClick={() => newTask()}><Plus size={16} aria-hidden="true" /> {t('Nouvelle tâche', 'New task')}</button>} />
      <div className="tk-bar">
        <div className="seg" role="group" aria-label={t('Quelles tâches', 'Which tasks')}>
          {([['', t('Les miennes', 'Mine')], ['suivis', t('Suivis clients', 'Customer follow-ups')], ['engagements', t('Engagements', 'Commitments')], ['confiees', t('Confiées', 'Handed over')], ...(mayTeam ? [['equipe', t('Équipe', 'Team')]] : [])] as [string, string][]).map(([k, l]) => <button key={k} type="button" className={who === k ? 'on' : ''} aria-pressed={who === k} onClick={() => set('qui', k)}>{l}</button>)}
        </div>
        <div className="seg" role="group" aria-label={t('Affichage', 'View')}>
          {VIEWS.map(([k, Icon, l]) => <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => set('vue', k === 'liste' ? '' : k)}><Icon size={14} aria-hidden="true" /> {t(l)}</button>)}
        </div>
        {view === 'kanban' && <select className="select tk-filter" value={get('colonnes')} onChange={(e) => set('colonnes', e.target.value)} aria-label={t('Colonnes', 'Columns')}><option value="">{t('Par avancement', 'By progress')}</option><option value="priorite">{t('Par priorité', 'By priority')}</option></select>}
        {view === 'liste' && <select className="select tk-filter" value={get('etat')} onChange={(e) => set('etat', e.target.value)} aria-label={t('État', 'State')}><option value="">{t('Ouvertes', 'Open')}</option><option value="fermees">{t('Fermées', 'Closed')}</option></select>}
      </div>
      <div className="tk-bar">
        <label className="tk-search"><Search size={14} aria-hidden="true" /><input className="input" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Chercher', 'Search')} aria-label={t('Chercher une tâche', 'Search a task')} /></label>
        {(who === 'confiees' || who === 'equipe') && pick('personne', t('Toutes les personnes', 'Everyone'), people.map((p) => [p.id, p.name]))}
        {(who === 'confiees' || who === 'equipe') && departments.length > 0 && pick('service', t('Tous les services', 'All departments'), departments.map((d) => [d, d]))}
        {customers.length > 0 && pick('client', t('Tous les clients', 'All customers'), customers)}
        {pick('priorite', t('Toutes les priorités', 'All priorities'), [...TASK_PRIORITY].reverse().map((p) => [p, t(PRIORITY_LABEL[p])]))}
        {view !== 'calendrier' && pick('echeance', t('Toutes les échéances', 'All due dates'), BUCKETS.map(([k, l]) => [k, t(l)]))}
        {filtered && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setText(''); setQ((p) => { const n = new URLSearchParams(p); ['personne', 'client', 'service', 'priorite', 'echeance'].forEach((k) => n.delete(k)); return n; }, { replace: true }); }}>{t('Effacer les filtres', 'Clear filters')}</button>}
      </div>
      {!data ? <p className="muted">{failed ? t('Les tâches n’ont pas pu être lues.', 'The tasks could not be read.') : t('Chargement…', 'Loading…')}</p>
        : view === 'kanban' ? <BoardView rows={rows} today={today} reload={() => void reload()} onMove={onMove} by={get('colonnes') === 'priorite' ? 'priority' : 'status'} />
        : view === 'calendrier' ? <CalendarView rows={rows} today={today} reload={() => void reload()} />
        : rows.length ? <ListView rows={rows} today={today} reload={() => void reload()} onMove={onMove} sortable={who !== 'equipe'} />
        : <div className="card empty"><p>{filtered ? t('Aucune tâche avec ces filtres.', 'No task with these filters.') : closed ? t('Aucune tâche fermée récemment.', 'No task closed recently.') : t('Aucune tâche ouverte.', 'No open tasks.')}</p></div>}
      {data && get('tache') && <OpenOnce id={get('tache')} open={openTask} clear={() => set('tache', '')} />}
    </Page>
  );
}
/** A link to one task (/tasks?tache=…): opened once, then the address is cleaned. */
function OpenOnce({ id, open, clear }: { id: string; open: (id: string) => void; clear: () => void }) {
  const [done, setDone] = useState(false);
  if (!done) queueMicrotask(() => { setDone(true); open(id); clear(); });
  return null;
}
