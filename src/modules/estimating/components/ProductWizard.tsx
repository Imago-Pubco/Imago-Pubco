import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Download, Info, Plus, Search, Star, X } from 'lucide-react';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { bcPurchaseOrders } from '@/modules/accounting/stores';
import { listBcItems } from '@/modules/database/bcItems';
import { listBcVendors } from '@/modules/purchasing/bcVendors';
import { purchaseOrders } from '@/modules/purchasing/store';
import { fileUrl } from '@/modules/sales/stores';
import { uploadEstimateFile } from '../ai';
import { marginSell } from '../componentPrint';
import { COLOURS, DESCRIPTIFS, FINISHES, PACK_UNITS, PAPER_BASES, PRODUCT_TYPES, PURCHASE_UNITS, SALE_UNITS, type ProductTypeDef } from '../productTaxonomy';
import { estItems, estProducts } from '../stores';
import type { ProductDef } from '../types';

const DEFAULT_MARGIN = 35;
const typeOf = (key?: string) => PRODUCT_TYPES.find((x) => x.key === key);
/** Next code of the catalogue: PR-0001, PR-0002… (codes of products that came from BC are left alone). */
export const nextProductCode = (rows: ProductDef[]) => `PR-${String(rows.reduce((m, r) => Math.max(m, Number(/^PR-(\d+)$/.exec(r.code)?.[1] ?? 0)), 0) + 1).padStart(4, '0')}`;

function F({ label, tip, children, span }: { label: string; tip?: string; children: ReactNode; span?: number }) {
  return (
    <label className="pw-f" style={span ? { gridColumn: `span ${span}` } : undefined}>
      <span className="pw-l">{label}{tip && <span title={tip} className="pw-i"><Info size={12} aria-hidden="true" /></span>}</span>
      {children}
    </label>
  );
}
const numOf = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));

/**
 * Creates or edits a product the way the catalogue is worked: first the type, then the category, then the product sheet (its fields
 * depend on the type). The code is made by the system (PR-0001…). Saved in the products catalogue (Database › Products), which the
 * packaging pickers and the estimates read; nothing is written to Business Central.
 */
