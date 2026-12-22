import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { useI18n } from '@/i18n';
import { TaskLine } from '@/modules/tasks/bits';
import { sideOf, sortTasks, todayIn, type TaskView } from '@/modules/tasks/model';
import { useLive } from '@/modules/tasks/store';
import { useTasks } from '@/modules/tasks/TaskProvider';
import { MAIL_ON, Suggestions } from './bits';
import type { Suggestion, Workspace } from './model';

/** Everything that depends on somebody else: answers awaited outside, tasks handed to colleagues, silences seen in Outlook. */
export function WaitingPage() {
  const { t } = useI18n();
  const { user, can } = useAuth();
  const { newTask } = useTasks();
  const { data, failed, reload } = useLive<{ today: string; tasks: TaskView[] }>('/tasks', 'pm.tasks');
  const { data: w } = useLive<Workspace>(can('tasks.mail') ? '/workspace/me' : null, 'core.identities');
  const { data: found, reload: again } = useLive<{ suggestions: Suggestion[] }>(w?.state === 'connected' ? '/workspace/suggestions' : null, MAIL_ON);
  const today = data?.today ?? todayIn();
  const open = sortTasks((data?.tasks ?? []).filter((x) => x.status !== 'done'), [], today);
  const waiting = open.filter((x) => sideOf(x, user?.id ?? '') === 'waiting'), delegated = open.filter((x) => sideOf(x, user?.id ?? '') === 'delegated');
  const quiet = (found?.suggestions ?? []).filter((s) => s.kind === 'waiting' || s.kind === 'answered');
  const list = (title: string, rows: TaskView[], empty: string, who = false): ReactNode => (
    <section className="tk-block"><h2>{title} {rows.length > 0 && <span className="md-n">{rows.length}</span>}</h2>{rows.length ? <ul className="tk-list">{rows.map((x) => <TaskLine key={x.id} task={x} today={today} reload={() => void reload()} who={who} />)}</ul> : <p className="muted small">{empty}</p>}</section>
  );
  return (
    <Page wide>
      <PageHeader title={t('En attente des autres', 'Waiting for others')} actions={<button type="button" className="btn btn-primary" onClick={() => newTask({ nature: 'waiting' })}><Plus size={16} aria-hidden="true" /> {t('Réponse à suivre', 'Answer to follow')}</button>} />
      {!data ? <p className="muted">{failed ? t('Les suivis n’ont pas pu être lus.', 'The follow-ups could not be read.') : t('Chargement…', 'Loading…')}</p> : (
        <>
          {quiet.length > 0 && <section className="ws-block"><h2>{t('Vu dans vos courriels', 'Seen in your e-mail')}</h2><Suggestions rows={quiet} reload={() => void again()} max={4} /></section>}
          {list(t('Réponses que j’attends', 'Answers I am waiting for'), waiting, t('Vous n’attendez aucune réponse.', 'You are not waiting for any answer.'))}
          {list(t('Confiées à des collègues', 'Handed to colleagues'), delegated, t('Aucune tâche confiée n’est ouverte.', 'No task handed over is open.'), true)}
        </>
      )}
    </Page>
  );
}
