import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Mail, PackageCheck, Truck } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { ensurePurchasingSeeded, linesTotal, purchaseOrders, supplierProfiles, type PurchaseOrder, type Receipt } from './store';
import { dayOf, deliveryState, ensureProcurementSeeded, isFullyReceived, receivedPct, receivedQty, refusedQty, remainingQty, supplierKey, receivedValue } from './procurement';
import { Kpi, Meter, SortTh, cmp, useSort } from './procurementUi';

type Filter = 'all' | 'late' | 'week' | 'partial';
type Key = 'no' | 'supplier' | 'expected' | 'pct' | 'left';

/** Receiving: what is still expected, what is late, and what each delivery brought in against what was ordered. */
export function Receiving() {
  const { t, fmtDate, fmtMoney } = useI18n();
  const { can } = useAuth();
  const { rows } = useCollection(purchaseOrders);
  const { rows: profiles } = useCollection(supplierProfiles);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const { sort, onSort } = useSort<Key>('expected');
  const today = new Date().toISOString().slice(0, 10);
  useEffect(() => { void ensurePurchasingSeeded().then(ensureProcurementSeeded); }, []);

  const expected = useMemo(() => rows.filter((p) => p.status === 'open'), [rows]);
  const info = (p: PurchaseOrder) => deliveryState(p, today);
  const late = expected.filter((p) => info(p).days < 0);
  const week = expected.filter((p) => info(p).days >= 0 && info(p).days <= 7);
  const partial = expected.filter((p) => receivedPct(p) > 0);
  const monthAgo = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const doneMonth = rows.filter((p) => p.status === 'received' && p.receivedAt && dayOf(p.receivedAt) >= monthAgo);
  const leftValue = (p: PurchaseOrder) => Math.max(0, linesTotal(p.lines) - receivedValue(p));
  const lateValue = late.reduce((s, p) => s + leftValue(p), 0);

  const shown = useMemo(() => {
    const f = filter === 'late' ? late : filter === 'week' ? week : filter === 'partial' ? partial : expected;
    const val = (p: PurchaseOrder): string | number => {
      switch (sort.k) {
        case 'no': return p.no;
        case 'supplier': return p.supplier;
        case 'pct': return receivedPct(p);
        case 'left': return leftValue(p);
        default: return dayOf(p.expectedAt);
      }
    };
    return [...f].sort((a, b) => cmp(val(a), val(b)) * sort.dir || cmp(a.no, b.no));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, rows, sort]);

  const sel = open ? rows.find((p) => p.id === open) : undefined;
  const chase = (p: PurchaseOrder) => {
    const email = profiles.find((x) => supplierKey(x.name) === supplierKey(p.supplier))?.email;
    if (!email) return undefined;
    const left = p.lines.filter((l) => remainingQty(p, l) > 0).map((l) => `- ${l.description} : ${remainingQty(p, l)} ${l.unit}`).join('\n');
    const subject = t(`Commande ${p.no} : date de livraison dépassée`, `Order ${p.no}: delivery date passed`);
    const body = t(
      `Bonjour,\n\nLa commande ${p.no} devait nous être livrée le ${p.expectedAt.slice(0, 10)}. Il nous reste à recevoir :\n${left}\n\nPouvez-vous nous confirmer une nouvelle date de livraison ?\n\nMerci.`,
      `Hello,\n\nOrder ${p.no} was due on ${p.expectedAt.slice(0, 10)}. We are still waiting for:\n${left}\n\nCould you confirm a new delivery date?\n\nThank you.`,
    );
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const chips: { k: Filter; label: string; n: number }[] = [
    { k: 'all', label: t('Toutes', 'All'), n: expected.length },
    { k: 'late', label: t('En retard', 'Late'), n: late.length },
    { k: 'week', label: t('Cette semaine', 'This week'), n: week.length },
    { k: 'partial', label: t('Partielles', 'Partial'), n: partial.length },
  ];

  return (
    <Page wide>
      <PageHeader eyebrow={t('Achats', 'Purchasing')} title={t('Réceptions et retards', 'Receiving and late orders')} subtitle={t('Ce qui est attendu, ce qui est en retard, et ce qui est vraiment arrivé.', 'What is expected, what is late, and what has really arrived.')} />
      <div className="pcu-kpis">
        <Kpi hero label={t('Attendues', 'Expected')} value={expected.length} sub={fmtMoney(expected.reduce((s, p) => s + leftValue(p), 0)) + ' ' + t('à recevoir', 'to receive')} onClick={() => setFilter('all')} active={filter === 'all'} />
        <Kpi bad={late.length > 0} label={t('En retard', 'Late')} value={late.length} sub={late.length ? `${fmtMoney(lateValue)} ${t('en retard', 'overdue')}` : t('aucun retard', 'none late')} onClick={() => setFilter('late')} active={filter === 'late'} />
        <Kpi label={t('Cette semaine', 'This week')} value={week.length} sub={t('à recevoir dans 7 jours', 'due within 7 days')} onClick={() => setFilter('week')} active={filter === 'week'} />
        <Kpi label={t('Reçues (30 jours)', 'Received (30 days)')} value={doneMonth.length} sub={fmtMoney(doneMonth.reduce((s, p) => s + linesTotal(p.lines), 0))} />
      </div>

      <div className="pcu-toolbar">
        <span className="pcu-chips" role="group" aria-label={t('Filtre', 'Filter')}>
          {chips.map((c) => <button key={c.k} type="button" className={`pcu-chip${filter === c.k ? ' on' : ''}`} aria-pressed={filter === c.k} onClick={() => setFilter(c.k)}>{c.label}<b>{c.n}</b></button>)}
        </span>
      </div>

      <div className="card">
        {shown.length ? (
          <div className="table-wrap"><table className="table">
            <thead><tr>
              <SortTh k="no" sort={sort} onSort={onSort}>No</SortTh>
              <SortTh k="supplier" sort={sort} onSort={onSort}>{t('Fournisseur', 'Supplier')}</SortTh>
              <SortTh k="expected" sort={sort} onSort={onSort}>{t('Livraison prévue', 'Expected')}</SortTh>
              <SortTh k="pct" sort={sort} onSort={onSort}>{t('Reçu', 'Received')}</SortTh>
              <SortTh k="left" sort={sort} onSort={onSort} num>{t('Reste à recevoir', 'Still to receive')}</SortTh>
              <th />
            </tr></thead>
            <tbody>{shown.map((p) => {
              const d = info(p);
              const pct = receivedPct(p);
              return (
                <tr key={p.id} className="pcu-row-link" onClick={() => setOpen(p.id)}>
                  <td className="mono">{p.no}</td>
                  <td>{p.supplier}</td>
                  <td className="muted">
                    {fmtDate(p.expectedAt)}
                    {d.days < 0 ? <span className="badge badge-err" style={{ marginLeft: 6 }}>{t(`${-d.days} j de retard`, `${-d.days} d late`)}</span>
                      : d.days === 0 ? <span className="badge badge-info" style={{ marginLeft: 6 }}>{t('Aujourd’hui', 'Today')}</span>
                      : d.days <= 3 ? <span className="badge badge-info" style={{ marginLeft: 6 }}>{t(`dans ${d.days} j`, `in ${d.days} d`)}</span> : null}
                  </td>
                  <td><span className="pcu-cell"><Meter pct={pct} tone={pct === 100 ? 'ok' : pct > 0 ? 'warn' : 'accent'} /> {pct} %</span></td>
                  <td className="num">{fmtMoney(leftValue(p))}</td>
                  <td className="num" onClick={(e) => e.stopPropagation()}>
                    {d.days < 0 && chase(p) && <a className="btn btn-sm" href={chase(p)}><Mail size={14} /> {t('Relancer', 'Chase')}</a>}{' '}
                    {can('purchasing.order') && <button className="btn btn-sm btn-primary" onClick={() => setOpen(p.id)}><PackageCheck size={14} /> {t('Réceptionner', 'Receive')}</button>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : (
          <Empty icon={<Truck size={36} />} title={t('Rien à recevoir ici', 'Nothing to receive here')}>{filter === 'all' ? t('Toutes les commandes ouvertes sont reçues.', 'Every open order has been received.') : t('Aucune commande ne correspond à ce filtre.', 'No order matches this filter.')}</Empty>
        )}
      </div>
      {sel && <ReceiveModal po={sel} onClose={() => setOpen(null)} canEdit={can('purchasing.order')} today={today} />}
    </Page>
  );
}

function ReceiveModal({ po, onClose, canEdit, today }: { po: PurchaseOrder; onClose: () => void; canEdit: boolean; today: string }) {
  const { t, fmtDate, fmtMoney } = useI18n();
  const toast = useToast();
  const { user } = useAuth();
  const [now, setNow] = useState<Record<string, string>>(() => Object.fromEntries(po.lines.map((l) => [l.id, String(remainingQty(po, l))])));
  const [refused, setRefused] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const d = deliveryState(po, today);

  const lines = po.lines.map((l) => ({ l, qty: Math.max(0, Number(now[l.id]) || 0), bad: Math.max(0, Number(refused[l.id]) || 0) }));
  const anything = lines.some((x) => x.qty > 0);

  const save = async () => {
    const receipt: Receipt = { id: uid('r'), at: new Date().toISOString(), by: user?.id, note: note.trim(), lines: lines.filter((x) => x.qty > 0).map((x) => ({ lineId: x.l.id, qty: x.qty, ...(x.bad ? { refused: x.bad } : {}) })) };
    const next = { ...po, receipts: [...(po.receipts ?? []), receipt] };
    const full = isFullyReceived(next);
    await purchaseOrders.update(po.id, { receipts: next.receipts, ...(full ? { status: 'received' as const, receivedAt: receipt.at } : {}) });
    if (user) await logAudit(user.id, 'purchasing.order.receipt', `${po.no} ${po.supplier}${full ? ' (complète)' : ' (partielle)'}`);
    toast(full ? t('Commande reçue au complet', 'Order fully received') : t('Réception partielle enregistrée', 'Partial receipt saved'));
    onClose();
  };

  return (
    <Modal open onClose={onClose} wide title={`${po.no} — ${po.supplier}`}
      footer={<><button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>{canEdit && <button className="btn btn-primary" disabled={!anything} onClick={() => void save()}><PackageCheck size={15} /> {t('Enregistrer la réception', 'Save receipt')}</button>}</>}>
      {d.days < 0 && <div className="pcu-banner bad"><AlertTriangle size={16} /><span className="pcu-grow">{t(`Prévue le ${fmtDate(po.expectedAt)} : ${-d.days} jour(s) de retard.`, `Due ${fmtDate(po.expectedAt)}: ${-d.days} day(s) late.`)}</span></div>}
      <div className="table-wrap"><table className="table">
        <thead><tr><th>{t('Code', 'Code')}</th><th>{t('Article', 'Item')}</th><th className="num">{t('Commandé', 'Ordered')}</th><th className="num">{t('Déjà reçu', 'Received')}</th><th className="num">{t('Reste', 'Left')}</th>{canEdit && <><th className="num">{t('Reçu maintenant', 'Receiving now')}</th><th className="num">{t('Dont refusé', 'Of which refused')}</th></>}</tr></thead>
        <tbody>{po.lines.map((l) => {
          const left = remainingQty(po, l);
          const ref = refusedQty(po, l.id);
          return (
            <tr key={l.id}>
              <td className="mono">{l.code ?? ''}</td><td>{l.description}</td>
              <td className="num">{l.qty} {l.unit}</td>
              <td className="num">{receivedQty(po, l.id)}{ref > 0 && <span className="pcu-neg small"> ({ref} {t('refusé', 'refused')})</span>}</td>
              <td className="num">{left > 0 ? left : <span className="pcu-pos">✓</span>}</td>
              {canEdit && <>
                <td className="num"><input className="input input-sm num" type="number" min={0} style={{ width: 90 }} aria-label={t('Reçu maintenant', 'Receiving now')} value={now[l.id] ?? ''} disabled={left <= 0} onChange={(e) => setNow({ ...now, [l.id]: e.target.value })} /></td>
                <td className="num"><input className="input input-sm num" type="number" min={0} style={{ width: 90 }} aria-label={t('Refusé', 'Refused')} value={refused[l.id] ?? ''} disabled={left <= 0} onChange={(e) => setRefused({ ...refused, [l.id]: e.target.value })} /></td>
              </>}
            </tr>
          );
        })}</tbody>
      </table></div>
      <p className="faint small" style={{ margin: '8px 0 0' }}>{t('Les unités refusées ne comptent pas comme reçues : elles restent à recevoir.', 'Refused units do not count as received: they stay to be received.')}</p>
      {canEdit && <label className="field" style={{ marginTop: 12 }}><span>{t('Note de réception', 'Receipt note')}</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Ex. : palette abîmée, bon de livraison no…', 'E.g. damaged pallet, delivery slip no…')} /></label>}

      {(po.receipts?.length ?? 0) > 0 && (
        <div className="pcu-block" style={{ marginTop: 14 }}>
          <h3>{t('Réceptions précédentes', 'Previous receipts')}</h3>
          {po.receipts!.map((r) => (
            <p key={r.id} className="small" style={{ margin: '4px 0' }}><strong>{fmtDate(r.at)}</strong> — {r.lines.map((x) => `${po.lines.find((l) => l.id === x.lineId)?.description ?? ''} × ${x.qty}${x.refused ? ` (${x.refused} ${t('refusé', 'refused')})` : ''}`).join(' · ')}{r.note ? ` — ${r.note}` : ''}</p>
          ))}
          <p className="faint small" style={{ margin: '6px 0 0' }}>{t('Valeur reçue', 'Value received')} : {fmtMoney(receivedValue(po))} / {fmtMoney(linesTotal(po.lines))}</p>
        </div>
      )}
    </Modal>
  );
}
