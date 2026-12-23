/** Pieces of the personal workspace: connection to Outlook, and what Imago noticed in one's own mailbox. */
import { useState } from 'react';

import { ExternalLink, Mail } from 'lucide-react';
import { api } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { useRun } from '@/modules/tasks/bits';
import { boxError, closeTask } from '@/modules/tasks/store';
import { useTasks } from '@/modules/tasks/TaskProvider';
import type { MailState, Suggestion } from './model';
import './workspace.css';

/** Read again when a mailbox is connected or a suggestion dismissed (core.identities), and when something is made from an e-mail. */
export const MAIL_ON = 'core.identities pm.tasks crm.activities';

export const CONNECT_RESULT: Record<string, L> = {
  ok: { fr: 'Votre boîte Outlook est connectée.', en: 'Your Outlook mailbox is connected.' },
  other_account: { fr: 'Ce compte Microsoft n’est pas celui lié à votre profil Imago. Rien n’a été gardé.', en: 'This Microsoft account is not the one linked to your Imago profile. Nothing was kept.' },
  not_recognised: { fr: 'L’adresse de ce compte Microsoft n’est pas celle de votre profil Imago. Un administrateur doit d’abord les lier.', en: 'The address of this Microsoft account is not the one on your Imago profile. An administrator must link them first.' },
  already_linked: { fr: 'Ce compte Microsoft est déjà lié à un autre utilisateur d’Imago.', en: 'This Microsoft account is already linked to another Imago user.' },
  refused: { fr: 'La connexion a été annulée, ou Microsoft demande l’accord d’un administrateur.', en: 'The connection was cancelled, or Microsoft asks for an administrator’s approval.' },
  box_ok: { fr: 'La boîte partagée est ajoutée.', en: 'The shared mailbox is added.' },
  box_refused: boxError('box_refused'), box_personal: boxError('box_personal'), box_off: boxError('box_off'),
  expired_request: { fr: 'La demande a expiré. Recommencez.', en: 'The request expired. Start again.' },
};

/** Why the mailbox is not shown, and the button that connects it. */
export function ConnectCard({ state, demo, address }: { state: MailState; demo: boolean; address: string }) {
  const { t } = useI18n();
  const { run, busy } = useRun();
  const connect = () => run(() => api<{ url: string }>('/workspace/microsoft/connect', { method: 'POST' })).then((r) => { if (r?.url) window.location.assign(r.url); });
  if (state === 'off') return <div className="card empty"><p>{t('La lecture des boîtes Outlook n’est pas activée pour vous.', 'Reading Outlook mailboxes is not turned on for you.')}</p></div>;
  if (state === 'none') return <div className="card empty"><p>{t('Votre profil indique que vous n’avez pas de boîte courriel personnelle. Vos tâches, suivis et avis fonctionnent sans elle.', 'Your profile says you have no mailbox of your own. Your tasks, follow-ups and notifications work without one.')}</p></div>;
  return (
    <div className="card card-pad ws-connect">
      <h2>{state === 'expired' ? t('Votre connexion à Outlook a pris fin', 'Your connection to Outlook has ended') : t('Connectez votre boîte Outlook', 'Connect your Outlook mailbox')}</h2>
      {state === 'expired' && <p>{t('Votre mot de passe a changé, ou l’accès a été retiré chez Microsoft.', 'Your password changed, or the access was withdrawn at Microsoft.')}</p>}
      <ul>
        <li>{t('Imago lit vos courriels et votre calendrier. Il ne peut rien envoyer, modifier ni supprimer.', 'Imago reads your e-mail and calendar. It cannot send, change or delete anything.')}</li>
        <li>{t('Vous seul les voyez. Ni votre gestionnaire ni un administrateur d’Imago n’y a accès.', 'Only you see them. Neither your manager nor an Imago administrator has access.')}</li>
        <li>{t('Aucun message n’est copié dans Imago. Une tâche tirée d’un courriel garde son objet, son expéditeur et son lien, visibles de vous seul.', 'No message is copied into Imago. A task made from an e-mail keeps its subject, sender and link, which only you can see.')}</li>
      </ul>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void connect()}><Mail size={16} aria-hidden="true" /> {demo ? t('Connecter la boîte de démonstration', 'Connect the demonstration mailbox') : t('Connecter Outlook', 'Connect Outlook')}</button>
      {address && <span className="muted small">{address}</span>}
    </div>
  );
}

