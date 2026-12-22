/** The customer's history (crm.activities): what happened, and the calls and meetings people add. Nothing is changed afterwards. */
import { useState } from 'react';
import { Mail, Phone, Plus, StickyNote, Users, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { api, API_MODE } from '@/data/db';
import { useI18n } from '@/i18n';
import { usePersonName, useRun } from '@/modules/tasks/bits';
import { useLive } from '@/modules/tasks/store';
import { useTasks } from '@/modules/tasks/TaskProvider';
import { ACTIVITY_LABEL, ACTIVITY_MANUAL, type Activity } from '../activities';
import { COMMERCIAL_LABEL } from '../opportunities';
import { STAGE_LABEL } from '../types';

const ICON: Record<(typeof ACTIVITY_MANUAL)[number], LucideIcon> = { call: Phone, email: Mail, meeting: Users, note: StickyNote };

export function ActivityPanel({ accountId }: { accountId: string }) {
  const { t, fmtDate } = useI18n();
  const { can } = useAuth();
  const { newTask } = useTasks();
  const name = usePersonName();
  const { run, busy } = useRun();
  const { data, failed, reload } = useLive<Activity[]>(can('sales.access') ? `/crm/activities?accountId=${encodeURIComponent(accountId)}` : null, 'crm.activities');
  const [kind, setKind] = useState<(typeof ACTIVITY_MANUAL)[number]>('call');
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  if (!API_MODE || !can('sales.access')) return null;
  const who = (id: string) => (id === 'client' || id === 'public' ? t('Client', 'Customer') : id === 'system' ? 'Imago' : name(id));
  const day = (d?: string) => (d ? fmtDate(d) : '—');
  const detail = (a: Activity): string => {
    if (a.kind === 'sale_stage') return `${t(COMMERCIAL_LABEL[a.to as keyof typeof COMMERCIAL_LABEL] ?? { fr: a.to ?? '', en: a.to ?? '' })}${a.text ? ` : ${a.text}` : ''}`;
    if (a.kind === 'work_stage') return `${t(STAGE_LABEL[a.to as keyof typeof STAGE_LABEL] ?? { fr: a.to ?? '', en: a.to ?? '' })}${a.text ? ` : ${a.text}` : ''}`;
    if (a.kind === 'closing_date' || a.kind === 'need_date') return `${day(a.from)} → ${day(a.to)}`;
    if (a.kind === 'owner_changed') return `${a.from ? name(a.from) : '—'} → ${a.to ? name(a.to) : '—'}`;
    if (a.kind === 'quote_answered') return `${a.to ?? ''} : ${{ accept: t('acceptée', 'accepted'), decline: t('refusée', 'declined'), changes: t('modifications demandées', 'changes requested') }[a.from ?? ''] ?? a.from ?? ''}${a.text ? `. ${a.text}` : ''}`;
    if (a.kind === 'quote_sent' || a.kind === 'quote_viewed') return a.to ?? '';
    if (a.kind === 'request_created' || a.kind === 'blocker_set' || a.kind === 'blocker_removed') return a.kind === 'request_created' ? '' : a.text ?? '';
    return a.text ?? '';
  };
  const rows = data ?? [];
  return (
    <section className="card card-pad cu-block ac">
      <div className="row"><h3 style={{ margin: 0 }}>{t('Historique du client', 'Customer history')}</h3><span className="spacer" /><button type="button" className="btn btn-sm" onClick={() => newTask({ accountId })}><Plus size={14} aria-hidden="true" /> {t('Nouvelle tâche', 'New task')}</button></div>
      {(can('sales.edit') || can('sales.opportunities.edit')) && (
        <form className="ac-new" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void run(() => api('/crm/activities', { method: 'POST', body: { kind, text, accountId } }), t('Ajouté à l’historique', 'Added to the history')).then((r) => { if (r) { setText(''); void reload(); } }); }}>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label={t('Type d’échange', 'Kind of exchange')}>{ACTIVITY_MANUAL.map((k) => <option key={k} value={k}>{t(ACTIVITY_LABEL[k])}</option>)}</select>
          <input className="input" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder={t('Ce qui s’est dit, ce qui a été convenu', 'What was said, what was agreed')} aria-label={t('Résumé', 'Summary')} />
          <button className="btn" disabled={!text.trim() || busy}>{t('Ajouter', 'Add')}</button>
        </form>
      )}
      {!data ? <p className="muted small">{failed ? t('L’historique n’a pas pu être lu.', 'The history could not be read.') : t('Chargement…', 'Loading…')}</p> : rows.length ? (
        <ol className="ac-list">{rows.slice(0, all ? undefined : 12).map((a) => { const Icon = ICON[a.kind as keyof typeof ICON]; const d = detail(a); return <li key={a.id}><time className="faint small" dateTime={a.at}>{fmtDate(a.at, true)}</time><div>{Icon && <Icon size={13} aria-hidden="true" />} <strong>{t(ACTIVITY_LABEL[a.kind])}</strong>{d && ` : ${d}`} <span className="faint small">{who(a.by)}</span></div></li>; })}</ol>
      ) : <p className="muted small">{t('Rien encore. Les étapes, soumissions et tâches terminées s’ajoutent seules.', 'Nothing yet. Stages, quotes and completed tasks are added on their own.')}</p>}
      {rows.length > 12 && !all && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(true)}>{t(`Voir les ${rows.length}`, `Show all ${rows.length}`)}</button>}
    </section>
  );
}