export function ProductWizard({ initial, onClose, onSaved }: { initial?: ProductDef | null; onClose: () => void; onSaved?: (p: ProductDef) => void }) {
  const { t, fmtMoney, fmtNum, fmtDate } = useI18n();
  const toast = useToast();
  const { rows } = useCollection(estProducts);
  const { rows: items } = useCollection(estItems);
  const { rows: pos } = useCollection(purchaseOrders);
  const { rows: bcPos } = useCollection(bcPurchaseOrders);
  const editing = !!initial && rows.some((r) => r.id === initial.id);
  const [step, setStep] = useState<'type' | 'category' | 'form'>(initial ? 'form' : 'type');
  const [type, setType] = useState<ProductTypeDef | undefined>(typeOf(initial?.type));
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'details' | 'history'>('details');
  const [p, setP] = useState<ProductDef>(() => initial ?? { id: uid('prod_'), code: '', category: '', description: '', unitCost: 0 });
  const [busy, setBusy] = useState(false);
  /** The description is made from the category, caliper and format until someone types their own. */
  const [manual, setManual] = useState(!!initial?.description);
  const [vendors, setVendors] = useState<{ no: string; name: string }[]>([]);
  const [bcStock, setBcStock] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    listBcVendors().then(setVendors).catch(() => {});
  }, []);
  useEffect(() => {
    if (!p.bcNo) return setBcStock(null);
    let live = true;
    listBcItems(p.bcNo, 0, {}).then((r) => live && setBcStock(r.rows.find((x) => x.number === p.bcNo)?.inventory ?? null)).catch(() => live && setBcStock(null));
    return () => { live = false; };
  }, [p.bcNo]);

  const set = (patch: Partial<ProductDef>) => setP((x) => ({ ...x, ...patch }));
  const blocks = type?.blocks ?? ['pack'];
  const suppliers = p.suppliers ?? [];
  const margin = p.marginPct ?? DEFAULT_MARGIN;
  const cost = suppliers[0]?.cost ?? p.unitCost ?? 0;
  const sell = cost > 0 ? marginSell(cost, margin) : 0;
  const base = PAPER_BASES.find((b) => b.key === p.paperBase);
  const weightM = base && p.weightMBase && p.purchaseWidthIn && p.purchaseHeightIn ? (p.weightMBase * p.purchaseWidthIn * p.purchaseHeightIn) / (base.w * base.h) : undefined;
  const uses = items.filter((it) => (it.components ?? []).some((c) => (c.packaging ?? []).some((k) => k.productId === p.id))).length;
  const num = (n?: number) => (n === undefined ? '' : String(n).replace('.', ','));
  const sizes = (a?: number, b?: number, c?: number) => [a, b, c].filter((x) => x !== undefined && x > 0).map(num).join(' × ');
  const autoDesc = [p.category, p.caliperIn?.trim() && `${p.caliperIn.trim().replace(".", ",")} po`, sizes(p.purchaseWidthIn, p.purchaseHeightIn) && `${sizes(p.purchaseWidthIn, p.purchaseHeightIn)} po`, sizes(p.widthIn, p.lengthIn, p.heightIn) && `${sizes(p.widthIn, p.lengthIn, p.heightIn)} po`].filter(Boolean).join(' · ');
  useEffect(() => {
    if (!manual && step === 'form' && p.description !== autoDesc) setP((x) => ({ ...x, description: autoDesc }));
  }, [manual, step, autoDesc, p.description]);
  const missing = [!p.description.trim() && t('Description', 'Description'), !p.category && t('Catégorie', 'Category')].filter(Boolean) as string[];

  const history = useMemo(() => {
    const out: { date: string; no: string; supplier: string; qty: number; price: number; src: string }[] = [];
    for (const o of pos) for (const l of o.lines) if (l.code && l.code === p.code) out.push({ date: o.orderedAt, no: o.no, supplier: o.supplier, qty: l.qty, price: l.unitPrice, src: 'Imago' });
    if (p.bcNo) for (const o of bcPos) for (const l of o.lines) if (l.itemNo === p.bcNo) out.push({ date: o.orderDate, no: o.no, supplier: o.vendorName, qty: l.quantity, price: l.directUnitCost, src: 'BC' });
    return out.sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [pos, bcPos, p.code, p.bcNo]);

  const pickType = (x: ProductTypeDef) => { setType(x); setQ(''); setStep('category'); };
  const pickCategory = (c: string) => {
    setP({ id: uid('prod_'), code: nextProductCode(rows), category: c, description: '', unitCost: 0, type: type?.key, marginPct: DEFAULT_MARGIN });
    setStep('form');
  };

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const added = [];
      for (const f of Array.from(list)) {
        if (f.size > 8 * 1024 * 1024) { toast(t(`« ${f.name} » dépasse 8 Mo.`, `"${f.name}" is over 8 MB.`), 'err'); continue; }
        added.push({ id: await uploadEstimateFile(f), name: f.name });
      }
      if (added.length) set({ specFiles: [...(p.specFiles ?? []), ...added] });
    } catch {
      toast(t('Envoi impossible', 'Upload failed'), 'err');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const setSup = (id: string, patch: Partial<NonNullable<ProductDef['suppliers']>[number]>) => set({ suppliers: suppliers.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  const save = async () => {
    if (missing.length) return;
    setBusy(true);
    try {
      const out: ProductDef = { ...p, description: p.description.trim(), unitCost: cost, supplier: suppliers[0]?.name || p.supplier, marginPct: margin, createdAt: p.createdAt ?? new Date().toISOString() };
      if (editing) await estProducts.update(out.id, out);
      else await estProducts.insert(out);
      toast(editing ? t('Produit enregistré', 'Product saved') : t(`Produit ${out.code} créé`, `Product ${out.code} created`));
      onSaved?.(out);
      onClose();
    } catch {
      toast(t('Enregistrement impossible.', 'Could not save.'), 'err');
    } finally {
      setBusy(false);
    }
  };

  if (step === 'type') {
    return (
      <Modal open onClose={onClose} title={t('Sélection d’un type de produit', 'Select a product type')}>
        <ul className="pw-list">
          {PRODUCT_TYPES.map((x) => <li key={x.key}><button type="button" onClick={() => pickType(x)}>{t(x.fr, x.en)}</button></li>)}
        </ul>
      </Modal>
    );
  }
  if (step === 'category' && type) {
    const list = type.categories.filter((c) => c.toLowerCase().includes(q.trim().toLowerCase()));
    return (
      <Modal open onClose={onClose} title={t('Sélection d’une catégorie de produit', 'Select a product category')} footer={<button className="btn btn-ghost" onClick={() => { setQ(''); setStep('type'); }}>{t('Retour', 'Back')}</button>}>
        <div className="pw-search">
          <Search size={14} aria-hidden="true" />
          <input className="input" autoFocus placeholder={t('Recherche…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Effacer', 'Clear')} onClick={() => setQ('')}><X size={14} /></button>}
        </div>
        <ul className="pw-list">
          {list.map((c) => <li key={c}><button type="button" onClick={() => pickCategory(c)}>{c}</button></li>)}
          {!list.length && <li className="pw-none">{t('Aucune catégorie.', 'No category.')}</li>}
        </ul>
      </Modal>
    );
  }

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={editing ? t('Modifier le produit', 'Edit the product') : t('Nouveau produit', 'New product')}
      footer={
        <>
          {missing.length > 0 && <span className="pw-warn" title={t('À remplir : ', 'To fill in: ') + missing.join(', ')}><AlertTriangle size={15} aria-hidden="true" /> {t('À remplir : ', 'To fill in: ')}{missing.join(', ')}</span>}
          <button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={busy || missing.length > 0} onClick={() => void save()}>{editing ? t('Enregistrer', 'Save') : t('Créer un produit', 'Create a product')}</button>
        </>
      }
    >
      <div className="pw">
        <div className="pw-top">
          <div>
            <h3 className="pw-code">{t('Code produit', 'Product code')} : {p.code || '—'}</h3>
            <div className="pw-cat">{p.category}</div>
          </div>
          <label className="pw-old">{t('Ancien code Business Central', 'Old Business Central code')} : <input className="input" value={p.oldBcCode ?? ''} onChange={(e) => set({ oldBcCode: e.target.value })} /></label>
        </div>

        <div className="pw-cols">
          <section className="pw-card">
            <div className="pw-grid">
              <F label="Type"><strong className="pw-static">{type ? t(type.fr, type.en) : '—'}</strong></F>
              <F label={t('Catégorie', 'Category')}>
                <select className="select" value={p.category} onChange={(e) => set({ category: e.target.value })}>
                  {[...new Set([p.category, ...(type?.categories ?? [])].filter(Boolean))].map((c) => <option key={c}>{c}</option>)}
                </select>
              </F>
              <F label={t('Descriptif', 'Descriptor')}>
                <select className="select" value={p.descriptif ?? ''} onChange={(e) => set({ descriptif: e.target.value })}>
                  <option value="" />
                  {(DESCRIPTIFS[p.category] ?? [t('Standard', 'Standard'), t('Sur mesure', 'Custom')]).map((d) => <option key={d}>{d}</option>)}
                </select>
              </F>
              <F label={t('Description / Marque / modèle', 'Description / Brand / model')} span={2}><span className="pw-desc"><input className="input" value={p.description} onChange={(e) => { set({ description: e.target.value }); setManual(e.target.value !== ''); }} />{manual && <button type="button" className="btn btn-sm" title={t('Refaire la description avec la catégorie, l’épaisseur et le format', 'Rebuild the description from the category, caliper and format')} onClick={() => setManual(false)}>{t('Auto', 'Auto')}</button>}</span></F>
              <F label={t('Fabricant', 'Manufacturer')}><input className="input" value={p.maker ?? ''} onChange={(e) => set({ maker: e.target.value })} /></F>
              <F label={t('Fini', 'Finish')}><select className="select" value={p.finish ?? ''} onChange={(e) => set({ finish: e.target.value })}><option value="" />{FINISHES.map((x) => <option key={x}>{x}</option>)}</select></F>
              <F label={t('Couleur', 'Colour')}><select className="select" value={p.colour ?? ''} onChange={(e) => set({ colour: e.target.value })}><option value="" />{COLOURS.map((x) => <option key={x}>{x}</option>)}</select></F>
              <F label={t('Épaisseur (po)', 'Caliper (in)')}><input className="input pw-req" inputMode="decimal" value={p.caliperIn ?? ''} onChange={(e) => set({ caliperIn: e.target.value })} /></F>

              {blocks.includes('paper') && (
                <>
                  <F label={t('Base', 'Base')}><select className="select pw-req" value={p.paperBase ?? ''} onChange={(e) => set({ paperBase: e.target.value })}><option value="" />{PAPER_BASES.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select></F>
                  <F label={t('Poids M (base)', 'M weight (base)')} tip={t('Poids de 1 000 feuilles au format de la base, en lb.', 'Weight of 1,000 sheets at the base size, in lb.')}><input className="input pw-req" inputMode="decimal" value={p.weightMBase ?? ''} onChange={(e) => set({ weightMBase: numOf(e.target.value) })} /></F>
                  <span />
                  <F label={t('Format d’achat en po', 'Purchase format (in)')} span={2}>
                    <span className="pw-x"><input className="input pw-req" inputMode="decimal" aria-label={t('Largeur', 'Width')} value={p.purchaseWidthIn ?? ''} onChange={(e) => set({ purchaseWidthIn: numOf(e.target.value) })} /><i>×</i><input className="input pw-req" inputMode="decimal" aria-label={t('Hauteur', 'Height')} value={p.purchaseHeightIn ?? ''} onChange={(e) => set({ purchaseHeightIn: numOf(e.target.value) })} /></span>
                  </F>
                  <F label={t('Poids M (achat)', 'M weight (purchase)')} tip={t('Calculé : poids M de la base × (surface du format d’achat ÷ surface de la base).', 'Calculated: base M weight × (purchase format area ÷ base area).')}><strong className="pw-static">{weightM !== undefined ? `${fmtNum(weightM, 2)} lb` : '—'}</strong></F>
                </>
              )}
              {blocks.includes('dims3') && (
                <F label={t('Format en po', 'Format (in)')} span={3}>
                  <span className="pw-x pw-x3">
                    <input className="input pw-req" inputMode="decimal" placeholder={t('Largeur', 'Width')} aria-label={t('Largeur', 'Width')} value={p.widthIn ?? ''} onChange={(e) => set({ widthIn: numOf(e.target.value) })} /><i>×</i>
                    <input className="input pw-req" inputMode="decimal" placeholder={t('Longueur', 'Length')} aria-label={t('Longueur', 'Length')} value={p.lengthIn ?? ''} onChange={(e) => set({ lengthIn: numOf(e.target.value) })} /><i>×</i>
                    <input className="input pw-req" inputMode="decimal" placeholder={t('Hauteur', 'Height')} aria-label={t('Hauteur', 'Height')} value={p.heightIn ?? ''} onChange={(e) => set({ heightIn: numOf(e.target.value) })} />
                  </span>
                </F>
              )}
              {blocks.includes('time') && <F label={t('Temps requis', 'Time required')} tip={t('Temps de travail par unité, en minutes (ex. : monter la boîte).', 'Work time per unit, in minutes (e.g. assembling the box).')}><input className="input" inputMode="decimal" value={p.timeRequired ?? ''} onChange={(e) => set({ timeRequired: numOf(e.target.value) })} /></F>}
              {blocks.includes('weightOrQty') && (
                <>
                  <F label={t('Poids moyen (lb)', 'Average weight (lb)')}><input className="input" inputMode="decimal" value={p.avgWeightLb ?? ''} onChange={(e) => set({ avgWeightLb: numOf(e.target.value) })} /></F>
                  <F label={t('Quantité fixe', 'Fixed quantity')} tip={t('Un poids moyen OU une quantité fixe (ex. : une palette de 500).', 'An average weight OR a fixed quantity (e.g. a pallet of 500).')}><input className="input" inputMode="decimal" value={p.fixedQty ?? ''} onChange={(e) => set({ fixedQty: numOf(e.target.value) })} /></F>
                </>
              )}
              {blocks.includes('pack') && (
                <>
                  <F label={t('Quantité par emballage', 'Quantity per package')}><input className="input" inputMode="decimal" value={p.packQty ?? ''} onChange={(e) => set({ packQty: numOf(e.target.value) })} /></F>
                  <F label=" "><select className="select" value={p.packUnit ?? 'Carton'} onChange={(e) => set({ packUnit: e.target.value })}>{PACK_UNITS.map((x) => <option key={x}>{x}</option>)}</select></F>
                  <F label={t('Jeu de', 'Set of')}><input className="input" inputMode="numeric" value={p.setOf ?? 1} onChange={(e) => set({ setOf: numOf(e.target.value) })} /></F>
                  <label className="pw-check"><input type="checkbox" checked={!!p.autoRound} onChange={(e) => set({ autoRound: e.target.checked })} /> {t('Arrondissement automatique', 'Automatic rounding')}<span title={t('Les commandes sont arrondies à un nombre entier d’emballages.', 'Orders are rounded up to whole packages.')} className="pw-i"><Info size={12} aria-hidden="true" /></span></label>
                </>
              )}
            </div>
            <div className="pw-grid pw-grid2">
              <F label="Notes"><textarea className="input pw-notes" value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></F>
              <div className="pw-f">
                <span className="pw-l">{t('Fiche technique', 'Technical sheet')}</span>
                <input ref={fileRef} type="file" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*" onChange={(e) => void addFiles(e.target.files)} />
                <button type="button" className="pw-drop" disabled={busy} onClick={() => fileRef.current?.click()} aria-label={t('Joindre une fiche technique', 'Attach a technical sheet')}><Download size={22} aria-hidden="true" />{(p.specFiles ?? []).map((f) => (
                  <span key={f.id} className="att-chip" onClick={(e) => e.stopPropagation()}><a href={fileUrl(f.id)} target="_blank" rel="noreferrer">{f.name}</a><span role="button" tabIndex={0} aria-label={t('Retirer', 'Remove')} onClick={() => set({ specFiles: (p.specFiles ?? []).filter((x) => x.id !== f.id) })}><X size={12} /></span></span>
                ))}</button>
              </div>
            </div>
          </section>

          <section className="pw-card">
            <div className="pw-tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'details'} className={tab === 'details' ? 'on' : ''} onClick={() => setTab('details')}>{t('Détails', 'Details')}</button>
              <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>{t('Historique de commande', 'Order history')}</button>
            </div>
            {tab === 'details' ? (
              <div className="pw-pane">
                <div className="pw-sup-head">
                  <h4>{t('Fournisseurs', 'Suppliers')}</h4><span>{t('Unité d’achat', 'Purchase unit')}</span><span>{t('Coûtant', 'Cost')}</span>
                  <button type="button" className="pw-add" onClick={() => set({ suppliers: [...suppliers, { id: uid('s_'), name: '', unit: PURCHASE_UNITS[0], cost: 0 }] })}><Plus size={14} aria-hidden="true" /> {t('Ajouter', 'Add')}</button>
                </div>
                <datalist id="pw-vendors">{vendors.map((v) => <option key={v.no} value={v.name} />)}</datalist>
                <div className="pw-sups">
                  {suppliers.map((s, i) => (
                    <div key={s.id} className="pw-sup">
                      <button type="button" className={`pw-star${i === 0 ? ' on' : ''}`} title={i === 0 ? t('Fournisseur préféré', 'Preferred supplier') : t('Choisir comme fournisseur préféré', 'Make preferred')} aria-label={t('Fournisseur préféré', 'Preferred supplier')} onClick={() => set({ suppliers: [s, ...suppliers.filter((x) => x.id !== s.id)] })}><Star size={14} aria-hidden="true" /></button>
                      <input className="input" list="pw-vendors" value={s.name} placeholder={t('Fournisseur', 'Supplier')} onChange={(e) => setSup(s.id, { name: e.target.value })} />
                      <select className="select" value={s.unit} onChange={(e) => setSup(s.id, { unit: e.target.value })}>{PURCHASE_UNITS.map((u) => <option key={u}>{u}</option>)}</select>
                      <input className="input num" inputMode="decimal" value={s.cost || ''} placeholder="0,00" onChange={(e) => setSup(s.id, { cost: numOf(e.target.value) ?? 0 })} />
                      <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer', 'Remove')} onClick={() => set({ suppliers: suppliers.filter((x) => x.id !== s.id) })}><X size={14} /></button>
                    </div>
                  ))}
                  {!suppliers.length && <div className="pw-sup-empty">{t('Aucun fournisseur : cliquez sur Ajouter.', 'No supplier: click Add.')}</div>}
                </div>

                <div className="pw-calc">
                  <F label={t('Unité de vente', 'Sale unit')}><select className="select pw-req" value={p.saleUnit ?? ''} onChange={(e) => set({ saleUnit: e.target.value })}><option value="" />{SALE_UNITS.map((u) => <option key={u}>{u}</option>)}</select></F>
                  <div className="pw-f"><span className="pw-l">{t('Nombre d’utilisation(s)', 'Number of uses')}</span><strong className="pw-static">{uses}</strong></div>
                  <div className="pw-f"><span className="pw-l">{t('Inventaire BC', 'BC inventory')}</span><strong className="pw-static">{bcStock === null ? '—' : fmtNum(bcStock, 0)}</strong></div>
                  <div className="pw-f"><span className="pw-l">{t('Coûtant (CAD)', 'Cost (CAD)')}<span className="pw-i" title={t('Coût du fournisseur préféré (le premier de la liste, avec l’étoile).', 'Cost of the preferred supplier (the first of the list, with the star).')}><Info size={12} aria-hidden="true" /></span></span><strong className="pw-static">{cost > 0 ? fmtMoney(cost) : '—'}</strong></div>
                  <F label={t('Marge de profit prédéfinie', 'Preset profit margin')} tip={t('Marge sur le prix de vente : vendant = coûtant ÷ (1 − marge).', 'Margin on the selling price: selling = cost ÷ (1 − margin).')}>
                    <span className="pw-pct"><input className="input num" inputMode="decimal" value={margin} onChange={(e) => set({ marginPct: numOf(e.target.value) })} /><i>%</i></span>
                  </F>
                  <div className="pw-f"><span className="pw-l">{t('Vendant (CAD)', 'Selling (CAD)')}</span><strong className="pw-static">{sell > 0 ? fmtMoney(sell) : '—'}</strong></div>
                  <F label={t('Code GL Achat', 'Purchase GL code')}><input className="input" value={p.glPurchase ?? ''} onChange={(e) => set({ glPurchase: e.target.value })} /></F>
                </div>
              </div>
            ) : (
              <div className="pw-pane">
                {history.length === 0 ? <p className="small muted">{t('Aucune commande pour ce produit.', 'No order for this product.')}</p> : (
                  <table className="table">
                    <thead><tr><th>Date</th><th>{t('Commande', 'Order')}</th><th>{t('Fournisseur', 'Supplier')}</th><th className="num">{t('Qté', 'Qty')}</th><th className="num">{t('Prix', 'Price')}</th><th /></tr></thead>
                    <tbody>{history.map((h, i) => <tr key={i}><td>{fmtDate(h.date.slice(0, 10))}</td><td className="mono">{h.no}</td><td>{h.supplier}</td><td className="num">{fmtNum(h.qty, 0)}</td><td className="num">{fmtMoney(h.price)}</td><td className="faint small">{h.src}</td></tr>)}</tbody>
                  </table>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </Modal>
  );
}
