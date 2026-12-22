import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, ClipboardList, FileText, PackageCheck, Plus, Search, ShoppingCart, Trash2, XCircle } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Can, Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { bcPurchaseOrders } from '@/modules/accounting/stores';
import { workOrders } from '@/modules/workorders/stores';
import { ensureEstimatingSeeded, materials, workCentres } from '@/modules/estimating/stores';
import type { BcPurchaseOrder } from '@/modules/accounting/types';
import {
  PO_STATUS, PRIORITIES, REQ_STATUS, UNITS, ensurePurchasingSeeded, lineTotal, linesTotal, nextPoNo, nextReqNo, projectOf, purchaseOrders, requisitions,
  type PoStatus, type PurLine, type PurchaseOrder, type Priority, type ReqStatus, type Requisition,
} from './store';
import { PurchaseTracker } from './PurchaseTracker';
import { PurchasingDashboard } from './PurchasingDashboard';
import { listBcVendors, type BcVendorLite } from './bcVendors';
import { listBcItems } from '@/modules/database/bcItems';
import type { BcItemRow } from '@/modules/database/bcItemTypes';

const TONE_CLASS = { neutral: '', info: 'badge-info', ok: 'badge-ok', err: 'badge-err', accent: 'badge-accent' } as const;

function useSeeded() {
  useEffect(() => {
    void ensurePurchasingSeeded();
  }, []);
}

function ReqBadge({ status }: { status: ReqStatus }) {
  const { t } = useI18n();
  const s = REQ_STATUS.find((x) => x.key === status)!;
  return <span className={`badge ${TONE_CLASS[s.tone]}`}>{t(s.label)}</span>;
}

/* ------------------------------ Overview ------------------------------ */
export function PurchasingOverview() {
  useSeeded();
  const { t } = useI18n();
  return (
    <Page wide>
      <PageHeader eyebrow={t('Achats', 'Purchasing')} title={t('Achats et réquisitions', 'Purchasing and requisitions')} subtitle={t('De la demande d’achat à la commande fournisseur : ce qui attend une décision, ce qui est en retard et où va l’argent.', 'From purchase request to supplier order: what waits for a decision, what is late and where the money goes.')} />
      <PurchasingDashboard />
    </Page>
  );
}

/* ----------------------------- Requisitions ----------------------------- */
const blankLine = (): PurLine => ({ id: uid('l'), description: '', qty: 1, unit: 'unité', unitPrice: 0 });

