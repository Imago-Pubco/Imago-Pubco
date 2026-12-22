/** Small pieces shared by My day, the task pages and the dialogs. */
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { CalendarClock, Check, Flag, Handshake, Hourglass, Mail, MessageSquare, Paperclip, Repeat, UserRoundPlus } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useToast } from '@/components/ui';
import { useI18n, type L } from '@/i18n';
import { Avatar } from '@/modules/admin/pages/Users';
import type { TaskPriorityKey, TaskStatus } from '@/modules/tools/pm/schemas';
import { addDays, bucketOf, daysBetween, LINK_LABEL, SYSTEM, weekday, type TaskView } from './model';
import { closeTask, errorText, patchTask, reopenTask, usePeople } from './store';
import { useTasks } from './TaskProvider';
import './tasks.css';

export const PRIORITY_LABEL: Record<TaskPriorityKey, L> = { urgent: { fr: 'Urgente', en: 'Urgent' }, high: { fr: 'Haute', en: 'High' }, normal: { fr: 'Normale', en: 'Normal' }, low: { fr: 'Basse', en: 'Low' } };
export const STATUS_LABEL: Record<TaskStatus, L> = { todo: { fr: 'À faire', en: 'To do' }, doing: { fr: 'En cours', en: 'In progress' }, review: { fr: 'À approuver', en: 'To approve' }, done: { fr: 'Terminée', en: 'Done' } };

