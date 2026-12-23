import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, FileSearch, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { BcItemInput, BcVendorInput } from '@/components/BcCombo';
import { UNITS, ensurePurchasingSeeded, linesTotal, nextPoNo, nextRfqNo, purchaseOrders, rfqs, type PurLine, type Rfq, type RfqQuote } from './store';
import { addDays, ensureProcurementSeeded, quoteTotal } from './procurement';
import { CommitInput } from './procurementUi';

const blankLine = (): PurLine => ({ id: uid('l'), description: '', qty: 1, unit: 'unité', unitPrice: 0, code: '' });

/** Requests for quotation: the same lines to several suppliers, the answers side by side, and the winner becomes a purchase order. */
export function Rfqs() {
  const { t, fmtDate, fmtMoney } = useI18n();
  const { can, user } = useAuth();
  const { rows } = useCollection(rfqs);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { void ensurePurchasingSeeded().then(ensureProcurementSeeded); }, []);
  const sorted = useMemo(() => [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [rows]);

  const create = async () => {
    const r = await rfqs.insert({ id: uid('rfq'), no: await nextRfqNo(), title: '', neededBy: addDays(new Date().toISOString(), 14), status: 'open', lines: [blankLine()], quotes: [], createdAt: new Date().toISOString() });
    if (user) await logAudit(user.id, 'purchasing.rfq.create', r.no);
    setOpen(r.id);
  };
  const best = (r: Rfq) => {
    const totals = r.quotes.map((q) => ({ s: q.supplier, v: quoteTotal(r, q.supplier) })).filter((x): x is { s: string; v: number } => x.v !== undefined);
    return totals.sort((a, b) => a.v - b.v)[0];
  };
  const sel = open ? rows.find((r) => r.id === open) : undefined;
  const STATUS = { open: { fr: 'En cours', en: 'Open', cls: 'badge-info' }, awarded: { fr: 'Attribuée', en: 'Awarded', cls: 'badge-ok' }, closed: { fr: 'Fermée', en: 'Closed', cls: '' } } as const;

  return (
    <Page wide>
      <PageHeader eyebrow={t('Achats', 'Purchasing')} title={t('Demandes de prix', 'Requests for quotation')} subtitle={t('Mettez les fournisseurs en concurrence : prix, délai et conditions côte à côte.', 'Make suppliers compete: price, lead time and terms side by side.')}
        actions={can('purchasing.order') ? <button className="btn btn-primary" onClick={() => void create()}><Plus size={15} /> {t('Nouvelle demande', 'New request')}</button> : undefined} />
      <div className="card">
        {sorted.length ? (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>No</th><th>{t('Demande', 'Request')}</th><th>{t('Besoin au plus tard', 'Needed by')}</th><th className="num">{t('Articles', 'Items')}</th><th className="num">{t('Réponses', 'Quotes')}</th><th>{t('Meilleur prix', 'Best price')}</th><th>{t('État', 'Status')}</th></tr></thead>
            <tbody>{sorted.map((r) => {
              const b = best(r);
              return (
                <tr key={r.id} className="pcu-row-link" onClick={() => setOpen(r.id)}>
                  <td className="mono">{r.no}</td><td><strong>{r.title || t('(sans titre)', '(untitled)')}</strong></td>
                  <td className="muted">{fmtDate(r.neededBy)}</td><td className="num">{r.lines.length}</td><td className="num">{r.quotes.length}</td>
                  <td>{b ? <span><strong>{fmtMoney(b.v)}</strong> <span className="muted small">· {b.s}</span></span> : <span className="faint">—</span>}</td>
                  <td><span className={`badge ${STATUS[r.status].cls}`}>{t(STATUS[r.status].fr, STATUS[r.status].en)}</span></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <Empty icon={<FileSearch size={36} />} title={t('Aucune demande de prix', 'No quotation request')}>{t('Créez une demande, ajoutez les fournisseurs et leurs prix : le meilleur ressort tout seul.', 'Create a request, add the suppliers and their prices: the best one stands out by itself.')}</Empty>}
      </div>
      {sel && <RfqModal rfq={sel} onClose={() => setOpen(null)} canEdit={can('purchasing.order')} />}
    </Page>
  );
}

function RfqModal({ rfq, onClose, canEdit }: { rfq: Rfq; onClose: () => void; canEdit: boolean }) {
  const { t, fmtMoney } = useI18n();
  const toast = useToast();
  const nav = useNavigate();
  const { user } = useAuth();
  const [newSupplier, setNewSupplier] = useState('');
  const editable = canEdit && rfq.status === 'open';
  const save = (patch: Partial<Rfq>) => rfqs.update(rfq.id, patch);
  const setLine = (id: string, patch: Partial<PurLine>) => save({ lines: rfq.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const setQuote = (supplier: string, patch: Partial<RfqQuote>) => save({ quotes: rfq.quotes.map((q) => (q.supplier === supplier ? { ...q, ...patch } : q)) });
  const setPrice = (supplier: string, lineId: string, v: string) => {
    const q = rfq.quotes.find((x) => x.supplier === supplier);
    if (!q) return;
    const prices = { ...q.prices };
    if (v.trim() === '') delete prices[lineId]; else prices[lineId] = Number(v) || 0;
    return setQuote(supplier, { prices });
  };
  const addSupplier = async () => {
    const s = newSupplier.trim();
    if (!s || rfq.quotes.some((q) => q.supplier.toLowerCase() === s.toLowerCase())) return;
    await save({ quotes: [...rfq.quotes, { supplier: s, prices: {}, terms: '', notes: '' }] });
    setNewSupplier('');
  };

  const totals = rfq.quotes.map((q) => ({ s: q.supplier, v: quoteTotal(rfq, q.supplier) }));
  const bestSupplier = totals.filter((x) => x.v !== undefined).sort((a, b) => (a.v as number) - (b.v as number))[0]?.s;
  const bestOnLine = (lineId: string) => {
    const ps = rfq.quotes.map((q) => q.prices[lineId]).filter((p) => p > 0);
    return ps.length > 1 ? Math.min(...ps) : undefined;
  };

  const award = async (q: RfqQuote) => {
    const total = quoteTotal(rfq, q.supplier);
    if (total === undefined) { toast(t('Ce fournisseur n’a pas répondu pour tous les articles.', 'This supplier has not quoted every item.'), 'err'); return; }
    const now = new Date().toISOString();
    const lines: PurLine[] = rfq.lines.map((l) => ({ ...l, id: uid('l'), unitPrice: q.prices[l.id] }));
    const po = await purchaseOrders.insert({
      id: uid('po'), no: await nextPoNo(), supplier: q.supplier, status: 'open', lines, orderedAt: now,
      expectedAt: q.leadDays ? addDays(now, q.leadDays) : rfq.neededBy, notes: `${rfq.no} — ${rfq.title}`.trim(), createdBy: user?.id ?? '',
    });
    await rfqs.update(rfq.id, { status: 'awarded', awarded: q.supplier, poId: po.id });
    if (user) await logAudit(user.id, 'purchasing.rfq.award', `${rfq.no} → ${q.supplier} (${po.no}, ${fmtMoney(linesTotal(lines))})`);
    toast(t(`Commande ${po.no} créée pour ${q.supplier}`, `Order ${po.no} created for ${q.supplier}`));
    onClose();
    nav('/purchasing/orders');
  };

  return (
    <Modal open onClose={onClose} full title={`${rfq.no}${rfq.title ? ' — ' + rfq.title : ''}`}
      footer={<><button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>
        {canEdit && rfq.status === 'open' && <button className="btn" onClick={() => void save({ status: 'closed' })}>{t('Fermer sans attribuer', 'Close without awarding')}</button>}
        {canEdit && rfq.status === 'closed' && <button className="btn" onClick={() => void save({ status: 'open' })}>{t('Rouvrir', 'Reopen')}</button>}</>}>
      {rfq.status === 'awarded' && <div className="pcu-banner ok"><Award size={16} /><span className="pcu-grow">{t(`Attribuée à ${rfq.awarded}. La commande d’achat a été créée.`, `Awarded to ${rfq.awarded}. The purchase order was created.`)}</span></div>}
      <div className="pcu-two" style={{ marginBottom: 12 }}>
        <label className="field"><span>{t('Titre de la demande', 'Request title')}</span><CommitInput label={t('Titre', 'Title')} value={rfq.title} disabled={!editable} placeholder={t('Ex. : Carton 24 pt, janvier', 'E.g. 24 pt board, January')} onCommit={(v) => void save({ title: v })} /></label>
        <label className="field"><span>{t('Besoin au plus tard', 'Needed by')}</span><CommitInput type="date" label={t('Date', 'Date')} value={rfq.neededBy} disabled={!editable} onCommit={(v) => void save({ neededBy: v })} /></label>
      </div>

      <div className="table-wrap"><table className="table pcu-matrix">
        <thead>
          <tr>
            <th style={{ minWidth: 120 }}>{t('Code', 'Code')}</th><th style={{ minWidth: 220 }}>{t('Article', 'Item')}</th><th className="num" style={{ minWidth: 110 }}>{t('Qté', 'Qty')}</th><th style={{ minWidth: 120 }}>{t('Unité', 'Unit')}</th>
            {rfq.quotes.map((q) => (
              <th key={q.supplier} className={`num${q.supplier === bestSupplier ? ' pcu-winner' : ''}`} style={{ minWidth: 150 }}>
                {q.supplier}{editable && <button className="btn btn-icon btn-sm btn-ghost" aria-label={t('Retirer ce fournisseur', 'Remove this supplier')} onClick={() => void save({ quotes: rfq.quotes.filter((x) => x.supplier !== q.supplier) })}><X size={13} /></button>}
              </th>
            ))}
            {editable && <th style={{ minWidth: 220 }}>{t('Ajouter un fournisseur', 'Add a supplier')}</th>}
          </tr>
        </thead>
        <tbody>
          {rfq.lines.map((l) => (
            <tr key={l.id}>
              <td>{editable ? <BcItemInput label={t('Code d’item', 'Item code')} value={l.code ?? ''} onChange={(code) => void setLine(l.id, { code })} onPick={(i) => void setLine(l.id, { code: (i as { number?: string }).number ?? l.code, description: l.description.trim() ? l.description : i.name, unit: i.unit ? i.unit.toLowerCase() : l.unit })} /> : <span className="mono">{l.code}</span>}</td>
              <td>{editable ? <CommitInput label={t('Description', 'Description')} value={l.description} onCommit={(v) => void setLine(l.id, { description: v })} /> : l.description}</td>
              <td className="num">{editable ? <CommitInput type="number" min={0} label={t('Quantité', 'Quantity')} value={l.qty} onCommit={(v) => void setLine(l.id, { qty: Number(v) || 0 })} /> : l.qty}</td>
              <td>{editable ? <select className="input" aria-label={t('Unité', 'Unit')} value={l.unit} onChange={(e) => void setLine(l.id, { unit: e.target.value })}>{[...new Set([...UNITS, l.unit])].map((u) => <option key={u}>{u}</option>)}</select> : l.unit}</td>
              {rfq.quotes.map((q) => {
                const p = q.prices[l.id];
                const isBest = p > 0 && p === bestOnLine(l.id);
                return <td key={q.supplier} className={`num${isBest ? ' pcu-best' : ''}`}>{editable ? <CommitInput type="number" min={0} step="0.01" label={`${q.supplier} — ${l.description}`} value={p ?? ''} onCommit={(v) => void setPrice(q.supplier, l.id, v)} /> : (p > 0 ? fmtMoney(p) : '—')}</td>;
              })}
              {editable && <td>{rfq.lines.length > 1 && <button className="btn btn-icon btn-sm btn-ghost" aria-label={t('Supprimer la ligne', 'Delete line')} onClick={() => void save({ lines: rfq.lines.filter((x) => x.id !== l.id), quotes: rfq.quotes.map((q) => { const prices = { ...q.prices }; delete prices[l.id]; return { ...q, prices }; }) })}><Trash2 size={14} /></button>}</td>}
            </tr>
          ))}
          <tr className="pcu-total">
            <td colSpan={4} className="num">{t('Total', 'Total')}</td>
            {totals.map((x) => <td key={x.s} className={`num${x.s === bestSupplier ? ' pcu-best' : ''}`}>{x.v === undefined ? <span className="faint small">{t('incomplet', 'incomplete')}</span> : fmtMoney(x.v)}</td>)}
            {editable && <td />}
          </tr>
          <tr>
            <td colSpan={4} className="num muted">{t('Délai (jours)', 'Lead time (days)')}</td>
            {rfq.quotes.map((q) => <td key={q.supplier} className="num">{editable ? <CommitInput type="number" min={0} label={t('Délai', 'Lead time')} value={q.leadDays ?? ''} onCommit={(v) => void setQuote(q.supplier, { leadDays: v === '' ? undefined : Number(v) })} /> : (q.leadDays ?? '—')}</td>)}
            {editable && <td />}
          </tr>
          <tr>
            <td colSpan={4} className="num muted">{t('Conditions', 'Terms')}</td>
            {rfq.quotes.map((q) => <td key={q.supplier}>{editable ? <CommitInput label={t('Conditions', 'Terms')} value={q.terms} onCommit={(v) => void setQuote(q.supplier, { terms: v })} /> : q.terms || '—'}</td>)}
            {editable && <td />}
          </tr>
          <tr>
            <td colSpan={4} className="num muted">{t('Notes', 'Notes')}</td>
            {rfq.quotes.map((q) => <td key={q.supplier}>{editable ? <CommitInput label={t('Notes', 'Notes')} value={q.notes} onCommit={(v) => void setQuote(q.supplier, { notes: v })} /> : q.notes || '—'}</td>)}
            {editable && <td />}
          </tr>
          {canEdit && rfq.status === 'open' && (
            <tr>
              <td colSpan={4} />
              {rfq.quotes.map((q) => <td key={q.supplier} className="num"><button className={`btn btn-sm${q.supplier === bestSupplier ? ' btn-primary' : ''}`} disabled={quoteTotal(rfq, q.supplier) === undefined} onClick={() => void award(q)}><Award size={14} /> {t('Attribuer', 'Award')}</button></td>)}
              <td />
            </tr>
          )}
        </tbody>
      </table></div>

      {editable && (
        <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={() => void save({ lines: [...rfq.lines, blankLine()] })}><Plus size={14} /> {t('Ajouter un article', 'Add an item')}</button>
          <div style={{ minWidth: 280 }}><BcVendorInput label={t('Fournisseur', 'Supplier')} value={newSupplier} onChange={setNewSupplier} placeholder={t('Fournisseur à consulter…', 'Supplier to ask…')} /></div>
          <button className="btn btn-sm btn-primary" disabled={!newSupplier.trim()} onClick={() => void addSupplier()}><Plus size={14} /> {t('Ajouter', 'Add')}</button>
        </div>
      )}
      <p className="faint small" style={{ marginTop: 10 }}>{t('Vert : le meilleur prix par article. Le total n’est comparé que si le fournisseur a répondu pour tous les articles. Tout s’enregistre automatiquement.', 'Green: best price per item. The total is compared only when the supplier quoted every item. Everything saves automatically.')}</p>
    </Modal>
  );
}
