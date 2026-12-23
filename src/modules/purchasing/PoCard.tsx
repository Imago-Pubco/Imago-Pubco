import { useRef, useState, type ReactNode } from 'react';
import { Paperclip, Plus, Trash2, X } from 'lucide-react';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import { fileUrl, uploadFile } from '@/modules/sales/stores';
import { BcItemInput, BcVendorInput } from '@/components/BcCombo';
import { PO_STATUS, UNITS, lineTotal, linesTotal, supplierProfiles, type PurLine, type PurchaseOrder } from './store';
import { receivedQty, supplierKey } from './procurement';
import { CommitInput } from './procurementUi';

export const blankPoLine = (): PurLine => ({ id: uid('l'), kind: 'item', code: '', description: '', qty: 1, unit: 'unité', unitPrice: 0 });
export const DEFAULT_TAX = 14.975;

/** The money of an order: lines, invoice discount, tax. */
export function poTotals(po: Pick<PurchaseOrder, 'lines' | 'discountPct' | 'taxPct'>) {
  const sub = linesTotal(po.lines);
  const discount = Math.round(sub * ((po.discountPct ?? 0) / 100) * 100) / 100;
  const net = sub - discount;
  const tax = Math.round(net * ((po.taxPct ?? DEFAULT_TAX) / 100) * 100) / 100;
  return { sub, discount, net, tax, total: net + tax };
}

export function Row({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="pcu-bc-row">
      <span className="pcu-bc-lab">{label}{required && <span className="req" aria-hidden="true"> *</span>}</span>
      <div>{children}</div>
    </div>
  );
}

/**
 * A purchase order laid out like Business Central's order card: General (vendor, contact, dates, references), Lines, then the totals.
 * Used to open an order (every change saves by itself) and to create one (nothing is saved until "Créer").
 */