export function useTaskText() {
  const { t, lang } = useI18n();
  const locale = lang === 'fr' ? 'fr-CA' : 'en-CA';
  const format = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00`).toLocaleDateString(locale, o);
  const due = (day: string, today: string) => {
    const n = daysBetween(today, day);
    if (n === 0) return t('Aujourd’hui', 'Today');
    if (n === 1) return t('Demain', 'Tomorrow');
    if (n === -1) return t('Hier', 'Yesterday');
    if (n < 0) return t(`${-n} jours de retard`, `${-n} days late`);
    return n < 7 ? format(day, { weekday: 'long' }) : format(day, { day: 'numeric', month: 'short', ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) });
  };
  return { due, format, title: (x: Pick<TaskView, 'name' | 'autoTitle'>) => (x.autoTitle ? t(x.autoTitle) : x.name) };
}

export function usePersonName() {
  const { t } = useI18n();
  const people = usePeople();
  return (id: string) => (id === SYSTEM ? t('Suivi automatique', 'Automatic follow-up') : people.find((p) => p.id === id)?.name ?? (id ? '…' : '—'));
}

/** Runs an action, says what happened and shows a refusal in plain words. */
export function useRun() {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, done?: string): Promise<T | undefined> => {
    setBusy(true);
    try { const r = await fn(); if (done) toast(done); return r; } catch (e) { toast(t(errorText(e)), 'err'); return undefined; } finally { setBusy(false); }
  };
  return { run, busy };
}

/** A small window under its button, above everything (never cut by the card holding it). */
export function Pop({ label, icon, children, className = 'btn btn-ghost btn-icon btn-sm', wide, title }: { label: string; icon: ReactNode; children: (close: () => void) => ReactNode; className?: string; wide?: boolean; /** Heading shown inside. */ title?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>();
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); btn.current?.focus(); };
  useLayoutEffect(() => {
    if (!open || !btn.current || !box.current) { setPos(undefined); return; }
    const b = btn.current.getBoundingClientRect(), w = box.current.offsetWidth, h = box.current.offsetHeight;
    setPos({ left: Math.max(8, Math.min(b.right - w, innerWidth - w - 8)), top: b.bottom + h + 12 > innerHeight && b.top > h + 12 ? b.top - h - 6 : Math.min(b.bottom + 6, Math.max(8, innerHeight - h - 8)) });
    box.current.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: Event) => { const n = e.target as Node; if (!box.current?.contains(n) && !btn.current?.contains(n)) setOpen(false); };
    // Escape closes this window only, not the dialog under it.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const scroll = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', scroll, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true); document.removeEventListener('scroll', scroll, true); };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" className={className} aria-label={label} title={label} aria-expanded={open} aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>{icon}</button>
      {open && createPortal(
        <div ref={box} className={`tk-pop card ${wide ? 'wide' : ''}`} role="dialog" aria-label={title ?? label} style={pos ?? { top: 0, left: 0, visibility: 'hidden' }} onClick={(e) => e.stopPropagation()}>
          {title && <div className="tk-pop-title">{title}</div>}
          {children(close)}
        </div>, document.body)}
    </>
  );
}

export function PersonPicker({ exclude = [], onPick }: { exclude?: string[]; onPick: (id: string) => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const people = usePeople();
  const [q, setQ] = useState('');
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const rows = people.filter((p) => !exclude.includes(p.id) && fold(`${p.name} ${p.department}`).includes(fold(q.trim())));
  return (
    <>
      <input className="input input-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Chercher une personne', 'Find a person')} aria-label={t('Chercher une personne', 'Find a person')} />
      <div className="tk-pop-list">
        {rows.slice(0, 40).map((p) => (
          <button key={p.id} type="button" className="tk-pop-item" onClick={() => onPick(p.id)}>
            <Avatar name={p.name} size={24} /> <span>{p.name}{p.id === user?.id ? ` (${t('moi', 'me')})` : ''}</span> <span className="faint small">{p.department}</span>
          </button>
        ))}
        {!rows.length && <p className="muted small">{t('Personne à ce nom.', 'Nobody by that name.')}</p>}
      </div>
    </>
  );
}

export function PostponeMenu({ task, today, onDone }: { task: TaskView; today: string; onDone: (day: string) => void }) {
  const { t } = useI18n();
  const { format } = useTaskText();
  const base = task.dueDate > today ? task.dueDate : today;
  const monday = addDays(today, ((8 - weekday(today)) % 7) || 7);
  const short = { weekday: 'short', day: 'numeric', month: 'short' } as const;
  const choices = [[t('Demain', 'Tomorrow'), addDays(today, 1)], [t('Lundi prochain', 'Next Monday'), monday], [t('Une semaine de plus', 'One week more'), addDays(base, 7)]].filter(([, d]) => d > base || task.dueDate < today);
  return (
    <>
      {choices.map(([label, d]) => <button key={label} type="button" className="tk-pop-item" onClick={() => onDone(d)}><span>{label}</span><span className="faint small">{format(d, short)}</span></button>)}
      <label className="tk-pop-date"><span className="small muted">{t('Autre date', 'Another date')}</span><input className="input input-sm" type="date" min={today} defaultValue={task.dueDate} onChange={(e) => { if (e.target.value >= today && e.target.value !== task.dueDate) onDone(e.target.value); }} /></label>
    </>
  );
}

/** Postpone and hand over, in one click each. */
export function QuickActions({ task, today, reload }: { task: TaskView; today: string; reload: () => void }) {
  const { t } = useI18n();
  const { format } = useTaskText();
  const { run, busy } = useRun();
  const name = usePersonName();
  if (!task.mayEdit || task.status === 'done') return null;
  return (
    <span className="tk-actions" aria-busy={busy}>
      <Pop label={t('Reporter', 'Postpone')} title={t('Reporter au', 'Postpone to')} icon={<CalendarClock size={15} />}>
        {(close) => <PostponeMenu task={task} today={today} onDone={(d) => { close(); void run(() => patchTask(task.id, { dueDate: d }), t(`Reportée au ${format(d, { day: 'numeric', month: 'long' })}`, `Postponed to ${format(d, { day: 'numeric', month: 'long' })}`)).then(reload); }} />}
      </Pop>
      <Pop label={t('Confier', 'Hand over')} title={t('Confier à', 'Hand over to')} icon={<UserRoundPlus size={15} />}>
        {(close) => <PersonPicker exclude={task.assigneeIds} onPick={(id) => { close(); void run(() => patchTask(task.id, { assigneeIds: [id] }), t(`Confiée à ${name(id)}`, `Handed over to ${name(id)}`)).then(reload); }} />}
      </Pop>
    </span>
  );
}

export function DoneButton({ task, reload }: { task: TaskView; reload: () => void }) {
  const { t } = useI18n();
  const { title } = useTaskText();
  const { run, busy } = useRun();
  const done = task.status === 'done';
  const label = done ? t('Rouvrir', 'Reopen') : t('Terminer', 'Complete');
  return (
    <button type="button" className={`tk-check ${done ? 'on' : ''} ${busy ? 'busy' : ''}`} disabled={!task.mayEdit || busy} title={label} aria-label={`${label} : ${title(task)}`}
      onClick={(e) => { e.stopPropagation(); void run(() => (done ? reopenTask(task.id) : closeTask(task.id)), done ? t('Tâche rouverte', 'Task reopened') : t('Terminée', 'Completed')).then(reload); }}>
      <Check size={13} strokeWidth={3} aria-hidden="true" />
    </button>
  );
}

export function LinkChips({ task, max = 2 }: { task: TaskView; max?: number }) {
  const { t } = useI18n();
  // The most precise record first, then the customer.
  const rows = [...task.links].reverse().slice(0, max);
  return (
    <>
      {rows.map((l) => {
        const text = l.hidden ? `${t(LINK_LABEL[l.field])} (${t('accès réservé', 'restricted')})` : l.label;
        return l.url ? <Link key={l.field} to={l.url} className="tk-link" title={`${t(LINK_LABEL[l.field])} : ${text}`} onClick={(e) => e.stopPropagation()}>{text}</Link>
          : <span key={l.field} className="tk-link off" title={t(LINK_LABEL[l.field])}>{text}</span>;
      })}
    </>
  );
}

export function Due({ task, today }: { task: TaskView; today: string }) {
  const { due, format } = useTaskText();
  if (!task.dueDate) return null;
  const b = task.status === 'done' ? 'later' : bucketOf(task.dueDate, today);
  return <span className={`tk-due ${b}`} title={format(task.dueDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}>{task.status === 'done' ? format(task.dueDate, { day: 'numeric', month: 'short' }) : due(task.dueDate, today)}</span>;
}

export function Marks({ task }: { task: TaskView }) {
  const { t } = useI18n();
  return (
    <>
      {(task.priority === 'urgent' || task.priority === 'high') && <span className={`tk-prio ${task.priority}`}><Flag size={12} aria-hidden="true" /> {t(PRIORITY_LABEL[task.priority])}</span>}
      {task.status !== 'todo' && task.status !== 'done' && <span className="tk-meta">{t(STATUS_LABEL[task.status])}</span>}
      {task.nature !== 'action' && <span className="tk-meta">{task.nature === 'waiting' ? <Hourglass size={12} aria-hidden="true" /> : <Handshake size={12} aria-hidden="true" />} {task.nature === 'waiting' ? (task.counterpart ? t(`Attend ${task.counterpart}`, `Waiting for ${task.counterpart}`) : t('Réponse attendue', 'Answer awaited')) : task.counterpart ? t(`Promis à ${task.counterpart}`, `Promised to ${task.counterpart}`) : t('Engagement', 'Commitment')}</span>}
      {task.email && <Mail size={12} className="faint" aria-label={t('Tirée d’un courriel', 'Made from an e-mail')} />}
      {task.rule && <span className="tk-meta" title={t('Créé par une règle de suivi, à partir des dossiers', 'Created by a follow-up rule, from the records')}>{t('Suivi automatique', 'Automatic follow-up')}</span>}
      {task.recurrence && <Repeat size={12} className="faint" aria-label={t('Récurrente', 'Recurring')} />}
      {task.comments > 0 && <span className="tk-meta"><MessageSquare size={12} aria-hidden="true" /> {task.comments}<span className="tk-sr"> {t('commentaires', 'comments')}</span></span>}
      {task.files > 0 && <span className="tk-meta"><Paperclip size={12} aria-hidden="true" /> {task.files}<span className="tk-sr"> {t('fichiers', 'files')}</span></span>}
    </>
  );
}

export function People({ ids, size = 24 }: { ids: string[]; size?: number }) {
  const name = usePersonName();
  return <span className="tk-people" title={ids.map(name).join(', ')}>{ids.slice(0, 3).map((id) => <Avatar key={id} name={name(id)} size={size} />)}{ids.length > 3 && <span className="small faint">+{ids.length - 3}</span>}</span>;
}

export interface DragProps { draggable: boolean; onDragStart: (e: DragEvent) => void; onDragOver: (e: DragEvent) => void; onDragLeave: () => void; onDrop: (e: DragEvent) => void; onDragEnd: () => void; className: string }

/** One task on one line (two on a phone). */
export function TaskLine({ task, today, reload, who, drag }: { task: TaskView; today: string; reload: () => void; /** Show who does it. */ who?: boolean; drag?: DragProps }) {
  const { openTask } = useTasks();
  const { title } = useTaskText();
  const { className = '', ...handlers } = drag ?? {};
  return (
    <li className={`tk-line ${task.status === 'done' ? 'done' : ''} ${className}`} {...handlers}>
      <DoneButton task={task} reload={reload} />
      <div className="tk-main">
        <button type="button" className="tk-title" onClick={() => openTask(task.id)}>{title(task)}</button>
        <div className="tk-sub"><LinkChips task={task} /><Marks task={task} /></div>
      </div>
      <Due task={task} today={today} />
      {who && <People ids={task.assigneeIds} />}
      <QuickActions task={task} today={today} reload={reload} />
    </li>
  );
}
