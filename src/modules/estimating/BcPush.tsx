import { useEffect, useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE, api } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';

export type PushKind = 'materials' | 'products' | 'customers' | 'purchaseInvoices' | 'salesInvoices';

interface Candidate { id: string; label: string; detail: string }
interface Change { field: string; from: string; to: string }
interface Plan { id: string; label: string; action: 'create' | 'update' | 'none' | 'blocked'; changes: Change[]; note?: string }
interface Result extends Plan { ok: boolean; bcNo?: string; error?: string }
interface Status { enabled: boolean; configured: boolean; writeEnabled: boolean; environment: string; canPush: boolean }

const KIND: Record<PushKind, { fr: string; en: string }> = {
  materials: { fr: 'Matériaux', en: 'Materials' },
  products: { fr: 'Produits d’emballage', en: 'Packaging products' },
  customers: { fr: 'Clients', en: 'Customers' },
  purchaseInvoices: { fr: 'Factures d’achat', en: 'Purchase invoices' },
  salesInvoices: { fr: 'Factures de vente (BC clients)', en: 'Sales invoices (customer POs)' },
};

/**
 * "Envoyer vers BC": the only way Imago writes to Business Central. Nothing is sent without three steps by a person:
 * tick the records, read the before/after preview, confirm. Needs the bc.push right.
 */
export function BcPushButton({ kinds }: { kinds: PushKind[] }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  if (!API_MODE || !can('bc.push')) return null;
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} title={t('Écrire dans Business Central les enregistrements que vous cochez', 'Write the records you tick to Business Central')}>
        <Upload size={16} /> {t('Envoyer vers BC', 'Push to BC')}
      </button>
      {open && <PushDialog kinds={kinds} onClose={() => setOpen(false)} />}
    </>
  );
}

