import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookUser, CircleCheck, ListPlus, Lock, Mail, MailPlus, Unplug } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { Page } from '@/components/Page';
import { Modal, PageHeader } from '@/components/ui';
import { api } from '@/data/db';
import { useI18n } from '@/i18n';
import { useRun } from '@/modules/tasks/bits';
import { findLinks, useLive } from '@/modules/tasks/store';
import { useTasks } from '@/modules/tasks/TaskProvider';
import { CONNECT_RESULT, ConnectCard, DemoNote, MAIL_ON, MailLinkOut, Suggestions } from './bits';
import type { MailFolder, MailView, Suggestion, Workspace } from './model';

/** Puts an e-mail in a customer's history. What is written is seen by the sales team, so the person writes it. */
function FileDialog({ mail, box, onClose, done }: { mail: MailView; box: string; onClose: () => void; done: () => void }) {
  const { t } = useI18n();
  const { run, busy } = useRun();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<{ id: string; label: string; sub: string }[]>([]);
  const [account, setAccount] = useState<{ id: string; label: string }>();
  const [text, setText] = useState(mail.subject);
  useEffect(() => {
    let live = true;
    const wait = window.setTimeout(() => findLinks('accountId', q).then((r) => live && setRows(r), () => undefined), 200);
    return () => { live = false; clearTimeout(wait); };
  }, [q]);
  const save = () => run(() => api('/crm/activities', { method: 'POST', body: { kind: 'email', text, accountId: account!.id, mail: { box, id: mail.id, folder: mail.folder } } }), t('Ajouté à l’historique du client', 'Added to the customer’s history')).then((r) => { if (r) { done(); onClose(); } });
  return (
    <Modal open onClose={onClose} title={t('Ajouter au dossier du client', 'Add to the customer’s file')} footer={<><button type="button" className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button type="button" className="btn btn-primary" disabled={!account || !text.trim() || busy} onClick={() => void save()}>{t('Ajouter', 'Add')}</button></>}>
      <div className="ws-form">
        <div className="field"><span>{t('Client', 'Customer')}</span>
          {account ? <div className="tk-chips"><span className="tk-chip">{account.label}</span><button type="button" className="btn btn-ghost btn-sm" onClick={() => setAccount(undefined)}>{t('Changer', 'Change')}</button></div>
            : <><input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Nom ou numéro', 'Name or number')} aria-label={t('Chercher un client', 'Find a customer')} /><div className="tk-pop-list">{rows.slice(0, 8).map((r) => <button key={r.id} type="button" className="tk-pop-item" onClick={() => setAccount(r)}><span>{r.label}</span><span className="faint small">{r.sub}</span></button>)}</div></>}
        </div>
        <label className="field"><span>{t('Ce que l’équipe des ventes verra', 'What the sales team will see')}</span><textarea className="textarea" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <p className="small muted">{t('Le courriel reste dans Outlook. Seuls ce texte et sa date entrent dans l’historique.', 'The e-mail stays in Outlook. Only this text and its date enter the history.')}</p>
      </div>
    </Modal>
  );
}

/** The mailboxes one sees here. A shared one is added only when Microsoft confirms the person may open it. */
function BoxesDialog({ w, onClose, open, left }: { w: Workspace; onClose: () => void; open: (id: string) => void; left: (id: string) => void }) {
  const { t } = useI18n();
  const { run, busy } = useRun();
  const [address, setAddress] = useState(''), [name, setName] = useState('');
  const add = () => run(() => api<{ id?: string; url?: string }>('/workspace/mailboxes', { method: 'POST', body: { address: address.trim(), name: name.trim() } })).then((r) => {
    if (r?.url) window.location.assign(r.url);
    else if (r?.id) { open(r.id); onClose(); }
  });
  const drop = (id: string) => run(() => api(`/workspace/mailboxes/${encodeURIComponent(id)}`, { method: 'DELETE' }), t('Boîte retirée de votre liste', 'Mailbox taken off your list')).then((r) => { if (r) left(id); });
  return (
    <Modal open onClose={onClose} title={t('Mes boîtes courriel', 'My mailboxes')} footer={<button type="button" className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>}>
      <div className="ws-form">
        <ul className="ws-boxes">
          <li><Mail size={15} className="faint" aria-hidden="true" /><span><strong>{t('Ma boîte', 'My mailbox')}</strong><span className="faint small">{w.address}</span></span></li>
          {w.shared.map((b) => <li key={b.id}><Mail size={15} className="faint" aria-hidden="true" /><span><strong>{b.name}</strong><span className="faint small">{b.address}</span></span><button type="button" className="btn btn-ghost btn-sm" disabled={busy} aria-label={t(`Retirer ${b.name}`, `Remove ${b.name}`)} onClick={() => void drop(b.id)}>{t('Retirer', 'Remove')}</button></li>)}
        </ul>
        <form className="ws-form ws-addbox" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <h3>{t('Ajouter une boîte partagée', 'Add a shared mailbox')}</h3>
          <label className="field"><span>{t('Adresse', 'Address')}</span><input className="input" type="email" required maxLength={200} value={address} onChange={(e) => setAddress(e.target.value)} /></label>
          <label className="field"><span>{t('Nom affiché (facultatif)', 'Display name (optional)')}</span><input className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <p className="small muted">{t('Microsoft vérifie que vous y avez déjà accès dans Outlook. Sinon, elle n’est pas ajoutée. La boîte personnelle d’un collègue ne peut pas l’être.', 'Microsoft checks that you already have access to it in Outlook. If not, it is not added. A colleague’s own mailbox cannot be.')}</p>
          <div><button type="submit" className="btn btn-primary" disabled={busy || !address.trim()}>{t('Vérifier et ajouter', 'Check and add')}</button></div>
        </form>
      </div>
    </Modal>
  );
}

function MailLine({ m, box, reload }: { m: MailView; box: string; reload: () => void }) {
  const { t, fmtDate } = useI18n();
  const { can } = useAuth();
  const { newTask, openTask } = useTasks();
  const [file, setFile] = useState(false);
  const sent = m.folder === 'sent';
  const make = () => newTask({ name: m.private ? '' : m.subject.replace(/^((re|fw|fwd|tr)\s*:\s*)+/i, '').slice(0, 200), nature: sent ? 'waiting' : 'action', counterpart: m.private ? '' : m.who, mail: { box, id: m.id, folder: m.folder }, mailLabel: m.subject });
  return (
    <li className={`ws-mail ${m.unread ? 'unread' : ''}`}>
      <div className="ws-mail-m">
        <div className="ws-mail-h"><span className="ws-who">{sent ? `${t('À', 'To')} ${m.who}` : m.who || '—'}</span>{m.unread && <span className="tk-sr">{t('non lu', 'unread')}</span>}{m.important && <span className="tk-prio">{t('Important', 'Important')}</span>}{m.private && <span className="tk-meta"><Lock size={12} aria-hidden="true" /> {t('Privé', 'Private')}</span>}<time className="faint small" dateTime={m.at}>{fmtDate(m.at, true)}</time></div>
        <div className="ws-subj"><MailLinkOut url={m.url} subject={m.subject} /></div>
        {m.preview && <p className="ws-prev">{m.preview}</p>}
      </div>
      <div className="ws-mail-a">
        {m.done?.kind === 'task' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => openTask(m.done!.id)}><CircleCheck size={14} aria-hidden="true" /> {m.done.closed ? t('Tâche terminée', 'Task completed') : t('Voir la tâche', 'See the task')}</button>}
        {m.done?.kind === 'activity' && <span className="tk-meta"><CircleCheck size={14} aria-hidden="true" /> {t('Au dossier du client', 'In the customer’s file')}</span>}
        {m.done?.kind === 'request' && <span className="tk-meta"><CircleCheck size={14} aria-hidden="true" /> {t('Demande déjà créée', 'Request already created')}</span>}
        {(!m.done || m.done.kind === 'activity') && <button type="button" className="btn btn-sm" onClick={make}><ListPlus size={14} aria-hidden="true" /> {sent ? t('Suivre la réponse', 'Follow the answer') : t('En faire une tâche', 'Make it a task')}</button>}
        {(!m.done || m.done.kind === 'task') && can('sales.access') && (can('sales.edit') || can('sales.opportunities.edit')) && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFile(true)}><BookUser size={14} aria-hidden="true" /> {t('Dossier du client', 'Customer’s file')}</button>}
      </div>
      {file && <FileDialog mail={m} box={box} onClose={() => setFile(false)} done={reload} />}
    </li>
  );
}

