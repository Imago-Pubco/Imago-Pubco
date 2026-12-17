import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RotateCcw, Upload } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE, api } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { estProducts, materials } from './stores';
import { restoreFromBc } from './bcMaterials';
import { restoreProduct } from './bcProducts';

export type PushKind = 'materials' | 'products' | 'customers' | 'purchaseInvoices' | 'salesInvoices';

interface Candidate { id: string; label: string; detail: string }
interface Change { field: string; from: string; to: string }
interface Plan { id: string; label: string; action: 'create' | 'update' | 'none' | 'blocked'; changes: Change[]; note?: string }
interface Result extends Plan { ok: boolean; bcNo?: string; error?: string; costLocked?: boolean; imagoCost?: number; bcCost?: number }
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
  // Rows whose cost BC refused and that the person already settled (kept Imago's cost, or took BC's).
  const [settled, setSettled] = useState<Record<string, 'imago' | 'bc'>>({});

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
  const locked = (results ?? []).filter((r) => r.costLocked);
  const open_ = locked.filter((r) => !settled[r.id]);
  const money = (n?: number) => (n === undefined ? '—' : n.toLocaleString(undefined, { style: 'currency', currency: 'CAD' }));
  /** Takes BC's cost back into Imago for these rows (the Imago override is dropped). */
  const takeBc = async (rows: Result[]) => {
    for (const r of rows) {
      if (kind === 'materials') {
        const m = await materials.get(r.id);
        if (m) await materials.update(r.id, restoreFromBc(m));
      } else if (kind === 'products') {
        const p = await estProducts.get(r.id);
        if (p) await estProducts.update(r.id, restoreProduct(p));
      }
    }
    setSettled((s) => ({ ...s, ...Object.fromEntries(rows.map((r) => [r.id, 'bc' as const])) }));
    toast(t(`Coût de BC repris pour ${rows.length} article(s)`, `BC cost taken back for ${rows.length} item(s)`));
  };
  const keepImago = (rows: Result[]) => setSettled((s) => ({ ...s, ...Object.fromEntries(rows.map((r) => [r.id, 'imago' as const])) }));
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
        <>
        <table className="table">
          <thead><tr><th>{t('Enregistrement', 'Record')}</th><th>{t('Action', 'Action')}</th><th>{t('Résultat', 'Result')}</th></tr></thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.id}>
                <td>{r.label}</td>
                <td>{actionLabel(r.action)}</td>
                <td>
                  {r.costLocked ? (
                    <>
                      <span className="badge badge-ok">{r.bcNo ?? 'OK'}</span>{' '}
                      <span className="badge badge-warn" title={t('Business Central refuse de changer le coût d’un article qui a des mouvements.', 'Business Central will not change the cost of an item that has ledger entries.')}>
                        <AlertTriangle size={12} aria-hidden="true" /> {t('Nom envoyé · coût non modifié', 'Name sent · cost not changed')}
                      </span>
                      <div className="small muted">
                        {t('Coût Imago', 'Imago cost')} {money(r.imagoCost)} · {t('Coût BC', 'BC cost')} {money(r.bcCost)}
                        {settled[r.id] && <> — <strong>{settled[r.id] === 'bc' ? t('coût de BC repris', 'BC cost taken back') : t('coût Imago gardé', 'Imago cost kept')}</strong></>}
                      </div>
                      {!settled[r.id] && (
                        <div className="row" style={{ gap: 6, marginTop: 4 }}>
                          <button className="btn btn-sm" onClick={() => keepImago([r])}>{t('Garder le coût Imago', 'Keep the Imago cost')}</button>
                          <button className="btn btn-sm" onClick={() => void takeBc([r])}><RotateCcw size={13} aria-hidden="true" /> {t('Reprendre celui de BC', 'Take the BC cost')}</button>
                        </div>
                      )}
                    </>
                  ) : r.ok ? <span className="badge badge-ok">{r.bcNo ?? 'OK'}</span> : <span className="badge badge-err" title={r.error}>{r.error ?? r.note ?? 'Error'}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
          {locked.length > 0 && (
            <div className="card card-pad" style={{ marginTop: 12 }}>
              <p style={{ marginTop: 0 }}>
                <AlertTriangle size={14} aria-hidden="true" /> <strong>{t(`${locked.length} article(s) ont un coût que BC refuse de changer.`, `${locked.length} item(s) have a cost BC refuses to change.`)}</strong>{' '}
                {t('Ces articles ont déjà des mouvements dans BC : leur coût vient de ces mouvements (méthode de coût de l’article). Le nom a été envoyé, rien d’autre n’a changé dans BC.', 'These items already have ledger entries in BC: their cost comes from those entries (the item’s costing method). The name was sent, nothing else changed in BC.')}
              </p>
              <p className="small" style={{ marginBottom: 6 }}><strong>{t('Pour tout corriger, au choix :', 'To fix them all, choose:')}</strong></p>
              <ul className="small" style={{ marginTop: 0, paddingLeft: 18 }}>
                <li>{t('Garder le coût Imago : il reste une valeur « Imago-override » utilisée dans les soumissions, sans toucher BC.', 'Keep the Imago cost: it stays an “Imago-override” value the quotes use, without touching BC.')}</li>
                <li>{t('Reprendre le coût de BC : Imago reprend la valeur de BC et abandonne la sienne.', 'Take the BC cost: Imago takes BC’s value and drops its own.')}</li>
                <li>{t('Changer le coût dans BC : c’est une action de Business Central (réévaluation de l’inventaire, ou méthode de coût « Standard » pour fixer un coût). Imago ne peut pas la faire.', 'Change the cost in BC: that is a Business Central action (inventory revaluation, or the “Standard” costing method to fix a cost). Imago cannot do it.')}</li>
              </ul>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn" disabled={!open_.length} onClick={() => keepImago(open_)}>{t(`Garder le coût Imago pour tous (${open_.length})`, `Keep the Imago cost for all (${open_.length})`)}</button>
                <button className="btn btn-primary" disabled={!open_.length} onClick={() => void takeBc(open_)}>{t(`Reprendre le coût de BC pour tous (${open_.length})`, `Take the BC cost for all (${open_.length})`)}</button>
              </div>
            </div>
          )}
        </>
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
