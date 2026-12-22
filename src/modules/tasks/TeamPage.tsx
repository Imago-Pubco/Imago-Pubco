import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { Kpi, KpiGrid } from '@/components/Kpi';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { TaskLine } from './bits';
import type { LoadRow, TaskView } from './model';
import { useLive } from './store';

interface Team { today: string; days: number; all: boolean; department: string; total: LoadRow; people: LoadRow[]; departments: LoadRow[]; late: TaskView[] }
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : '—');

export function TeamPage() {
  const { t } = useI18n();
  const { data: d, failed, reload } = useLive<Team>('/tasks/team', 'pm.tasks');
  if (!d) return <Page><PageHeader title={t('Équipe', 'Team')} /><p className="muted">{failed ? t('Ces données n’ont pas pu être lues.', 'This could not be read.') : t('Chargement…', 'Loading…')}</p></Page>;
  if (!d.all && !d.department && !d.people.length) return <Page><PageHeader title={t('Équipe', 'Team')} /><div className="card empty"><p>{t('Votre service n’est pas connu. Il est lu dans votre fiche RH, par votre courriel ou votre nom.', 'Your department is not known. It is read from your HR record, by your e-mail or name.')}</p></div></Page>;
  const table = (rows: LoadRow[], first: string, link: (r: LoadRow) => string) => {
    const max = Math.max(1, ...rows.map((r) => r.open));
    return (
      <div className="table-wrap"><table className="table tk-load">
        <thead><tr><th>{first}</th><th>{t('Tâches ouvertes', 'Open tasks')}</th><th className="num">{t('En retard', 'Overdue')}</th><th className="num">{t('Retard moyen', 'Average delay')}</th><th className="num">{t('7 prochains jours', 'Next 7 days')}</th><th className="num">{t('Reports', 'Postponed')}</th><th className="num">{t('Terminées', 'Completed')}</th><th className="num">{t('À temps', 'On time')}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.key}>
            <td><Link to={link(r)}>{r.name || t('Service inconnu', 'Unknown department')}</Link></td>
            <td><div className="tk-bar-cell"><b>{r.open}</b><span className="tk-loadbar" title={t(`${r.open} ouvertes, dont ${r.overdue} en retard`, `${r.open} open, ${r.overdue} overdue`)}><i className="late" style={{ width: `${(r.overdue / max) * 100}%` }} /><i style={{ width: `${((r.open - r.overdue) / max) * 100}%` }} /></span></div></td>
            <td className={`num ${r.overdue ? 'tk-late' : ''}`}>{r.overdue}</td><td className="num">{r.lateDays ? t(`${r.lateDays} j`, `${r.lateDays} d`) : '—'}</td><td className="num">{r.week}</td><td className="num">{r.postponed}</td><td className="num">{r.done}</td><td className="num">{pct(r.onTime, r.due)}</td>
          </tr>
        ))}</tbody>
      </table></div>
    );
  };
  const worst = [...d.departments].filter((r) => r.overdue).sort((a, b) => b.overdue / b.open - a.overdue / a.open)[0];
  return (
    <Page wide>
      <PageHeader title={t('Équipe', 'Team')} subtitle={d.all ? t('Tous les services', 'All departments') : d.department} />
      <KpiGrid>
        <Kpi label={t('Engagements ouverts', 'Outstanding commitments')} value={d.total.open} />
        <Kpi label={t('En retard', 'Overdue')} value={d.total.overdue} hint={d.total.lateDays ? t(`${d.total.lateDays} jours en moyenne`, `${d.total.lateDays} days on average`) : undefined} tone={d.total.overdue ? 'err' : undefined} />
        <Kpi label={t('Taux d’achèvement', 'Completion rate')} value={pct(d.total.dueDone, d.total.due)} hint={t(`Tâches dues ces ${d.days} derniers jours`, `Tasks due in the last ${d.days} days`)} />
        <Kpi label={t('Terminées à temps', 'Completed on time')} value={pct(d.total.onTime, d.total.due)} hint={t(`${d.total.onTime} sur ${d.total.due}`, `${d.total.onTime} of ${d.total.due}`)} />
      </KpiGrid>
      <section className="tk-block">
        <h2>{t('Services', 'Departments')}</h2>
        {d.all && worst && <p className="muted">{t(`Le plus grand goulot : ${worst.name || 'service inconnu'}, avec ${worst.overdue} tâches en retard sur ${worst.open} ouvertes.`, `Largest bottleneck: ${worst.name || 'unknown department'}, with ${worst.overdue} of ${worst.open} open tasks overdue.`)}</p>}
        {table(d.departments, t('Service', 'Department'), (r) => `/tasks?qui=equipe&service=${encodeURIComponent(r.key)}`)}
      </section>
      <section className="tk-block">
        <h2>{t('Charge par personne', 'Workload by person')}</h2>
        {d.people.length ? table([...d.people].sort((a, b) => b.open - a.open), t('Personne', 'Person'), (r) => `/tasks?qui=equipe&personne=${encodeURIComponent(r.key)}`) : <p className="muted">{t('Aucune tâche.', 'No tasks.')}</p>}
        <p className="small muted">{t(`Terminées et à temps : ${d.days} derniers jours. Les suivis fermés parce qu’ils n’étaient plus nécessaires ne comptent pas. Une tâche partagée compte pour chaque personne.`, `Completed and on time: last ${d.days} days. Follow-ups closed because they were no longer needed do not count. A shared task counts for each person.`)}</p>
      </section>
      {d.late.length > 0 && <section className="tk-block"><h2>{t('Les plus en retard', 'Most overdue')}</h2><ul className="tk-list">{d.late.map((x) => <TaskLine key={x.id} task={x} today={d.today} reload={() => void reload()} who />)}</ul></section>}
    </Page>
  );
}
