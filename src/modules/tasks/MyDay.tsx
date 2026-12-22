/** Ma journée / My day: the dashboard widget (src/pages/Home.tsx). One reading, /api/my-day, already limited to the person's rights. */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, CalendarDays, CheckCheck, Hourglass, Lightbulb, Mail, Plus, Send, UsersRound } from 'lucide-react';
import { Modal } from '@/components/ui';
import { api, API_MODE } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { Due, People, TaskLine, usePersonName, useRun, useTaskText, type DragProps } from './bits';
import { MeetingLine } from '@/modules/workspace/AgendaPage';
import { Suggestions } from '@/modules/workspace/bits';
import { bucketOf, moveBefore, sortTasks, type Approval, type MyDay, type RecommendationView, type TaskView } from './model';
import { saveOrder, useLive } from './store';
import { useTasks } from './TaskProvider';
import './tasks.css';

/** Drag to change one's own order; the parent gives the ids shown and receives the new order. */
export function useReorder(ids: string[], onMove: (moved: string, before: string) => void) {
  const [from, setFrom] = useState('');
  const [over, setOver] = useState('');
  return (id: string): DragProps => ({
    draggable: true,
    className: `${from === id ? 'dragging' : ''} ${over === id && from !== id ? 'over' : ''}`,
    onDragStart: (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); setFrom(id); },
    onDragOver: (e) => { if (from && ids.includes(from)) { e.preventDefault(); setOver(id); } },
    onDragLeave: () => setOver((o) => (o === id ? '' : o)),
    onDrop: (e) => { e.preventDefault(); setOver(''); if (from && from !== id) onMove(from, ids.indexOf(from) < ids.indexOf(id) ? ids[ids.indexOf(id) + 1] ?? '' : id); setFrom(''); },
    onDragEnd: () => { setFrom(''); setOver(''); },
  });
}

const APPROVAL: Record<Approval['kind'], L> = {
  invoice: { fr: 'Facture à comptabiliser', en: 'Invoice to post' }, po: { fr: 'Bon de commande', en: 'Purchase order' }, estimate: { fr: 'Estimation', en: 'Estimate' },
  requisition: { fr: 'Réquisition', en: 'Requisition' }, time: { fr: 'Heures', en: 'Time' }, task: { fr: 'Tâche', en: 'Task' },
};
const RULE: Record<string, L> = { customer_inactive: { fr: 'Reprendre contact', en: 'Get back in touch' } };

function Section({ icon, title, count, children }: { icon: ReactNode; title: string; count?: number; children: ReactNode }) {
  return <section className="md-section"><h3>{icon} {title}{count ? <span className="md-n">{count}</span> : null}</h3>{children}</section>;
}

function Recommendation({ r, reload }: { r: RecommendationView; reload: () => void }) {
  const { t, lang } = useI18n();
  const { format } = useTaskText();
  const { run, busy } = useRun();
  const [why, setWhy] = useState<string | null>(null);
  const decide = (body: object, done: string) => run(() => api(`/recommendations/${encodeURIComponent(r.id)}/decide`, { method: 'POST', body: { ...body, lang } }), done).then((x) => { if (x) setWhy(null); reload(); });
  const days = r.evidence.find((e) => e.code === 'days_quiet')?.value, last = r.evidence.find((e) => e.unit === 'date');
  return (
    <div className="md-reco">
      <div><strong>{t(RULE[r.rule] ?? { fr: 'À considérer', en: 'To consider' })}</strong>{r.account && <> · <Link to={`/sales/accounts/${encodeURIComponent(r.account.id)}`}>{r.account.name}</Link></>}</div>
      {last && <p className="small muted">{last.code === 'last_order' ? t('Dernière commande :', 'Last order:') : t('Dernière activité :', 'Last activity:')} {format(String(last.value), { day: 'numeric', month: 'long', year: 'numeric' })}{days !== undefined ? ` (${days} ${t('jours', 'days')})` : ''}</p>}
      <div className="row row-wrap" style={{ gap: 6 }}>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void decide({ to: 'converted' }, t('Ajoutée à vos tâches', 'Added to your tasks'))}><Plus size={13} aria-hidden="true" /> {t('En faire une tâche', 'Make it a task')}</button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void decide({ to: 'postponed' }, t('Reviendra plus tard', 'Will come back later'))}>{t('Plus tard', 'Later')}</button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setWhy('')}>{t('Écarter', 'Dismiss')}</button>
      </div>
      {why !== null && (
        <Modal open onClose={() => setWhy(null)} title={t('Pourquoi l’écarter ?', 'Why dismiss it?')} footer={<><button className="btn" onClick={() => setWhy(null)}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={!why.trim() || busy} onClick={() => void decide({ to: 'dismissed', note: why }, t('Écartée', 'Dismissed'))}>{t('Écarter', 'Dismiss')}</button></>}>
          <label className="field"><span>{t('Raison (aide à améliorer les suivantes)', 'Reason (helps improve the next ones)')}</span><input className="input" autoFocus maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
        </Modal>
      )}
    </div>
  );
}

