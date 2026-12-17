import { useEffect, useState } from 'react';
import { CloudUpload, Pencil } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { API_MODE, api, useCollection } from '@/data/db';
import { salesReps } from '../customers';
import { CUSTOMER_EDIT_FIELDS, type CustomerEdit, type CustomerEditKey, type CustomerPushPreview, type CustomerPushResult } from '../customerEdit';
import type { Rec } from '../customerTypes';

interface PushStatus { enabled: boolean; configured: boolean; writeEnabled: boolean; environment: string }

/**
 * "Modifier" on a Business Central customer card: change the fields in Imago, then "Push to BC" shows the before/after of
 * every changed field and writes only after a confirmation. Needs the bc.push right; nothing is sent while typing.
 */
export function CustomerEditButton({ no, data, onSaved }: { no: string; data: Rec; onSaved: () => void }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  if (!API_MODE || !can('bc.push')) return null;
  return (
    <>
      <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        <Pencil size={14} aria-hidden="true" /> {t('Modifier', 'Edit')}
      </button>
      {open && <CustomerEditor no={no} data={data} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} />}
    </>
  );
}

const asText = (v: unknown) => (v === null || v === undefined ? '' : String(v));

function CustomerEditor({ no, data, onClose, onSaved }: { no: string; data: Rec; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const initial = Object.fromEntries(CUSTOMER_EDIT_FIELDS.map((f) => [f.key, asText(data[f.key])])) as Record<CustomerEditKey, string>;
  const [draft, setDraft] = useState(initial);
  const { rows: reps } = useCollection(salesReps);
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [preview, setPreview] = useState<CustomerPushPreview | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { api<PushStatus>('/bc/push/status').then(setStatus).catch((e: Error) => setError(e.message)); }, []);

  const label = (k: CustomerEditKey) => CUSTOMER_EDIT_FIELDS.find((f) => f.key === k)!.label[lang];

  /** Only the fields the person changed are sent, typed as BC expects. */
  const fields = (): CustomerEdit => {
    const out: CustomerEdit = {};
    for (const f of CUSTOMER_EDIT_FIELDS) {
      if (draft[f.key].trim() === initial[f.key].trim()) continue;
      out[f.key] = 'number' in f ? Number(draft[f.key].replace(',', '.')) || 0 : draft[f.key].trim();
    }
    return out;
  };
  const changed = Object.keys(fields()).length;

  const run = async (step: 'preview' | 'apply') => {
    setBusy(true);
    setError('');
    try {
      if (step === 'preview') {
        setPreview(await api<CustomerPushPreview>(`/bc/customers/${encodeURIComponent(no)}/push/preview`, { method: 'POST', body: { fields: fields() } }));
        setConfirm(false);
      } else {
        const r = await api<CustomerPushResult>(`/bc/customers/${encodeURIComponent(no)}/push/apply`, { method: 'POST', body: { fields: fields(), confirm: true } });
        if (!r.ok) { setError(r.error ?? t('Business Central a refusé la modification.', 'Business Central refused the change.')); return; }
        toast(t(`Client ${no} mis à jour dans Business Central`, `Customer ${no} updated in Business Central`));
        onSaved();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const off = status && !status.writeEnabled;

  return (
    <Modal
      open
      large
      onClose={onClose}
      title={`${t('Modifier le client', 'Edit customer')} ${no}`}
      footer={
        preview ? (
          <>
            <button className="btn" disabled={busy} onClick={() => setPreview(null)}>{t('Retour', 'Back')}</button>
            <button className="btn btn-primary" disabled={busy || !confirm || !preview.changes.length || !!off} onClick={() => run('apply')}>
              <CloudUpload size={14} aria-hidden="true" /> {busy ? '…' : t('Envoyer vers BC', 'Push to BC')}
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={busy || !changed} onClick={() => run('preview')}>
              <CloudUpload size={14} aria-hidden="true" /> {busy ? '…' : t('Push to BC', 'Push to BC')} {changed ? `(${changed})` : ''}
            </button>
          </>
        )
      }
    >
      {off && (
        <p className="small cu-warn" role="alert">
          {t(
            'L’écriture vers Business Central est désactivée sur ce serveur (BC_WRITE_ENABLED=true dans .env l’active). Vous pouvez préparer et prévisualiser, mais pas envoyer.',
            'Writing to Business Central is switched off on this server (BC_WRITE_ENABLED=true in .env turns it on). You can prepare and preview, not send.',
          )}
        </p>
      )}
      {error && <p className="small cu-warn" role="alert">{error}</p>}

      {!preview ? (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>
            {t('Rien n’est envoyé pendant la saisie. « Push to BC » montre d’abord l’avant / après.', 'Nothing is sent while typing. “Push to BC” first shows the before / after.')}
          </p>
          <div className="form-grid">
            {CUSTOMER_EDIT_FIELDS.map((f) => (
              <label key={f.key} className="field">
                <span>{f.label[lang]}{draft[f.key].trim() !== initial[f.key].trim() && <span className="cu-changed"> ●</span>}</span>
                <input
                  className="input"
                  inputMode={'number' in f ? 'decimal' : undefined}
                  type={f.key === 'email' ? 'email' : 'text'}
                  maxLength={'max' in f ? f.max : undefined}
                  list={f.key === 'salespersonCode' ? 'cu-reps' : undefined}
                  value={draft[f.key]}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <datalist id="cu-reps">{reps.filter((r) => r.active).map((r) => <option key={r.id} value={r.code}>{r.name}</option>)}</datalist>
        </>
      ) : (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>
            {preview.number} — {preview.name} · {preview.environment}
          </p>
          {preview.changes.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('Champ', 'Field')}</th><th>{t('Dans BC aujourd’hui', 'In BC today')}</th><th>{t('Après l’envoi', 'After the push')}</th></tr></thead>
                <tbody>
                  {preview.changes.map((c) => (
                    <tr key={c.key}>
                      <td>{label(c.key)}</td>
                      <td className="muted">{c.from || '—'}</td>
                      <td><strong>{c.to || '—'}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="small">{t('Ces valeurs sont déjà celles de Business Central : rien à envoyer.', 'These values already match Business Central: nothing to send.')}</p>
          )}
          {preview.changes.length > 0 && (
            <label className="row" style={{ gap: 8, marginTop: 12 }}>
              <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
              <span className="small">{t(`Je confirme l’écriture de ces ${preview.changes.length} champ(s) dans Business Central (${preview.environment}).`, `I confirm writing these ${preview.changes.length} field(s) to Business Central (${preview.environment}).`)}</span>
            </label>
          )}
        </>
      )}
    </Modal>
  );
}
