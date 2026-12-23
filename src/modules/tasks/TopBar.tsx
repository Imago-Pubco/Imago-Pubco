/** The two buttons of the top bar: a new task from anywhere, and the notifications. */
import { Bell, ListPlus, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { api, API_MODE } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { Pop, usePersonName, useRun } from './bits';
import { NOTICE_KINDS, NOTICE_LABEL, type Notice, type NoticePrefs } from './model';
import { useLive } from './store';
import { useTasks } from './TaskProvider';

const TEXT: Record<Notice['kind'], L> = {
  assigned: { fr: 'vous a confié', en: 'gave you' }, comment: { fr: 'a commenté', en: 'commented on' }, completed: { fr: 'a terminé', en: 'completed' },
  due: { fr: 'Due aujourd’hui', en: 'Due today' }, reminder: { fr: 'Rappel', en: 'Reminder' }, meeting: { fr: 'Bientôt', en: 'Soon' }, obsolete: { fr: 'Plus nécessaire', en: 'No longer needed' }, recommendation: { fr: 'Recommandation', en: 'Recommendation' },
  quality: { fr: 'Non-conformité', en: 'Nonconformity' },
};

export function TaskTopBar() {
  const { t, fmtDate } = useI18n();
  const { user, impersonated, can } = useAuth();
  const navigate = useNavigate();
  const { newTask, openTask } = useTasks();
  const name = usePersonName();
  const { run } = useRun();
  const [setup, setSetup] = useState(false);
  const { data, reload } = useLive<{ rows: Notice[]; unread: number; prefs: NoticePrefs }>(user ? '/tasks/notices' : null, 'tasks.notices');
  if (!API_MODE) return null;
  const read = (id?: string) => (impersonated ? Promise.resolve() : run(() => api('/tasks/notices/read', { method: 'POST', body: { id } })).then(() => reload()));
  const unread = data?.unread ?? 0;
  const label = unread ? t(`Notifications : ${unread} non lue${unread > 1 ? 's' : ''}`, `Notifications: ${unread} unread`) : t('Notifications', 'Notifications');
  return (
    <>
      <button type="button" className="btn btn-ghost btn-icon" onClick={() => newTask()} title={t('Nouvelle tâche', 'New task')} aria-label={t('Nouvelle tâche', 'New task')}><ListPlus size={18} /></button>
      <Pop wide label={label} className="btn btn-ghost btn-icon tk-bell" icon={<><Bell size={18} />{unread > 0 && <span className="tk-dot" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}</>}>
        {(close) => (
          <>
            <div className="tk-pop-head"><strong>{setup ? t('M’avertir quand', 'Tell me when') : t('Notifications', 'Notifications')}</strong><span className="spacer" />
              {!setup && unread > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => void read()}>{t('Tout marquer comme lu', 'Mark all as read')}</button>}
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-pressed={setup} onClick={() => setSetup(!setup)} title={t('Réglages', 'Settings')} aria-label={t('Réglages des notifications', 'Notification settings')}><Settings2 size={15} /></button></div>
            {setup && data ? (
              <div className="tk-prefs">{NOTICE_KINDS.filter((k) => k !== 'meeting' || can('tasks.mail')).map((k) => <label key={k} className="check"><input type="checkbox" checked={data.prefs[k]} onChange={(e) => void run(() => api('/tasks/notices/prefs', { method: 'PUT', body: { [k]: e.target.checked } })).then(() => reload())} /> {t(NOTICE_LABEL[k])}</label>)}
                <p className="small muted">{t('Dans Imago seulement. Outlook et Teams viendront plus tard.', 'In Imago only. Outlook and Teams will come later.')}</p></div>
            ) : (
              <div className="tk-pop-list tall">
                {data?.rows.map((n) => (
                  <button key={n.id} type="button" className={`tk-notice ${n.readAt ? '' : 'new'}`} onClick={() => { close(); if (!n.readAt) void read(n.id); if (n.taskId) openTask(n.taskId); else if (n.url) navigate(n.url); }}>
                    <span>{n.by === 'system' ? t(n.kind === 'assigned' ? { fr: 'Nouveau suivi', en: 'New follow-up' } : TEXT[n.kind]) : <><strong>{name(n.by)}</strong> {t(TEXT[n.kind])}</>}{t(' : ', ': ')}{t(n.title)}</span>
                    <span className="faint small">{fmtDate(n.at, true)}</span>
                  </button>
                ))}
                {data && !data.rows.length && <p className="muted small">{t('Rien pour l’instant.', 'Nothing for now.')}</p>}
              </div>
            )}
          </>
        )}
      </Pop>
    </>
  );
}