type Show = 'priorities' | 'overdue' | 'today' | 'upcoming' | 'customers';
export const isCustomer = (x: TaskView) => x.links.some((l) => l.field === 'accountId' || l.field === 'requestId' || l.field === 'quoteId' || l.field === 'contactId');
const SHORT = 7;

export function MyDayWidget() {
  const { t } = useI18n();
  const { newTask, openTask } = useTasks();
  const { title, format } = useTaskText();
  const name = usePersonName();
  const { data, failed, reload } = useLive<MyDay>('/my-day', 'pm.tasks crm.recommendations core.identities');
  const [show, setShow] = useState<Show>('priorities');
  const [all, setAll] = useState(false);
  const [order, setOrder] = useState<string[]>();
  const today = data?.today ?? '';
  // An awaited answer is work only once its date has come; before, it is under "waiting for others".
  const chase = (x: TaskView) => x.nature !== 'waiting' || (!!x.dueDate && x.dueDate <= today);
  const others = data ? sortTasks([...data.tasks.filter((x) => !chase(x)), ...data.delegated], [], today) : [];
  const sorted = data ? sortTasks(data.tasks.filter(chase), order ?? data.order, today) : [];
  const is = (k: Show, x: TaskView) => (k === 'customers' ? isCustomer(x) : k === 'priorities' ? ['overdue', 'today'].includes(bucketOf(x.dueDate, today)) || x.priority === 'urgent' : bucketOf(x.dueDate, today) === k);
  const rows = sorted.filter((x) => is(show, x));
  const seen = all ? rows : rows.slice(0, SHORT);
  const drag = useReorder(seen.map((x) => x.id), (moved, before) => { const next = moveBefore(sorted.map((x) => x.id), moved, before); setOrder(next); void saveOrder(next).catch(() => undefined); });
  if (!API_MODE) return <div className="widget-empty">{t('Ma journée a besoin du serveur d’Imago.', 'My day needs the Imago server.')}</div>;
  if (!data) return <div className="md-wait">{failed ? <>{t('Votre journée n’a pas pu être lue.', 'Your day could not be read.')} <button className="btn btn-sm" onClick={() => void reload()}>{t('Réessayer', 'Try again')}</button></> : t('Chargement…', 'Loading…')}</div>;
  const refresh = () => void reload();
  const counts: [Show, string][] = [['priorities', t('Priorités', 'Priorities')], ['overdue', t('En retard', 'Overdue')], ['today', t('Aujourd’hui', 'Today')], ['upcoming', t('7 prochains jours', 'Next 7 days')], ['customers', t('Suivis clients', 'Customer follow-ups')]];
  const next = data.meetings.find((m) => m.end > data.now && !m.allDay);
  return (
    <div className="md">
      <div className="md-strip" role="group" aria-label={t('Filtrer ma journée', 'Filter my day')}>
        {counts.map(([k, label]) => {
          const n = sorted.filter((x) => is(k, x)).length;
          return <button key={k} type="button" className={`md-count ${k} ${n ? '' : 'zero'}`} aria-pressed={show === k} onClick={() => { setShow(k); setAll(false); }}><b>{n}</b><span>{label}</span></button>;
        })}
      </div>
      <div className="md-cols">
        <div className="md-mainlist">
          {seen.length ? <ul className="tk-list">{seen.map((x) => <TaskLine key={x.id} task={x} today={today} reload={refresh} drag={drag(x.id)} />)}</ul>
            : <div className="md-empty">{show === 'priorities' ? (sorted.length ? t('Rien d’urgent aujourd’hui.', 'Nothing pressing today.') : t('Aucune tâche pour l’instant.', 'No tasks for now.')) : t('Rien ici.', 'Nothing here.')}</div>}
          <div className="row row-wrap md-foot">
            <button type="button" className="btn btn-sm" onClick={() => newTask()}><Plus size={14} aria-hidden="true" /> {t('Nouvelle tâche', 'New task')}</button>
            {rows.length > SHORT && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(!all)}>{all ? t('Réduire', 'Show less') : t(`Voir les ${rows.length}`, `Show all ${rows.length}`)}</button>}
            <span className="spacer" />
            <Link to="/tasks" className="md-more">{t('Toutes mes tâches', 'All my tasks')} <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
          {data.completed.length > 0 && (
            <details className="md-done">
              <summary><CheckCheck size={15} aria-hidden="true" /> {t('Terminées récemment', 'Recently completed')} <span className="md-n">{data.completed.length}</span></summary>
              <ul className="tk-list">{data.completed.map((x) => <TaskLine key={x.id} task={x} today={today} reload={refresh} />)}</ul>
            </details>
          )}
        </div>
        <div className="md-rail">
          <Section icon={<CalendarDays size={15} aria-hidden="true" />} title={t('Réunions', 'Meetings')}>
            {data.meetings.length ? <ul className="md-plain">{data.meetings.map((m) => <MeetingLine key={m.id} m={m} past={m.end <= data.now} next={m === next} />)}</ul> : <p className="small muted">{t('Aucune réunion aujourd’hui.', 'No meeting today.')}</p>}
          </Section>
          {data.mail.state !== 'off' && (
            <Section icon={<Mail size={15} aria-hidden="true" />} title={t('Courriels', 'E-mail')} count={data.mail.unread}>
              {data.mail.state === 'ok' ? <>
                {data.mail.suggestions.length > 0 && <Suggestions rows={data.mail.suggestions.slice(0, 3)} reload={refresh} />}
                <Link to="/tasks/courriels" className="md-more small">{data.mail.unread ? t(`${data.mail.unread} non lu${data.mail.unread > 1 ? 's' : ''}`, `${data.mail.unread} unread`) : t('Voir mes courriels', 'See my e-mail')} <ArrowRight size={13} aria-hidden="true" /></Link>
              </> : data.mail.state === 'connect' ? <Link to="/tasks/courriels" className="md-more small">{t('Connecter Outlook', 'Connect Outlook')} <ArrowRight size={13} aria-hidden="true" /></Link> : <p className="small muted">{t('Outlook n’a pas répondu.', 'Outlook did not answer.')}</p>}
            </Section>
          )}
          {data.approvals.length > 0 && (
            <Section icon={<BadgeCheck size={15} aria-hidden="true" />} title={t('À approuver', 'To approve')} count={data.approvals.length + data.approvalsMore}>
              <ul className="md-plain">{data.approvals.map((a) => { const body = <><span className="faint small">{t(APPROVAL[a.kind])}</span> <span className="md-ap">{a.label || '—'}{a.sub && <span className="muted"> · {a.sub}</span>}</span></>; return <li key={a.kind + a.id}>{a.url ? <Link to={a.url}>{body}</Link> : <button type="button" onClick={() => openTask(a.id)}>{body}</button>}</li>; })}</ul>
              {data.approvalsMore > 0 && <p className="small muted">{t(`et ${data.approvalsMore} de plus`, `and ${data.approvalsMore} more`)}</p>}
            </Section>
          )}
          {data.recommendations.length > 0 && <Section icon={<Lightbulb size={15} aria-hidden="true" />} title={t('Recommandations', 'Recommendations')} count={data.recommendations.length}>{data.recommendations.map((r) => <Recommendation key={r.id} r={r} reload={refresh} />)}</Section>}
          {others.length > 0 && (
            <Section icon={<Send size={15} aria-hidden="true" />} title={t('En attente des autres', 'Waiting for others')} count={others.length}>
              <ul className="md-plain">{others.slice(0, 5).map((x) => <li key={x.id}><button type="button" onClick={() => openTask(x.id)}>{x.nature === 'waiting' ? <Hourglass size={16} className="faint" aria-hidden="true" /> : <People ids={x.assigneeIds} size={20} />}<span className="md-ap">{title(x)}<span className="tk-sr"> ({x.assigneeIds.map(name).join(', ')})</span></span><Due task={x} today={today} /></button></li>)}</ul>
              {others.length > 5 && <Link to="/tasks/attente" className="md-more small">{t('Voir toutes', 'See all')}</Link>}
            </Section>
          )}
          {data.team && data.team.open > 0 && (
            <Section icon={<UsersRound size={15} aria-hidden="true" />} title={t('Mon équipe', 'My team')}>
              <Link to="/tasks/equipe" className="md-more small">{t(`${data.team.open} tâches ouvertes, dont ${data.team.overdue} en retard`, `${data.team.open} open tasks, ${data.team.overdue} overdue`)} <ArrowRight size={13} aria-hidden="true" /></Link>
            </Section>
          )}
        </div>
      </div>
      <span className="tk-sr">{format(today, { dateStyle: 'full' } as Intl.DateTimeFormatOptions)}</span>
    </div>
  );
}
