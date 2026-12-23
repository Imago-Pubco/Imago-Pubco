import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BadgeDollarSign, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader } from '@/components/ui';
import { BcItemInput, BcVendorInput } from '@/components/BcCombo';
import { ensurePurchasingSeeded, negotiatedPrices, purchaseOrders, type NegotiatedPrice } from './store';
import { addDays, daysBetween, ensureProcurementSeeded, priceGaps } from './procurement';
import { CommitInput, Kpi, SortTh, cmp, useSort } from './procurementUi';

type Key = 'supplier' | 'code' | 'price' | 'to';

/** Prices agreed with suppliers, and the orders that went above them. */
export function NegotiatedPrices() {
  const { t, fmtDate, fmtMoney } = useI18n();
  const { can, user } = useAuth();
  const { rows } = useCollection(negotiatedPrices);
  const { rows: pos } = useCollection(purchaseOrders);
  const [open, setOpen] = useState<string | null>(null);
  const { sort, onSort } = useSort<Key>('to');
  const today = new Date().toISOString().slice(0, 10);
  useEffect(() => { void ensurePurchasingSeeded().then(ensureProcurementSeeded); }, []);

  const gaps = useMemo(() => priceGaps(pos, rows), [pos, rows]);
  const extra = gaps.reduce((s, g) => s + g.extra, 0);
  const state = (p: NegotiatedPrice): 'expired' | 'soon' | 'ok' => (p.validTo && p.validTo < today ? 'expired' : p.validTo && daysBetween(today, p.validTo) <= 30 ? 'soon' : 'ok');
  const soon = rows.filter((p) => state(p) === 'soon');
  const expired = rows.filter((p) => state(p) === 'expired');

  const shown = useMemo(() => {
    const val = (p: NegotiatedPrice): string | number => (sort.k === 'supplier' ? p.supplier : sort.k === 'code' ? p.code : sort.k === 'price' ? p.price : p.validTo);
    return [...rows].sort((a, b) => cmp(val(a), val(b)) * sort.dir || cmp(a.supplier, b.supplier));
  }, [rows, sort]);

  const create = async () => {
    const r = await negotiatedPrices.insert({ id: uid('np'), supplier: '', code: '', description: '', unit: 'unité', price: 0, breaks: [], validFrom: today, validTo: addDays(today, 365), notes: '' });
    if (user) await logAudit(user.id, 'purchasing.price.create', r.id);
    setOpen(r.id);
  };
  const sel = open ? rows.find((r) => r.id === open) : undefined;

  return (
    <Page wide>
      <PageHeader eyebrow={t('Achats', 'Purchasing')} title={t('Prix négociés', 'Negotiated prices')} subtitle={t('Ce qui a été convenu avec chaque fournisseur, et les commandes qui le dépassent.', 'What was agreed with each supplier, and the orders that go above it.')}
        actions={can('purchasing.order') ? <button className="btn btn-primary" onClick={() => void create()}><Plus size={15} /> {t('Nouvelle entente', 'New agreement')}</button> : undefined} />
      <div className="pcu-kpis">
        <Kpi hero label={t('Ententes en vigueur', 'Agreements in force')} value={rows.length - expired.length} sub={`${new Set(rows.map((r) => r.supplier)).size} ${t('fournisseurs', 'suppliers')}`} />
        <Kpi bad={gaps.length > 0} label={t('Commandes au-dessus du prix', 'Orders above the price')} value={gaps.length} sub={gaps.length ? `${fmtMoney(extra)} ${t('payés en trop', 'paid above')}` : t('aucun dépassement', 'no overrun')} />
        <Kpi bad={soon.length > 0} label={t('Expirent sous 30 jours', 'Expire within 30 days')} value={soon.length} sub={soon[0] ? `${soon[0].supplier} · ${fmtDate(soon[0].validTo)}` : '—'} />
        <Kpi bad={expired.length > 0} label={t('Expirées', 'Expired')} value={expired.length} sub={t('à renégocier', 'to renegotiate')} />
      </div>

      {gaps.length > 0 && (
        <div className="pcu-block">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 6 }}><AlertTriangle size={15} /> {t('Commandes au-dessus du prix convenu', 'Orders above the agreed price')}</h3>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>{t('Commande', 'Order')}</th><th>{t('Fournisseur', 'Supplier')}</th><th>{t('Article', 'Item')}</th><th className="num">{t('Qté', 'Qty')}</th><th className="num">{t('Convenu', 'Agreed')}</th><th className="num">{t('Payé', 'Paid')}</th><th className="num">{t('En trop', 'Extra')}</th></tr></thead>
            <tbody>{gaps.map((g) => (
              <tr key={g.po.id + g.line.id}><td className="mono">{g.po.no}</td><td>{g.po.supplier}</td><td>{g.line.description}</td><td className="num">{g.line.qty}</td>
                <td className="num">{fmtMoney(g.agreed)}</td><td className="num">{fmtMoney(g.paid)}</td><td className="num"><span className="pcu-neg">+{fmtMoney(g.extra)}</span></td></tr>
            ))}</tbody>
          </table></div>
        </div>
      )}

      <div className="card">
        {shown.length ? (
          <div className="table-wrap"><table className="table">
            <thead><tr>
              <SortTh k="supplier" sort={sort} onSort={onSort}>{t('Fournisseur', 'Supplier')}</SortTh>
              <SortTh k="code" sort={sort} onSort={onSort}>{t('Code', 'Code')}</SortTh><th>{t('Article', 'Item')}</th>
              <SortTh k="price" sort={sort} onSort={onSort} num>{t('Prix', 'Price')}</SortTh><th>{t('Paliers', 'Breaks')}</th>
              <SortTh k="to" sort={sort} onSort={onSort}>{t('Valide jusqu’au', 'Valid until')}</SortTh><th>{t('État', 'Status')}</th>
            </tr></thead>
            <tbody>{shown.map((p) => {
              const s = state(p);
              return (
                <tr key={p.id} className="pcu-row-link" onClick={() => setOpen(p.id)}>
                  <td>{p.supplier || <span className="faint">—</span>}</td><td className="mono">{p.code}</td><td>{p.description}</td>
                  <td className="num">{fmtMoney(p.price)} <span className="faint small">/ {p.unit}</span></td>
                  <td className="muted small">{p.breaks.length ? p.breaks.map((b) => `${b.minQty}+ : ${fmtMoney(b.price)}`).join(' · ') : '—'}</td>
                  <td className="muted">{p.validTo ? fmtDate(p.validTo) : '—'}</td>
                  <td><span className={`badge ${s === 'expired' ? 'badge-err' : s === 'soon' ? 'badge-info' : 'badge-ok'}`}>{s === 'expired' ? t('Expirée', 'Expired') : s === 'soon' ? t('Expire bientôt', 'Expires soon') : t('En vigueur', 'In force')}</span></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <Empty icon={<BadgeDollarSign size={36} />} title={t('Aucune entente', 'No agreement')}>{t('Ajoutez les prix convenus : chaque commande trop chère sera signalée ici.', 'Add the agreed prices: every order that costs more is flagged here.')}</Empty>}
      </div>
      {sel && <PriceModal p={sel} canEdit={can('purchasing.order')} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function PriceModal({ p, canEdit, onClose }: { p: NegotiatedPrice; canEdit: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const save = async (patch: Partial<NegotiatedPrice>) => { await negotiatedPrices.update(p.id, patch); };
  const remove = async () => {
    await negotiatedPrices.remove(p.id);
    if (user) await logAudit(user.id, 'purchasing.price.delete', `${p.supplier} ${p.code}`);
    onClose();
  };
  const num = (label: string, v: number | undefined, on: (n: number) => void) => (
    <label className="field"><span>{label}</span><CommitInput type="number" min={0} step="0.01" label={label} value={v ?? ''} disabled={!canEdit} onCommit={(x) => on(Number(x) || 0)} /></label>
  );
  return (
    <Modal open onClose={onClose} wide title={`${p.supplier || t('Nouvelle entente', 'New agreement')}${p.description ? ' — ' + p.description : ''}`}
      footer={<>{canEdit && <button className="btn btn-danger" onClick={() => void remove()}><Trash2 size={14} /> {t('Supprimer', 'Delete')}</button>}<button className="btn btn-primary" onClick={onClose}>{t('Fermer', 'Close')}</button></>}>
      <p className="faint small" style={{ margin: '-4px 0 10px' }}>{canEdit ? t('Tout s’enregistre automatiquement.', 'Everything saves automatically.') : t('Lecture seule.', 'Read only.')}</p>
      <div className="pcu-two">
        <label className="field"><span>{t('Fournisseur', 'Supplier')}</span><BcVendorInput label={t('Fournisseur', 'Supplier')} value={p.supplier} disabled={!canEdit} onChange={(v) => void save({ supplier: v })} /></label>
        <label className="field"><span>{t('Code d’item', 'Item code')}</span><BcItemInput label={t('Code d’item', 'Item code')} value={p.code} disabled={!canEdit} onChange={(code) => void save({ code })}
          onPick={(i) => void save({ code: (i as { number?: string }).number ?? p.code, description: p.description.trim() ? p.description : i.name, unit: i.unit ? i.unit.toLowerCase() : p.unit })} /></label>
        <label className="field"><span>{t('Description', 'Description')}</span><CommitInput label={t('Description', 'Description')} value={p.description} disabled={!canEdit} onCommit={(v) => void save({ description: v })} /></label>
        <label className="field"><span>{t('Unité', 'Unit')}</span><CommitInput label={t('Unité', 'Unit')} value={p.unit} disabled={!canEdit} onCommit={(v) => void save({ unit: v })} /></label>
        {num(t('Prix convenu', 'Agreed price'), p.price, (n) => void save({ price: n }))}
        <label className="field"><span>{t('Notes', 'Notes')}</span><CommitInput label={t('Notes', 'Notes')} value={p.notes} disabled={!canEdit} onCommit={(v) => void save({ notes: v })} /></label>
        <label className="field"><span>{t('Valide à partir du', 'Valid from')}</span><CommitInput type="date" label={t('Début', 'From')} value={p.validFrom} disabled={!canEdit} onCommit={(v) => void save({ validFrom: v })} /></label>
        <label className="field"><span>{t('Valide jusqu’au', 'Valid until')}</span><CommitInput type="date" label={t('Fin', 'Until')} value={p.validTo} disabled={!canEdit} onCommit={(v) => void save({ validTo: v })} /></label>
      </div>
      <div className="pcu-block" style={{ marginTop: 14 }}>
        <h3>{t('Paliers de quantité', 'Quantity breaks')}</h3>
        {p.breaks.map((b, i) => (
          <div key={i} className="row" style={{ gap: 8, marginBottom: 6 }}>
            <span className="muted small">{t('À partir de', 'From')}</span>
            <CommitInput type="number" min={0} label={t('Quantité minimale', 'Minimum quantity')} value={b.minQty} disabled={!canEdit} onCommit={(v) => void save({ breaks: p.breaks.map((x, j) => (j === i ? { ...x, minQty: Number(v) || 0 } : x)) })} />
            <span className="muted small">{t('le prix devient', 'the price becomes')}</span>
            <CommitInput type="number" min={0} step="0.01" label={t('Prix', 'Price')} value={b.price} disabled={!canEdit} onCommit={(v) => void save({ breaks: p.breaks.map((x, j) => (j === i ? { ...x, price: Number(v) || 0 } : x)) })} />
            {canEdit && <button className="btn btn-icon btn-sm btn-ghost" aria-label={t('Retirer', 'Remove')} onClick={() => void save({ breaks: p.breaks.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>}
          </div>
        ))}
        {canEdit && <button className="btn btn-sm" onClick={() => void save({ breaks: [...p.breaks, { minQty: 0, price: p.price }] })}><Plus size={14} /> {t('Ajouter un palier', 'Add a break')}</button>}
      </div>
    </Modal>
  );
}