export function DemoNote() {
  const { t } = useI18n();
  return <p className="ws-demo small">{t('Démonstration : ces messages et rendez-vous sont fictifs.', 'Demonstration: these messages and appointments are fictitious.')}</p>;
}

/** Things noticed in one's own mailbox. Each stays a proposal until the person decides. */
export function Suggestions({ rows, reload, max }: { rows: Suggestion[]; reload: () => void; max?: number }) {
  const { t } = useI18n();
  const { newTask, openTask } = useTasks();
  const { run, busy } = useRun();
  const [all, setAll] = useState(false);
  const since = (n: number) => (n <= 0 ? t('aujourd’hui', 'today') : n === 1 ? t('depuis hier', 'since yesterday') : t(`depuis ${n} jours`, `for ${n} days`));
  const head = (s: Suggestion) => ({
    reply: t(`${s.who} attend votre réponse ${since(s.days)}`, `${s.who} has been waiting for your answer ${since(s.days)}`),
    waiting: t(`Sans réponse de ${s.who} ${since(s.days)}`, `No answer from ${s.who} ${since(s.days)}`),
    commitment: t(`Vous avez promis à ${s.who}`, `You promised ${s.who}`),
    answered: t(`${s.who} vous a répondu`, `${s.who} has answered you`),
  })[s.kind];
  const keep = (s: Suggestion) => newTask({
    name: { reply: t(`Répondre à ${s.who} : ${s.subject}`, `Answer ${s.who}: ${s.subject}`), waiting: t(`Relancer ${s.who} : ${s.subject}`, `Follow up with ${s.who}: ${s.subject}`), commitment: `${s.who} : ${s.subject}`, answered: s.subject }[s.kind].slice(0, 200),
    nature: s.kind === 'waiting' ? 'waiting' : s.kind === 'commitment' ? 'commitment' : 'action', counterpart: s.who, dueDate: s.dueDate,
    mail: { box: 'me', id: s.messageId, folder: s.kind === 'reply' || s.kind === 'answered' ? 'received' : 'sent' }, mailLabel: s.subject,
  });
  const dismiss = (s: Suggestion) => run(() => api('/workspace/suggestions/dismiss', { method: 'POST', body: { key: s.key } })).then(reload);
  return (
    <ul className="ws-sugg">
      {rows.slice(0, all ? undefined : max).map((s) => (
        <li key={s.key}>
          <div className="ws-sugg-t"><strong>{head(s)}</strong> <MailLinkOut url={s.url} subject={s.subject} /></div>
          {s.quote && <q>{s.quote}</q>}
          <div className="row row-wrap" style={{ gap: 6 }}>
            {s.kind === 'answered' && s.taskId
              ? <><button type="button" className="btn btn-sm" disabled={busy} onClick={() => void run(() => closeTask(s.taskId!), t('Suivi terminé', 'Follow-up completed')).then(reload)}>{t('C’est réglé', 'It is settled')}</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => openTask(s.taskId!)}>{t('Voir le suivi', 'See the follow-up')}</button></>
              : <button type="button" className="btn btn-sm" onClick={() => keep(s)}>{s.kind === 'waiting' ? t('Suivre', 'Follow') : s.kind === 'commitment' ? t('Garder l’engagement', 'Keep the commitment') : t('En faire une tâche', 'Make it a task')}</button>}
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void dismiss(s)}>{t('Ignorer', 'Ignore')}</button>
          </div>
        </li>
      ))}
      {max !== undefined && rows.length > max && <li><button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(!all)}>{all ? t('Réduire', 'Show less') : t(`Voir les ${rows.length}`, `Show all ${rows.length}`)}</button></li>}
    </ul>
  );
}

export function MailLinkOut({ url, subject }: { url: string; subject: string }) {
  const { t } = useI18n();
  if (!url) return <span>{subject || t('(sans objet)', '(no subject)')}</span>;
  return <a className="ws-out" href={url} target="_blank" rel="noreferrer" title={t('Ouvrir dans Outlook', 'Open in Outlook')}>{subject || t('(sans objet)', '(no subject)')} <ExternalLink size={12} aria-hidden="true" /></a>;
}
