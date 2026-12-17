import { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { documentPdfUrl, getDocument, listDocuments } from '../customers';
import type { DocDetail, DocRow, DocType, InvoiceLite, Rec } from '../customerTypes';

/**
 * The customer card's click-through (READ ONLY): a list of documents (computed on the card, or read from BC for one kind),
 * then one document with its lines and the PDF Business Central produces for it.
 */

export const DOC_LABEL: Record<DocType, { fr: string; en: string; one: { fr: string; en: string } }> = {
  quotes: { fr: 'Soumissions', en: 'Quotes', one: { fr: 'Soumission', en: 'Quote' } },
  orders: { fr: 'Commandes', en: 'Orders', one: { fr: 'Commande', en: 'Order' } },
  invoices: { fr: 'Factures', en: 'Invoices', one: { fr: 'Facture', en: 'Invoice' } },
  creditMemos: { fr: 'Notes de crédit', en: 'Credit memos', one: { fr: 'Note de crédit', en: 'Credit memo' } },
  shipments: { fr: 'Expéditions', en: 'Shipments', one: { fr: 'Expédition', en: 'Shipment' } },
};

export const invoiceRow = (i: InvoiceLite): DocRow => ({
  id: '', number: i.number, date: i.invoiceDate, dueDate: i.dueDate, total: i.total, totalIncl: i.totalIncl,
  remaining: i.remaining, status: i.status, currency: i.currency, externalNo: '',
});

/** What the card asks to open: a list (rows given, or loaded from BC for `type`), or one document. */
export type DocTarget =
  | { kind: 'list'; title: string; type: DocType; rows?: DocRow[] }
  | { kind: 'doc'; type: DocType; number: string };

export function CustomerDocs({ no, target, onClose }: { no: string; target: DocTarget; onClose: () => void }) {
  const [doc, setDoc] = useState<{ type: DocType; number: string } | null>(target.kind === 'doc' ? { type: target.type, number: target.number } : null);
  if (target.kind === 'list') {
    return (
      <>
        <DocList no={no} title={target.title} type={target.type} given={target.rows} onClose={onClose} onOpen={(number) => setDoc({ type: target.type, number })} />
        {doc && <DocView no={no} type={doc.type} number={doc.number} onClose={() => setDoc(null)} />}
      </>
    );
  }
  return doc ? <DocView no={no} type={doc.type} number={doc.number} onClose={onClose} /> : null;
}

function DocList({ no, title, type, given, onClose, onOpen }: { no: string; title: string; type: DocType; given?: DocRow[]; onClose: () => void; onOpen: (number: string) => void }) {
  const { t, fmtMoney } = useI18n();
  const [rows, setRows] = useState<DocRow[] | null>(given ?? null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (given) return;
    listDocuments(no, type).then(setRows, (e: Error) => setErr(e.message));
  }, [no, type, given]);
  const today = new Date().toISOString().slice(0, 10);
  const sum = (rows ?? []).reduce((s, r) => s + (r.remaining ?? r.totalIncl), 0);
  const showRemaining = (rows ?? []).some((r) => r.remaining !== null);

  return (
    <Modal open wide onClose={onClose} title={`${title}${rows ? ` (${rows.length})` : ''}`}>
      {err && <p className="small cu-warn" role="alert">{err}</p>}
      {!rows && !err && <p className="muted">{t('Chargement…', 'Loading…')}</p>}
      {rows && rows.length === 0 && <p className="muted">{t('Aucun document.', 'No documents.')}</p>}
      {rows && rows.length > 0 && (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>
            {t('Cliquez une ligne pour voir le document et son PDF.', 'Click a row to see the document and its PDF.')}
            {showRemaining && ` ${t('Solde total', 'Total balance')} : ${fmtMoney(sum, rows[0].currency)}`}
          </p>
          <div className="table-wrap">
            <table className="table cu-click">
              <thead>
                <tr>
                  <th>{t('Numéro', 'Number')}</th><th>{t('Date', 'Date')}</th><th>{t('Échéance', 'Due')}</th>
                  <th>{t('Réf. externe', 'External ref.')}</th><th className="num">{t('Montant', 'Amount')}</th>
                  {showRemaining && <th className="num">{t('Solde', 'Balance')}</th>}<th>{t('Statut', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const late = (r.remaining ?? 0) > 0.005 && r.dueDate && r.dueDate.slice(0, 10) < today;
                  return (
                    <tr key={r.number} tabIndex={0} onClick={() => onOpen(r.number)} onKeyDown={(e) => e.key === 'Enter' && onOpen(r.number)}>
                      <td className="mono">{r.number}</td>
                      <td>{r.date.slice(0, 10) || '—'}</td>
                      <td>{r.dueDate.slice(0, 10) || '—'}</td>
                      <td>{r.externalNo || '—'}</td>
                      <td className="num">{fmtMoney(r.totalIncl || r.total, r.currency)}</td>
                      {showRemaining && <td className="num">{(r.remaining ?? 0) > 0.005 ? fmtMoney(r.remaining ?? 0, r.currency) : '—'}</td>}
                      <td>{late ? <span className="badge badge-err">{t('En retard', 'Late')}</span> : r.status || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

const HEAD_FIELDS: [string, { fr: string; en: string }][] = [
  ['invoiceDate', { fr: 'Date de facture', en: 'Invoice date' }],
  ['documentDate', { fr: 'Date du document', en: 'Document date' }],
  ['orderDate', { fr: 'Date de commande', en: 'Order date' }],
  ['postingDate', { fr: 'Date de report', en: 'Posting date' }],
  ['dueDate', { fr: 'Échéance', en: 'Due date' }],
  ['externalDocumentNumber', { fr: 'Réf. externe (bon de commande)', en: 'External ref. (PO)' }],
  ['orderNumber', { fr: 'Commande', en: 'Order' }],
  ['salesperson', { fr: 'Représentant', en: 'Salesperson' }],
  ['status', { fr: 'Statut', en: 'Status' }],
  ['shipToName', { fr: 'Livrer à', en: 'Ship to' }],
  ['shipToCity', { fr: 'Ville de livraison', en: 'Ship-to city' }],
  ['totalAmountExcludingTax', { fr: 'Total avant taxes', en: 'Total before tax' }],
  ['totalTaxAmount', { fr: 'Taxes', en: 'Tax' }],
  ['totalAmountIncludingTax', { fr: 'Total', en: 'Total' }],
  ['remainingAmount', { fr: 'Solde', en: 'Balance' }],
];
const MONEY = /amount|price|total/i;

function DocView({ no, type, number, onClose }: { no: string; type: DocType; number: string; onClose: () => void }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const [doc, setDoc] = useState<DocDetail | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { getDocument(no, type, number).then(setDoc, (e: Error) => setErr(e.message)); }, [no, type, number]);
  // The PDF is fetched first, so a BC refusal shows as a sentence instead of raw JSON in the frame.
  const [pdfSrc, setPdfSrc] = useState<string | null>(null);
  const [pdfErr, setPdfErr] = useState('');
  useEffect(() => {
    if (!doc?.hasPdf) return;
    let url = '';
    let live = true;
    fetch(documentPdfUrl(no, type, number), { credentials: 'same-origin', headers: { 'X-Imago': '1' } })
      .then(async (r) => {
        if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${r.status}`);
        url = URL.createObjectURL(await r.blob());
        if (live) setPdfSrc(url);
      })
      .catch((e: Error) => live && setPdfErr(e.message));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [doc, no, type, number]);
  const cur = String(doc?.header.currencyCode || '') || undefined;
  const val = (k: string, v: unknown) => {
    if (typeof v === 'number') return MONEY.test(k) ? fmtMoney(v, cur) : fmtNum(v, 2);
    if (v === null || v === undefined || v === '') return '—';
    const s = String(v);
    return /^\d{4}-\d{2}-\d{2}(T|$)/.test(s) ? s.slice(0, 10) : s;
  };
  const lines = (doc?.lines ?? []).filter((l: Rec) => l.lineType !== 'Comment' || l.description);
  const pdf = documentPdfUrl(no, type, number);

  return (
    <Modal
      open
      full
      backLabel={t('Retour', 'Back')}
      onClose={onClose}
      title={`${t(DOC_LABEL[type].one)} ${number}`}
      headerActions={doc?.hasPdf ? (
        <>
          <a className="btn btn-sm" href={pdf} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" /> {t('Ouvrir le PDF', 'Open the PDF')}</a>
          <a className="btn btn-sm" href={documentPdfUrl(no, type, number, true)}><Download size={14} aria-hidden="true" /> {t('Télécharger', 'Download')}</a>
        </>
      ) : undefined}
    >
      {err && <p className="small cu-warn" role="alert">{err}</p>}
      {!doc && !err && <p className="muted">{t('Chargement…', 'Loading…')}</p>}
      {doc && (
        <div className={doc.hasPdf ? 'cu-docview' : ''}>
          <div>
            <dl className="cu-kv">
              {HEAD_FIELDS.filter(([k]) => k in doc.header && doc.header[k] !== '' && doc.header[k] !== null && doc.header[k] !== '0001-01-01').map(([k, label]) => (
                <div key={k}><dt>{t(label)}</dt><dd>{val(k, doc.header[k])}</dd></div>
              ))}
            </dl>
            <h4>{t('Lignes', 'Lines')} ({lines.length})</h4>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('Article', 'Item')}</th><th>{t('Description', 'Description')}</th><th className="num">{t('Qté', 'Qty')}</th><th>{t('Unité', 'Unit')}</th><th className="num">{t('Prix unitaire', 'Unit price')}</th><th className="num">{t('Montant', 'Amount')}</th></tr></thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={String(l.id ?? i)}>
                      <td className="mono">{String(l.lineObjectNumber ?? l.itemNumber ?? '') || '—'}</td>
                      <td>{String(l.description ?? '')}{l.description2 ? <div className="small muted">{String(l.description2)}</div> : null}</td>
                      <td className="num">{typeof l.quantity === 'number' ? fmtNum(l.quantity, 2) : '—'}</td>
                      <td>{String(l.unitOfMeasureCode ?? '') || '—'}</td>
                      <td className="num">{typeof l.unitPrice === 'number' ? fmtMoney(l.unitPrice, cur) : '—'}</td>
                      <td className="num">{typeof l.amountExcludingTax === 'number' ? fmtMoney(l.amountExcludingTax, cur) : typeof l.netAmount === 'number' ? fmtMoney(l.netAmount, cur) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {doc.hasPdf && (
            <div className="cu-pdf">
              {pdfSrc ? <iframe title={`PDF ${number}`} src={pdfSrc} /> : pdfErr ? (
                <p className="small cu-warn" role="alert">{t('Business Central n’a pas fourni le PDF', 'Business Central did not provide the PDF')} : {pdfErr}</p>
              ) : <p className="muted">{t('Chargement du PDF…', 'Loading the PDF…')}</p>}
              <p className="small muted"><FileText size={12} aria-hidden="true" /> {t('PDF produit par Business Central.', 'PDF produced by Business Central.')}</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
