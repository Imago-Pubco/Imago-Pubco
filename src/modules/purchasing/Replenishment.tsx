import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronRight, ClipboardList, PackageX, RotateCcw, Search, ShoppingCart } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader, useToast } from '@/components/ui';
import { bcPurchaseOrders } from '@/modules/accounting/stores';
import { Donut } from '@/modules/sales/components/CustomerDashboard';
import '@/modules/sales/sales.css';
import { usePurchaseRows } from './PurchaseTracker';
import { STATUS_ORDER, buildPlan, planning, useStockItems, type PlanRow, type PlanStatus } from './replenish';
import { nextReqNo, purchaseOrders, requisitions, type Requisition } from './store';

const STATUS: Record<PlanStatus, { fr: string; en: string; cls: string }> = {
  out: { fr: 'Rupture', en: 'Out of stock', cls: 'p-late' },
  order: { fr: 'À commander', en: 'To order', cls: 'p-sub' },
  watch: { fr: 'À surveiller', en: 'Watch', cls: 'p-open' },
  unset: { fr: 'Sans point de commande', en: 'No reorder point', cls: 'p-draft' },
  ok: { fr: 'Suffisant', en: 'Sufficient', cls: 'p-paid' },
};
const unitOf = (u: string) => (u.toUpperCase() === 'UNITE' ? 'unité' : u.toLowerCase());

