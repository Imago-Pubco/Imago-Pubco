import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, UserPlus } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Empty, Modal, useToast } from '@/components/ui';
import { blankClient, ClientForm } from '@/modules/estimating/components/ClientForm';
import { estClients } from '@/modules/estimating/stores';
import type { EstClient } from '@/modules/estimating/types';
import { normName } from '../accounts';
import { createAccount, type SimilarAccount } from '../accountStore';

const PAGE = 50;

/** The prospects: accounts that have no Business Central number yet. Archived ones show on request. */
export function AccountsList() {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const { rows, loading } = useCollection(estClients);
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [draft, setDraft] = useState<EstClient | null>(null);
  const [similar, setSimilar] = useState<SimilarAccount[]>([]);
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => {
    const s = normName(q);
    return rows
      .filter((a) => !a.dynamicsNo && !a.mergedInto && !!a.archived === archived && (!s || normName([a.name, a.city, ...a.contacts.map((c) => `${c.name} ${c.email ?? ''}`)].filter(Boolean).join(' ')).includes(s)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, q, archived]);
  const open = (a: SimilarAccount) => nav(a.dynamicsNo ? `/sales/customers/${encodeURIComponent(a.dynamicsNo)}` : `/sales/accounts/${encodeURIComponent(a.id)}`);

  const save = async () => {
    if (!draft?.name.trim() || busy) return;
    setBusy(true);
    try {
      const r = await createAccount(draft, similar.length > 0);
      if (r.similar) return setSimilar(r.similar);
      toast(t('Prospect créé', 'Prospect created'));
      open(r.account!);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="sl-toolbar">
        <label className="row" style={{ gap: 8, flex: '0 1 340px' }}>
          <Search size={16} aria-hidden="true" />
          <input className="input" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder={t('Nom, ville, contact…', 'Name, city, contact…')} aria-label={t('Chercher un prospect', 'Search a prospect')} />
        </label>
        <label className="check"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /><span>{t('Archivés', 'Archived')}</span></label>
        <span className="spacer" />
        {can('sales.edit') && <button className="btn btn-primary" onClick={() => { setSimilar([]); setDraft(blankClient()); }}><Plus size={16} aria-hidden="true" /> {t('Nouveau prospect', 'New prospect')}</button>}
      </div>
      {!list.length ? (
        loading ? <p className="muted">{t('Chargement…', 'Loading…')}</p> : <Empty icon={<UserPlus size={28} />} title={q ? t('Aucun résultat', 'No result') : archived ? t('Aucun prospect archivé', 'No archived prospect') : t('Aucun prospect', 'No prospect')} />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>{t('Nom', 'Name')}</th><th>{t('Ville', 'City')}</th><th>{t('Contacts', 'Contacts')}</th></tr></thead>
            <tbody>
              {list.slice(0, limit).map((a) => (
                <tr key={a.id} className="clickable" tabIndex={0} onClick={() => open(a)} onKeyDown={(e) => e.key === 'Enter' && open(a)}>
                  <td><strong>{a.name}</strong></td>
                  <td className="muted">{[a.city, a.province].filter(Boolean).join(', ') || '—'}</td>
                  <td className="small">{a.contacts.map((c) => c.name).filter(Boolean).join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > limit && <button className="btn" style={{ marginTop: 12 }} onClick={() => setLimit(limit + PAGE)}>{t('Afficher plus', 'Show more')}</button>}
      {draft && (
        <Modal open large onClose={() => setDraft(null)} title={t('Nouveau prospect', 'New prospect')}
          footer={<><button className="btn" onClick={() => setDraft(null)}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={busy || !draft.name.trim()} onClick={() => void save()}>{similar.length ? t('Créer quand même', 'Create anyway') : t('Créer', 'Create')}</button></>}>
          {similar.length > 0 && (
            <div className="card card-pad" role="alert" style={{ marginBottom: 16 }}>
              <strong>{t('Ce nom existe déjà :', 'This name already exists:')}</strong>
              <div className="row row-wrap" style={{ gap: 8, marginTop: 8 }}>
                {similar.map((a) => <button key={a.id} className="btn btn-sm" onClick={() => open(a)}>{t('Ouvrir', 'Open')} {a.name}{a.dynamicsNo ? ` (${a.dynamicsNo})` : ''}</button>)}
              </div>
            </div>
          )}
          <ClientForm value={draft} onChange={(c) => { if (c.name !== draft.name) setSimilar([]); setDraft(c); }} showSync={false} />
        </Modal>
      )}
    </>
  );
}
