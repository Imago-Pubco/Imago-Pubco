import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { CustomerDocs, type DocTarget } from '../components/CustomerDocs';
import { getOrder } from '../orders';
import type { OrderDetail } from '../orderTypes';
import type { Rec } from '../customerTypes';

/**
 * Ventes → Commandes → one Business Central sales order, READ ONLY: customer, delivery, terms and totals, every line with
 * what is shipped and invoiced, the order's shipments and invoices (click an invoice for its detail), and all BC fields.
 */

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const date = (v: unknown) => s(v).slice(0, 10).replace(/^0001-01-01$/, '');
const HIDDEN = /^@odata|id$|etag|systemId|lastModified/i;

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card card-pad cu-block">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Fields({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== '' && v !== null && v !== undefined);
  if (!shown.length) return <p className="small muted" style={{ margin: 0 }}>—</p>;
  return (
    <dl className="cu-kv">
      {shown.map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

const addr = (h: Rec, p: string) =>
  [s(h[`${p}AddressLine1`]), s(h[`${p}AddressLine2`]), [s(h[`${p}City`]), s(h[`${p}State`]), s(h[`${p}PostCode`])].filter(Boolean).join(' '), s(h[`${p}Country`])].filter(Boolean).join(', ');

export function OrderCard() {
  const { no = '' } = useParams();
  const { t, fmtMoney, fmtNum } = useI18n();
  const [order, setOrder] = useState<OrderDetail | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [target, setTarget] = useState<DocTarget | null>(null);

  useEffect(() => {
    let live = true;
    setOrder(undefined);
    setErr('');
    getOrder(no).then((o) => live && setOrder(o), (e: Error) => live && setErr(e.message));
    return () => { live = false; };
  }, [no]);

  const back = <Link to="/sales/orders" className="btn btn-ghost btn-sm"><ArrowLeft size={14} /> {t('Commandes', 'Orders')}</Link>;
  if (err) return <Page><PageHeader eyebrow={t('Commandes', 'Orders')} title={no} actions={back} /><div className="card card-pad" role="alert">{err}</div></Page>;
  if (order === undefined) return <Page><PageHeader eyebrow={t('Commandes', 'Orders')} title={no} actions={back} /><p className="muted">{t('Chargement…', 'Loading…')}</p></Page>;
  if (order === null) return <Page><PageHeader eyebrow={t('Commandes', 'Orders')} title={no} actions={back} /><Empty icon={<AlertTriangle size={28} />} title={t('Commande introuvable', 'Order not found')} /></Page>;

  const { row, header: h, lines } = order;
  const money = (v: unknown) => (typeof v === 'number' ? fmtMoney(v, row.currency) : '');
  const notPublished = <span className="faint" title={t('Publiez la page Commande vente (42) comme service web dans Business Central et indiquez son nom dans BC_ODATA_SALES_ORDER.', 'Publish the Sales Order page (42) as a web service in Business Central and put its name in BC_ODATA_SALES_ORDER.')}>{t('page 42 non publiée', 'page 42 not published')}</span>;
  const items = lines.filter((l) => l.lineType !== 'Comment');
  const toShip = items.reduce((n, l) => n + Math.max(0, l.quantity - l.shipped), 0);
  const partial = !row.fullyShipped && items.some((l) => l.shipped > 0);
  const today = new Date().toISOString().slice(0, 10);
  const late = !row.fullyShipped && row.requestedDeliveryDate && row.requestedDeliveryDate < today;

  return (
    <Page wide>
      <PageHeader
        eyebrow={`${t('Commandes', 'Orders')} · ${order.environment}`}
        title={`${row.number} — ${row.customerName}`}
        subtitle={t('Commande client Business Central', 'Business Central sales order')}
        actions={
          <>
            {row.fullyShipped ? <span className="badge badge-ok">{t('Livrée', 'Shipped')}</span>
              : late ? <span className="badge badge-err">{t('En retard', 'Late')}</span>
              : partial ? <span className="badge badge-warn">{t('Livrée en partie', 'Partly shipped')}</span>
              : <span className="badge">{t('À livrer', 'To ship')}</span>}
            {row.status && <span className="badge">{row.status}</span>}
            {back}
          </>
        }
      />
      {order.warnings.length > 0 && (
        <p className="small cu-warn" role="status"><AlertTriangle size={14} aria-hidden="true" /> {t('Non lu dans Business Central', 'Not read from Business Central')} : {order.warnings.join(' · ')}</p>
      )}

      <div className="cu-grid">
        <Block title={t('Client', 'Customer')}>
          <Fields items={[
            [t('Client', 'Customer'), <Link key="c" to={`/sales/customers/${encodeURIComponent(row.customerNumber)}`}>{row.customerNumber} — {row.customerName}</Link>],
            [t('Adresse', 'Address'), addr(h, 'sellTo')],
            [t('Facturer à', 'Bill to'), s(h.billToName) !== row.customerName ? s(h.billToName) : ''],
            [t('Téléphone', 'Phone'), s(h.phoneNumber)],
            [t('Courriel', 'E-mail'), s(h.email)],
          ]} />
        </Block>
        <Block title={t('Livraison', 'Delivery')}>
          <Fields items={[
            [t('Livrer à', 'Ship to'), s(h.shipToName)],
            [t('Adresse de livraison', 'Ship-to address'), addr(h, 'shipTo')],
            [t('Contact', 'Contact'), s(h.shipToContact)],
            [t('Livraison demandée', 'Requested delivery'), row.requestedDeliveryDate],
            [t('Mode d’expédition', 'Shipment method'), order.shipmentMethod],
            [t('Quantité restant à livrer', 'Quantity left to ship'), toShip ? fmtNum(toShip, 2) : t('Rien', 'Nothing')],
          ]} />
        </Block>
        <Block title={t('Détail', 'Details')}>
          <Fields items={[
            [t('No document externe', 'External document no.'), row.externalDocumentNumber || '—'],
            [t('Votre référence', 'Your reference'), order.page ? order.page.yourReference || '—' : notPublished],
            [t('Date d’échéance', 'Due date'), order.page ? order.page.dueDate || '—' : notPublished],
            [t('Date de commande', 'Order date'), row.orderDate],
            [t('Représentant', 'Salesperson'), row.salesperson],
            [t('Conditions de paiement', 'Payment terms'), order.paymentTerms],
            [t('Devise', 'Currency'), row.currency],
            [t('Escompte', 'Discount'), typeof h.discountAmount === 'number' && h.discountAmount ? money(h.discountAmount) : ''],
            [t('Total avant taxes', 'Total before tax'), money(h.totalAmountExcludingTax)],
            [t('Taxes', 'Tax'), money(h.totalTaxAmount)],
            [t('Total', 'Total'), money(h.totalAmountIncludingTax)],
          ]} />
        </Block>
      </div>

      <Block title={`${t('Lignes', 'Lines')} (${items.length})`}>
        {lines.length === 0 ? <p className="small muted" style={{ margin: 0 }}>—</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Article', 'Item')}</th><th>{t('Description', 'Description')}</th><th className="num">{t('Qté', 'Qty')}</th><th>{t('Unité', 'Unit')}</th>
                  <th className="num">{t('Prix unitaire', 'Unit price')}</th><th className="num">{t('Esc. %', 'Disc. %')}</th><th className="num">{t('Montant', 'Amount')}</th>
                  <th className="num">{t('Livré', 'Shipped')}</th><th className="num">{t('Facturé', 'Invoiced')}</th><th>{t('Date d’expédition', 'Shipment date')}</th><th>{t('Entrepôt', 'Location')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => l.lineType === 'Comment' ? (
                  <tr key={l.sequence}><td /><td colSpan={10} className="small muted">{l.description}</td></tr>
                ) : (
                  <tr key={l.sequence}>
                    <td className="mono">{l.itemNo || '—'}</td>
                    <td>{l.description}{l.description2 && <div className="small muted">{l.description2}</div>}</td>
                    <td className="num">{fmtNum(l.quantity, 2)}</td>
                    <td>{l.uom || '—'}</td>
                    <td className="num">{fmtMoney(l.unitPrice, row.currency)}</td>
                    <td className="num">{l.discountPercent ? fmtNum(l.discountPercent, 1) : '—'}</td>
                    <td className="num">{fmtMoney(l.amount, row.currency)}</td>
                    <td className={`num ${l.quantity && l.shipped >= l.quantity ? 'cd-up' : ''}`}>{fmtNum(l.shipped, 2)}</td>
                    <td className="num">{fmtNum(l.invoiced, 2)}</td>
                    <td className="nowrap">{l.shipmentDate || '—'}</td>
                    <td>{l.location || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Block>

      <div className="cu-grid">
        <Block title={`${t('Livraisons', 'Shipments')} (${order.shipments.length})`}>
          {order.shipments.length === 0 ? <p className="small muted" style={{ margin: 0 }}>{t('Aucune livraison enregistrée.', 'No shipment posted.')}</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('Livraison', 'Shipment')}</th><th>{t('Date', 'Date')}</th><th>{t('Livrer à', 'Ship to')}</th><th>{t('Mode', 'Method')}</th></tr></thead>
                <tbody>
                  {order.shipments.map((x) => (
                    <tr key={s(x.number)}><td className="mono">{s(x.number)}</td><td className="nowrap">{date(x.postingDate) || date(x.shipmentDate) || '—'}</td><td>{s(x.shipToName) || '—'}</td><td>{s(x.shipmentMethodCode) || '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Block>
        <Block title={`${t('Factures', 'Invoices')} (${order.invoices.length})`}>
          {order.invoices.length === 0 ? <p className="small muted" style={{ margin: 0 }}>{t('Aucune facture pour cette commande.', 'No invoice for this order.')}</p> : (
            <div className="table-wrap">
              <table className="table cu-click">
                <thead><tr><th>{t('Facture', 'Invoice')}</th><th>{t('Date', 'Date')}</th><th>{t('Échéance', 'Due')}</th><th className="num">{t('Montant', 'Amount')}</th><th className="num">{t('Solde', 'Balance')}</th></tr></thead>
                <tbody>
                  {order.invoices.map((x) => {
                    const open = () => setTarget({ kind: 'doc', type: 'invoices', number: s(x.number) });
                    return (
                      <tr key={s(x.number)} tabIndex={0} onClick={open} onKeyDown={(e) => e.key === 'Enter' && open()}>
                        <td className="mono">{s(x.number)}</td><td className="nowrap">{date(x.invoiceDate) || '—'}</td><td className="nowrap">{date(x.dueDate) || '—'}</td>
                        <td className="num">{money(x.totalAmountIncludingTax)}</td>
                        <td className="num">{typeof x.remainingAmount === 'number' && x.remainingAmount > 0.005 ? money(x.remainingAmount) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Block>
      </div>

      <Block title={t('Tous les champs de la commande (Business Central)', 'All order fields (Business Central)')}>
        <details>
          <summary className="small">{t('Afficher', 'Show')}</summary>
          <dl className="cu-kv" style={{ marginTop: 10 }}>
            {Object.entries(h).filter(([k, v]) => !HIDDEN.test(k) && v !== '' && v !== null && typeof v !== 'object').map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{typeof v === 'number' && /amount|price|total/i.test(k) ? money(v) : s(v)}</dd></div>
            ))}
          </dl>
        </details>
      </Block>

      {target && <CustomerDocs no={row.customerNumber} target={target} onClose={() => setTarget(null)} />}
    </Page>
  );
}
