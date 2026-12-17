import { useEffect, useState, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { api } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';

type Rec = Record<string, unknown>;
export interface BcRecordData {
  record: Rec;
  lines: Rec[];
  extra?: Rec;
  vendorName?: string;
  notes: string[];
}

/** The columns of the lines of a document, in this order, when BC gives them. */
const LINE_COLS: { key: string; fr: string; en: string; kind?: 'money' | 'qty' | 'date' }[] = [
  { key: 'sequence', fr: '#', en: '#' },
  { key: 'lineType', fr: 'Type', en: 'Type' },
  { key: 'lineObjectNumber', fr: 'N°', en: 'No.' },
  { key: 'description', fr: 'Description', en: 'Description' },
  { key: 'locationCode', fr: 'Emplacement', en: 'Location' },
  { key: 'quantity', fr: 'Quantité', en: 'Quantity', kind: 'qty' },
  { key: 'unitOfMeasureCode', fr: 'Unité', en: 'Unit' },
  { key: 'directUnitCost', fr: 'Coût direct', en: 'Direct unit cost', kind: 'money' },
  { key: 'unitCost', fr: 'Coût unitaire', en: 'Unit cost', kind: 'money' },
  { key: 'unitPrice', fr: 'Prix unitaire', en: 'Unit price', kind: 'money' },
  { key: 'netAmount', fr: 'Montant', en: 'Amount', kind: 'money' },
  { key: 'amountIncludingTax', fr: 'Montant taxes incl.', en: 'Amount incl. tax', kind: 'money' },
  { key: 'expectedReceiptDate', fr: 'Réception prévue', en: 'Expected receipt', kind: 'date' },
  { key: 'shipmentDate', fr: 'Expédition', en: 'Shipment', kind: 'date' },
  { key: 'receivedQuantity', fr: 'Reçu', en: 'Received', kind: 'qty' },
  { key: 'shippedQuantity', fr: 'Expédié', en: 'Shipped', kind: 'qty' },
  { key: 'invoicedQuantity', fr: 'Facturé', en: 'Invoiced', kind: 'qty' },
];
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v) && !v.startsWith('0001');

/** One record of a Business Central list: its key figures, its lines and every field BC gives. Read-only. */
export function BcRecordSheet({ kind, id, title, facts, onClose }: { kind: string; id: string; title: string; facts: { label: string; value: ReactNode }[]; onClose: () => void }) {
  const { t, fmtMoney, fmtDate } = useI18n();
  const [data, setData] = useState<BcRecordData | null | undefined>(undefined);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    setData(undefined);
    setErr('');
    api<BcRecordData>(`/bc/data/${kind}/${id}`)
      .then((r) => live && setData(r))
      .catch((e: Error) => live && (/not found/i.test(e.message) ? setData(null) : setErr(e.message)));
    return () => {
      live = false;
    };
  }, [kind, id]);

  const show = (v: unknown): string => (typeof v === 'boolean' ? (v ? t('Oui', 'Yes') : t('Non', 'No')) : isDate(v) ? fmtDate(v) : String(v));
  const flat = (r?: Rec) => Object.entries(r ?? {}).filter(([k, v]) => !k.startsWith('@') && typeof v !== 'object' && v !== '' && v !== null && v !== '0001-01-01' && v !== '00000000-0000-0000-0000-000000000000');
  const cols = LINE_COLS.filter((c) => data?.lines.some((l) => l[c.key] !== undefined && l[c.key] !== null && l[c.key] !== ''));
  const cell = (c: (typeof LINE_COLS)[number], v: unknown) => (v === undefined || v === null || v === '' ? '' : c.kind === 'money' && typeof v === 'number' ? fmtMoney(v) : c.kind === 'date' && isDate(v) ? fmtDate(v) : String(v));

  return (
    <Modal open onClose={onClose} title={title} wide footer={<button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>}>
      <p className="small muted" style={{ marginTop: 0 }}>
        <Lock size={12} aria-hidden="true" /> {t('Lecture seule : tout vient de Business Central, rien n’y est écrit.', 'Read-only: everything comes from Business Central, nothing is written to it.')}
      </p>
      {facts.length > 0 && (
        <dl className="bc-facts">
          {facts.map((f) => (
            <div key={f.label} className="bc-fact">
              <dt>{f.label}</dt>
              <dd>{f.value === undefined || f.value === null || f.value === '' || f.value === false ? '—' : f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {err ? (
        <p role="alert" style={{ color: 'var(--err, #c0392b)' }}>{err}</p>
      ) : data === undefined ? (
        <p className="muted">{t('Chargement depuis Business Central…', 'Loading from Business Central…')}</p>
      ) : data === null ? (
        <p className="muted">{t('Cet enregistrement n’existe plus dans Business Central.', 'This record no longer exists in Business Central.')}</p>
      ) : (
        <>
          {data.notes.map((n) => <p key={n} className="bc-note" style={{ margin: '0 0 8px' }}>{n}</p>)}
          {data.lines.length > 0 && (
            <>
              <h3 className="bc-h">{t('Lignes', 'Lines')} <span className="faint">({data.lines.length})</span></h3>
              <div className="table-wrap" style={{ marginBottom: 16 }}>
                <table className="table">
                  <thead>
                    <tr>{cols.map((c) => <th key={c.key} className={c.kind === 'money' || c.kind === 'qty' ? 'num' : ''}>{t(c.fr, c.en)}</th>)}</tr>
                  </thead>
                  <tbody>
                    {data.lines.map((l, i) => (
                      <tr key={String(l.id ?? i)}>
                        {cols.map((c) => <td key={c.key} className={c.kind === 'money' || c.kind === 'qty' ? 'num' : c.key === 'lineObjectNumber' ? 'mono' : ''}>{cell(c, l[c.key])}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {data.extra && (
            <>
              <h3 className="bc-h">{t('Fiche article (web service)', 'Item card (web service)')}{data.vendorName ? ` · ${t('Fournisseur', 'Vendor')} : ${data.vendorName}` : ''}</h3>
              <FieldTable fields={flat(data.extra)} show={show} />
            </>
          )}
          <h3 className="bc-h">{t('Tous les champs de Business Central', 'Every Business Central field')}</h3>
          <FieldTable fields={flat(data.record)} show={show} />
        </>
      )}
    </Modal>
  );
}

function FieldTable({ fields, show }: { fields: [string, unknown][]; show: (v: unknown) => string }) {
  return (
    <table className="table" style={{ marginBottom: 16 }}>
      <tbody>
        {fields.map(([k, v]) => (
          <tr key={k}>
            <td className="mono small" style={{ width: '38%' }}>{k}</td>
            <td>{show(v)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