export function PoCard({ po, onPatch, readOnly }: { po: PurchaseOrder; onPatch: (patch: Partial<PurchaseOrder>) => void; readOnly: boolean }) {
  const { t, fmtMoney } = useI18n();
  const { rows: profiles } = useCollection(supplierProfiles);
  const prof = profiles.find((p) => supplierKey(p.name) === supplierKey(po.supplier));
  const day = (iso?: string) => (iso ? iso.slice(0, 10) : '');
  const tot = poTotals(po);
  const status = PO_STATUS.find((s) => s.key === po.status);
  const cur = po.currency || 'CAD';

  const txt = (label: string, key: keyof PurchaseOrder, opts?: { required?: boolean; type?: 'text' | 'date' | 'email'; fallback?: string }) => (
    <Row label={label} required={opts?.required}>
      <CommitInput type={opts?.type ?? 'text'} label={label} disabled={readOnly}
        value={opts?.type === 'date' ? day((po[key] as string | undefined) ?? opts.fallback) : ((po[key] as string | undefined) ?? '')}
        onCommit={(v) => onPatch({ [key]: v } as Partial<PurchaseOrder>)} />
    </Row>
  );
  const setLine = (id: string, patch: Partial<PurLine>) => onPatch({ lines: po.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });

  return (
    <div className="pcu-bc">
      <h2>{t('Général', 'General')}</h2>
      <div className="pcu-bc-grid">
        <div>
          <Row label={t('N° fournisseur', 'Vendor no.')}>
            <BcVendorInput label={t('N° fournisseur', 'Vendor no.')} value={po.vendorNo ?? ''} disabled={readOnly} onChange={(v) => onPatch({ vendorNo: v })}
              onPick={(v) => { const pr = profiles.find((p) => supplierKey(p.name) === supplierKey(v.name)); onPatch({ vendorNo: v.no, supplier: v.name, ...(pr && !po.contact ? { contact: pr.contact } : {}) }); }} />
          </Row>
          <Row label={t('Nom du fournisseur', 'Vendor name')} required>
            <BcVendorInput label={t('Nom du fournisseur', 'Vendor name')} value={po.supplier} disabled={readOnly} onChange={(v) => onPatch({ supplier: v })}
              onPick={(v) => { const pr = profiles.find((p) => supplierKey(p.name) === supplierKey(v.name)); onPatch({ vendorNo: v.no, supplier: v.name, ...(pr && !po.contact ? { contact: pr.contact } : {}) }); }} />
          </Row>
          <div className="pcu-bc-sub">{t('Acheter chez', 'Buy from')}</div>
          {txt(t('Adresse', 'Address'), 'address')}
          {txt(t('Adresse 2', 'Address 2'), 'address2')}
          {txt(t('Ville', 'City'), 'city')}
          {txt(t('Province', 'Province'), 'province')}
          {txt(t('Code postal', 'Postal code'), 'postal')}
          {txt(t('Pays / région', 'Country/Region'), 'country')}
          <Row label={t('Téléphone', 'Phone')}><div className="pcu-bc-ro">{prof?.phone || '—'}</div></Row>
          <Row label={t('Courriel', 'Email')}><div className="pcu-bc-ro">{prof?.email || '—'}</div></Row>
        </div>
        <div>
          {txt(t('Contact', 'Contact'), 'contact')}
          {txt(t('Date du document', 'Document date'), 'documentDate', { type: 'date', fallback: po.orderedAt })}
          {txt(t('Date de comptabilisation', 'Posting date'), 'postingDate', { type: 'date' })}
          {txt(t('Date d’échéance', 'Due date'), 'dueDate', { type: 'date' })}
          {txt(t('N° facture fournisseur', 'Vendor invoice no.'), 'vendorInvoiceNo')}
          {txt(t('Votre référence', 'Your reference'), 'yourReference')}
          {txt(t('Code acheteur', 'Purchaser code'), 'purchaser')}
          {txt(t('Date de commande', 'Order date'), 'orderedAt', { type: 'date' })}
        </div>
        <div>
          {txt(t('N° commande fournisseur', 'Vendor order no.'), 'vendorOrderNo')}
          {txt(t('N° expédition fournisseur', 'Vendor shipment no.'), 'vendorShipmentNo')}
          {txt(t('Livraison prévue', 'Expected receipt'), 'expectedAt', { type: 'date', required: true })}
          {txt(t('Emplacement', 'Location'), 'location')}
          {txt(t('Transporteur', 'Carrier'), 'carrier')}
          <Row label={t('Conditions de paiement', 'Payment terms')}>
            <CommitInput label={t('Conditions de paiement', 'Payment terms')} value={po.terms ?? ''} placeholder={prof?.terms || t('Ex. : 1 % 15 — Net 30', 'E.g. 1% 15 — Net 30')} disabled={readOnly} onCommit={(v) => onPatch({ terms: v })} />
          </Row>
          {txt(t('Expédié à', 'Ship to'), 'shipTo')}
          <Row label={t('Devise', 'Currency')}>
            <select className="input" aria-label={t('Devise', 'Currency')} disabled={readOnly} value={cur} onChange={(e) => onPatch({ currency: e.target.value })}>
              {['CAD', 'USD', 'EUR'].map((c) => <option key={c}>{c}</option>)}
            </select>
          </Row>
          <Row label={t('Statut', 'Status')}><div className="pcu-bc-ro">{status ? t(status.label) : po.status}</div></Row>
          <Row label={t('N° dans Business Central', 'Business Central no.')}><div className="pcu-bc-ro mono">{po.bcNo || '—'}</div></Row>
          <Row label={t('Notes', 'Notes')}>
            <CommitInput label={t('Notes', 'Notes')} value={po.notes} disabled={readOnly} onCommit={(v) => onPatch({ notes: v })} />
          </Row>
        </div>
      </div>

      <div className="pcu-bc-lines">
        <h2>{t('Lignes', 'Lines')}</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th style={{ minWidth: 130 }}>{t('Type', 'Type')}</th>
                <th style={{ minWidth: 140 }}>{t('N°', 'No.')}</th>
                <th style={{ minWidth: 130 }}>{t('Réf. fournisseur', 'Vendor ref.')}</th>
                <th style={{ minWidth: 240 }}>{t('Description', 'Description')}</th>
                <th style={{ minWidth: 130 }}>{t('Réception demandée', 'Requested receipt')}</th>
                <th style={{ minWidth: 130 }}>{t('Réception promise', 'Promised receipt')}</th>
                <th style={{ minWidth: 110 }}>{t('Code projet', 'Project code')}</th>
                <th style={{ minWidth: 110 }}>{t('Code bin', 'Bin code')}</th>
                <th style={{ minWidth: 110 }}>{t('Code produit', 'Product code')}</th>
                <th className="num" style={{ minWidth: 90 }}>{t('Quantité', 'Quantity')}</th>
                <th className="num">{t('Qté reçue', 'Qty received')}</th>
                <th style={{ minWidth: 100 }}>{t('Unité', 'Unit')}</th>
                <th className="num" style={{ minWidth: 110 }}>{t('Coût unitaire HT', 'Unit cost excl. tax')}</th>
                <th className="num">{t('Montant ligne', 'Line amount')}</th>
                {!readOnly && <th />}
              </tr>
            </thead>
            <tbody>
              {po.lines.map((l) => (
                <tr key={l.id}>
                  <td>
                    <select className="input" aria-label={t('Type', 'Type')} disabled={readOnly} value={l.kind ?? 'item'} onChange={(e) => setLine(l.id, { kind: e.target.value as 'item' | 'account' })}>
                      <option value="item">{t('Article', 'Item')}</option><option value="account">{t('Compte', 'G/L account')}</option>
                    </select>
                  </td>
                  <td>
                    {readOnly ? <span className="mono">{l.code}</span> : (l.kind ?? 'item') === 'item' ? (
                      <BcItemInput label={t('N° d’article', 'Item no.')} value={l.code ?? ''}
                        onChange={(code) => setLine(l.id, { code })}
                        onPick={(i) => {
                          const unit = i.unit ? (/^unit[eé]?$/i.test(i.unit) ? 'unité' : i.unit.toLowerCase()) : '';
                          onPatch({ lines: po.lines.map((x) => (x.id === l.id ? { ...x, code: (i as { number?: string }).number ?? x.code, description: x.description.trim() ? x.description : i.name, unit: x.unit && x.unit !== 'unité' ? x.unit : unit || x.unit, unitPrice: x.unitPrice ? x.unitPrice : i.unitCost ?? 0 } : x)) });
                        }} />
                    ) : <CommitInput mono label={t('N° de compte', 'Account no.')} value={l.code ?? ''} onCommit={(v) => setLine(l.id, { code: v })} />}
                  </td>
                  <td>{readOnly ? <span className="mono">{l.vendorRef}</span> : <CommitInput mono label={t('Réf. fournisseur', 'Vendor ref.')} value={l.vendorRef ?? ''} onCommit={(v) => setLine(l.id, { vendorRef: v })} />}</td>
                  <td>{readOnly ? l.description : <CommitInput label={t('Description', 'Description')} value={l.description} onCommit={(v) => setLine(l.id, { description: v })} />}</td>
                  <td>{readOnly ? (l.requestedAt ? l.requestedAt.slice(0, 10) : '') : <CommitInput type="date" label={t('Réception demandée', 'Requested receipt')} value={day(l.requestedAt)} onCommit={(v) => setLine(l.id, { requestedAt: v })} />}</td>
                  <td>{readOnly ? (l.promisedAt ? l.promisedAt.slice(0, 10) : '') : <CommitInput type="date" label={t('Réception promise', 'Promised receipt')} value={day(l.promisedAt)} onCommit={(v) => setLine(l.id, { promisedAt: v })} />}</td>
                  {(['projectCode', 'binCode', 'productCode'] as const).map((k) => (
                    <td key={k}>{readOnly ? l[k] : <CommitInput label={k === 'projectCode' ? t('Code projet', 'Project code') : k === 'binCode' ? t('Code bin', 'Bin code') : t('Code produit', 'Product code')} value={l[k] ?? ''} onCommit={(v) => setLine(l.id, { [k]: v })} />}</td>
                  ))}
                  <td className="num">{readOnly ? l.qty : <CommitInput type="number" min={0} label={t('Quantité', 'Quantity')} value={l.qty} onCommit={(v) => setLine(l.id, { qty: Number(v) || 0 })} />}</td>
                  <td className="num muted">{po.status === 'received' && !(po.receipts?.length) ? l.qty : receivedQty(po, l.id)}</td>
                  <td>{readOnly ? l.unit : <select className="input" aria-label={t('Unité', 'Unit')} value={l.unit} onChange={(e) => setLine(l.id, { unit: e.target.value })}>{[...new Set([...UNITS, l.unit])].map((u) => <option key={u}>{u}</option>)}</select>}</td>
                  <td className="num">{readOnly ? fmtMoney(l.unitPrice) : <CommitInput type="number" min={0} step="0.01" label={t('Coût unitaire', 'Unit cost')} value={l.unitPrice} onCommit={(v) => setLine(l.id, { unitPrice: Number(v) || 0 })} />}</td>
                  <td className="num">{fmtMoney(lineTotal(l))}</td>
                  {!readOnly && <td>{po.lines.length > 1 && <button type="button" className="btn btn-icon btn-sm btn-ghost" aria-label={t('Supprimer la ligne', 'Delete line')} onClick={() => onPatch({ lines: po.lines.filter((x) => x.id !== l.id) })}><Trash2 size={14} /></button>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!readOnly && <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => onPatch({ lines: [...po.lines, blankPoLine()] })}><Plus size={14} /> {t('Ajouter une ligne', 'Add a line')}</button>}
      </div>

      <div className="pcu-bc-totals">
        <div>
          <Row label={t('Rabais sur la facture %', 'Invoice discount %')}>
            <CommitInput type="number" min={0} step="0.01" label={t('Rabais %', 'Discount %')} value={po.discountPct ?? 0} disabled={readOnly} onCommit={(v) => onPatch({ discountPct: Number(v) || 0 })} />
          </Row>
          <Row label={t('Taux de taxes %', 'Tax rate %')}>
            <CommitInput type="number" min={0} step="0.001" label={t('Taux de taxes', 'Tax rate')} value={po.taxPct ?? DEFAULT_TAX} disabled={readOnly} onCommit={(v) => onPatch({ taxPct: Number(v) || 0 })} />
          </Row>
        </div>
        <div>
          <Row label={t(`Sous-total hors taxes (${cur})`, `Subtotal excl. tax (${cur})`)}><div className="pcu-bc-ro num">{fmtMoney(tot.sub)}</div></Row>
          <Row label={t(`Montant du rabais (${cur})`, `Discount amount (${cur})`)}><div className="pcu-bc-ro num">{fmtMoney(tot.discount)}</div></Row>
          <Row label={t(`Total hors taxes (${cur})`, `Total excl. tax (${cur})`)}><div className="pcu-bc-ro num">{fmtMoney(tot.net)}</div></Row>
          <Row label={t(`Total des taxes (${cur})`, `Total tax (${cur})`)}><div className="pcu-bc-ro num">{fmtMoney(tot.tax)}</div></Row>
          <div className="pcu-bc-tot"><Row label={t(`Total taxes incluses (${cur})`, `Total incl. tax (${cur})`)}><div className="pcu-bc-ro num">{fmtMoney(tot.total)}</div></Row></div>
        </div>
      </div>

      <PoAttachments files={po.attachments ?? []} onChange={(attachments) => onPatch({ attachments })} editable={!readOnly} />
    </div>
  );
}

/** The documents attached to an order, as in Business Central's side panel: a list with the extension, and an upload button. */
export function PoAttachments({ files, onChange, editable }: { files: { id: string; name: string }[]; onChange: (f: { id: string; name: string }[]) => void; editable: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const added: { id: string; name: string }[] = [];
      for (const f of Array.from(list)) {
        if (f.size > 8 * 1024 * 1024) { toast(t(`« ${f.name} » dépasse 8 Mo.`, `"${f.name}" is over 8 MB.`), 'err'); continue; }
        added.push({ id: await uploadFile(f), name: f.name });
      }
      if (added.length) onChange([...files, ...added]);
    } catch {
      toast(t('Envoi impossible', 'Upload failed'), 'err');
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  };
  const ext = (n: string) => (n.includes('.') ? n.split('.').pop()!.toLowerCase() : '');
  return (
    <div className="pcu-bc-lines">
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Paperclip size={15} aria-hidden="true" /> {t('Pièces jointes', 'Attachments')} ({files.length})</h2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>{t('Nom', 'Name')}</th><th style={{ width: 140 }}>{t('Extension', 'Extension')}</th>{editable && <th style={{ width: 50 }} />}</tr></thead>
          <tbody>
            {files.length === 0 && <tr><td colSpan={3} className="pcu-empty-note">{t('Aucun document joint. Ajoutez la confirmation du fournisseur, une soumission ou le PDF signé.', 'No document attached. Add the supplier’s confirmation, a quote or the signed PDF.')}</td></tr>}
            {files.map((f) => (
              <tr key={f.id}>
                <td><a href={fileUrl(f.id)} target="_blank" rel="noreferrer">{f.name}</a></td>
                <td className="muted">{ext(f.name)}</td>
                {editable && <td><button type="button" className="btn btn-icon btn-sm btn-ghost" aria-label={t('Retirer le fichier', 'Remove the file')} onClick={() => onChange(files.filter((x) => x.id !== f.id))}><X size={14} /></button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editable && (
        <>
          <input ref={ref} type="file" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,application/pdf,image/*" onChange={(e) => void add(e.target.files)} />
          <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} disabled={busy} onClick={() => ref.current?.click()}><Paperclip size={14} /> {busy ? t('Envoi…', 'Uploading…') : t('Joindre un document', 'Attach a document')}</button>
        </>
      )}
    </div>
  );
}
