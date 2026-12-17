import { useMemo, useState } from 'react';
import { Plus, Settings2, Trash2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { useCollection } from '@/data/db';
import { customerSalespeople, salesReps } from '../customers';
import type { SalesRep } from '../customerTypes';

/** Name of a representative from its BC code ("ERIKA" → "Erika Lavoie"), or the code itself. */
export function useRepNames() {
  const { rows } = useCollection(salesReps);
  return useMemo(() => {
    const m = new Map(rows.map((r) => [r.code.toUpperCase(), r.name]));
    return (code: string) => (code ? m.get(code.toUpperCase()) || code : '');
  }, [rows]);
}

/**
 * The representative filter of Ventes → Clients: a drop-down of the Pubco representatives (kept in Imago, code = BC
 * salesperson code), and a button to add or edit them at any time.
 */
export function RepFilter({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const { rows } = useCollection(salesReps);
  const [managing, setManaging] = useState(false);
  const list = useMemo(() => [...rows].filter((r) => r.active || r.code === value).sort((a, b) => a.name.localeCompare(b.name)), [rows, value]);
  return (
    <div className="row" style={{ gap: 6 }}>
      <select className="select" style={{ width: 'auto', minWidth: 210 }} value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('Représentant', 'Representative')}>
        <option value="">{t('Tous les représentants', 'All representatives')}</option>
        {list.map((r) => <option key={r.id} value={r.code}>{r.name}{r.name.toUpperCase() !== r.code.toUpperCase() ? ` (${r.code})` : ''}</option>)}
        <option value="__none">{t('— Sans représentant —', '— No representative —')}</option>
      </select>
      {can('sales.reps') && (
        <button type="button" className="btn btn-sm" onClick={() => setManaging(true)} title={t('Ajouter ou modifier les représentants', 'Add or edit representatives')}>
          <Settings2 size={14} aria-hidden="true" /> {t('Représentants', 'Representatives')}
        </button>
      )}
      {managing && <RepsManager onClose={() => setManaging(false)} />}
    </div>
  );
}

const blank = { code: '', name: '', email: '' };

function RepsManager({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const { rows } = useCollection(salesReps);
  const [draft, setDraft] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const sorted = useMemo(() => [...rows].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)), [rows]);

  const add = async () => {
    const code = draft.code.trim().toUpperCase();
    const name = draft.name.trim() || code;
    if (!code) { setErr(t('Le code est obligatoire : c’est le code vendeur de Business Central.', 'The code is required: it is the Business Central salesperson code.')); return; }
    if (code.length > 20) { setErr(t('Le code a 20 caractères au plus (comme dans Business Central).', 'The code has at most 20 characters (as in Business Central).')); return; }
    if (rows.some((r) => r.code.toUpperCase() === code)) { setErr(t('Ce code existe déjà.', 'This code already exists.')); return; }
    if (draft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) { setErr(t('Courriel invalide.', 'Invalid e-mail.')); return; }
    setBusy(true);
    try {
      await salesReps.insert({ code, name, email: draft.email.trim().toLowerCase(), active: true });
      setDraft(blank);
      setErr('');
      toast(t(`${name} ajouté(e)`, `${name} added`));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const patch = async (r: SalesRep, p: Partial<SalesRep>) => {
    try { await salesReps.update(r.id, p); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'err'); }
  };
  const remove = async (r: SalesRep) => {
    if (!window.confirm(t(`Retirer ${r.name} de la liste ? Les clients gardent leur code dans Business Central. Pour garder l’historique, décochez plutôt « Actif ».`, `Remove ${r.name} from the list? Customers keep their code in Business Central. To keep history, untick “Active” instead.`))) return;
    await salesReps.remove(r.id);
  };

  /** Adds the codes used on BC customers that are not in the list yet (name = code, to complete). */
  const fromBc = async () => {
    setBusy(true);
    setErr('');
    try {
      const codes = await customerSalespeople();
      const known = new Set(rows.map((r) => r.code.toUpperCase()));
      const missing = codes.filter((c) => !known.has(c.code.toUpperCase()));
      for (const c of missing) await salesReps.insert({ code: c.code.toUpperCase(), name: c.code, email: '', active: true });
      toast(missing.length ? t(`${missing.length} code(s) ajouté(s) : complétez les noms.`, `${missing.length} code(s) added: fill in the names.`) : t('Tous les codes de Business Central sont déjà dans la liste.', 'Every Business Central code is already in the list.'));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} large title={t('Représentants Pubco', 'Pubco representatives')}
      footer={<button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>}>
      <p className="small muted" style={{ marginTop: 0 }}>
        {t('Le code est le code vendeur des clients dans Business Central (ex. ERIKA). Le nom s’affiche dans la liste déroulante et la colonne Représentant. Un nouveau représentant doit aussi être créé dans Business Central (Vendeurs/acheteurs) pour être assigné à un client.', 'The code is the customers’ salesperson code in Business Central (e.g. ERIKA). The name shows in the drop-down and the Representative column. A new representative must also be created in Business Central (Salespeople/Purchasers) to be assigned to a customer.')}
      </p>
      <div className="rep-add">
        <label className="field"><span>{t('Code BC *', 'BC code *')}</span><input className="input" value={draft.code} maxLength={20} onChange={(e) => setDraft({ ...draft, code: e.target.value })} placeholder="ERIKA" /></label>
        <label className="field"><span>{t('Nom', 'Name')}</span><input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Erika Lavoie" /></label>
        <label className="field"><span>{t('Courriel', 'E-mail')}</span><input className="input" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></label>
        <button className="btn btn-primary" disabled={busy} onClick={add}><Plus size={14} aria-hidden="true" /> {t('Ajouter', 'Add')}</button>
      </div>
      {err && <p className="small" role="alert" style={{ color: 'var(--danger)' }}>{err}</p>}
      <div className="row" style={{ justifyContent: 'flex-end', margin: '10px 0' }}>
        <button className="btn btn-sm" disabled={busy} onClick={fromBc}>{t('Ajouter les codes trouvés dans Business Central', 'Add the codes found in Business Central')}</button>
      </div>
      {sorted.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t('Code', 'Code')}</th><th>{t('Nom', 'Name')}</th><th>{t('Courriel', 'E-mail')}</th><th>{t('Actif', 'Active')}</th><th /></tr></thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.id} className={r.active ? '' : 'muted'}>
                  <td className="mono">{r.code}</td>
                  <td><input className="input input-sm" defaultValue={r.name} aria-label={t('Nom', 'Name')} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== r.name && patch(r, { name: e.target.value.trim() })} /></td>
                  <td><input className="input input-sm" type="email" defaultValue={r.email} aria-label={t('Courriel', 'E-mail')} onBlur={(e) => e.target.value.trim() !== r.email && patch(r, { email: e.target.value.trim().toLowerCase() })} /></td>
                  <td><input type="checkbox" checked={r.active} aria-label={t('Actif', 'Active')} onChange={(e) => patch(r, { active: e.target.checked })} /></td>
                  <td className="num"><button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer', 'Remove')} onClick={() => remove(r)}><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="small muted">{t('Aucun représentant pour l’instant : ajoutez-en un, ou reprenez les codes de Business Central.', 'No representatives yet: add one, or take the codes from Business Central.')}</p>
      )}
    </Modal>
  );
}
