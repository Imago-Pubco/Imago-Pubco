import { useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { useI18n } from '@/i18n';
import { TaskLine, useTaskText } from '@/modules/tasks/bits';
import { addDays, sortTasks, todayIn, weekday, type Meeting, type TaskView } from '@/modules/tasks/model';
import { useLive } from '@/modules/tasks/store';
import { ConnectCard, DemoNote } from './bits';
import type { Workspace } from './model';

/** One meeting on one line, from Align or Outlook. */
export function MeetingLine({ m, past, next }: { m: Meeting; past?: boolean; next?: boolean }) {
  const { t } = useI18n();
  const name = m.private ? t('Événement privé', 'Private event') : m.name || t('(sans titre)', '(no title)');
  return (
    <li className={past ? 'past' : next ? 'next' : ''}>
      <span className="md-time">{m.allDay ? t('Jour', 'Day') : m.start}</span>
      {m.private && <Lock size={13} aria-hidden="true" />}
      {m.source === 'align' ? <Link to={m.url}>{name}</Link> : m.url ? <a href={m.url} target="_blank" rel="noreferrer" title={t('Ouvrir dans Outlook', 'Open in Outlook')}>{name}</a> : <span>{name}</span>}
      {m.unsure && <span className="faint small">{m.source === 'align' ? t('si prévue cette semaine', 'if held this week') : t('à confirmer', 'to confirm')}</span>}
      {/^https:\/\//.test(m.video) && !past && <a href={m.video} target="_blank" rel="noreferrer" className="md-join"><Video size={13} aria-hidden="true" /> {t('Joindre', 'Join')}</a>}
    </li>
  );
}

export function AgendaPage() {
  const { t } = useI18n();
  const { format } = useTaskText();
  const today = todayIn();
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  const [from, setFrom] = useState(monday);
  const { data: w } = useLive<Workspace>('/workspace/me', 'core.identities');
  const { data, failed } = useLive<{ outlook: boolean; days: { day: string; meetings: Meeting[] }[] }>(`/workspace/calendar?from=${from}`, 'core.identities');
  const { data: tasks, reload } = useLive<{ tasks: TaskView[]; order: string[] }>('/tasks', 'pm.tasks');
  const long = { weekday: 'long', day: 'numeric', month: 'long' } as const;
  return (
    <Page>
      <PageHeader title={t('Calendrier', 'Calendar')} subtitle={t('Vos réunions et vos échéances. Heure de Toronto.', 'Your meetings and deadlines. Toronto time.')} />
      {w && w.state !== 'connected' && w.state !== 'none' && w.state !== 'off' && <ConnectCard state={w.state} demo={w.demo} address={w.address} />}
      {w?.demo && w.state === 'connected' && <DemoNote />}
      <div className="row tk-cal-head">
        <button type="button" className="btn btn-icon" onClick={() => setFrom(addDays(from, -7))} aria-label={t('Semaine précédente', 'Previous week')}><ChevronLeft size={16} /></button>
        <h2>{t(`Semaine du ${format(from, { day: 'numeric', month: 'long' })}`, `Week of ${format(from, { day: 'numeric', month: 'long' })}`)}</h2>
        <button type="button" className="btn btn-icon" onClick={() => setFrom(addDays(from, 7))} aria-label={t('Semaine suivante', 'Next week')}><ChevronRight size={16} /></button>
        {from !== monday && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFrom(monday)}>{t('Cette semaine', 'This week')}</button>}
      </div>
      {!data ? <p className="muted">{failed ? t('Le calendrier n’a pas pu être lu.', 'The calendar could not be read.') : t('Chargement…', 'Loading…')}</p> : (
        <>
          {!data.outlook && w?.state === 'connected' && <p role="status" className="ws-result">{t('Outlook n’a pas répondu : seules les réunions d’Imago sont montrées.', 'Outlook did not answer: only Imago’s own meetings are shown.')}</p>}
          {data.days.map(({ day, meetings }) => {
            const due = sortTasks((tasks?.tasks ?? []).filter((x) => x.dueDate === day && x.status !== 'done' && x.mayEdit), tasks?.order ?? [], today);
            if (!meetings.length && !due.length && (weekday(day) % 6 === 0 || day < today)) return null;
            return (
              <section key={day} className={`ws-day ${day === today ? 'today' : ''}`}>
                <h3>{format(day, long)}{day === today && <span className="md-n"> {t('Aujourd’hui', 'Today')}</span>}</h3>
                {meetings.length > 0 && <ul className="md-plain">{meetings.map((m) => <MeetingLine key={m.id} m={m} />)}</ul>}
                {due.length > 0 && <ul className="tk-list">{due.map((x) => <TaskLine key={x.id} task={x} today={today} reload={() => void reload()} />)}</ul>}
                {!meetings.length && !due.length && <p className="small muted">{t('Rien de prévu.', 'Nothing planned.')}</p>}
              </section>
            );
          })}
        </>
      )}
    </Page>
  );
}
