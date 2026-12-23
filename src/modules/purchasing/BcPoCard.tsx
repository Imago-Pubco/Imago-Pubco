import { useI18n } from '@/i18n';
import type { BcPurchaseOrder } from '@/modules/accounting/types';
import { Row } from './PoCard';

/** A Business Central purchase order, shown like Business Central's own card (General, Lines, totals). Read only. */
export function BcPoCard({ po, status }: { po: BcPurchaseOrder; status: string }) {
  const { t, fmtDate, fmtMoney, fmtNum } = useI18n();
  const lines = po.lines.reduce((s, l) => s + l.quantity * l.directUnitCost, 0);
  const net = po.amount ?? lines;
  const incl = po.amountInclTax;
  const cur = po.currency || 'CAD';
  const ro = (v?: string | number | null, mono?: boolean) => <div className={`pcu-bc-ro${mono ? ' mono' : ''}`}>{v === undefined || v === null || v === '' ? '—' : v}</div>;
  const d = (x?: string) => (x ? fmtDate(x) : undefined);
  return (
    <div className="pcu-bc">
      <h2>{t('Général', 'General')}</h2>
      <div className="pcu-bc-grid">
        <div>
          <Row label={t('N° fournisseur', 'Vendor no.')}>{ro(po.vendorNo, true)}</Row>
          <Row label={t('Nom du fournisseur', 'Vendor name')}>{ro(po.vendorName)}</Row>
          <Row label={t('Livrer à', 'Ship to')}>{ro(po.shipToName)}</Row>
        </div>
        <div>
          <Row label={t('Date du document', 'Document date')}>{ro(d(po.orderDate))}</Row>
          <Row label={t('Date de comptabilisation', 'Posting date')}>{ro(d(po.postingDate))}</Row>
          <Row label={t('Réception demandée', 'Requested receipt')}>{ro(d(po.requestedReceiptDate))}</Row>
          <Row label={t('N° facture fournisseur', 'Vendor invoice no.')}>{ro(po.vendorInvoiceNo)}</Row>
          <Row label={t('Code acheteur', 'Purchaser code')}>{ro(po.purchaser)}</Row>
        </div>
        <div>
          <Row label={t('Emplacement', 'Location')}>{ro(po.locationCode)}</Row>
          <Row label={t('Devise', 'Currency')}>{ro(cur)}</Row>
          <Row label={t('Statut', 'Status')}>{ro(status)}</Row>
          <Row label={t('Statut Business Central', 'Business Central status')}>{ro(po.bcStatus)}</Row>
        </div>
      </div>

      <div className="pcu-bc-lines">
        <h2>{t('Lignes', 'Lines')}</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Type', 'Type')}</th><th>{t('N°', 'No.')}</th><th style={{ minWidth: 240 }}>{t('Description', 'Description')}</th>
                <th className="num">{t('Quantité', 'Quantity')}</th><th className="num">{t('Qté reçue', 'Qty received')}</th><th className="num">{t('Qté facturée', 'Qty invoiced')}</th>
                <th>{t('Unité', 'Unit')}</th><th className="num">{t('Coût unitaire HT', 'Unit cost excl. tax')}</th><th className="num">{t('Montant ligne', 'Line amount')}</th>
              </tr>
            </thead>
            <tbody>
              {po.lines.map((l) => (
                <tr key={l.lineNo}>
                  <td>{t('Article', 'Item')}</td><td className="mono">{l.itemNo}</td><td>{l.description}</td>
                  <td className="num">{fmtNum(l.quantity)}</td><td className="num">{fmtNum(l.quantityReceived)}</td><td className="num">{fmtNum(l.quantityInvoiced)}</td>
                  <td className="muted">{l.uom}</td><td className="num">{fmtMoney(l.directUnitCost)}</td><td className="num">{fmtMoney(l.quantity * l.directUnitCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="pcu-bc-totals">
        <div />
        <div>
          <Row label={t(`Total hors taxes (${cur})`, `Total excl. tax (${cur})`)}><div className="pcu-bc-ro num">{fmtMoney(net)}</div></Row>
          {incl != null && <Row label={t(`Total des taxes (${cur})`, `Total tax (${cur})`)}><div className="pcu-bc-ro num">{fmtMoney(incl - net)}</div></Row>}
          {incl != null && <div className="pcu-bc-tot"><Row label={t(`Total taxes incluses (${cur})`, `Total incl. tax (${cur})`)}><div className="pcu-bc-ro num">{fmtMoney(incl)}</div></Row></div>}
        </div>
      </div>
    </div>
  );
}