function PushDialog({ kinds, onClose }: { kinds: PushKind[]; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [kind, setKind] = useState<PushKind>(kinds[0]!);
  const [status, setStatus] = useState<Status | null>(null);
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<Status>('/bc/push/status').then(setStatus).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    setCands(null);
    setPicked(new Set());
    setPlans(null);
    setResults(null);
    setConfirm(false);
    setError('');
    api<Candidate[]>(`/bc/push/${kind}/candidates`).then(setCands).catch((e: Error) => setError(e.message));
  }, [kind]);

  const shown = useMemo(() => (cands ?? []).filter((c) => `${c.label} ${c.detail}`.toLowerCase().includes(q.toLowerCase())), [cands, q]);
  const ids = [...picked];
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const run = async (what: 'preview' | 'apply') => {
    setBusy(true);
    setError('');
    try {
      if (what === 'preview') {
        setPlans(await api<Plan[]>(`/bc/push/${kind}/preview`, { method: 'POST', body: { ids } }));
        setConfirm(false);
      } else {
        const r = await api<Result[]>(`/bc/push/${kind}/apply`, { method: 'POST', body: { ids, confirm: true } });
        setResults(r);
        toast(t(`${r.filter((x) => x.ok && x.action !== 'none').length} envoyé(s) à BC, ${r.filter((x) => !x.ok && x.action !== 'blocked').length} en échec`, `${r.filter((x) => x.ok && x.action !== 'none').length} sent to BC, ${r.filter((x) => !x.ok && x.action !== 'blocked').length} failed`));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const writable = (plans ?? []).filter((p) => p.action === 'create' || p.action === 'update');
  const actionLabel = (a: Plan['action']) => (a === 'create' ? t('Créer', 'Create') : a === 'update' ? t('Modifier', 'Update') : a === 'none' ? t('Déjà à jour', 'Up to date') : t('Bloqué', 'Blocked'));
  const off = status && !status.writeEnabled;

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Envoyer vers Business Central', 'Push to Business Central')}
      footer={
        results ? (
          <button className="btn btn-primary" onClick={onClose}>{t('Fermer', 'Close')}</button>
        ) : (
          <>
            <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
            {!plans || !writable.length ? (
              <button className="btn btn-primary" disabled={busy || !ids.length || !!off} onClick={() => run('preview')}>{busy ? '…' : t('Prévisualiser', 'Preview')} ({ids.length})</button>
            ) : (
              <button className="btn btn-primary" disabled={busy || !confirm || !!off} onClick={() => run('apply')}>
                {busy ? t('Envoi…', 'Sending…') : t(`Envoyer ${writable.length} à BC`, `Send ${writable.length} to BC`)}
              </button>
            )}
          </>
        )
      }
    >
      {status && (
        <p className="small" style={{ marginTop: 0 }}>
          <span className="badge badge-warn">{status.environment}</span>{' '}
          {off
            ? t('L’écriture dans BC est désactivée sur ce serveur (BC_WRITE_ENABLED).', 'Writing to BC is switched off on this server (BC_WRITE_ENABLED).')
            : t('Rien n’est envoyé sans votre confirmation. Les factures sont créées en brouillon : la comptabilisation reste dans BC.', 'Nothing is sent without your confirmation. Invoices are created as drafts: posting stays in BC.')}
        </p>
      )}
      {kinds.length > 1 && (
        <div className="tabs" style={{ marginBottom: 8 }}>
          {kinds.map((k) => <button key={k} className={`tab ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{t(KIND[k].fr, KIND[k].en)}</button>)}
        </div>
      )}
      {error && <p style={{ color: 'var(--err, #c0392b)' }}>{error}</p>}

      {results ? (
        <table className="table">
          <thead><tr><th>{t('Enregistrement', 'Record')}</th><th>{t('Action', 'Action')}</th><th>{t('Résultat', 'Result')}</th></tr></thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.id}>
                <td>{r.label}</td>
                <td>{actionLabel(r.action)}</td>
                <td>{r.ok ? <span className="badge badge-ok">{r.bcNo ?? 'OK'}</span> : <span className="badge badge-err" title={r.error}>{r.error ?? r.note ?? 'Error'}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : plans ? (
        <>
          <table className="table">
            <thead><tr><th>{t('Enregistrement', 'Record')}</th><th>{t('Action', 'Action')}</th><th>{t('Avant → Après', 'Before → After')}</th></tr></thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.label}</strong></td>
                  <td><span className={`badge ${p.action === 'blocked' ? 'badge-err' : p.action === 'none' ? '' : 'badge-warn'}`}>{actionLabel(p.action)}</span></td>
                  <td className="small">
                    {p.note && <div className="muted">{p.note}</div>}
                    {p.changes.map((c) => <div key={c.field}><span className="muted">{c.field} :</span> {c.from} → <strong>{c.to}</strong></div>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {writable.length > 0 && (
            <label className="row" style={{ gap: 8, marginTop: 12 }}>
              <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
              <span>{t(`Je confirme l’écriture de ${writable.length} enregistrement(s) dans Business Central (${status?.environment ?? ''}).`, `I confirm writing ${writable.length} record(s) to Business Central (${status?.environment ?? ''}).`)}</span>
            </label>
          )}
          <p><button className="btn btn-ghost btn-sm" onClick={() => setPlans(null)}>{t('← Modifier la sélection', '← Change the selection')}</button></p>
        </>
      ) : (
        <>
          <div className="row" style={{ gap: 8, marginBottom: 8 }}>
            <input className="input" style={{ maxWidth: 260 }} placeholder={t('Rechercher…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn btn-sm" onClick={() => setPicked(new Set([...picked, ...shown.map((c) => c.id)]))}>{t('Tout cocher', 'Tick all')}</button>
            <button className="btn btn-sm" onClick={() => setPicked(new Set())}>{t('Rien', 'None')}</button>
            <span className="faint small">{picked.size} / {cands?.length ?? 0}</span>
          </div>
          {!cands ? <p className="muted">{t('Chargement…', 'Loading…')}</p> : !cands.length ? <p className="muted">{t('Rien à envoyer pour le moment.', 'Nothing to send right now.')}</p> : (
            <div className="table-wrap" style={{ maxHeight: 340, overflow: 'auto' }}>
              <table className="table">
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id} className="clickable" onClick={() => toggle(c.id)}>
                      <td style={{ width: 28 }}><input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} onClick={(e) => e.stopPropagation()} /></td>
                      <td>{c.label}</td>
                      <td className="muted small">{c.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