/** A number typed in a cell: saved when the cell is left; empty removes the override. */
function NumCell({ value, bc, overridden, disabled, label, onSave }: { value: number | undefined; bc: string; overridden: boolean; disabled?: boolean; label: string; onSave: (v: number | undefined) => void }) {
  const [v, setV] = useState(value === undefined ? '' : String(value));
  useEffect(() => setV(value === undefined ? '' : String(value)), [value]);
  const commit = () => {
    const n = v.trim() === '' ? undefined : Number(v.replace(',', '.'));
    if (n !== undefined && (!Number.isFinite(n) || n < 0)) return setV(value === undefined ? '' : String(value));
    if (n !== value) onSave(n);
  };
  return (
    <input
      className={`input rp-num${overridden ? ' rp-ov' : ''}`} inputMode="decimal" value={v} disabled={disabled} aria-label={label}
      title={overridden ? `${label} — Business Central : ${bc}` : label} placeholder="—" onChange={(e) => setV(e.target.value)} onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
}

/** How much there is against the reorder point: stock (solid), what is coming (light), reorder point and target (ticks). */
function Gauge({ r }: { r: PlanRow }) {
  const max = Math.max(r.target * 1.15, (r.reorderPoint ?? 0) * 2, r.available + r.onOrder, r.demand, 1);
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const have = Math.max(0, r.available);
  return (
    <span className="rp-gauge" role="img" aria-label={`${have} / ${r.onOrder} / ${r.reorderPoint ?? '—'}`}>
      <span className={`rp-fill s-${r.status}`} style={{ width: pct(have) }} />
      {r.onOrder > 0 && <span className="rp-coming" style={{ left: pct(have), width: `${Math.min(100 - parseFloat(pct(have)), (r.onOrder / max) * 100)}%` }} />}
      {r.reorderPoint !== undefined && <i className="rp-tick" style={{ left: pct(r.reorderPoint) }} />}
      {r.target > 0 && <i className="rp-tick rp-tick-t" style={{ left: pct(r.target) }} />}
    </span>
  );
}

/**
 * Inventory control and replenishment planning for the purchasing manager. Stock, available inventory, reorder point and supplier
 * come from Business Central (read only); what is coming, what is already requested and what the projects need come from Imago.
 * The reorder point, target level and lead time can be set here (shown in another colour) without writing to Business Central,
 * and what must be ordered becomes draft requisitions, one per supplier.
 */
export function Replenishment() {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { user, can } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const canPlan = can('purchasing.order') || can('purchasing.approve') || can('purchasing.requisition');
  const canReq = can('purchasing.requisition');
  const stock = useStockItems();
  const { rows: overrides } = useCollection(planning);
  const { rows: pos } = useCollection(purchaseOrders);
  const { rows: bcPos } = useCollection(bcPurchaseOrders);
  const { rows: reqs } = useCollection(requisitions);
  const { all: lines } = usePurchaseRows();

  const plan = useMemo(() => buildPlan(stock.rows, overrides, pos, bcPos, reqs, lines), [stock.rows, overrides, pos, bcPos, reqs, lines]);

  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | PlanStatus>('');
  const [category, setCategory] = useState('');
  const [vendor, setVendor] = useState('');
  const [act, setAct] = useState(false);
  const [open, setOpen] = useState<string[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const categories = useMemo(() => [...new Set(plan.map((r) => r.item.category).filter(Boolean))].sort(), [plan]);
  const vendors = useMemo(() => [...new Set(plan.map((r) => r.item.vendorName).filter(Boolean))].sort(), [plan]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return plan
      .filter((r) => (!s || r.item.no.toLowerCase().startsWith(s) || r.item.name.toLowerCase().includes(s)) && (!status || r.status === status) && (!category || r.item.category === category) && (!vendor || r.item.vendorName === vendor) && (!act || r.status === 'out' || r.status === 'order'))
      .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.item.no.localeCompare(b.item.no));
  }, [plan, q, status, category, vendor, act]);

  const qtyOf = (r: PlanRow) => (pick[r.item.no] !== undefined ? Number(pick[r.item.no].replace(',', '.')) || 0 : r.suggested);
  const count = (s: PlanStatus) => plan.filter((r) => r.status === s).length;
  const toBuy = plan.filter((r) => r.suggested > 0);
  const toBuyValue = toBuy.reduce((s, r) => s + r.suggested * r.item.unitCost, 0);
  const stockValue = plan.reduce((s, r) => s + Math.max(0, r.onHand) * r.item.unitCost, 0);
  const bySupplier = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of toBuy) m.set(r.item.vendorName || '—', (m.get(r.item.vendorName || '—') ?? 0) + r.suggested * r.item.unitCost);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [toBuy]);
  const chosen = plan.filter((r) => sel.includes(r.item.no) && qtyOf(r) > 0);
  const chosenValue = chosen.reduce((s, r) => s + qtyOf(r) * r.item.unitCost, 0);
  const selectable = shown.filter((r) => r.suggested > 0);
  const allSel = selectable.length > 0 && selectable.every((r) => sel.includes(r.item.no));

  const setOverride = async (no: string, patch: { reorderPoint?: number | undefined; target?: number | undefined; leadDays?: number | undefined }) => {
    try {
      const cur = overrides.find((o) => o.id === no);
      const next = { ...(cur ?? {}), ...patch };
      const clean = { reorderPoint: next.reorderPoint, target: next.target, leadDays: next.leadDays };
      if (clean.reorderPoint === undefined && clean.target === undefined && clean.leadDays === undefined) {
        if (cur) await planning.remove(no);
      } else if (cur) await planning.update(no, { ...clean });
      else await planning.insert({ id: no, ...clean });
    } catch {
      toast(t('Enregistrement impossible.', 'Could not save.'), 'err');
    }
  };

  const makeRequisitions = async () => {
    if (!chosen.length) return;
    setBusy(true);
    try {
      const at = new Date().toISOString();
      const groups = new Map<string, PlanRow[]>();
      for (const r of chosen) groups.set(r.item.vendorName, [...(groups.get(r.item.vendorName) ?? []), r]);
      const made: Requisition[] = [];
      for (const [supplier, rows] of groups) {
        const lead = Math.max(...rows.map((r) => r.leadDays));
        const needed = new Date(Date.now() + lead * 86400000).toISOString().slice(0, 10);
        const row: Requisition = {
          id: uid('req_'), no: await nextReqNo(), title: `${t('Réapprovisionnement', 'Replenishment')} — ${supplier || t('sans fournisseur', 'no supplier')}`, requesterId: user?.id ?? 'system',
          department: 'Achats', neededBy: needed, priority: rows.some((r) => r.status === 'out') ? 'urgent' : 'normal', status: 'draft', supplier,
          lines: rows.map((r) => ({ id: uid('l_'), description: r.item.name, qty: qtyOf(r), unit: unitOf(r.item.unit), unitPrice: r.item.unitCost, code: r.item.no })),
          notes: t('Créée depuis le réapprovisionnement : stock sous le point de commande.', 'Created from replenishment: stock below the reorder point.'), createdAt: at, updatedAt: at,
        };
        await requisitions.insert(row);
        made.push(row);
      }
      setSel([]);
      setPick({});
      toast(t(`${made.length} réquisition(s) créée(s) en brouillon : ${made.map((m) => m.no).join(', ')}.`, `${made.length} draft requisition(s) created: ${made.map((m) => m.no).join(', ')}.`));
      nav('/purchasing/requisitions');
    } catch {
      toast(t('Création impossible.', 'Could not create.'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const kpi = (label: string, value: string | number, sub: string, tone: '' | 'bad' | 'warn' = '', onClick?: () => void) => (
    <button type="button" className={`cd-kpi pd-link rp-kpi${tone === 'bad' ? ' cd-kpi-bad' : ''}${tone === 'warn' ? ' rp-kpi-warn' : ''}`} onClick={onClick}>
      <span className="cd-kpi-l">{label}</span>
      <strong>{value}</strong>
      <span className="cd-kpi-s">{sub}</span>
    </button>
  );

  return (
    <Page wide>
      <PageHeader eyebrow={t('Achats', 'Purchasing')} title={t('Inventaire et réapprovisionnement', 'Inventory and replenishment')} subtitle={t('Le stock de Business Central face au point de commande, à ce qui arrive et à ce que les projets demandent : ce qu’il faut commander, chez qui et combien.', 'Business Central stock against the reorder point, what is coming and what projects need: what to order, from whom and how much.')} />
      {stock.error && <p className="small cu-warn" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {stock.error}</p>}
      {stock.notes.map((n) => <p key={n} className="small cu-warn" role="status"><AlertTriangle size={14} aria-hidden="true" /> {n}</p>)}
      <section className="cd pd" aria-label={t('Réapprovisionnement', 'Replenishment')}>
        <div className="cd-kpis">
          {kpi(t('En rupture', 'Out of stock'), count('out'), t('articles à 0 en stock disponible', 'items with no available stock'), count('out') ? 'bad' : '', () => setStatus(status === 'out' ? '' : 'out'))}
          {kpi(t('À commander', 'To order'), count('order'), `${fmtMoney(toBuyValue)} ${t('suggérés', 'suggested')}`, count('order') ? 'warn' : '', () => setStatus(status === 'order' ? '' : 'order'))}
          {kpi(t('À surveiller', 'To watch'), count('watch'), t('à moins de 25 % du point de commande', 'within 25 % of the reorder point'), '', () => setStatus(status === 'watch' ? '' : 'watch'))}
          {kpi(t('Valeur du stock', 'Stock value'), fmtMoney(stockValue), `${plan.length} ${t('articles suivis', 'items tracked')}`)}
        </div>

        <div className="cd-grid">
          <div className="card card-pad cd-card cd-span-4">
            <h3>{t('État des stocks', 'Stock status')}</h3>
            {plan.length === 0 ? <p className="small muted" style={{ margin: 0 }}>{stock.loading ? t('Chargement…', 'Loading…') : '—'}</p> : (
              <div className="cd-donut-wrap">
                <Donut total={plan.length} label={t('articles · répartition par état', 'items · split by status')} parts={STATUS_ORDER.map((s) => ({ id: s, value: count(s), cls: STATUS[s].cls, name: t(STATUS[s].fr, STATUS[s].en) }))} />
                <ul className="cd-donut-l">
                  {STATUS_ORDER.map((s) => <li key={s}><i className={`cd-dot ${STATUS[s].cls}`} aria-hidden="true" /><span>{t(STATUS[s].fr, STATUS[s].en)}</span><strong>{count(s)}</strong></li>)}
                </ul>
              </div>
            )}
          </div>
          <div className="card card-pad cd-card cd-span-8">
            <div className="cd-head"><h3>{t('Commande suggérée par fournisseur', 'Suggested order by supplier')}</h3><span className="small faint">{toBuy.length} {t('articles', 'items')} · {fmtMoney(toBuyValue)}</span></div>
            {bySupplier.length === 0 ? <p className="small cd-up" style={{ margin: 0 }}><CheckCircle2 size={14} aria-hidden="true" /> {t('Rien à commander pour l’instant.', 'Nothing to order for now.')}</p> : (
              <ul className="cd-hbars">
                {bySupplier.slice(0, 6).map(([name, v]) => (
                  <li key={name} title={`${name} : ${fmtMoney(v)}`}>
                    <button type="button" className="rp-link cd-hl" onClick={() => setVendor(vendor === name ? '' : name)}>{name}</button>
                    <span className="cd-track"><span style={{ width: `${(v / bySupplier[0][1]) * 100}%`, minWidth: 3 }} /></span>
                    <span className="cd-hv">{fmtMoney(v)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="card card-pad cd-card">
          <div className="req-filters rp-filters">
            <label className="req-f rp-search"><span className="small muted">{t('Recherche', 'Search')}</span><span className="rp-sw"><Search size={14} aria-hidden="true" /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Code ou description', 'Code or description')} /></span></label>
            <label className="req-f"><span className="small muted">{t('État', 'Status')}</span><select className="select" value={status} onChange={(e) => setStatus(e.target.value as '' | PlanStatus)}><option value="">{t('Tous', 'All')}</option>{STATUS_ORDER.map((s) => <option key={s} value={s}>{t(STATUS[s].fr, STATUS[s].en)}</option>)}</select></label>
            <label className="req-f"><span className="small muted">{t('Catégorie', 'Category')}</span><select className="select" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">{t('Toutes', 'All')}</option>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="req-f"><span className="small muted">{t('Fournisseur', 'Supplier')}</span><select className="select" value={vendor} onChange={(e) => setVendor(e.target.value)}><option value="">{t('Tous', 'All')}</option>{vendors.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="rp-check"><input type="checkbox" checked={act} onChange={(e) => setAct(e.target.checked)} /> {t('Seulement ce qui demande une action', 'Only what needs action')}</label>
            {(q || status || category || vendor || act) && <button type="button" className="btn btn-sm" onClick={() => { setQ(''); setStatus(''); setCategory(''); setVendor(''); setAct(false); }}>{t('Effacer', 'Clear')}</button>}
            <span className="small faint rp-count">{shown.length} / {plan.length}</span>
          </div>

          {shown.length === 0 ? <p className="small muted" style={{ margin: '12px 0 0' }}>{stock.loading ? t('Chargement…', 'Loading…') : t('Aucun article ne correspond.', 'No matching item.')}</p> : (
            <div className="table-wrap rp-wrap">
              <table className="table rp-table">
                <colgroup><col style={{ width: 30 }} /><col style={{ width: 88 }} /><col /><col style={{ width: 104 }} /><col style={{ width: 74 }} /><col style={{ width: 82 }} /><col style={{ width: 84 }} /><col style={{ width: 62 }} /><col style={{ width: 54 }} /><col style={{ width: 62 }} /><col style={{ width: 120 }} /><col style={{ width: 84 }} /></colgroup>
                <thead>
                  <tr>
                    <th style={{ width: 34 }}>{canReq && <input type="checkbox" checked={allSel} disabled={!selectable.length} aria-label={t('Tout sélectionner', 'Select all')} onChange={() => setSel(allSel ? sel.filter((n) => !selectable.some((r) => r.item.no === n)) : [...new Set([...sel, ...selectable.map((r) => r.item.no)])])} />}</th>
                    <th>{t('Code', 'Code')}</th><th>{t('Description', 'Description')}</th><th>{t('Fournisseur', 'Supplier')}</th>
                    <th className="num">{t('Inventaire', 'Inventory')}</th><th className="num">{t('Inventaire disponible', 'Available Inventory')}</th>
                    <th className="num">{t('Point de commande', 'Reorder Point')}</th>
                    <th className="num">{t('En cmd', 'On order')}</th><th className="num">{t('Projets', 'Projects')}</th>
                    <th className="num">{t('Projeté', 'Projected')}</th><th>{t('État et niveau', 'Status and level')}</th>
                    <th className="num">{t('À commander', 'To order')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const no = r.item.no;
                    const isOpen = open.includes(no);
                    const qty = qtyOf(r);
                    return (
                      <Fragment key={no}>
                        <tr className={`rp-row s-${r.status}`}>
                          <td>{canReq && (r.suggested > 0 || sel.includes(no)) ? <input type="checkbox" checked={sel.includes(no)} aria-label={t('Sélectionner', 'Select') + ' ' + no} onChange={() => setSel(sel.includes(no) ? sel.filter((x) => x !== no) : [...sel, no])} /> : null}</td>
                          <td className="mono"><button type="button" className={`pt-chev rp-chev${isOpen ? ' open' : ''}`} aria-expanded={isOpen} aria-label={t('Détails', 'Details')} onClick={() => setOpen(isOpen ? open.filter((x) => x !== no) : [...open, no])}><ChevronRight size={14} aria-hidden="true" /></button> {no}</td>
                          <td className="rp-name" title={r.item.name}>{r.item.name}<small>{r.item.category}</small></td>
                          <td className="rp-ven" title={r.item.vendorName}>{r.item.vendorName || <span className="faint">—</span>}</td>
                          <td className="num">{fmtNum(r.onHand, 0)}</td>
                          <td className={`num${r.available <= 0 ? ' rp-bad' : ''}`}>{fmtNum(r.available, 0)}</td>
                          <td className="num"><NumCell value={r.reorderPoint} bc={r.item.reorderPoint ? String(r.item.reorderPoint) : '—'} overridden={r.reorderOverridden} disabled={!canPlan} label={t('Point de commande', 'Reorder point')} onSave={(v) => void setOverride(no, { reorderPoint: v })} /></td>
                          <td className="num">{r.onOrder ? fmtNum(r.onOrder, 0) : <span className="faint">—</span>}{r.inReq > 0 && <small className="rp-sub" title={t('Déjà demandé dans une réquisition (pas encore commandé)', 'Already requested in a requisition (not ordered yet)')}>+{fmtNum(r.inReq, 0)} {t('réq.', 'req.')}</small>}</td>
                          <td className="num">{r.demand ? fmtNum(r.demand, 0) : <span className="faint">—</span>}</td>
                          <td className={`num${r.projected < 0 ? ' rp-bad' : ''}`}><strong>{fmtNum(r.projected, 0)}</strong></td>
                          <td><span className={`rp-badge s-${r.status}`}>{r.status === 'out' && <PackageX size={12} aria-hidden="true" />}{t(STATUS[r.status].fr, STATUS[r.status].en)}</span><Gauge r={r} /></td>
                          <td className="num">
                            {r.status === 'out' || r.status === 'order' ? (r.suggested > 0 || pick[no] !== undefined ? (
                              <input className={`input rp-num${pick[no] !== undefined ? ' rp-ov' : ''}`} inputMode="decimal" disabled={!canReq} aria-label={t('Quantité à commander', 'Quantity to order')} value={pick[no] ?? String(r.suggested)} title={t('Quantité suggérée : ', 'Suggested quantity: ') + r.suggested} onChange={(e) => setPick({ ...pick, [no]: e.target.value })} />
                            ) : <span className="small faint" title={t('Déjà demandé dans une réquisition', 'Already requested in a requisition')}>{t('Déjà demandé', 'Requested')}</span>) : <span className="faint">—</span>}
                            {qty > 0 && (r.status === 'out' || r.status === 'order') && <small className="rp-sub">{fmtMoney(qty * r.item.unitCost)}</small>}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="rp-detail">
                            <td />
                            <td colSpan={11}>
                              <div className="rp-dgrid">
                                <div>
                                  <h4>{t('En commande', 'On order')}</h4>
                                  {r.pos.length === 0 ? <span className="faint small">{t('Aucune commande ouverte.', 'No open order.')}</span> : r.pos.map((p, i) => <div key={i} className="rp-d"><span className="mono">{p.no}</span><span>{fmtNum(p.qty, 0)}</span><span className="faint">{p.expected || '—'} · {p.source === 'bc' ? 'BC' : 'Imago'}</span></div>)}
                                </div>
                                <div>
                                  <h4>{t('Réquisitions', 'Requisitions')}</h4>
                                  {r.reqs.length === 0 ? <span className="faint small">{t('Aucune demande en cours.', 'No request in progress.')}</span> : r.reqs.map((p, i) => <div key={i} className="rp-d"><Link className="mono" to="/purchasing/requisitions">{p.no}</Link><span>{fmtNum(p.qty, 0)}</span><span className="faint">{p.status === 'draft' ? t('brouillon', 'draft') : p.status === 'submitted' ? t('à approuver', 'to approve') : t('approuvée', 'approved')}</span></div>)}
                                </div>
                                <div>
                                  <h4>{t('Besoins des projets', 'Project needs')}</h4>
                                  {r.projects.length === 0 ? <span className="faint small">{t('Aucun projet n’en a besoin.', 'No project needs it.')}</span> : r.projects.map((p, i) => <div key={i} className="rp-d"><span className="mono">{p.wo}</span><span>{fmtNum(p.qty, 0)}</span><span className="faint" title={p.project}>{p.project}</span></div>)}
                                </div>
                                <div>
                                  <h4>{t('Paramètres', 'Settings')}</h4>
                                  <div className="rp-d"><span>{t('Niveau cible', 'Target level')}</span>
                                    <NumCell value={r.target || undefined} bc={r.reorderPoint ? `${r.reorderPoint * 2} (2 × ${t('point de commande', 'reorder point')})` : '—'} overridden={r.targetOverridden} disabled={!canPlan} label={t('Niveau cible', 'Target level')} onSave={(v) => void setOverride(no, { target: v })} />
                                  </div>
                                  <div className="rp-d"><span>{t('Délai de livraison (jours)', 'Lead time (days)')}</span>
                                    <NumCell value={r.leadDays} bc={String(7)} overridden={r.leadOverridden} disabled={!canPlan} label={t('Délai de livraison', 'Lead time')} onSave={(v) => void setOverride(no, { leadDays: v })} />
                                  </div>
                                  <div className="rp-d"><span>{t('Coût unitaire', 'Unit cost')}</span><span>{fmtMoney(r.item.unitCost)} / {unitOf(r.item.unit)}</span></div>
                                  <div className="rp-d"><span>{t('Groupe compta. produit', 'Gen. prod. posting group')}</span><span>{r.item.genProdPostingGroup || '—'}</span></div>
                                  {(r.reorderOverridden || r.targetOverridden || r.leadOverridden) && (
                                    <button type="button" className="btn btn-sm" disabled={!canPlan} onClick={() => void planning.remove(no)}><RotateCcw size={13} aria-hidden="true" /> {t('Revenir aux valeurs de BC', 'Back to BC values')}</button>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="small faint rp-legend">
            <b>{t('Projeté', 'Projected')}</b> = {t('disponible + en commande − besoins des projets', 'available + on order − project needs')}. {t('Les valeurs de Business Central sont en lecture seule; une valeur que vous écrivez ici s’affiche d’une autre couleur et ne change rien dans BC. Cible par défaut : 2 × le point de commande.', 'Business Central values are read only; a value you type here shows in another colour and changes nothing in BC. Default target: 2 × the reorder point.')}
          </p>
        </div>

        {chosen.length > 0 && (
          <div className="rp-bar" role="region" aria-label={t('Commande à créer', 'Order to create')}>
            <span><strong>{chosen.length}</strong> {t(chosen.length > 1 ? 'articles choisis' : 'article choisi', chosen.length > 1 ? 'items chosen' : 'item chosen')} · {new Set(chosen.map((r) => r.item.vendorName)).size} {t('fournisseur(s)', 'supplier(s)')} · <strong>{fmtMoney(chosenValue)}</strong></span>
            <button type="button" className="btn" onClick={() => setSel([])}>{t('Vider', 'Clear')}</button>
            <button type="button" className="btn btn-primary" disabled={busy || !canReq} onClick={() => void makeRequisitions()}><ClipboardList size={15} aria-hidden="true" /> {t('Créer les réquisitions (une par fournisseur)', 'Create the requisitions (one per supplier)')}</button>
          </div>
        )}
        {!canReq && <p className="small faint"><ShoppingCart size={12} aria-hidden="true" /> {t('Il faut le droit « Créer des réquisitions » pour commander depuis cette page.', 'You need the “Create requisitions” permission to order from this page.')}</p>}
      </section>
    </Page>
  );
}
