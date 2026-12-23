import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileCheck2, Plus, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { BcVendorInput } from '@/components/BcCombo';
import { ensurePurchasingSeeded, linesTotal, purchaseOrders, supplierInvoices, supplierProfiles, type SupplierInvoice } from './store';
import { addDays, dayOf, ensureProcurementSeeded, matchInvoice, supplierKey, type Match } from './procurement';
import { Kpi, SortTh, cmp, useSort } from './procurementUi';

type Filter = 'todo' | 'gaps' | 'due' | 'all';
type Key = 'no' | 'supplier' | 'date' | 'due' | 'amount' | 'variance';
const STATUS = {
  new: { fr: 'À rapprocher', en: 'To match', cls: 'badge-info' },
  approved: { fr: 'Approuvée', en: 'Approved', cls: 'badge-ok' },
  disputed: { fr: 'Contestée', en: 'Disputed', cls: 'badge-err' },
  paid: { fr: 'Payée', en: 'Paid', cls: '' },
} as const;

/** Supplier invoices matched against the order and what was received: a difference is flagged before anything is paid. */
export function Invoices() {
  const { t, fmtDate, fmtMoney } = useI18n();
  const { can, user } = useAuth();
  const toast = useToast();
  const { rows } = useCollection(supplierInvoices);
  const { rows: pos } = useCollection(purchaseOrders);
  const [filter, setFilter] = useState<Filter>('todo');
  const [creating, setCreating] = useState(false);
  const { sort, onSort } = useSort<Key>('due');
  const today = new Date().toISOString().slice(0, 10);
  useEffect(() => { void ensurePurchasingSeeded().then(ensureProcurementSeeded); }, []);

  const withMatch = useMemo(() => rows.map((i) => ({ inv: i, m: matchInvoice(i, pos.find((p) => p.id === i.poId)) })), [rows, pos]);
  const unpaid = withMatch.filter((x) => x.inv.status !== 'paid');
  const gaps = unpaid.filter((x) => x.m.verdict === 'over' || x.m.verdict === 'under' || x.m.notReceived);
  const dueSoon = unpaid.filter((x) => x.inv.status !== 'disputed' && dayOf(x.inv.dueDate) <= addDays(today, 7));
  const todo = unpaid.filter((x) => x.inv.status === 'new');
  const overpay = gaps.filter((x) => x.m.verdict === 'over').reduce((s, x) => s + x.m.variance, 0);

  const shown = useMemo(() => {
    const f = filter === 'todo' ? todo : filter === 'gaps' ? gaps : filter === 'due' ? dueSoon : withMatch;
    const val = (x: (typeof withMatch)[number]): string | number => {
      switch (sort.k) {
        case 'no': return x.inv.no;
        case 'supplier': return x.inv.supplier;
        case 'date': return x.inv.date;
        case 'amount': return x.inv.amount;
        case 'variance': return x.m.variance;
        default: return x.inv.dueDate;
      }
    };
    return [...f].sort((a, b) => cmp(val(a), val(b)) * sort.dir || cmp(a.inv.no, b.inv.no));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, rows, pos, sort]);

  const setStatus = async (i: SupplierInvoice, status: SupplierInvoice['status']) => {
    await supplierInvoices.update(i.id, { status });
    if (user) await logAudit(user.id, `purchasing.invoice.${status}`, `${i.no} ${i.supplier}`);
    toast(t('Facture mise à jour', 'Invoice updated'));
  };

  const verdict = (m: Match) => {
    if (m.verdict === 'none') return <span className="badge">{t('Sans commande', 'No order')}</span>;
    if (m.notReceived) return <span className="badge badge-err">{t('Rien reçu encore', 'Nothing received yet')}</span>;
    if (m.verdict === 'ok') return <span className="badge badge-ok">{t('Conforme', 'Matches')}</span>;
    return <span className="badge badge-err">{m.verdict === 'over' ? t('Facturé en trop', 'Overbilled') : t('Facturé en moins', 'Underbilled')}</span>;
  };
  const chips: { k: Filter; label: string; n: number }[] = [
    { k: 'todo', label: t('À rapprocher', 'To match'), n: todo.length },
    { k: 'gaps', label: t('Avec écart', 'With a gap'), n: gaps.length },
    { k: 'due', label: t('À payer sous 7 jours', 'Due within 7 days'), n: dueSoon.length },
    { k: 'all', label: t('Toutes', 'All'), n: withMatch.length },
  ];

  return (
    <Page wide>
      <PageHeader eyebrow={t('Achats', 'Purchasing')} title={t('Factures et rapprochement', 'Invoices and matching')} subtitle={t('La facture, la commande et la réception doivent dire la même chose avant de payer.', 'The invoice, the order and the receipt must agree before paying.')}
        actions={can('purchasing.order') ? <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} /> {t('Nouvelle facture', 'New invoice')}</button> : undefined} />
      <div className="pcu-kpis">
        <Kpi hero label={t('À payer', 'To pay')} value={fmtMoney(unpaid.filter((x) => x.inv.status !== 'disputed').reduce((s, x) => s + x.inv.amount, 0))} sub={`${unpaid.length} ${t('factures non payées', 'unpaid invoices')}`} onClick={() => setFilter('all')} active={filter === 'all'} />
        <Kpi label={t('À rapprocher', 'To match')} value={todo.length} sub={t('pas encore vérifiées', 'not yet checked')} onClick={() => setFilter('todo')} active={filter === 'todo'} />
        <Kpi bad={gaps.length > 0} label={t('Avec écart', 'With a gap')} value={gaps.length} sub={overpay > 0 ? `${fmtMoney(overpay)} ${t('facturés en trop', 'overbilled')}` : t('aucun écart', 'no gap')} onClick={() => setFilter('gaps')} active={filter === 'gaps'} />
        <Kpi label={t('Échéance sous 7 jours', 'Due within 7 days')} value={dueSoon.length} sub={fmtMoney(dueSoon.reduce((s, x) => s + x.inv.amount, 0))} onClick={() => setFilter('due')} active={filter === 'due'} />
      </div>
      <div className="pcu-toolbar"><span className="pcu-chips" role="group" aria-label={t('Filtre', 'Filter')}>
        {chips.map((c) => <button key={c.k} type="button" className={`pcu-chip${filter === c.k ? ' on' : ''}`} aria-pressed={filter === c.k} onClick={() => setFilter(c.k)}>{c.label}<b>{c.n}</b></button>)}
      </span></div>

      <div className="card">
        {shown.length ? (
          <div className="table-wrap"><table className="table">
            <thead><tr>
              <SortTh k="no" sort={sort} onSort={onSort}>{t('Facture', 'Invoice')}</SortTh>
              <SortTh k="supplier" sort={sort} onSort={onSort}>{t('Fournisseur', 'Supplier')}</SortTh>
              <th>{t('Commande', 'Order')}</th>
              <SortTh k="due" sort={sort} onSort={onSort}>{t('Échéance', 'Due')}</SortTh>
              <SortTh k="amount" sort={sort} onSort={onSort} num>{t('Facturé', 'Invoiced')}</SortTh>
              <th className="num">{t('Commandé', 'Ordered')}</th><th className="num">{t('Reçu', 'Received')}</th>
              <SortTh k="variance" sort={sort} onSort={onSort} num>{t('Écart', 'Gap')}</SortTh>
              <th>{t('Verdict', 'Verdict')}</th><th>{t('État', 'Status')}</th><th />
            </tr></thead>
            <tbody>{shown.map(({ inv, m }) => {
              const po = pos.find((p) => p.id === inv.poId);
              const overdue = inv.status !== 'paid' && dayOf(inv.dueDate) < today;
              return (
                <tr key={inv.id}>
                  <td className="mono">{inv.no}</td><td>{inv.supplier}</td><td className="mono muted">{po?.no ?? '—'}</td>
                  <td className="muted">{fmtDate(inv.dueDate)}{overdue && <span className="badge badge-err" style={{ marginLeft: 6 }}>{t('Échue', 'Overdue')}</span>}</td>
                  <td className="num">{fmtMoney(inv.amount)}</td>
                  <td className="num muted">{po ? fmtMoney(linesTotal(po.lines)) : '—'}</td>
                  <td className="num muted">{po ? fmtMoney(m.received) : '—'}</td>
                  <td className="num">{m.verdict === 'none' ? '—' : m.verdict === 'ok' ? <span className="faint">—</span> : <span className="pcu-neg">{m.variance > 0 ? '+' : ''}{fmtMoney(m.variance)}</span>}</td>
                  <td>{verdict(m)}</td>
                  <td><span className={`badge ${STATUS[inv.status].cls}`}>{t(STATUS[inv.status].fr, STATUS[inv.status].en)}</span></td>
                  <td className="num">{can('purchasing.order') && inv.status !== 'paid' && (
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      {inv.status !== 'approved' && <button className="btn btn-sm" disabled={m.verdict !== 'ok' && m.verdict !== 'none'} title={m.verdict === 'ok' || m.verdict === 'none' ? undefined : t('Écart à régler d’abord, ou contester', 'Settle the gap first, or dispute')} onClick={() => void setStatus(inv, 'approved')}><CheckCircle2 size={14} /> {t('Approuver', 'Approve')}</button>}
                      {inv.status !== 'disputed' && <button className="btn btn-sm" onClick={() => void setStatus(inv, 'disputed')}><ShieldAlert size={14} /> {t('Contester', 'Dispute')}</button>}
                      {inv.status === 'approved' && <button className="btn btn-sm btn-primary" onClick={() => void setStatus(inv, 'paid')}>{t('Marquer payée', 'Mark paid')}</button>}
                      {inv.status === 'disputed' && <button className="btn btn-sm" onClick={() => void setStatus(inv, 'new')}>{t('Rouvrir', 'Reopen')}</button>}
                    </span>)}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <Empty icon={<FileCheck2 size={36} />} title={t('Aucune facture ici', 'No invoice here')}>{t('Rien à rapprocher pour ce filtre.', 'Nothing to match for this filter.')}</Empty>}
      </div>
      <p className="faint small" style={{ marginTop: 8 }}>{t('Écart = facturé moins ce qui est dû (la valeur reçue, ou la commande si rien n’est encore arrivé). Tolérance : 1 % ou 1 $. Cette page ne paie rien : elle prépare la décision.', 'Gap = invoiced minus what is due (the value received, or the order if nothing has arrived yet). Tolerance: 1% or $1. This page pays nothing: it prepares the decision.')}</p>
      {creating && <NewInvoice onClose={() => setCreating(false)} />}
    </Page>
  );
}

function NewInvoice({ onClose }: { onClose: () => void }) {
  const { t, fmtMoney } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const { rows: pos } = useCollection(purchaseOrders);
  const { rows: profiles } = useCollection(supplierProfiles);
  const today = new Date().toISOString().slice(0, 10);
  const [supplier, setSupplier] = useState('');
  const [poId, setPoId] = useState('');
  const [no, setNo] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const mine = pos.filter((p) => p.status !== 'cancelled' && supplier.trim() && p.supplier.trim().toLowerCase() === supplier.trim().toLowerCase());
  const terms = profiles.find((p) => supplierKey(p.name) === supplierKey(supplier))?.terms ?? '';
  const net = Number(/(\d+)/.exec(terms)?.[1]) || 30;
  const po = pos.find((p) => p.id === poId);
  const ok = supplier.trim() && no.trim() && Number(amount) > 0;

  const create = async () => {
    await supplierInvoices.insert({ id: uid('inv'), no: no.trim(), supplier: supplier.trim(), poId: poId || undefined, date, dueDate: addDays(date, net), amount: Number(amount), status: 'new', notes: '' });
    if (user) await logAudit(user.id, 'purchasing.invoice.create', `${no.trim()} ${supplier.trim()}`);
    toast(t('Facture ajoutée', 'Invoice added'));
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={t('Nouvelle facture fournisseur', 'New supplier invoice')}
      footer={<><button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={!ok} onClick={() => void create()}>{t('Ajouter', 'Add')}</button></>}>
      <div className="pcu-two">
        <label className="field"><span>{t('Fournisseur', 'Supplier')}</span><BcVendorInput label={t('Fournisseur', 'Supplier')} value={supplier} onChange={(v) => { setSupplier(v); setPoId(''); }} extra={[...new Set(pos.map((p) => p.supplier))]} /></label>
        <label className="field"><span>{t('Commande liée', 'Linked order')}</span>
          <select className="input" value={poId} onChange={(e) => setPoId(e.target.value)}><option value="">{mine.length ? t('— choisir —', '— choose —') : t('(aucune commande)', '(no order)')}</option>{mine.map((p) => <option key={p.id} value={p.id}>{p.no} · {fmtMoney(linesTotal(p.lines))}</option>)}</select></label>
        <label className="field"><span>{t('No de facture', 'Invoice no.')}</span><input className="input mono" value={no} onChange={(e) => setNo(e.target.value)} /></label>
        <label className="field"><span>{t('Date de la facture', 'Invoice date')}</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field"><span>{t('Montant avant taxes', 'Amount before tax')}</span><input className="input" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <div className="field"><span>{t('Échéance', 'Due date')}</span><div className="muted" style={{ paddingTop: 8 }}>{addDays(date, net)} <span className="faint small">({t(`net ${net} jours`, `net ${net} days`)})</span></div></div>
      </div>
      {po && <p className="faint small" style={{ marginTop: 10 }}>{t('Commande', 'Order')} {po.no} : {fmtMoney(linesTotal(po.lines))}</p>}
    </Modal>
  );
}
