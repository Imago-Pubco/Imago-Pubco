import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PackageOpen, Search } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { listOrders } from '../orders';
import type { OrderRow } from '../orderTypes';

/** Ventes → Commandes: the Business Central sales orders, newest first. Search, "to ship only", click a row for the order. */
export function Orders() {
  const { t, fmtMoney } = useI18n();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const seq = useRef(0);

  const load = async (query: string, open: boolean, skip: number) => {
    const my = ++seq.current;
    setLoading(true);
    setErr('');
    try {
      const r = await listOrders(query, open, skip);
      if (my !== seq.current) return;
      setRows((prev) => (skip ? [...prev, ...r.rows] : r.rows));
      setHasMore(r.hasMore);
    } catch (e) {
      if (my === seq.current) setErr(e instanceof Error ? e.message : String(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  };

  useEffect(() => {
    const id = setTimeout(() => void load(q, openOnly, 0), q ? 350 : 0);
    return () => clearTimeout(id);
  }, [q, openOnly]);

  const today = new Date().toISOString().slice(0, 10);

  return (
    <Page wide>
      <PageHeader eyebrow={t('Ventes', 'Sales')} title={t('Commandes', 'Orders')} subtitle={t('Commandes client de Business Central, avec leurs lignes, livraisons et factures', 'Business Central sales orders, with their lines, shipments and invoices')} />
      <div className="sl-toolbar">
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
          {t('À livrer seulement', 'To ship only')}
        </label>
        <span className="spacer" />
        <div className="sl-search">
          <Search size={16} aria-hidden="true" />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('No de commande, client, bon de commande du client…', 'Order no., customer, customer PO…')} aria-label={t('Rechercher une commande', 'Search an order')} autoFocus />
        </div>
      </div>

      <div className="card">
        {err ? (
          <div className="card-pad" role="alert">
            <strong>{t('Impossible de lire les commandes dans Business Central.', 'Could not read the orders from Business Central.')}</strong>
            <p className="small muted" style={{ margin: '6px 0 0' }}>{err}</p>
          </div>
        ) : rows.length ? (
          <div className="table-wrap">
            <table className="table sl-table">
              <thead>
                <tr>
                  <th>{t('Commande', 'Order')}</th>
                  <th>{t('Date', 'Date')}</th>
                  <th>{t('Client', 'Customer')}</th>
                  <th>{t('Bon de commande client', 'Customer PO')}</th>
                  <th>{t('Livraison demandée', 'Requested delivery')}</th>
                  <th>{t('Représentant', 'Salesperson')}</th>
                  <th className="num">{t('Montant', 'Amount')}</th>
                  <th>{t('Livraison', 'Shipping')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const late = !r.fullyShipped && r.requestedDeliveryDate && r.requestedDeliveryDate < today;
                  return (
                    <tr key={r.number} className="clickable" onClick={() => nav(`/sales/orders/${encodeURIComponent(r.number)}`)}>
                      <td className="mono">{r.number}</td>
                      <td className="nowrap">{r.orderDate || '—'}</td>
                      <td>
                        <Link to={`/sales/customers/${encodeURIComponent(r.customerNumber)}`} onClick={(e) => e.stopPropagation()}>{r.customerName}</Link>
                        <div className="small muted mono">{r.customerNumber}</div>
                      </td>
                      <td>{r.externalDocumentNumber || '—'}</td>
                      <td className="nowrap">{r.requestedDeliveryDate || '—'}</td>
                      <td>{r.salesperson || '—'}</td>
                      <td className="num">{fmtMoney(r.totalIncl || r.total, r.currency)}</td>
                      <td>
                        {r.fullyShipped ? <span className="badge badge-ok">{t('Livrée', 'Shipped')}</span>
                          : late ? <span className="badge badge-err">{t('En retard', 'Late')}</span>
                          : <span className="badge">{t('À livrer', 'To ship')}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : loading ? (
          <div className="card-pad muted">{t('Chargement…', 'Loading…')}</div>
        ) : (
          <Empty icon={<PackageOpen size={28} />} title={t('Aucune commande trouvée', 'No order found')}>
            {q ? t('Essayez un autre numéro, client ou bon de commande.', 'Try another number, customer or PO.') : t('Business Central ne retourne aucune commande.', 'Business Central returns no orders.')}
          </Empty>
        )}
        {hasMore && !err && (
          <div className="card-pad" style={{ textAlign: 'center' }}>
            <button className="btn" disabled={loading} onClick={() => void load(q, openOnly, rows.length)}>
              {loading ? t('Chargement…', 'Loading…') : t('Afficher plus', 'Show more')}
            </button>
          </div>
        )}
      </div>
    </Page>
  );
}