export function MailPage() {
  const { t } = useI18n();
  const { run, busy } = useRun();
  const [q, setQ] = useSearchParams();
  const { data: w, failed } = useLive<Workspace>('/workspace/me', 'core.identities');
  const box = q.get('boite') || 'me', folder: MailFolder = q.get('dossier') === 'envoyes' ? 'sent' : 'received';
  const on = w?.state === 'connected';
  const { data, failed: unread, reload } = useLive<{ rows: MailView[] }>(on ? `/workspace/mail?box=${encodeURIComponent(box)}&folder=${folder}` : null, MAIL_ON);
  const { data: found, reload: again } = useLive<{ unread: number; suggestions: Suggestion[] }>(on && box === 'me' ? '/workspace/suggestions' : null, MAIL_ON);
  const set = (k: string, v: string) => setQ((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const [boxes, setBoxes] = useState(false);
  const result = q.get('connexion');
  const both = () => { void reload(); void again(); };
  const quit = () => { if (window.confirm(t('Déconnecter Outlook ? Vos tâches restent.', 'Disconnect Outlook? Your tasks stay.'))) void run(() => api('/workspace/microsoft', { method: 'DELETE' }), t('Outlook est déconnecté', 'Outlook is disconnected')); };
  return (
    <Page wide>
      <PageHeader title={t('Courriels', 'E-mail')} subtitle={on ? w.address : undefined} actions={on ? <button type="button" className="btn btn-ghost" disabled={busy} onClick={quit}><Unplug size={15} aria-hidden="true" /> {t('Déconnecter', 'Disconnect')}</button> : undefined} />
      {result && <p role="status" className={`ws-result ${result === 'ok' || result === 'box_ok' ? 'ok' : ''}`}>{t(CONNECT_RESULT[result] ?? { fr: 'Microsoft n’a pas pu être joint. Réessayez.', en: 'Microsoft could not be reached. Try again.' })}</p>}
      {!w ? <p className="muted">{failed ? t('Votre profil n’a pas pu être lu.', 'Your profile could not be read.') : t('Chargement…', 'Loading…')}</p> : !on ? <ConnectCard state={w.state} demo={w.demo} address={w.address} /> : (
        <>
          {w.demo && <DemoNote />}
          {!!found?.suggestions.length && box === 'me' && <section className="ws-block"><h2>{t('À considérer', 'To consider')}</h2><Suggestions rows={found.suggestions} reload={() => void again()} max={3} /></section>}
          <div className="tk-bar">
            {w.shared.length > 0 && <select className="select tk-filter" value={box} onChange={(e) => set('boite', e.target.value === 'me' ? '' : e.target.value)} aria-label={t('Boîte', 'Mailbox')}><option value="me">{t('Ma boîte', 'My mailbox')}</option>{w.shared.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
            <div className="seg" role="group" aria-label={t('Dossier', 'Folder')}>{([['received', t('Reçus', 'Received')], ['sent', t('Envoyés', 'Sent')]] as const).map(([k, l]) => <button key={k} type="button" className={folder === k ? 'on' : ''} aria-pressed={folder === k} onClick={() => set('dossier', k === 'sent' ? 'envoyes' : '')}>{l}</button>)}</div>
            {w.canAdd && <button type="button" className="btn btn-ghost" onClick={() => setBoxes(true)}><MailPlus size={15} aria-hidden="true" /> {t('Ajouter une boîte', 'Add a mailbox')}</button>}
          </div>
          {boxes && <BoxesDialog w={w} onClose={() => setBoxes(false)} open={(id) => set('boite', id)} left={(id) => { if (id === box) set('boite', ''); }} />}
          {!data ? <p className="muted">{unread ? (box === 'me' ? t('Outlook n’a pas répondu. Réessayez dans un moment.', 'Outlook did not answer. Try again in a moment.') : t('Microsoft ne vous donne pas accès à cette boîte partagée. Demandez à votre administrateur Microsoft 365.', 'Microsoft does not give you access to this shared mailbox. Ask your Microsoft 365 administrator.')) : t('Chargement…', 'Loading…')}</p>
            : data.rows.length ? <ul className="ws-mails">{data.rows.map((m) => <MailLine key={m.id} m={m} box={box} reload={both} />)}</ul> : <div className="card empty"><p>{t('Aucun message.', 'No messages.')}</p></div>}
          <p className="small muted">{t('Les 50 derniers messages. Pour lire, répondre ou chercher, ouvrez Outlook.', 'The last 50 messages. To read, reply or search, open Outlook.')}</p>
        </>
      )}
    </Page>
  );
}