function RequisitionEditor({ req, onClose }: { req: Requisition | null; onClose: () => void }) {
  const { t, fmtMoney } = useI18n();
  const { user, can } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const userName = useUserName();
  const [f, setF] = useState<Requisition | null>(null);
  const { rows: files } = useCollection(workOrders);
  const { rows: centres } = useCollection(workCentres);
  const { rows: mats } = useCollection(materials);
  useEffect(() => {
    void ensureEstimatingSeeded();
  }, []);
  /** Business Central: the vendors for the supplier, the items for the item codes (found as the code is typed). */
  const [vendors, setVendors] = useState<BcVendorLite[]>([]);
  const [bcHits, setBcHits] = useState<BcItemRow[]>([]);
  const seq = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void listBcVendors().then((v) => live && setVendors(v));
    return () => {
      live = false;
      window.clearTimeout(timer.current);
    };
  }, []);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNote('');
    setF(req ? { ...req, lines: req.lines.map((l) => ({ ...l })) } : null);
  }, [req]);
  if (!f) return null;

  const isNew = !req?.createdAt;
  const editable = f.status === 'draft' || f.status === 'rejected';
  const set = (patch: Partial<Requisition>) => setF({ ...f, ...patch });
  const setLine = (id: string, patch: Partial<PurLine>) => set({ lines: f.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  /** A code typed on a line: look it up in Business Central; an exact item number fills what is still empty (name, unit, cost). */
  const lookup = (lineId: string, code: string) => {
    window.clearTimeout(timer.current);
    const q = code.trim();
    if (q.length < 2) return;
    const my = ++seq.current;
    timer.current = window.setTimeout(() => {
      listBcItems(q, 0, { hideBlocked: true })
        .then((r) => {
          if (my !== seq.current) return;
          setBcHits(r.rows);
          const hit = r.rows.find((i) => i.number.toLowerCase() === q.toLowerCase());
          if (!hit) return;
          const unit = /^unit[eé]?$/i.test(hit.unit) ? 'unité' : hit.unit.toLowerCase();
          setF((p) => p && { ...p, lines: p.lines.map((l) => (l.id === lineId ? { ...l, description: l.description.trim() ? l.description : hit.name, unit: l.unit && l.unit !== 'unité' ? l.unit : unit || l.unit, unitPrice: l.unitPrice ? l.unitPrice : (hit.unitCost ?? 0) } : l)) });
        })
        .catch(() => undefined);
    }, 250);
  };
  const valid = f.title.trim() && f.lines.length > 0 && f.lines.every((l) => l.description.trim() && l.qty > 0);

  const save = async (status: ReqStatus, extra: Partial<Requisition> = {}, msg?: string) => {
    setBusy(true);
    try {
      const row: Requisition = { ...f, ...extra, status, updatedAt: new Date().toISOString() };
      if (isNew) {
        row.no = await nextReqNo();
        row.createdAt = row.updatedAt;
        await requisitions.insert(row);
      } else {
        await requisitions.update(row.id, row);
      }
      if (user) await logAudit(user.id, `purchasing.requisition.${status}`, `${row.no} ${row.title}`);
      toast(msg ?? t('Réquisition enregistrée', 'Requisition saved'));
      onClose();
    } catch {
      toast(t('Enregistrement impossible.', 'Could not save.'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const createPo = async () => {
    setBusy(true);
    try {
      const at = new Date();
      const po: PurchaseOrder = {
        id: uid('po'), no: await nextPoNo(), requisitionId: f.id, supplier: f.supplier, status: 'open',
        lines: f.lines.map((l) => ({ ...l })), orderedAt: at.toISOString(), expectedAt: f.neededBy || at.toISOString().slice(0, 10), notes: f.notes, createdBy: user?.id ?? '',
      };
      await purchaseOrders.insert(po);
      await requisitions.update(f.id, { status: 'ordered', poId: po.id, updatedAt: at.toISOString() });
      if (user) await logAudit(user.id, 'purchasing.order.create', `${po.no} ${po.supplier}`);
      toast(t(`Commande ${po.no} créée`, `Order ${po.no} created`));
      onClose();
      nav('/purchasing/orders');
    } catch {
      toast(t('Création impossible.', 'Could not create.'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const total = linesTotal(f.lines);
  const footer = (
    <>
      <button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>
      {editable && <button className="btn" disabled={busy || !f.title.trim()} onClick={() => save('draft')}>{t('Enregistrer le brouillon', 'Save draft')}</button>}
      {editable && <button className="btn btn-primary" disabled={busy || !valid} onClick={() => save('submitted', { decisionNote: undefined }, t('Réquisition soumise', 'Requisition submitted'))}>{t('Soumettre pour approbation', 'Submit for approval')}</button>}
      {f.status === 'submitted' && can('purchasing.approve') && (
        <>
          <button className="btn" disabled={busy} onClick={() => save('rejected', { decisionNote: note, decidedBy: user?.id }, t('Réquisition refusée', 'Requisition rejected'))}><XCircle size={15} /> {t('Refuser', 'Reject')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => save('approved', { decisionNote: note, decidedBy: user?.id }, t('Réquisition approuvée', 'Requisition approved'))}><CheckCircle2 size={15} /> {t('Approuver', 'Approve')}</button>
        </>
      )}
      {f.status === 'approved' && can('purchasing.order') && (
        <button className="btn btn-primary" disabled={busy || !f.supplier.trim()} title={f.supplier.trim() ? '' : t('Indiquez un fournisseur', 'Enter a supplier')} onClick={createPo}><ShoppingCart size={15} /> {t('Créer la commande d’achat', 'Create purchase order')}</button>
      )}
    </>
  );

  return (
    <Modal open onClose={onClose} wide title={isNew ? t('Nouvelle réquisition', 'New requisition') : `${f.no} — ${f.title}`} footer={footer}>
      <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="grid-2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <label className="field" style={{ gridColumn: '1 / -1' }}>{t('Titre', 'Title')}<input className="input" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('Ex. : Carton SBS pour la soumission S26-0003', 'E.g. SBS board for quote S26-0003')} /></label>
          <label className="field">{t('Projet', 'Project')}
            <select className="input" value={f.workOrderId ?? (f.project ? '__old' : '')} onChange={(e) => { const w = files.find((x) => x.id === e.target.value); set(w ? { workOrderId: w.id, project: `${w.no} — ${w.project}` } : { workOrderId: undefined, project: undefined }); }}>
              <option value="">{t('Aucun projet', 'No project')}</option>
              {f.project && !f.workOrderId && <option value="__old" disabled>{f.project}</option>}
              {files.map((w) => <option key={w.id} value={w.id}>{w.no} — {w.project}</option>)}
            </select>
          </label>
          <label className="field">{t('Département / poste de travail', 'Department / work station')}
            <select className="input" value={f.department} onChange={(e) => set({ department: e.target.value })}>
              <option value="">{t('— Choisir un poste de travail —', '— Pick a work station —')}</option>
              {f.department && !centres.some((c) => c.name === f.department) && <option value={f.department}>{f.department}</option>}
              {centres.filter((c) => c.active !== false).map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </label>
          <label className="field">{t('Fournisseur suggéré', 'Suggested supplier')}<input className="input" list="req-vendors" placeholder={t('Fournisseur de Business Central…', 'Business Central vendor…')} value={f.supplier} onChange={(e) => set({ supplier: e.target.value })} />
            <datalist id="req-vendors">{vendors.map((v) => <option key={v.no} value={v.name}>{v.no}</option>)}</datalist>
          </label>
          <label className="field">{t('Requis le', 'Needed by')}<input className="input" type="date" value={f.neededBy} onChange={(e) => set({ neededBy: e.target.value })} /></label>
          <label className="field">{t('Priorité', 'Priority')}
            <select className="input" value={f.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>
              {PRIORITIES.map((p) => <option key={p.key} value={p.key}>{t(p.label)}</option>)}
            </select>
          </label>
        </div>
        {f.workOrderId && <p className="small" style={{ margin: '10px 0 0' }}><Link to={`/workorders/dossier/${f.workOrderId}`}>{t('Ouvrir le dossier de production', 'Open the production file')}</Link> <span className="faint">· {f.project}</span></p>}
        <h4 style={{ margin: '18px 0 8px' }}>{t('Articles demandés', 'Requested items')}</h4>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th style={{ width: 150 }}>{t('Code d’item', 'Item code')}</th><th>{t('Description', 'Description')}</th><th style={{ width: 90 }}>{t('Qté', 'Qty')}</th><th style={{ width: 120 }}>{t('Unité', 'Unit')}</th><th style={{ width: 120 }}>{t('Prix estimé', 'Est. price')}</th><th className="num" style={{ width: 110 }}>{t('Total', 'Total')}</th><th style={{ width: 40 }} /></tr></thead>
            <tbody>
              {f.lines.map((l) => (
                <tr key={l.id}>
                  <td><input className="input mono" list="req-item-codes" aria-label={t('Code d’item', 'Item code')} placeholder={t('Code', 'Code')} value={l.code ?? ''} onChange={(e) => {
                    const code = e.target.value;
                    const m = mats.find((x) => x.code.toLowerCase() === code.trim().toLowerCase() || (x.bcNo && x.bcNo.toLowerCase() === code.trim().toLowerCase()));
                    setLine(l.id, { code, ...(m && !l.description.trim() ? { description: m.name } : {}) });
                    lookup(l.id, code);
                  }} /></td>
                  <td><input className="input" aria-label={t('Description', 'Description')} value={l.description} onChange={(e) => setLine(l.id, { description: e.target.value })} /></td>
                  <td><input className="input" type="number" min={0} aria-label={t('Quantité', 'Quantity')} value={l.qty} onChange={(e) => setLine(l.id, { qty: Number(e.target.value) })} /></td>
                  <td><select className="input" aria-label={t('Unité', 'Unit')} value={l.unit} onChange={(e) => setLine(l.id, { unit: e.target.value })}>{[...new Set([...UNITS, l.unit])].map((u) => <option key={u}>{u}</option>)}</select></td>
                  <td><input className="input" type="number" min={0} step="0.01" aria-label={t('Prix estimé', 'Estimated price')} value={l.unitPrice} onChange={(e) => setLine(l.id, { unitPrice: Number(e.target.value) })} /></td>
                  <td className="num">{fmtMoney(lineTotal(l))}</td>
                  <td>{editable && f.lines.length > 1 && <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer la ligne', 'Remove line')} onClick={() => set({ lines: f.lines.filter((x) => x.id !== l.id) })}><Trash2 size={15} /></button>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={5} className="num"><strong>{t('Total estimé', 'Estimated total')}</strong></td><td className="num"><strong>{fmtMoney(total)}</strong></td><td /></tr></tfoot>
          </table>
          <datalist id="req-item-codes">
            {bcHits.map((i) => <option key={`bc${i.number}`} value={i.number}>{`${i.name} · BC`}</option>)}
            {[...new Set(mats.flatMap((m) => [m.code, m.bcNo ?? '']).filter(Boolean))].filter((c) => !bcHits.some((i) => i.number === c)).sort().map((c) => <option key={c} value={c} />)}
          </datalist>
        </div>
        {editable && <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => set({ lines: [...f.lines, blankLine()] })}><Plus size={14} /> {t('Ajouter un article', 'Add an item')}</button>}
        <label className="field" style={{ marginTop: 14, display: 'block' }}>{t('Notes', 'Notes')}<textarea className="input" rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      </fieldset>
      {!isNew && (
        <p className="small muted" style={{ marginTop: 12 }}>
          {t('Demandeur', 'Requester')} : {f.requesterId ? userName(f.requesterId) : '—'} · <ReqBadge status={f.status} />
          {f.decisionNote ? <> · {t('Décision', 'Decision')} : « {f.decisionNote} »{f.decidedBy ? ` (${userName(f.decidedBy)})` : ''}</> : null}
        </p>
      )}
      {f.status === 'submitted' && can('purchasing.approve') && (
        <label className="field" style={{ display: 'block', marginTop: 10 }}>{t('Note de décision (facultative)', 'Decision note (optional)')}<input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      )}
    </Modal>
  );
}

export function Requisitions() {
  useSeeded();
  const { t, fmtDate, fmtMoney } = useI18n();
  const { user } = useAuth();
  const userName = useUserName();
  const nav = useNavigate();
  const { rows } = useCollection(requisitions);
  const params = new URLSearchParams(window.location.search);
  const [filter, setFilter] = useState<ReqStatus | 'all'>((params.get('status') as ReqStatus | null) ?? 'all');
  const [q, setQ] = useState('');
  const { can: canDo } = useAuth();
  const [view, setView] = useState<'req' | 'track'>(params.get('vue') === 'suivi' ? 'track' : 'req');
  const [project, setProject] = useState('');
  const [supplier, setSupplier] = useState('');
  const [item, setItem] = useState('');
  const [dateOn, setDateOn] = useState<'neededBy' | 'createdAt'>('neededBy');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [editing, setEditing] = useState<Requisition | null>(null);
  const openId = params.get('open');

  useEffect(() => {
    if (openId) {
      const r = rows.find((x) => x.id === openId);
      if (r) {
        setEditing(r);
        nav('/purchasing/requisitions', { replace: true });
      }
    }
  }, [openId, rows, nav]);

  const NONE = '__none';
  /** Every filter but the status: the status tabs count what is left once these are applied. */
  const base = useMemo(() => {
    const s = q.toLowerCase();
    return rows
      .filter((r) => !s || [r.no, r.title, r.supplier, r.department, projectOf(r), ...r.lines.map((l) => l.description)].some((v) => v.toLowerCase().includes(s)))
      .filter((r) => !project || (project === NONE ? !projectOf(r) : projectOf(r) === project))
      .filter((r) => !supplier || (supplier === NONE ? !r.supplier : r.supplier === supplier))
      .filter((r) => !item || r.lines.some((l) => l.description === item))
      .filter((r) => {
        const d = (dateOn === 'neededBy' ? r.neededBy : r.createdAt).slice(0, 10);
        return (!from || (d && d >= from)) && (!to || (d && d <= to));
      });
  }, [rows, q, project, supplier, item, dateOn, from, to]);
  const filtered = useMemo(() => base.filter((r) => filter === 'all' || r.status === filter).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [base, filter]);
  const projects = useMemo(() => [...new Set(rows.map(projectOf).filter(Boolean))].sort(), [rows]);
  const suppliers = useMemo(() => [...new Set(rows.map((r) => r.supplier).filter(Boolean))].sort(), [rows]);
  const itemNames = useMemo(() => [...new Set(rows.flatMap((r) => r.lines.map((l) => l.description)).filter(Boolean))].sort(), [rows]);
  const hasFilter = !!(q || project || supplier || item || from || to);
  const clearFilters = () => { setQ(''); setProject(''); setSupplier(''); setItem(''); setFrom(''); setTo(''); };

  const blank = (): Requisition => ({
    id: uid('rq'), no: '', title: '', requesterId: user?.id ?? '', department: '', neededBy: '', priority: 'normal', status: 'draft',
    supplier: '', lines: [blankLine()], notes: '', createdAt: '', updatedAt: '',
  });

  return (
    <Page>
      <PageHeader
        eyebrow={t('Achats', 'Purchasing')}
        title={t('Réquisitions', 'Requisitions')}
        actions={
          <>
            {canDo('workorders.access') && (
              <div className="seg" role="tablist" aria-label={t('Vue', 'View')}>
                <button role="tab" aria-selected={view === 'req'} className={view === 'req' ? 'on' : ''} onClick={() => setView('req')}>{t('Réquisitions', 'Requisitions')}</button>
                <button role="tab" aria-selected={view === 'track'} className={view === 'track' ? 'on' : ''} onClick={() => setView('track')}>{t('Suivi des achats', 'Purchase follow-up')}</button>
              </div>
            )}
            <Can permission="purchasing.requisition"><button className="btn btn-primary" onClick={() => setEditing(blank())}><Plus size={16} /> {t('Nouvelle réquisition', 'New requisition')}</button></Can>
          </>
        }
      />
      {view === 'track' ? <PurchaseTracker /> : (
      <>
      <div className="row row-wrap" style={{ marginBottom: 16 }}>
        <div className="tabs" role="tablist" style={{ marginBottom: 0, borderBottom: 'none' }}>
          {(['all', ...REQ_STATUS.map((s) => s.key)] as const).map((k) => (
            <button key={k} role="tab" aria-selected={filter === k} className={`tab ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>
              {k === 'all' ? t('Toutes', 'All') : t(REQ_STATUS.find((s) => s.key === k)!.label)}
              <span className="faint small" style={{ marginLeft: 6 }}>{base.filter((r) => k === 'all' || r.status === k).length}</span>
            </button>
          ))}
        </div>
        <span className="spacer" />
        <div style={{ position: 'relative', width: 280 }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 34 }} placeholder={t('No, titre, fournisseur…', 'No., title, supplier…')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Recherche', 'Search')} />
        </div>
      </div>
      <div className="row row-wrap req-filters" style={{ marginBottom: 16, gap: 10, alignItems: 'flex-end' }}>
        <label className="field req-f">{t('Projet', 'Project')}
          <select className="input" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">{t('Tous les projets', 'All projects')}</option>
            <option value={NONE}>{t('Sans projet', 'No project')}</option>
            {projects.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className="field req-f">{t('Item', 'Item')}
          <select className="input" value={item} onChange={(e) => setItem(e.target.value)}>
            <option value="">{t('Tous les items', 'All items')}</option>
            {itemNames.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className="field req-f">{t('Fournisseur', 'Supplier')}
          <select className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">{t('Tous les fournisseurs', 'All suppliers')}</option>
            <option value={NONE}>{t('Sans fournisseur', 'No supplier')}</option>
            {suppliers.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className="field req-f req-f-sm">{t('Date', 'Date')}
          <select className="input" value={dateOn} onChange={(e) => setDateOn(e.target.value as 'neededBy' | 'createdAt')}>
            <option value="neededBy">{t('Requis le', 'Needed by')}</option>
            <option value="createdAt">{t('Créée le', 'Created')}</option>
          </select>
        </label>
        <label className="field req-f req-f-sm">{t('Du', 'From')}<input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field req-f req-f-sm">{t('Au', 'To')}<input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        {hasFilter && <button className="btn btn-sm" onClick={clearFilters}>{t('Effacer les filtres', 'Clear filters')}</button>}
        <span className="faint small" style={{ marginLeft: 'auto', paddingBottom: 8 }}>{t(`${filtered.length} sur ${rows.length} réquisition(s)`, `${filtered.length} of ${rows.length} requisition(s)`)}</span>
      </div>
      <div className="card">
        {filtered.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>No</th><th>{t('Titre', 'Title')}</th><th>{t('Projet', 'Project')}</th><th>{t('Demandeur', 'Requester')}</th><th>{t('Fournisseur', 'Supplier')}</th><th>{t('Requis le', 'Needed by')}</th><th>{t('Priorité', 'Priority')}</th><th>{t('Statut', 'Status')}</th><th className="num">{t('Estimé', 'Estimate')}</th></tr></thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => setEditing(r)}>
                    <td className="mono">{r.no}</td>
                    <td>{r.title}<div className="faint small">{r.department}</div></td>
                    <td className="muted small">{projectOf(r) || '—'}</td>
                    <td className="muted small">{r.requesterId ? userName(r.requesterId) : '—'}</td>
                    <td className="muted">{r.supplier || '—'}</td>
                    <td className="muted">{r.neededBy ? fmtDate(r.neededBy) : '—'}</td>
                    <td>{r.priority === 'urgent' ? <span className="badge badge-err">{t(PRIORITIES[2].label)}</span> : <span className="muted small">{t(PRIORITIES.find((p) => p.key === r.priority)!.label)}</span>}</td>
                    <td><ReqBadge status={r.status} /></td>
                    <td className="num">{fmtMoney(linesTotal(r.lines))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={<ClipboardList size={36} />} title={hasFilter ? t('Aucune réquisition ne correspond aux filtres', 'No requisition matches the filters') : t('Aucune réquisition', 'No requisitions')} />
        )}
      </div>
      </>
      )}
      <RequisitionEditor req={editing} onClose={() => setEditing(null)} />
    </Page>
  );
}

/* --------------------- Business Central purchase orders --------------------- */
const BC_STATUS: Record<string, { fr: string; en: string; cls: string }> = {
  Open: { fr: 'Ouverte', en: 'Open', cls: 'badge-info' },
  Released: { fr: 'Lancée', en: 'Released', cls: 'badge-accent' },
  Pending: { fr: 'En approbation', en: 'Pending approval', cls: 'badge-warn' },
  Closed: { fr: 'Fermée', en: 'Closed', cls: 'badge-ok' },
};
/** The status as Business Central's list words it. */
const bcState = (p: BcPurchaseOrder): string => p.release ?? p.status;
const bcTotal = (p: BcPurchaseOrder) => p.lines.reduce((s, l) => s + l.quantity * l.directUnitCost, 0);
const bcReceivedPct = (p: BcPurchaseOrder) => {
  const q = p.lines.reduce((s, l) => s + l.quantity, 0);
  return q ? Math.round((p.lines.reduce((s, l) => s + l.quantityReceived, 0) / q) * 100) : 0;
};

function BcStatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const s = BC_STATUS[status] ?? BC_STATUS.Open;
  return <span className={`badge ${s.cls}`}>{t(s.fr, s.en)}</span>;
}

/** Purchase orders read from Business Central: read-only, Business Central stays the official record. */
function BcOrders() {
  const { t, fmtDate, fmtMoney, fmtNum } = useI18n();
  const { rows, loading } = useCollection(bcPurchaseOrders);
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [buyer, setBuyer] = useState('');
  const [open, setOpen] = useState<BcPurchaseOrder | null>(null);
  const buyers = useMemo(() => [...new Set(rows.map((p) => p.purchaser).filter((x): x is string => !!x))].sort(), [rows]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return [...rows]
      .filter((p) => !s || [p.no, p.vendorName, p.vendorNo, p.purchaser, p.locationCode, p.vendorInvoiceNo].some((v) => (v ?? '').toLowerCase().includes(s)))
      .filter((p) => !state || bcState(p) === state)
      .filter((p) => !buyer || p.purchaser === buyer)
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  }, [rows, q, state, buyer]);
  const money = (p: BcPurchaseOrder, n: number) => `${fmtMoney(n)}${p.currency && p.currency !== 'CAD' ? ` ${p.currency}` : ''}`;
  const exTax = (p: BcPurchaseOrder) => p.amount ?? bcTotal(p);
  const date = (d?: string) => (d ? fmtDate(d) : '—');

  return (
    <>
      <div className="row row-wrap" style={{ marginBottom: 12 }}>
        <span className="badge badge-info">{t('Lecture seule — Business Central', 'Read only — Business Central')}</span>
        <span className="faint small">{t(`${shown.length} bon(s) de commande`, `${shown.length} purchase order(s)`)}</span>
        <span className="spacer" />
        <select className="select" style={{ width: 170 }} aria-label={t('Statut', 'Status')} value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">{t('Tous les statuts', 'All statuses')}</option>
          {(['Open', 'Released', 'Pending', 'Closed'] as const).map((k) => <option key={k} value={k}>{t(BC_STATUS[k].fr, BC_STATUS[k].en)}</option>)}
        </select>
        {buyers.length > 0 && (
          <select className="select" style={{ width: 150 }} aria-label={t('Acheteur', 'Buyer')} value={buyer} onChange={(e) => setBuyer(e.target.value)}>
            <option value="">{t('Tous les acheteurs', 'All buyers')}</option>
            {buyers.map((b) => <option key={b}>{b}</option>)}
          </select>
        )}
        <div style={{ position: 'relative', width: 300, maxWidth: '100%' }}>
          <Search size={16} aria-hidden style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 34 }} type="search" aria-label={t('Rechercher', 'Search')} placeholder={t('No, fournisseur, acheteur…', 'No., vendor, buyer…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="card">
        {shown.length ? (
          <div className="table-wrap bc-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('No BC', 'BC no.')}</th>
                  <th>{t('Fournisseur', 'Vendor')}</th>
                  <th>{t('Acheteur', 'Buyer')}</th>
                  <th>{t('Empl.', 'Loc.')}</th>
                  <th>{t('Date doc.', 'Doc. date')}</th>
                  <th>{t('Compta.', 'Posting')}</th>
                  <th>{t('Réception dem.', 'Requested receipt')}</th>
                  <th>{t('Statut', 'Status')}</th>
                  <th>{t('Reçu', 'Received')}</th>
                  <th className="num">{t('Montant', 'Amount')}</th>
                  <th className="num">{t('Taxes incl.', 'Incl. tax')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => setOpen(p)}>
                    <td className="mono">{p.no}</td>
                    <td>{p.vendorName}<div className="faint small mono">{p.vendorNo}</div></td>
                    <td className="mono muted">{p.purchaser ?? '—'}</td>
                    <td className="mono muted">{p.locationCode ?? '—'}</td>
                    <td className="muted nowrap">{date(p.orderDate)}</td>
                    <td className="muted nowrap">{date(p.postingDate)}</td>
                    <td className="muted nowrap">{date(p.requestedReceiptDate)}</td>
                    <td><BcStatusBadge status={bcState(p)} /></td>
                    <td className="muted">{bcReceivedPct(p)} %{p.fullyReceived ? ' ✓' : ''}</td>
                    <td className="num">{money(p, exTax(p))}</td>
                    <td className="num">{p.amountInclTax != null ? money(p, p.amountInclTax) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={<FileText size={36} />} title={loading ? t('Chargement…', 'Loading…') : t('Aucun bon de commande Business Central', 'No Business Central purchase order')} />
        )}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} wide title={open ? `${open.no} — ${open.vendorName}` : ''} footer={<button className="btn" onClick={() => setOpen(null)}>{t('Fermer', 'Close')}</button>}>
        {open && (
          <>
            <p className="small muted" style={{ marginTop: 0 }}>
              <BcStatusBadge status={bcState(open)} /> {t('Lecture seule : modifier la commande dans Business Central.', 'Read only: edit the order in Business Central.')}
            </p>
            <div className="form-grid" style={{ marginBottom: 14 }}>
              {([
                [t('Fournisseur', 'Vendor'), `${open.vendorNo} · ${open.vendorName}`],
                [t('Acheteur', 'Buyer'), open.purchaser],
                [t('Emplacement', 'Location'), open.locationCode],
                [t('Date du document', 'Document date'), open.orderDate ? fmtDate(open.orderDate) : undefined],
                [t('Date de comptabilisation', 'Posting date'), open.postingDate ? fmtDate(open.postingDate) : undefined],
                [t('Réception demandée', 'Requested receipt'), open.requestedReceiptDate ? fmtDate(open.requestedReceiptDate) : undefined],
                [t('Livrer à', 'Ship to'), open.shipToName],
                [t('No de facture du fournisseur', 'Vendor invoice no.'), open.vendorInvoiceNo],
                [t('Devise', 'Currency'), open.currency],
                [t('Statut Business Central', 'Business Central status'), open.bcStatus],
                [t('Montant', 'Amount'), money(open, exTax(open))],
                [t('Montant taxes incluses', 'Amount incl. tax'), open.amountInclTax != null ? money(open, open.amountInclTax) : undefined],
              ] as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="field">
                  <span>{k}</span>
                  <div>{v}</div>
                </div>
              ))}
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('Article', 'Item')}</th><th>{t('Description', 'Description')}</th><th className="num">{t('Qté', 'Qty')}</th><th className="num">{t('Reçu', 'Received')}</th><th className="num">{t('Facturé', 'Invoiced')}</th><th className="num">{t('Coût unitaire', 'Unit cost')}</th><th className="num">{t('Total', 'Total')}</th></tr></thead>
                <tbody>
                  {open.lines.map((l) => (
                    <tr key={l.lineNo}>
                      <td className="mono">{l.itemNo}</td>
                      <td>{l.description}</td>
                      <td className="num">{fmtNum(l.quantity)} <span className="faint small">{l.uom}</span></td>
                      <td className="num">{fmtNum(l.quantityReceived)}</td>
                      <td className="num">{fmtNum(l.quantityInvoiced)}</td>
                      <td className="num">{fmtMoney(l.directUnitCost)}</td>
                      <td className="num">{fmtMoney(l.quantity * l.directUnitCost)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={6} className="num"><strong>{t('Total des lignes', 'Lines total')}</strong></td><td className="num"><strong>{fmtMoney(bcTotal(open))}</strong></td></tr></tfoot>
              </table>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

/* ------------------------------- Orders ------------------------------- */
export function Orders() {
  useSeeded();
  const { t, fmtDate, fmtMoney } = useI18n();
  const toast = useToast();
  const { user, can } = useAuth();
  const { rows } = useCollection(purchaseOrders);
  const { rows: reqs } = useCollection(requisitions);
  const { rows: bcRows } = useCollection(bcPurchaseOrders);
  const canBc = can('accounting.access');
  const [tab, setTab] = useState<'imago' | 'bc'>('imago');
  const [open, setOpen] = useState<PurchaseOrder | null>(null);
  const [bcNo, setBcNo] = useState('');
  useEffect(() => setBcNo(open?.bcNo ?? ''), [open]);
  const bcOf = (no?: string) => (no ? bcRows.find((b) => b.no.toLowerCase() === no.toLowerCase()) : undefined);
  const saveBcNo = async () => {
    if (!open || (open.bcNo ?? '') === bcNo.trim()) return;
    await purchaseOrders.update(open.id, { bcNo: bcNo.trim() || undefined });
    setOpen({ ...open, bcNo: bcNo.trim() || undefined });
    if (user) await logAudit(user.id, 'purchasing.order.bcLink', `${open.no} → ${bcNo.trim() || '—'}`);
    toast(t('Lien Business Central enregistré', 'Business Central link saved'));
  };
  const today = new Date().toISOString().slice(0, 10);
  const sorted = useMemo(() => [...rows].sort((a, b) => b.orderedAt.localeCompare(a.orderedAt)), [rows]);

  const setStatus = async (po: PurchaseOrder, status: PoStatus) => {
    await purchaseOrders.update(po.id, { status });
    if (user) await logAudit(user.id, `purchasing.order.${status}`, `${po.no} ${po.supplier}`);
    toast(t('Commande mise à jour', 'Order updated'));
    setOpen(null);
  };

  return (
    <Page>
      <PageHeader eyebrow={t('Achats', 'Purchasing')} title={t('Commandes d’achat', 'Purchase orders')} subtitle={t('Les commandes se créent à partir d’une réquisition approuvée.', 'Orders are created from an approved requisition.')} />
      {canBc && (
        <div className="pl-views" role="group" aria-label={t('Source', 'Source')} style={{ marginBottom: 14 }}>
          <button type="button" className={tab === 'imago' ? 'on' : ''} aria-pressed={tab === 'imago'} onClick={() => setTab('imago')}>{t('Commandes Imago', 'Imago orders')}</button>
          <button type="button" className={tab === 'bc' ? 'on' : ''} aria-pressed={tab === 'bc'} onClick={() => setTab('bc')}>{t('Business Central', 'Business Central')} ({bcRows.length})</button>
        </div>
      )}
      {tab === 'bc' && canBc ? <BcOrders /> : (
      <div className="card">
        {sorted.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>No</th><th>{t('Fournisseur', 'Supplier')}</th><th>{t('Réquisition', 'Requisition')}</th><th>{t('No BC', 'BC no.')}</th><th>{t('Commandée le', 'Ordered')}</th><th>{t('Livraison prévue', 'Expected')}</th><th>{t('Statut', 'Status')}</th><th className="num">{t('Total', 'Total')}</th></tr></thead>
              <tbody>
                {sorted.map((p) => {
                  const late = p.status === 'open' && p.expectedAt.slice(0, 10) < today;
                  return (
                    <tr key={p.id} className="clickable" onClick={() => setOpen(p)}>
                      <td className="mono">{p.no}</td>
                      <td>{p.supplier}</td>
                      <td className="mono muted">{reqs.find((r) => r.id === p.requisitionId)?.no ?? '—'}</td>
                      <td className="muted">{fmtDate(p.orderedAt)}</td>
                      <td className="muted">{fmtDate(p.expectedAt)}{late && <span className="badge badge-err" style={{ marginLeft: 6 }}>{t('En retard', 'Late')}</span>}</td>
                      <td><span className={`badge ${p.status === 'received' ? 'badge-ok' : p.status === 'cancelled' ? 'badge-err' : 'badge-info'}`}>{t(PO_STATUS.find((s) => s.key === p.status)!.label)}</span></td>
                      <td className="num">{fmtMoney(linesTotal(p.lines))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={<FileText size={36} />} title={t('Aucune commande', 'No orders')} />
        )}
      </div>
      )}
      <Modal
        open={!!open}
        onClose={() => setOpen(null)}
        wide
        title={open ? `${open.no} — ${open.supplier}` : ''}
        footer={open && (
          <>
            <button className="btn" onClick={() => setOpen(null)}>{t('Fermer', 'Close')}</button>
            {open.status === 'open' && can('purchasing.order') && (
              <>
                <button className="btn" onClick={() => void setStatus(open, 'cancelled')}>{t('Annuler la commande', 'Cancel order')}</button>
                <button className="btn btn-primary" onClick={() => void setStatus(open, 'received')}><PackageCheck size={15} /> {t('Marquer comme reçue', 'Mark as received')}</button>
              </>
            )}
          </>
        )}
      >
        {open && (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('Code d’item', 'Item code')}</th><th>{t('Description', 'Description')}</th><th className="num">{t('Qté', 'Qty')}</th><th>{t('Unité', 'Unit')}</th><th className="num">{t('Prix', 'Price')}</th><th className="num">{t('Total', 'Total')}</th></tr></thead>
                <tbody>
                  {open.lines.map((l) => (
                    <tr key={l.id}><td className="mono">{l.code ?? ''}</td><td>{l.description}</td><td className="num">{l.qty}</td><td>{l.unit}</td><td className="num">{fmtMoney(l.unitPrice)}</td><td className="num">{fmtMoney(lineTotal(l))}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={5} className="num"><strong>{t('Total', 'Total')}</strong></td><td className="num"><strong>{fmtMoney(linesTotal(open.lines))}</strong></td></tr></tfoot>
              </table>
            </div>
            {open.notes && <p className="small muted" style={{ marginTop: 10 }}>{open.notes}</p>}
            {canBc && (
              <div style={{ marginTop: 14 }}>
                <label className="label" htmlFor="po-bcno">{t('No de commande dans Business Central', 'Business Central order no.')}</label>
                <div className="row" style={{ gap: 8 }}>
                  <input id="po-bcno" className="input mono" style={{ maxWidth: 240 }} list="po-bc-list" value={bcNo} disabled={!can('purchasing.order')} onChange={(e) => setBcNo(e.target.value)} onBlur={() => void saveBcNo()} placeholder="PO-…" />
                  <datalist id="po-bc-list">{bcRows.map((b) => <option key={b.id} value={b.no}>{b.vendorName}</option>)}</datalist>
                  {bcOf(bcNo.trim()) ? (
                    <span className="small">
                      <BcStatusBadge status={bcOf(bcNo.trim())!.status} /> {bcReceivedPct(bcOf(bcNo.trim())!)} % {t('reçu', 'received')} · {fmtMoney(bcTotal(bcOf(bcNo.trim())!))}
                    </span>
                  ) : bcNo.trim() ? (
                    <span className="small faint">{t('Numéro introuvable dans Business Central.', 'Not found in Business Central.')}</span>
                  ) : null}
                </div>
                <p className="faint small" style={{ margin: '6px 0 0' }}>{t('Lien en lecture seule : rien n’est écrit dans Business Central.', 'Read-only link: nothing is written to Business Central.')}</p>
              </div>
            )}
          </>
        )}
      </Modal>
    </Page>
  );
}
