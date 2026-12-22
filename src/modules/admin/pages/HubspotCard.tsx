/**
 * Administration › Système › HubSpot: an administrator pastes the read-only HubSpot key here. The server checks it with
 * HubSpot, stores it encrypted and never sends it back: this card only knows whether there is one, since when and by whom.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Lock } from 'lucide-react';
import { api } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import type { HubspotKeyStatus } from '@/modules/sales/leadTypes';

export function HubspotCard() {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [status, setStatus] = useState<HubspotKeyStatus | null>(null);
  const [key, setKey] = useState('');
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const explain = (e: unknown) => {
    const m = e instanceof Error ? e.message : String(e);
    if (m === 'invalid_key') return t('Ce texte n’est pas une clé HubSpot. Copiez la clé au complet ; elle commence habituellement par « pat- ».', 'This text is not a HubSpot key. Copy the whole key; it usually starts with “pat-”.');
    if (m === 'key_refused') return t('HubSpot refuse cette clé. Vérifiez qu’elle est complète et toujours active.', 'HubSpot refuses this key. Check that it is complete and still active.');
    if (m.startsWith('missing_scope:')) return t(`Il manque une permission à cette clé dans HubSpot : ${m.slice(14)}`, `This key is missing a permission in HubSpot: ${m.slice(14)}`);
    if (m === 'hubspot_unreachable') return t('HubSpot ne répond pas. Réessayez dans quelques minutes.', 'HubSpot is not answering. Try again in a few minutes.');
    if (m === 'no_server_secret') return t('Le serveur ne peut pas chiffrer la clé (SETTINGS_KEY absent du fichier .env).', 'The server cannot encrypt the key (SETTINGS_KEY is missing from .env).');
    return m;
  };

  useEffect(() => {
    api<HubspotKeyStatus>('/hubspot/key').then(setStatus, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setStatus(await api<HubspotKeyStatus>('/hubspot/key', { method: 'PUT', body: { key: key.trim() } }));
      setEditing(false);
      toast(t('Clé HubSpot vérifiée et enregistrée', 'HubSpot key checked and saved'));
    } catch (x) {
      setError(explain(x));
    } finally {
      setKey('');
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      setStatus(await api<HubspotKeyStatus>('/hubspot/key', { method: 'DELETE' }));
      toast(t('Clé HubSpot retirée', 'HubSpot key removed'));
    } catch (x) {
      setError(explain(x));
    } finally {
      setRemoving(false);
      setBusy(false);
    }
  };

  const showForm = !!status?.canSave && (editing || !status.source);

  return (
    <div className="card card-pad stack">
      <div className="row">
        <KeyRound size={20} color="var(--accent)" />
        <h3>HubSpot</h3>
        <span className="spacer" />
        {status && (status.source ? <span className="badge badge-ok">{t('Configuré', 'Configured')}</span> : <span className="badge badge-warn">{t('Non configuré', 'Not configured')}</span>)}
      </div>
      <p className="muted" style={{ margin: 0 }}>
        {t('Copie les contacts HubSpot dans Ventes › Leads. Imago lit HubSpot et n’y modifie jamais rien.', 'Copies the HubSpot contacts into Sales › Leads. Imago reads HubSpot and never changes anything there.')}
      </p>

      {status?.unreadable && (
        <span className="badge badge-warn" role="status" style={{ whiteSpace: 'normal' }}>
          {t('La clé enregistrée n’est plus lisible, car le secret du serveur a changé. Collez-la de nouveau.', 'The saved key can no longer be read because the server’s secret changed. Paste it again.')}
        </span>
      )}
      {status?.source === 'imago' && (
        <div className="faint small">
          {t('Clé enregistrée', 'Key saved')}
          {status.savedAt ? ` · ${fmtDate(status.savedAt)}` : ''}
          {status.savedBy ? ` · ${status.savedBy}` : ''}
        </div>
      )}
      {status?.source === 'env' && <div className="faint small">{t('La clé vient du fichier .env du serveur. Une clé enregistrée ici la remplace.', 'The key comes from the server’s .env file. A key saved here replaces it.')}</div>}
      {status && !status.canSave && <div className="faint small">{explain(new Error('no_server_secret'))}</div>}

      {showForm && (
        <form className="stack" style={{ gap: 8 }} onSubmit={save}>
          <label className="field">
            <span>{t('Clé HubSpot (lecture seule)', 'HubSpot key (read only)')}</span>
            <input className="input" type="password" autoComplete="new-password" spellCheck={false} placeholder="pat-…" value={key} onChange={(e) => setKey(e.target.value)} disabled={busy} />
          </label>
          <div className="faint small">
            <Lock size={12} style={{ verticalAlign: '-2px' }} />{' '}
            {t('Dans HubSpot : Development › Keys › Service Keys. La clé est chiffrée et ne sera plus jamais affichée.', 'In HubSpot: Development › Keys › Service Keys. The key is encrypted and will never be shown again.')}
          </div>
          <div className="row row-wrap">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !key.trim()}>
              {busy ? t('Vérification…', 'Checking…') : t('Vérifier et enregistrer', 'Check and save')}
            </button>
            {editing && (
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => { setEditing(false); setKey(''); setError(''); }}>
                {t('Annuler', 'Cancel')}
              </button>
            )}
          </div>
        </form>
      )}
      {error && <span className="badge badge-err" role="alert" style={{ whiteSpace: 'normal' }}>{error}</span>}

      {status?.canSave && status.source && !editing && (
        <div className="row row-wrap">
          <button type="button" className="btn btn-sm" onClick={() => { setEditing(true); setError(''); }}>{t('Remplacer la clé', 'Replace the key')}</button>
          {status.source === 'imago' && <button type="button" className="btn btn-sm" onClick={() => setRemoving(true)}>{t('Retirer la clé', 'Remove the key')}</button>}
        </div>
      )}

      <Modal
        open={removing}
        onClose={() => setRemoving(false)}
        title={t('Retirer la clé HubSpot ?', 'Remove the HubSpot key?')}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setRemoving(false)}>{t('Annuler', 'Cancel')}</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void remove()}>{t('Retirer la clé', 'Remove the key')}</button>
          </>
        }
      >
        <p style={{ margin: 0 }}>{t('Les leads déjà importés restent dans Imago. Sans autre clé, ils ne seront plus mis à jour.', 'The leads already imported stay in Imago. Without another key, they will no longer be updated.')}</p>
      </Modal>
    </div>
  );
}
