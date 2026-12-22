import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Box, Copy, Factory, FilePenLine, GripVertical, Handshake, Layers, Paperclip, Plus, SlidersHorizontal, Trash2, Truck, X } from 'lucide-react';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { fileUrl } from '@/modules/sales/stores';
import { uploadEstimateFile } from '../ai';
import { estOperations, estPresses, materials } from '../stores';
import { bcVendors } from '@/modules/accounting/stores';
import { ensureCatalogs } from '../items';
import { calcUps, componentUps, stampUps, stampedComponents } from '../ups';
import { compQty, opRatesFromDef, opSell, sellOf, opUnits, opAutoQty, opCost, opHours, opLabour, opMaterial, opQtyFromDef, opTotalQty, packCost, packCount, packLabourCost, packMaterialCost, shipCost } from '../extras';
import { SHIP_METHODS } from '../catalogSeeds';
import { PROOF_TYPES, fmtHours, parseHours, prepressTotals, proofKind, proofSell } from '../prepress';
import { componentPrint } from '../componentPrint';
import { useEstSettings } from '../ui';
import { Field } from './ClientForm';
import { MaterialPicker } from './MaterialPicker';
import { FilePreview } from './bits';
import { BcVendorInput } from '@/components/BcCombo';
import { DestinationPicker, OperationPicker, ProductPicker, UNIT_LABEL } from './pickers';
import type { AttachedFile, EstimateItem, ItemComponent, ItemOperation, ItemPackaging, ItemShipment, OpKind, OperationDef, PrepressProof, ProductDef } from '../types';

export const blankComponent = (name = ''): ItemComponent => ({
  id: uid('cmp_'),
  name,
  finished: { h: 0, w: 0, d: 0 },
  open: { h: 0, w: 0 },
  printProcess: 'digital',
  bleed: true,
  bleedIn: 0.125,
  forms: 1,
  pagesPerForm: 2,
  booklet: false,
  cover: false,
  lots: 1,
  sets: 1,
  printSize: { h: 0, w: 0 },
  ups: 1,
  difficulty: 'easy',
  inksFront: 4,
  inksBack: 0,
  prepress: { proof: 'digital', artworkReady: true, hours: 0, notes: '' },
  operations: [],
  packaging: [],
});

const toOperation = (d: OperationDef): ItemOperation => ({
  id: uid('io_'), defId: d.id, name: d.name, family: d.family, kind: d.kind, unit: d.unit, ...opRatesFromDef(d), setup: d.setup, supplier: d.supplier, minCost: d.minCost, amount: 1, ...opQtyFromDef(d),
});
const toPackaging = (p: ProductDef): ItemPackaging => ({
  id: uid('ip_'), productId: p.id, code: p.code, category: p.category, description: p.description, unitCost: p.unitCost, perPackage: 1,
});

export { calcUps, componentUps };

const num = (v: string) => (v === '' ? 0 : +v);

/* ---------------------------------------------------------------- editors */

/** Reordering of a list by drag and drop, or with the arrow keys on the row's handle. `shownIds` is the order on screen (a filtered list moves inside the whole one). */
function useReorder<T extends { id: string }>(value: T[], onChange: (v: T[]) => void, shownIds: string[], editable: boolean) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const move = (id: string, targetId: string) => {
    const from = value.findIndex((x) => x.id === id);
    const to = value.findIndex((x) => x.id === targetId);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...value];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    onChange(next);
  };
  const nudge = (id: string, dir: -1 | 1) => {
    const i = shownIds.indexOf(id);
    const target = shownIds[i + dir];
    if (i >= 0 && target) move(id, target);
  };
  /** Props for a row: dragging, the drop line (above or below, by direction) and the handle. */
  const row = (id: string) => {
    const from = dragId ? value.findIndex((x) => x.id === dragId) : -1;
    const to = value.findIndex((x) => x.id === id);
    const marked = editable && dragId && overId === id && dragId !== id;
    return {
      className: `${dragId === id ? 'prod-dragging' : ''} ${marked ? (from < to ? 'prod-over-below' : 'prod-over-above') : ''}`,
      draggable: editable,
      onDragStart: (e: React.DragEvent) => {
        setDragId(id);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', id);
      },
      onDragOver: (e: React.DragEvent) => {
        if (!dragId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (overId !== id) setOverId(id);
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        if (dragId) move(dragId, id);
        setDragId(null);
        setOverId(null);
      },
      onDragEnd: () => {
        setDragId(null);
        setOverId(null);
      },
    };
  };
  const grip = (id: string, label: string) =>
    editable ? (
      <button
        type="button"
        className="prod-grip"
        aria-label={label}
        title={label}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            nudge(id, e.key === 'ArrowUp' ? -1 : 1);
            const btn = e.currentTarget;
            requestAnimationFrame(() => btn.isConnected && btn.focus());
          }
        }}
      >
        <GripVertical size={16} />
      </button>
    ) : null;
  return { row, grip };
}

/** The operations of a component or of the whole item, each with how much of it is used (hours, times per piece…). */
export function OperationsEditor({ value, onChange, qty, editable = true, pickRequest = 0, hideAdd = false, onlyKind, emptyText, compact, component, quantities, qtyOf }: { value: ItemOperation[]; onChange: (v: ItemOperation[]) => void; qty: number; editable?: boolean; /** Goes up by one each time the card header's Add button is pressed. */ pickRequest?: number; hideAdd?: boolean; /** Lists, and offers, one kind of operation only. */ onlyKind?: OpKind; emptyText?: string; /** Plain list: name, a hand icon for subcontracting, the cost. */ compact?: boolean; /** The component the operations belong to: shown on the operation sheet. */ component?: ItemComponent; /** Every quantity of the item, and how the operation's quantity follows each (component share): the operation sheet shows all of them. */ quantities?: number[]; qtyOf?: (itemQty: number) => number }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (pickRequest > 0) setPicking(true);
  }, [pickRequest]);
  const [editId, setEditId] = useState<string | null>(null);
  const patch = (id: string, p: Partial<ItemOperation>) => onChange(value.map((o) => (o.id === id ? { ...o, ...p } : o)));
  const editing = value.find((o) => o.id === editId);
  const shown = onlyKind ? value.filter((o) => o.kind === onlyKind) : value;
  const reorder = useReorder(value, onChange, shown.map((o) => o.id), editable);
  return (
    <div>
      {shown.length === 0 && <div className="prod-empty">{emptyText ?? t('Aucune opération.', 'No operation.')}</div>}
      {compact && shown.length > 0 && (
        <div className={`prod-row ops-colhead ops-cols ${editable ? '' : 'ro'}`} aria-hidden="true">
          {editable && <span />}
          <span />
          <span className="num">{t('Qté', 'Qty')}</span><span className="num">{t('Perte', 'Waste')}</span><span className="num">{t('Vitesse', 'Speed')}</span><span className="num">{t('Employés', 'Crew')}</span><span className="num">{t('Coûtant', 'Cost')}</span><span className="num">{t('Marge', 'Margin')}</span><span className="num">{t('Vendant', 'Sell')}</span>
          <span /><span />
        </div>
      )}
      {shown.map((o) => {
        const hours = opHours(o, qty);
        return (
          <div key={o.id} {...reorder.row(o.id)} className={`prod-row prod-lined ${compact ? `ops-cols ${editable ? '' : 'ro'}` : ''} ${reorder.row(o.id).className}`} style={compact ? undefined : { gridTemplateColumns: editable ? '20px minmax(0,1fr) auto auto auto' : 'minmax(0,1fr) auto auto auto' }}>
            {reorder.grip(o.id, t('Glisser pour changer l’ordre (ou flèches haut / bas)', 'Drag to reorder (or up / down arrows)'))}
            <div
              className={editable ? 'prod-open' : undefined}
              role={editable ? 'button' : undefined}
              tabIndex={editable ? 0 : undefined}
              title={editable ? t('Ouvrir pour saisir le taux, la mise en route, l’unité…', 'Open to enter rate, set-up, unit…') : undefined}
              onClick={editable ? () => setEditId(o.id) : undefined}
              onKeyDown={editable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditId(o.id); } } : undefined}
            >
              {compact && <span className="op-sub" title={o.kind === 'external' ? t('Sous-traitance', 'Subcontracting') : undefined}>{o.kind === 'external' && <Handshake size={16} />}</span>}
              <strong>{o.name}</strong>{!compact && <> <span className={`badge ${o.kind === 'external' ? 'badge-warn' : ''}`}>{o.kind === 'external' ? t('Externe', 'External') : t('Interne', 'Internal')}</span></>}
              <div className="faint small" hidden={compact}>
                {o.family}{o.supplier ? ` · ${o.supplier}` : ''} · {fmtMoney(o.rate)} / {t(UNIT_LABEL[o.unit])}{o.setup ? ` + ${fmtMoney(o.setup)}` : ''} ·{' '}
                {hours !== null ? `${Math.round(hours * 100) / 100} ${t('h', 'h')}` : `${o.amount} ${o.unit === 'hour' ? t('h', 'h') : o.unit === 'flat' ? t('×', '×') : o.unit === 'thousand' ? t('/ 1 000', '/ 1,000') : t('/ pièce', '/ piece')}`}
              </div>
            </div>
            {compact && (
              <>
                <span className="num">{fmtNum(opTotalQty(o, qty), 2)}</span>
                <span className="num">{o.waste ? fmtNum(o.waste, 2) : '—'}</span>
                <span className="num">{o.speed ? `${fmtNum(o.speed, 2)}/h` : '—'}</span>
                <span className="num">{o.crew ?? '—'}</span>
              </>
            )}
            <strong className="num">{fmtMoney(opCost(o, qty))}</strong>
            {compact && <span className="num ops-margin">{opMarginPct(o, qty)}</span>}
            {compact && <strong className="num">{fmtMoney(opSell(o, qty))}</strong>}
            {editable ? (
              <button className="prod-ico" type="button" aria-label={t('Ouvrir la fiche de l’opération', 'Open the operation sheet')} title={t('Ouvrir la fiche de l’opération', 'Open the operation sheet')} onClick={() => setEditId(o.id)}>
                <SlidersHorizontal size={18} />
              </button>
            ) : (
              <span />
            )}
            {editable ? (
              <button className="btn btn-ghost btn-sm" type="button" aria-label={t('Retirer', 'Remove')} onClick={() => onChange(value.filter((x) => x.id !== o.id))}><X size={14} /></button>
            ) : (
              <span />
            )}
          </div>
        );
      })}
      {editable && !hideAdd && (
        <button className="btn btn-sm" type="button" style={{ marginTop: 10 }} onClick={() => setPicking(true)}>
          <Plus size={14} /> {t('Ajouter une opération', 'Add an operation')}
        </button>
      )}
      <OperationPicker open={picking} onlyKind={onlyKind} onClose={() => setPicking(false)} onPick={(d) => { const op = toOperation(d); onChange([...value, op]); setPicking(false); setEditId(op.id); }} />
      {editing && <OperationModal op={editing} qty={qty} quantities={quantities} qtyOf={qtyOf} component={component} onClose={() => setEditId(null)} onRemove={editable ? () => { onChange(value.filter((x) => x.id !== editing.id)); setEditId(null); } : undefined} onSave={(p) => { patch(editing.id, p); setEditId(null); }} onChange={editable ? (p) => patch(editing.id, p) : undefined} />}
    </div>
  );
}

/** What the item (or a component) is packed in. */
export function PackagingEditor({ value, onChange, qty, editable = true, pickRequest = 0, hideAdd = false }: { value: ItemPackaging[]; onChange: (v: ItemPackaging[]) => void; qty: number; editable?: boolean; pickRequest?: number; hideAdd?: boolean }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (pickRequest > 0) setPicking(true);
  }, [pickRequest]);
  const [editId, setEditId] = useState<string | null>(null);
  const patch = (id: string, p: Partial<ItemPackaging>) => onChange(value.map((o) => (o.id === id ? { ...o, ...p } : o)));
  const editing = value.find((o) => o.id === editId);
  const reorder = useReorder(value, onChange, value.map((o) => o.id), editable);
  return (
    <div>
      {value.length === 0 && <div className="prod-empty">{t('Aucun emballage.', 'No packaging.')}</div>}
      {value.map((p) => (
        <div key={p.id} {...reorder.row(p.id)} className={`prod-row prod-lined ${reorder.row(p.id).className}`} style={{ gridTemplateColumns: editable ? '20px minmax(0,1fr) auto auto' : 'minmax(0,1fr) auto auto' }}>
          {reorder.grip(p.id, t('Glisser pour changer l’ordre (ou flèches haut / bas)', 'Drag to reorder (or up / down arrows)'))}
          <div
            className={editable ? 'prod-open' : undefined}
            role={editable ? 'button' : undefined}
            tabIndex={editable ? 0 : undefined}
            title={editable ? t('Ouvrir pour modifier l’emballage', 'Open to edit the packaging') : undefined}
            onClick={editable ? () => setEditId(p.id) : undefined}
            onKeyDown={editable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditId(p.id); } } : undefined}
          >
            <strong className="mono">{p.code}</strong> <span>{p.description}</span> <span className="faint small">{p.category}</span>
            <div className="faint small">{fmtNum(Math.ceil(qty / Math.max(1, p.perPackage)))} {t('emballage(s)', 'package(s)')} × {fmtMoney(p.unitCost)} · {fmtNum(p.perPackage)} {t('pièces / emb.', 'pieces / pkg')}</div>
          </div>
          <strong className="num">{fmtMoney(packCost(p, qty))}</strong>
          {editable ? (
            <button className="btn btn-ghost btn-sm" type="button" aria-label={t('Retirer', 'Remove')} onClick={() => onChange(value.filter((x) => x.id !== p.id))}><X size={14} /></button>
          ) : (
            <span />
          )}
        </div>
      ))}
      {editable && !hideAdd && (
        <button className="btn btn-sm" type="button" style={{ marginTop: 10 }} onClick={() => setPicking(true)}>
          <Plus size={14} /> {t('Ajouter un emballage', 'Add packaging')}
        </button>
      )}
      <ProductPicker open={picking} onClose={() => setPicking(false)} onPick={(p) => { const pk = toPackaging(p); onChange([...value, pk]); setPicking(false); setEditId(pk.id); }} />
      {editing && <PackagingModal pack={editing} qty={qty} onClose={() => setEditId(null)} onSave={(p) => { patch(editing.id, p); setEditId(null); }} />}
    </div>
  );
}

/* ---------------------------------------------------------------- operation and packaging sheets */

/** One operation of an item: every number the price uses, editable for this item only (the catalog is not changed). */
/** Units of the material of an operation. "forfait" is a flat charge: the quantity is 1 whatever the item quantity. */
const MAT_UNITS = ['unité', 'forfait', 'feuille', 'pi²', 'm²', 'pi', 'm', 'lb', 'kg', 'L', 'rouleau', 'boîte', 'heure'];

function OperationModal({ op, qty: qtyProp, quantities, qtyOf, component, onSave, onChange, onRemove, onClose }: { op: ItemOperation; qty: number; quantities?: number[]; qtyOf?: (itemQty: number) => number; component?: ItemComponent; onSave: (p: Partial<ItemOperation>) => void; onChange?: (p: Partial<ItemOperation>) => void; onRemove?: () => void; onClose: () => void }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { rows: mats } = useCollection(materials);
  const { rows: vendors } = useCollection(bcVendors);
  const { rows: catalogOps } = useCollection(estOperations);
  const [d0, setD] = useState<ItemOperation>(op);
  const d = useMemo<ItemOperation>(() => (component ? { ...d0, ups: componentUps(component) } : d0), [d0, component]);
  const ext = d.kind === 'external';
  const build = (): Partial<ItemOperation> => ({
                name: d.name.trim() || op.name,
                kind: d.kind,
                supplier: d.supplier?.trim() || undefined,
                unit: d.unit,
                rate: d.rate,
                setup: d.setup,
                amount: d.amount,
                notes: d.notes?.trim() || undefined,
                units: d.units || undefined,
                basis: d.basis === 'sheets' ? 'sheets' : undefined,
                waste: d.waste || undefined,
                qtyOp: d.qtyOp,
                qtyFactor: d.qtyFactor,
                qtyOverride: d.qtyOverride,
                matQtyOverride: d.matQtyOverride,
                speed: d.speed || undefined,
                speedUnit: d.speedUnit,
                efficiency: d.efficiency,
                crew: d.crew || undefined,
                makeReadyMin: d.makeReadyMin || undefined,
                hoursOverride: editTime ? d.hoursOverride : undefined,
                pressH: d.pressH || undefined,
                pressW: d.pressW || undefined,
                materialId: d.materialId,
                matName: d.matName,
                matOp: d.matOp,
                matFactor: d.matFactor,
                matUnitCost: d.matUnitCost,
                matUnit: d.matUnit?.trim() || undefined,
                miscDesc: d.miscDesc?.trim() || undefined,
                miscCost: d.miscCost || undefined,
                minCost: d.minCost || undefined,
                transport: d.transport || undefined,
                subRef: d.subRef?.trim() || undefined,
                marginPct: d.marginPct,
                sellOverride: d.sellOverride,
              });
  // What is typed is kept at once, without closing the window.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    if (!onChange) return;
    const h = setTimeout(() => onChange(build()), 400);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d0]);
  // Every quantity of the item: pick one to see the sheet for it (the values typed here are the same for all).
  const qList = quantities && quantities.length > 1 ? quantities : [];
  const toQty = (q: number) => (qtyOf ? qtyOf(q) : q);
  const [viewQ, setViewQ] = useState<number>(() => qList.find((q) => toQty(q) === qtyProp) ?? qList[0] ?? 0);
  const qty = qList.length ? toQty(viewQ) : qtyProp;
  const [editTime, setEditTime] = useState(op.hoursOverride !== undefined);
  const set = (p: Partial<ItemOperation>) => setD((x) => ({ ...x, ...p }));
  const hoursNow = opHours(d, qty);
  const per = d.unit === 'hour' ? t('heures', 'hours') : d.unit === 'flat' ? t('fois', 'times') : d.unit === 'thousand' ? t('par 1 000 pièces', 'per 1,000 pieces') : t('par pièce', 'per piece');
  const margin = d.marginPct ?? 35;
  const labour = opLabour(d, qty);
  const labourSell = d.sellOverride ?? sellOf(labour, margin);
  const mat = opMaterial(d, qty);
  const matDefault = mats.find((m) => m.id === d.materialId);
  const matCostOver = !!matDefault && d.matUnitCost !== undefined && d.matUnitCost !== (matDefault.bcUnitCost ?? matDefault.costPerM2);
  const matSell = sellOf(mat.cost, margin);
  const misc = d.miscCost ?? 0;
  const miscSell = sellOf(misc, margin);
  const trans = ext ? d.transport ?? 0 : 0;
  const otherCost = (ext ? 0 : mat.cost) + misc + trans;
  const otherSell = (ext ? 0 : matSell) + miscSell + sellOf(trans, margin);
  const totalCost = labour + otherCost;
  const totalSell = labourSell + otherSell;
  const inch = (v: number) => (v ? `${fmtNum(v, 3)}"` : '—');
  const pickMaterial = (id: string) => {
    const m = mats.find((x) => x.id === id);
    set(m ? { materialId: m.id, matName: m.name, matUnitCost: m.bcUnitCost ?? m.costPerM2, matUnit: d.matUnit || t('unité', 'unit') } : { materialId: undefined, matName: undefined });
  };
  const title = component ? `${t('Composante', 'Component')} ${component.name} - ${d.name || ''}` : `${t('Opération', 'Operation')} · ${d.name || ''}`;
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={title}
      footer={
        <>
          {onRemove && <button className="btn btn-danger" onClick={onRemove}><Trash2 size={15} /> {t('Supprimer', 'Delete')}</button>}
          <span className="spacer" />
          <button
            className="btn btn-primary"
            onClick={() => onSave(build())}
          >
            {t('Terminé', 'Done')}
          </button>
        </>
      }
    >
      <div className="opx">
        <div className="opx-top">
          <section className="csh-card opx-head">
            <input className="opx-name" autoFocus value={d.name} onChange={(e) => set({ name: e.target.value })} aria-label={t('Nom', 'Name')} />
            {!ext && <label className="opx-notes"><span>{t('Notes', 'Notes')}</span><textarea className="textarea" rows={2} value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></label>}
            {ext && (
              <div className="opx-ext-head">
                <label><span>{t('Fournisseur', 'Supplier')}</span>
                  <BcVendorInput value={d.supplier ?? ''} onChange={(supplier) => set({ supplier })} extra={vendors.map((x) => x.name)} />
                </label>
                <label><span>{t('Notes', 'Notes')}</span><input className="input" value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></label>
                <label><span>{t('Sous-traitance #', 'Subcontract #')}</span><input className="input" value={d.subRef ?? ''} placeholder={t('Réf. ou bon d’achat', 'Ref. or purchase order')} onChange={(e) => set({ subRef: e.target.value })} /></label>
              </div>
            )}
            {!ext && <div className="opx-mat">
              <div className="opx-mat-top"><span>{t('Matériel relié à cette opération', 'Material linked to this operation')}</span>{mats.find((m) => m.id === d.materialId)?.code && <span className="csh-code">{mats.find((m) => m.id === d.materialId)?.code}</span>}</div>
              <MaterialPicker value={d.materialId ?? ''} options={mats} categories={['carton', 'corrugated', 'rigid', 'plastic']} onChange={pickMaterial} />
            </div>}
          </section>
          {component && (
            <aside className="csh-card opx-comp">
              <h3>{t('Composante visée', 'Target component')}</h3>
              <dl>
                <div><dt>{t('F. fini', 'Finished')} :</dt><dd>{inch(component.finished.h)} X {inch(component.finished.w)}</dd></div>
                <div><dt>{t('F. ouvert', 'Open')} :</dt><dd>{inch(component.open.h)} X {inch(component.open.w)}</dd></div>
                <div><dt>{t('F. imp.', 'Print')} :</dt><dd>{inch(component.printSize.h)} x {inch(component.printSize.w)}</dd></div>
                <div><dt>{t('Nb ups', 'Ups')} :</dt><dd>{componentUps(component)}</dd></div>
              </dl>
            </aside>
          )}
        </div>

        <div className="opx-pick">
          <span>{qList.length ? t('Choisir la quantité de l’item à voir', 'Pick the item quantity to see') : t('Quantité de l’item', 'Item quantity')}</span>
          {qList.length ? (
            qList.map((q) => (
              <button key={q} type="button" className={`opx-q ${q === viewQ ? 'on' : ''}`} onClick={() => setViewQ(q)}>{fmtNum(q)}</button>
            ))
          ) : (
            <strong>{fmtNum(qty)}</strong>
          )}
        </div>

        {ext ? (
        <section className="csh-card opx-sheet">
          <div className="opx-grid">
            <div className="opx-main">
              <div className="opx-row">
                <label><span>{t('Quantité base', 'Base qty')}</span><input className="input num opx-blue" type="number" min={0} value={d.units ?? ''} placeholder={fmtNum(qty)} onChange={(e) => set({ units: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label><span>{t('Perte requise (unités)', 'Waste (units)')}</span><input className="input num" type="number" min={0} value={d.waste ?? ''} onChange={(e) => set({ waste: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label className="opx-s"><span>{t('Opérateur', 'Operator')}</span>
                  <select className="select" value={d.qtyOp ?? ''} onChange={(e) => set({ qtyOp: (e.target.value || undefined) as ItemOperation['qtyOp'] })}>
                    <option value="">—</option><option value="x">X</option><option value="/">/</option><option value="+">+</option>
                  </select>
                </label>
                <label><span>{t('Facteur', 'Factor')}</span><input className="input num" type="number" min={0} step="0.01" value={d.qtyFactor ?? ''} onChange={(e) => set({ qtyFactor: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <div className="opx-ro"><span>{t('Total', 'Total')}</span><AutoNum wide step="0.01" label={t('Quantité totale de l’opération', 'Total quantity of the operation')} value={d.qtyOverride} auto={Math.round(opAutoQty(d, qty) * 100) / 100} onChange={(n) => set({ qtyOverride: n })} /></div>
              </div>
              <div className="opx-sep" />
              <h4 className="opx-h">{t('Opération externe', 'External operation')}</h4>
              <div className="opx-row">
                <label><span>{t('Frais min.', 'Min. charge')}</span><input className="input num opx-blue" type="number" min={0} step="0.01" value={d.minCost ?? ''} placeholder="0 $" onChange={(e) => set({ minCost: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label><span>{t('Mise en train', 'Set-up')}</span><input className="input num" type="number" min={0} step="0.01" value={d.setup || ''} onChange={(e) => set({ setup: num(e.target.value) })} /></label>
                <label><span>{t('Coûtant', 'Cost')}</span><input className="input num opx-blue" type="number" min={0} step="0.0001" value={d.rate || ''} onChange={(e) => set({ rate: num(e.target.value) })} /></label>
                <label><span>{t('Unité', 'Unit')}</span>
                  <select className="select" value={d.unit} onChange={(e) => set({ unit: e.target.value as ItemOperation['unit'] })}>
                    <option value="flat">{t('total', 'total')}</option><option value="unit">{t('unité', 'unit')}</option><option value="thousand">{t('mille', 'thousand')}</option><option value="hour">{t('heure', 'hour')}</option>
                  </select>
                </label>
                {d.unit === 'hour' && <label><span>{t('Heures', 'Hours')}</span><input className="input num" type="number" min={0} step="0.25" value={d.amount || ''} onChange={(e) => set({ amount: num(e.target.value) })} /></label>}
                <label><span>{t('Autre coût', 'Other cost')}</span><input className="input num" type="number" min={0} step="0.01" value={d.miscCost ?? ''} onChange={(e) => set({ miscCost: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label><span>{t('Transport', 'Transport')}</span><input className="input num" type="number" min={0} step="0.01" value={d.transport ?? ''} onChange={(e) => set({ transport: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label><span>{t('Marge', 'Margin')}</span><span className="csh-auto"><input className="input num" type="number" min={0} max={90} step="0.1" value={margin} onChange={(e) => set({ marginPct: e.target.value === '' ? undefined : num(e.target.value) })} /><span className="faint small">%</span></span></label>
              </div>
              {d.miscCost ? <label className="opx-misc-d"><span>{t('Description de l’autre coût', 'Other cost description')}</span><input className="input" value={d.miscDesc ?? ''} onChange={(e) => set({ miscDesc: e.target.value })} /></label> : null}
            </div>
            <div className="opx-side">
              <div className="opx-money opx-money-h"><span>{t('Coûtant', 'Cost')}</span><span>{t('Vendant', 'Sell')}</span></div>
              <div className="opx-money"><strong>{fmtMoney(labour)}</strong>
                <input className="input num" type="number" min={0} step="0.01" aria-label={t('Vendant de l’opération', 'Selling price of the operation')} value={Math.round(labourSell * 100) / 100} onChange={(e) => set({ sellOverride: e.target.value === '' ? undefined : num(e.target.value) })} />
              </div>
              <div className="opx-money opx-gap"><strong>{fmtMoney(otherCost)}</strong><strong>{fmtMoney(otherSell)}</strong></div>
              <div className="opx-money opx-total"><strong>{fmtMoney(totalCost)}</strong><strong>{fmtMoney(totalSell)}</strong></div>
            </div>
          </div>
        </section>
        ) : (
        <section className="csh-card opx-sheet">
          <div className="opx-grid">
            <div className="opx-main">
              <div className="opx-row">
                <label><span>{t('Base', 'Basis')}</span>
                  <select className="select" value={d.basis ?? 'finished'} onChange={(e) => set({ basis: e.target.value === 'sheets' ? 'sheets' : 'finished' })} title={component ? t(`Feuilles de presse : quantité ÷ ${componentUps(component)} ups`, `Press sheets: quantity ÷ ${componentUps(component)} ups`) : undefined}>
                    <option value="finished">{t('Pièces', 'Pieces')}</option>
                    <option value="sheets">{t('Feuilles', 'Sheets')}</option>
                  </select>
                </label>
                <label><span>{t('Unité', 'Unit')}</span><input className="input num" type="number" min={0} value={d.units ?? ''} placeholder={fmtNum(opUnits(d, qty))} onChange={(e) => set({ units: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label><span>{t('Perte requise', 'Waste')}</span><input className="input num opx-blue" type="number" min={0} value={d.waste ?? ''} onChange={(e) => set({ waste: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label className="opx-s"><span>{t('Opér.', 'Op.')}</span>
                  <select className="select" value={d.qtyOp ?? ''} onChange={(e) => set({ qtyOp: (e.target.value || undefined) as ItemOperation['qtyOp'] })}>
                    <option value="">—</option><option value="x">X</option><option value="/">/</option><option value="+">+</option>
                  </select>
                </label>
                <label><span>{t('Facteur', 'Factor')}</span><input className="input num" type="number" min={0} step="0.01" value={d.qtyFactor ?? ''} onChange={(e) => set({ qtyFactor: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <div className="opx-ro"><span>{t('Qté totale', 'Total qty')}</span><AutoNum wide step="0.01" label={t('Quantité totale de l’opération', 'Total quantity of the operation')} value={d.qtyOverride} auto={Math.round(opAutoQty(d, qty) * 100) / 100} onChange={(n) => set({ qtyOverride: n })} /></div>
                <label><span>{t('Vitesse unité/h.', 'Speed unit/h')}</span><input className="input num" type="number" min={0} step="0.1" value={d.speed ?? ''} onChange={(e) => set({ speed: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label><span>{t('Vitesse efficace', 'Efficiency')}</span><input className="input num" type="number" min={1} max={200} value={d.efficiency ?? 100} onChange={(e) => set({ efficiency: num(e.target.value) || 100 })} /></label>
                <label><span>{t('Aide(s) requis', 'Helpers')}</span><input className="input num" type="number" min={0} value={d.crew ?? ''} onChange={(e) => set({ crew: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <div className="opx-ro">
                  <span>{t('Temps total', 'Total time')} <button type="button" className="opx-pen" aria-label={t('Saisir le temps à la main', 'Type the time by hand')} title={t('Saisir le temps à la main', 'Type the time by hand')} onClick={() => { setEditTime((v) => !v); if (editTime) set({ hoursOverride: undefined }); else set({ hoursOverride: hoursNow ?? 0 }); }}><FilePenLine size={15} /></button></span>
                  {editTime ? <TimeBox label={t('Temps total', 'Total time')} value={d.hoursOverride ?? 0} onChange={(h) => set({ hoursOverride: h })} /> : <strong>{hoursNow === null ? '—' : fmtHM(hoursNow * 60)}</strong>}
                </div>
                <div className="opx-press"><span>{t('Format de presse', 'Press size')}</span>
                  <div><input className="input num" type="number" min={0} step="0.01" aria-label={t('Hauteur', 'Height')} value={d.pressH ?? component?.printSize.h ?? ''} onChange={(e) => set({ pressH: e.target.value === '' ? undefined : num(e.target.value) })} /><input className="input num" type="number" min={0} step="0.01" aria-label={t('Largeur', 'Width')} value={d.pressW ?? component?.printSize.w ?? ''} onChange={(e) => set({ pressW: e.target.value === '' ? undefined : num(e.target.value) })} /></div>
                </div>
              </div>
              <div className="opx-sep" />
              <h4 className="opx-h">{t('Matériel', 'Material')}</h4>
              <div className="opx-row">
                <div className="opx-ro"><span>{t('Qté base', 'Base qty')}</span><strong>{fmtNum(mat.base, 2)}</strong></div>
                <label className="opx-s"><span>{t('Opér.', 'Op.')}</span>
                  <select className="select" value={d.matOp ?? '/'} onChange={(e) => set({ matOp: e.target.value as ItemOperation['matOp'] })}><option value="x">X</option><option value="/">/</option><option value="+">+</option></select>
                </label>
                <label><span>{t('Facteur', 'Factor')}</span><input className="input num" type="number" min={0} step="0.01" value={d.matFactor ?? ''} onChange={(e) => set({ matFactor: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <div className="opx-ro"><span>{t('Qté totale', 'Total qty')}</span><AutoNum wide step="0.00001" label={t('Quantité totale du matériel', 'Total quantity of the material')} value={d.matQtyOverride} auto={Math.round(mat.auto * 100000) / 100000} onChange={(n) => set({ matQtyOverride: n })} /></div>
                <label><span>{t('Coûtant', 'Cost')}</span><input className={`input num ${matCostOver ? 'csh-over' : ''}`} type="number" min={0} step="0.001" value={d.matUnitCost ?? ''} onChange={(e) => set({ matUnitCost: e.target.value === '' ? undefined : num(e.target.value) })} title={matCostOver ? t('Différent du coût du matériel', 'Different from the material cost') : undefined} /></label>
                <label><span>{t('Unité', 'Unit')}</span>
                  <select className="select" value={d.matUnit ?? 'unité'} onChange={(e) => set({ matUnit: e.target.value })}>
                    {[...MAT_UNITS, ...(d.matUnit && !MAT_UNITS.includes(d.matUnit) ? [d.matUnit] : [])].map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </label>
              </div>
              <div className="opx-row opx-misc">
                <label className="opx-grow"><span>{t('Frais divers', 'Miscellaneous')}</span><input className="input" value={d.miscDesc ?? ''} placeholder={t('Description', 'Description')} onChange={(e) => set({ miscDesc: e.target.value })} /></label>
                <label><span>{t('Coûtant', 'Cost')}</span><input className="input num" type="number" min={0} step="0.01" value={d.miscCost ?? ''} onChange={(e) => set({ miscCost: e.target.value === '' ? undefined : num(e.target.value) })} /></label>
                <label><span>{t('Marge', 'Margin')}</span><span className="csh-auto"><input className="input num" type="number" min={0} max={90} step="0.1" value={margin} onChange={(e) => set({ marginPct: e.target.value === '' ? undefined : num(e.target.value) })} /><span className="faint small">%</span></span></label>
              </div>
            </div>
            <div className="opx-side">
              <div className="opx-money opx-money-h"><span>{t('Coûtant', 'Cost')}</span><span>{t('Vendant', 'Sell')}</span></div>
              <div className="opx-money"><strong>{fmtMoney(labour)}</strong>
                <input className="input num" type="number" min={0} step="0.01" aria-label={t('Vendant de l’opération', 'Selling price of the operation')} value={Math.round(labourSell * 100) / 100} onChange={(e) => set({ sellOverride: e.target.value === '' ? undefined : num(e.target.value) })} />
              </div>
              <div className="opx-money opx-gap"><strong>{fmtMoney(mat.cost)}</strong><strong>{fmtMoney(matSell)}</strong></div>
              <div className="opx-money opx-gap"><strong>{fmtMoney(misc)}</strong><strong>{fmtMoney(miscSell)}</strong></div>
              <div className="opx-money opx-total"><strong>{fmtMoney(totalCost)}</strong><strong>{fmtMoney(totalSell)}</strong></div>
            </div>
          </div>
        </section>
        )}

        {qList.length > 0 && (
          <section className="csh-card opx-all">
            <h4 className="opx-h">{t('Toutes les quantités', 'All quantities')}</h4>
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Quantité de l’item', 'Item quantity')}</th>
                  <th className="num">{t('Qté de l’opération', 'Operation qty')}</th>
                  <th className="num">{t('Qté totale', 'Total qty')}</th>
                  <th className="num">{t('Temps', 'Time')}</th>
                  <th className="num">{t('Coûtant', 'Cost')}</th>
                  <th className="num">{t('Vendant', 'Sell')}</th>
                </tr>
              </thead>
              <tbody>
                {qList.map((q) => {
                  const oq = toQty(q);
                  const cost = opCost(d, oq);
                  const lab = opLabour(d, oq);
                  const sell = d.sellOverride !== undefined ? d.sellOverride + sellOf(cost - lab, margin) : sellOf(cost, margin);
                  const h = opHours(d, oq);
                  return (
                    <tr key={q} className={q === viewQ ? 'opx-all-on' : ''} onClick={() => setViewQ(q)}>
                      <td><strong>{fmtNum(q)}</strong></td>
                      <td className="num">{fmtNum(oq)}</td>
                      <td className="num">{fmtNum(Math.round(opTotalQty(d, oq) * 100) / 100, 2)}</td>
                      <td className="num">{h === null ? '—' : fmtHM(h * 60)}</td>
                      <td className="num">{fmtMoney(cost)}</td>
                      <td className="num"><strong>{fmtMoney(sell)}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        <details className="opx-bill">
          <summary>{t('Type, fournisseur et facturation', 'Type, supplier and billing')}</summary>
          <div className="form-grid" style={{ marginTop: 10 }}>
            <Field label={t('Type', 'Type')}>
              <select className="select" value={d.kind} onChange={(e) => set({ kind: e.target.value as ItemOperation['kind'] })}>
                <option value="internal">{t('Interne (atelier)', 'Internal (shop)')}</option>
                <option value="external">{t('Externe (sous-traitance)', 'External (subcontract)')}</option>
              </select>
            </Field>
            <Field label={t('Fournisseur', 'Supplier')} span={2}>
              <BcVendorInput disabled={d.kind !== 'external'} value={d.supplier ?? ''} onChange={(supplier) => set({ supplier })} extra={vendors.map((x) => x.name)} placeholder={d.kind === 'external' ? t('Sous-traitant (Business Central)…', 'Subcontractor (Business Central)…') : '—'} />
            </Field>
            <Field label={t('Facturée par', 'Charged per')}>
              <select className="select" value={d.unit} onChange={(e) => set({ unit: e.target.value as ItemOperation['unit'] })}>
                {(['hour', 'unit', 'thousand', 'flat'] as const).map((u) => <option key={u} value={u}>{t(UNIT_LABEL[u])}</option>)}
              </select>
            </Field>
            <Field label={t('Taux ($)', 'Rate ($)')}>
              <input className="input num" type="number" min={0} step="0.0001" value={d.rate || ''} onChange={(e) => set({ rate: num(e.target.value) })} />
            </Field>
            <Field label={t('Mise en route ($)', 'Set-up ($)')}>
              <input className="input num" type="number" min={0} step="0.01" value={d.setup || ''} onChange={(e) => set({ setup: num(e.target.value) })} />
            </Field>
            <Field label={t('Mise en route (min)', 'Make-ready (min)')}>
              <input className="input num" type="number" min={0} step="1" value={d.makeReadyMin ?? ''} onChange={(e) => set({ makeReadyMin: e.target.value === '' ? undefined : num(e.target.value) })} />
            </Field>
            <Field label={t('Unité de vitesse', 'Speed unit')}>
              <select className="select" value={d.speedUnit ?? 'unit'} onChange={(e) => set({ speedUnit: e.target.value as ItemOperation['speedUnit'] })}>
                <option value="unit">{t('unités', 'units')}</option><option value="sheet">{t('feuilles', 'sheets')}</option><option value="sqft">pi²</option><option value="m">m</option>
              </select>
            </Field>
            <Field label={`${t('Quantité utilisée', 'Amount used')} (${per})`}>
              <input className="input num" type="number" min={0} step="0.25" disabled={hoursNow !== null} value={hoursNow !== null ? Math.round(hoursNow * 100) / 100 : d.amount || ''} onChange={(e) => set({ amount: num(e.target.value) })} />
            </Field>
          </div>
        </details>
      </div>
      {(() => {
        // An operation added before the catalog's cost rate was used: its "Coûtant" is the selling rate. One click puts the catalog's rates.
        const def = d.defId ? catalogOps.find((x) => x.id === d.defId) : undefined;
        if (!def || ext) return null;
        const r = opRatesFromDef(def);
        if (r.marginPct === undefined || d.rate !== def.rate) return null;
        return (
          <p className="opx-ratefix" role="status">
            {t(`Le catalogue donne un coûtant de ${fmtMoney(r.rate)} /h et un vendant de ${fmtMoney(def.rate)} /h. Cette opération compte ${fmtMoney(d.rate)} /h comme coûtant.`, `The catalog gives a cost of ${fmtMoney(r.rate)} /h and a selling rate of ${fmtMoney(def.rate)} /h. This operation counts ${fmtMoney(d.rate)} /h as its cost.`)}
            <button type="button" className="btn btn-sm" onClick={() => set({ rate: r.rate, marginPct: r.marginPct })}>{t('Appliquer les taux du catalogue', 'Apply the catalog rates')}</button>
          </p>
        );
      })()}
      <p className="faint small" style={{ margin: '8px 0 0' }}>{t('Ces valeurs ne s’appliquent qu’à cet item : le catalogue des opérations n’est pas modifié.', 'These values apply to this item only: the operations catalog is not changed.')}</p>
    </Modal>
  );
}

const fmtHM = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')}`;
const parseHM = (s: string): number => {
  const v = s.trim();
  if (!v) return 0;
  if (v.includes(':')) {
    const [h, m] = v.split(':');
    return Math.max(0, (+h || 0) * 60 + (+m || 0));
  }
  return Math.max(0, +v.replace(',', '.') * 60 || 0);
};
/** The margin the operation really makes: (sell − cost) ÷ sell, as a percentage (the typed selling price can differ from the 35 % default). */
const opMarginPct = (o: ItemOperation, qty: number): string => {
  const sell = opSell(o, qty);
  const cost = opCost(o, qty);
  return sell > 0 ? `${(Math.round(((sell - cost) / sell) * 1000) / 10).toLocaleString('fr-CA')} %` : '—';
};

/** One packaging line of an item, laid out like the shop's packaging sheet: pieces per package, labour (M-O), material (M.P.), weight, cost / margin / selling. */
function PackagingModal({ pack, qty, onSave, onClose }: { pack: ItemPackaging; qty: number; onSave: (p: Partial<ItemPackaging>) => void; onClose: () => void }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const [d, setD] = useState<ItemPackaging>(pack);
  const [hm, setHm] = useState(fmtHM(pack.labourMin ?? 0));
  const set = (p: Partial<ItemPackaging>) => setD((x) => ({ ...x, ...p }));
  const packs = packCount(d, qty);
  const weight = packs * (d.weightLb ?? 0);
  const matCost = packMaterialCost(d, qty);
  const labCost = packLabourCost({ ...d, labourMin: parseHM(hm) });
  const matM = d.matMarginPct ?? 35;
  const labM = d.labMarginPct ?? 0;
  const matSell = sellOf(matCost, matM);
  const labSell = sellOf(labCost, labM);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Emballages · Item', 'Packaging · Item')}
      footer={
        <>
          <span className="spacer" />
          <button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button
            className="btn btn-primary"
            onClick={() =>
              onSave({
                code: d.code.trim() || pack.code,
                category: d.category.trim(),
                description: d.description.trim(),
                unitCost: d.unitCost,
                perPackage: Math.max(1, d.perPackage),
                notes: d.notes?.trim() || undefined,
                weightLb: d.weightLb || undefined,
                labourMin: parseHM(hm) || undefined,
                labourRate: d.labourRate || undefined,
                matMarginPct: d.matMarginPct,
                labMarginPct: d.labMarginPct,
              })
            }
          >
            {t('Enregistrer', 'Save')}
          </button>
        </>
      }
    >
      <div className="pk">
        <section className="pk-card">
          <div className="pk-title">
            <input className="input mono pk-code" value={d.code} onChange={(e) => set({ code: e.target.value })} aria-label={t('Code', 'Code')} />
            <input className="input pk-desc" value={d.description} onChange={(e) => set({ description: e.target.value })} placeholder={t('Description', 'Description')} aria-label={t('Description', 'Description')} />
            <input className="input pk-cat" value={d.category} onChange={(e) => set({ category: e.target.value })} placeholder={t('Catégorie', 'Category')} aria-label={t('Catégorie', 'Category')} />
          </div>
          <textarea className="textarea pk-notes" value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} placeholder={t('Notes', 'Notes')} />
        </section>

        <div className="pk-qty">
          <span className="muted">{t('Quantité de l’item', 'Item quantity')}</span>
          <span className="pk-chip">{fmtNum(qty)}</span>
        </div>

        <section className="pk-card">
          <table className="pk-grid">
            <thead>
              <tr>
                <th />
                <th>{t('Total à emballer', 'Total to pack')}</th>
                <th>{t('Par emballage', 'Per package')}</th>
                <th />
                <th>{t('Total', 'Total')}</th>
                <th>{t('Prix un.', 'Unit price')}</th>
                <th />
                <th className="r">{t('Coûtant', 'Cost')}</th>
                <th className="r">{t('Marge', 'Margin')}</th>
                <th className="r">{t('Vendant', 'Selling')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th className="row-h">{t('Qté', 'Qty')}</th>
                <td><input className="input num" value={fmtNum(qty)} readOnly aria-label={t('Total à emballer', 'Total to pack')} /></td>
                <td><input className="input num" type="number" min={1} value={d.perPackage} onChange={(e) => set({ perPackage: Math.max(1, num(e.target.value)) })} aria-label={t('Pièces par emballage', 'Pieces per package')} /></td>
                <th className="row-h">{t('M-O', 'Labour')}</th>
                <td><input className="input num" value={hm} placeholder="h:mm" onChange={(e) => setHm(e.target.value)} onBlur={() => setHm(fmtHM(parseHM(hm)))} aria-label={t('Temps total de main-d’œuvre (h:mm)', 'Total labour time (h:mm)')} /></td>
                <td><input className="input num" type="number" min={0} step="0.01" value={d.labourRate || ''} onChange={(e) => set({ labourRate: num(e.target.value) })} placeholder="$/h" aria-label={t('Taux de main-d’œuvre ($/h)', 'Labour rate ($/h)')} /></td>
                <td className="u">$/h</td>
                <td className="r">{fmtMoney(labCost)}</td>
                <td className="r"><input className="input num pk-m" type="number" min={0} max={99} step="1" value={d.labMarginPct ?? ''} onChange={(e) => set({ labMarginPct: e.target.value === '' ? undefined : num(e.target.value) })} placeholder="—" aria-label={t('Marge main-d’œuvre (%)', 'Labour margin (%)')} />%</td>
                <td className="r">{fmtMoney(labSell)}</td>
              </tr>
              <tr>
                <th className="row-h">{t('Poids', 'Weight')}</th>
                <td><input className="input num" value={`${fmtNum(weight, 1)} lbs`} readOnly aria-label={t('Poids total', 'Total weight')} /></td>
                <td><input className="input num" type="number" min={0} step="0.1" value={d.weightLb || ''} onChange={(e) => set({ weightLb: num(e.target.value) })} placeholder="lbs" aria-label={t('Poids d’un emballage (lbs)', 'Weight of one package (lbs)')} /></td>
                <th className="row-h">{t('M.P.', 'Mat.')}</th>
                <td><input className="input num" value={fmtNum(packs)} readOnly aria-label={t('Nombre d’emballages', 'Number of packages')} /></td>
                <td><input className="input num" type="number" min={0} step="0.01" value={d.unitCost || ''} onChange={(e) => set({ unitCost: num(e.target.value) })} aria-label={t('Coût d’un emballage ($)', 'Cost of one package ($)')} /></td>
                <td className="u">{t('unité', 'unit')}</td>
                <td className="r">{fmtMoney(matCost)}</td>
                <td className="r"><input className="input num pk-m" type="number" min={0} max={99} step="1" value={d.matMarginPct ?? 35} onChange={(e) => set({ matMarginPct: num(e.target.value) })} aria-label={t('Marge matériel (%)', 'Material margin (%)')} />%</td>
                <td className="r">{fmtMoney(matSell)}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <th className="row-h pk-small">{t('Poids unitaire', 'Unit weight')}</th>
                <td className="pk-small">{fmtNum(qty > 0 ? weight / qty : 0, 2)} lbs</td>
                <td colSpan={4} />
                <td className="r pk-sum">{fmtMoney(labCost + matCost)}</td>
                <td />
                <td className="r pk-sum">{fmtMoney(labSell + matSell)}</td>
              </tr>
            </tfoot>
          </table>
        </section>
      </div>
      <p className="faint small" style={{ marginBottom: 0 }}>
        {t('Le coût (main-d’œuvre + matériel) entre dans le prix de la soumission. La marge et le prix vendant de cette fiche sont indicatifs : la soumission applique la marge de l’item. Ces valeurs ne s’appliquent qu’à cet item.', 'The cost (labour + material) goes into the quote price. The margin and selling price on this sheet are indicative: the quote applies the item margin. These values apply to this item only.')}
      </p>
    </Modal>
  );
}

/* ---------------------------------------------------------------- component modal */

type CTab = 'base' | 'prepress' | 'print' | 'ops';

/**
 * "Joindre un fichier": uploads PDFs or images and lists them as links (each can be removed). Used on the proofs and the dieline
 * of a component. Files over 8 MB are refused, like the other attach buttons of the estimate.
 */
function Attach({ files, onChange, editable, label, compact, listOnly }: { files: AttachedFile[]; onChange: (f: AttachedFile[]) => void; editable: boolean; label: string; compact?: boolean; listOnly?: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const added: AttachedFile[] = [];
      for (const f of Array.from(list)) {
        if (f.size > 8 * 1024 * 1024) {
          toast(t(`« ${f.name} » dépasse 8 Mo.`, `"${f.name}" is over 8 MB.`), 'err');
          continue;
        }
        added.push({ id: await uploadEstimateFile(f), name: f.name });
      }
      if (added.length) onChange([...files, ...added]);
    } catch {
      toast(t('Envoi impossible', 'Upload failed'), 'err');
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  };
  return (
    <div className={`att ${compact ? 'att-compact' : ''}`}>
      {!listOnly && (
        <>
          <input ref={ref} type="file" multiple hidden accept=".pdf,.ai,.eps,.dxf,.svg,.png,.jpg,.jpeg,.webp,application/pdf,image/*" onChange={(e) => void add(e.target.files)} />
          <button type="button" className="btn btn-sm att-btn" disabled={!editable || busy} onClick={() => ref.current?.click()} title={label} aria-label={label}>
            <Paperclip size={14} /> {!compact && (busy ? t('Envoi…', 'Uploading…') : label)}
          </button>
        </>
      )}
      {files.map((f) => (
        <span key={f.id} className="att-chip">
          <a href={fileUrl(f.id)} target="_blank" rel="noreferrer" title={f.name}>{f.name}</a>
          {editable && <button type="button" aria-label={t('Retirer le fichier', 'Remove the file')} onClick={() => onChange(files.filter((x) => x.id !== f.id))}><X size={12} /></button>}
        </span>
      ))}
    </div>
  );
}

/** "Ajouter" of the proofs: a list of the usual proof types, each with a +; "Autre…" adds a blank one to type. */
function AddProofMenu({ onAdd, label }: { onAdd: (type: string) => void; label: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc, true); };
  }, [open]);
  const pick = (type: string) => { onAdd(type); setOpen(false); };
  return (
    <div className="add-menu" ref={ref}>
      <button type="button" className="btn btn-sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Plus size={14} /> {label}</button>
      {open && (
        <div className="add-pop" role="menu">
          {PROOF_TYPES.map((p) => (
            <button key={p} type="button" role="menuitem" onClick={() => pick(p)}><span>{p}</span><Plus size={16} /></button>
          ))}
          <button type="button" role="menuitem" onClick={() => pick('')}><span>{t('Autre…', 'Other…')}</span><Plus size={16} /></button>
        </div>
      )}
    </div>
  );
}

/** The notes icon at the top-right of a card: opens a small box under it to read or write the card's note (a dot shows there is one). */
function NoteButton({ value, onChange, editable, label }: { value: string | undefined; onChange: (v: string) => void; editable: boolean; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc, true); };
  }, [open]);
  const has = !!value?.trim();
  return (
    <div className="note-btn" ref={ref}>
      <button type="button" className={`note-ico ${has ? 'has' : ''}`} aria-label={label} aria-expanded={open} title={label} onClick={() => setOpen((o) => !o)}>
        <FilePenLine size={20} />
        {has && <i aria-hidden="true" />}
      </button>
      {open && (
        <div className="note-pop" role="dialog" aria-label={label}>
          <textarea className="textarea" autoFocus rows={5} readOnly={!editable} value={value ?? ''} placeholder={label} onChange={(e) => onChange(e.target.value)} />
        </div>
      )}
    </div>
  );
}

/** A number that is automatic until typed; a small button brings the automatic value back. */
function AutoNum({ value, auto, onChange, label, step = '1', suffix, blue, wide }: { value: number | undefined; auto: number; onChange: (n: number | undefined) => void; label: string; step?: string; suffix?: string; blue?: boolean; wide?: boolean }) {
  const { t } = useI18n();
  const over = value !== undefined && value !== auto;
  return (
    <span className={`csh-auto ${wide ? 'csh-wide' : ''}`}>
      <input
        className={`input num ${blue ? 'csh-blue' : ''} ${over ? 'csh-over' : ''}`}
        type="number"
        min={0}
        step={step}
        aria-label={label}
        value={value ?? auto}
        onChange={(e) => onChange(e.target.value === '' ? undefined : num(e.target.value))}
      />
      {suffix && <span className="faint small">{suffix}</span>}
      {over && (
        <button type="button" className="csh-reset" title={t(`Automatique : ${auto}`, `Automatic: ${auto}`)} aria-label={t('Remettre la valeur automatique', 'Back to the automatic value')} onClick={() => onChange(undefined)}>↺</button>
      )}
    </span>
  );
}

/** A time typed as 1:30 or 1.5, kept as hours and shown as h:mm. */
function TimeBox({ value, onChange, label }: { value: number; onChange: (h: number) => void; label: string }) {
  const [text, setText] = useState(value ? fmtHours(value) : '');
  useEffect(() => setText(value ? fmtHours(value) : ''), [value]);
  return (
    <input
      className="input num pp-time"
      inputMode="decimal"
      aria-label={label}
      placeholder="0:00"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const h = parseHours(text);
        onChange(h);
        setText(h ? fmtHours(h) : '');
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), e.preventDefault())}
    />
  );
}

/** Ink counts offered per side. */
const INK_COUNTS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export function ComponentModal({
  value, qty, quantities, isNew, editable, onSave, onAutoSave, onDelete, onDuplicate, onClose,
}: {
  value: ItemComponent;
  qty: number;
  /** Every quantity of the item (the operation sheets show all of them). */
  quantities?: number[];
  isNew: boolean;
  editable: boolean;
  onSave: (c: ItemComponent) => void;
  /** Keeps the component on the item as it is typed, without closing the window. */
  onAutoSave?: (c: ItemComponent) => void;
  onDelete: () => void;
  onDuplicate: (c: ItemComponent) => void;
  onClose: () => void;
}) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { rows: presses } = useCollection(estPresses);
  const { rows: mats } = useCollection(materials);
  const [c, setC] = useState<ItemComponent>(value);
  const [tab, setTab] = useState<CTab>('base');
  const upsManual = !!c.upsManual;
  const setUpsManual = (v: boolean) => setC((d) => ({ ...d, upsManual: v || undefined }));
  const set = (p: Partial<ItemComponent>) => setC((d) => ({ ...d, ...p }));
  const bleedIn = c.bleed ? c.bleedIn : 0;

  useEffect(() => {
    ensureCatalogs().catch(() => {});
  }, []);

  // Pieces per sheet follow the open format and the sheet, until the user types a number themselves.
  const autoUps = calcUps(c.printSize, c.open, bleedIn);
  useEffect(() => {
    if (!upsManual && c.ups !== autoUps) setC((d) => ({ ...d, ups: autoUps }));
  }, [autoUps, upsManual, c.ups]);

  // Total pages follow forms × pages per form.
  const totalPages = c.forms * c.pagesPerForm;
  const cq = compQty(c, qty);
  const opsCost = stampUps(c).operations.reduce((s, o) => s + opCost(o, cq), 0);

  const setPrep = (p: Partial<ItemComponent['prepress']>) => setC((d) => ({ ...d, prepress: { ...d.prepress, ...p } }));
  const proofs = c.prepress.proofs ?? [];
  const setProofs = (list: PrepressProof[]) => setPrep({ proofs: list, proof: proofKind(list) });
  const setProof = (id: string, p: Partial<PrepressProof>) => setProofs(proofs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const pt = prepressTotals(c.prepress);
  const [opsPick, setOpsPick] = useState(0);
  const estSettings = useEstSettings();
  const material = mats.find((m) => m.id === c.materialId);
  const pc = componentPrint(c, qty, material, estSettings);
  const N = (v: number, on: (n: number) => void, step = '0.001') => <input className="input num" type="number" min={0} step={step} value={v || ''} onChange={(e) => on(num(e.target.value))} />;
  const tabs: { id: CTab; label: string }[] = [
    { id: 'base', label: t('Informations de base', 'Basic information') },
    { id: 'prepress', label: t('Prépresse', 'Prepress') },
    { id: 'print', label: t('Support & Impression', 'Stock & print') },
    { id: 'ops', label: t('Opérations', 'Operations') },
  ];
  const process = c.printProcess;
  const press = presses.find((p) => p.id === c.pressId);
  const pressList = presses.filter((p) => process === 'none' || p.process === process);

  const save = () => onSave(stampUps({ ...c, name: c.name.trim() || t('Composante', 'Component') }));
  const firstCompRun = useRef(true);
  useEffect(() => {
    if (firstCompRun.current) { firstCompRun.current = false; return; }
    if (!editable || isNew || !onAutoSave) return;
    const h = setTimeout(() => onAutoSave(stampUps({ ...c, name: c.name.trim() || t('Composante', 'Component') })), 500);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c]);

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`${t('Composante', 'Component')} · ${c.name || t('Nouvelle', 'New')}`}
      footer={
        <>
          {editable && !isNew && (
            <>
              <button className="btn btn-ghost" style={{ color: 'var(--danger, #c0392b)' }} onClick={onDelete}><Trash2 size={16} /> {t('Supprimer', 'Delete')}</button>
              <button className="btn btn-ghost" onClick={() => onDuplicate(c)}><Copy size={16} /> {t('Dupliquer', 'Duplicate')}</button>
            </>
          )}
          <span className="spacer" />
          {(!editable || isNew) && <button className="btn btn-ghost" onClick={onClose}>{editable ? t('Annuler', 'Cancel') : t('Fermer', 'Close')}</button>}
          {editable && <button className="btn btn-primary" onClick={save}>{isNew ? t('Enregistrer', 'Save') : t('Terminé', 'Done')}</button>}
        </>
      }
    >
      <div role="tablist" className="tabs est-tabs">
        {tabs.map((tb) => (
          <button key={tb.id} type="button" role="tab" aria-selected={tab === tb.id} className={`tab ${tab === tb.id ? 'active' : ''}`} onClick={() => setTab(tb.id)}>{tb.label}</button>
        ))}
      </div>
      <fieldset disabled={!editable} className="stack est-fieldset" style={{ marginTop: 16 }}>
        {tab === 'base' && (
          <div className="cmp-base">
            <div className="cmp-row">
              <label className="cmp-f cmp-grow">
                <span>{t('Nom composante', 'Component name')}</span>
                <input className="input" autoFocus value={c.name} onChange={(e) => set({ name: e.target.value })} placeholder={t('Ex. : Couvercle, base, livret…', 'E.g. Lid, base, booklet…')} />
              </label>
              <div className="cmp-grp">
                <span className="cmp-gt">{t('Format fini', 'Finished size')}</span>
                <div className="cmp-trio">
                  <label className="cmp-f"><span>{t('Hauteur', 'Height')}</span>{N(c.finished.h, (h) => set({ finished: { ...c.finished, h } }))}</label>
                  <i>×</i>
                  <label className="cmp-f"><span>{t('Largeur', 'Width')}</span>{N(c.finished.w, (w) => set({ finished: { ...c.finished, w } }))}</label>
                  <i>×</i>
                  <label className="cmp-f"><span>{t('Profondeur', 'Depth')}</span>{N(c.finished.d, (dd) => set({ finished: { ...c.finished, d: dd } }))}</label>
                </div>
              </div>
              <div className="cmp-grp">
                <span className="cmp-gt">{t('Format ouvert', 'Open size')}</span>
                <div className="cmp-trio">
                  <label className="cmp-f"><span>{t('Hauteur', 'Height')}</span>{N(c.open.h, (h) => set({ open: { ...c.open, h } }))}</label>
                  <i>×</i>
                  <label className="cmp-f"><span>{t('Largeur', 'Width')}</span>{N(c.open.w, (w) => set({ open: { ...c.open, w } }))}</label>
                </div>
              </div>
            </div>
            <div className="cmp-row cmp-end">
              <label className="cmp-f cmp-proc">
                <span>{t('Procédé d’impression', 'Print process')}</span>
                <select className="select" value={c.printProcess} onChange={(e) => set({ printProcess: e.target.value as ItemComponent['printProcess'], pressId: undefined })}>
                  <option value="digital">{t('Numérique', 'Digital')}</option>
                  <option value="offset">Offset</option>
                  <option value="flexo">Flexo</option>
                  <option value="none">{t('Aucun', 'None')}</option>
                </select>
              </label>
              <div className="cmp-f cmp-bleed">
                <span>{t('Marges perdues', 'Lost margins')}</span>
                <div className="row" style={{ gap: 6 }}>
                  <input type="checkbox" aria-label={t('Marges perdues', 'Lost margins')} checked={c.bleed} onChange={(e) => set({ bleed: e.target.checked })} />
                  <input className="input num" type="number" min={0} step="0.001" disabled={!c.bleed} value={c.bleedIn} onChange={(e) => set({ bleedIn: num(e.target.value) })} />
                  <span className="faint small">po</span>
                </div>
              </div>
              <label className="cmp-f cmp-sm"><span>{t('Nb formes', 'Forms')}</span><input className="input num" type="number" min={1} value={c.forms} onChange={(e) => set({ forms: Math.max(1, num(e.target.value)) })} /></label>
              <i>×</i>
              <label className="cmp-f cmp-sm"><span>{t('Pages/forme', 'Pages/form')}</span><input className="input num" type="number" min={1} value={c.pagesPerForm} onChange={(e) => set({ pagesPerForm: Math.max(1, num(e.target.value)) })} /></label>
              <i>=</i>
              <div className="cmp-f cmp-total"><span>{t('Total pages', 'Total pages')}</span><strong>{totalPages} p</strong></div>
              <label className="cmp-f cmp-chk"><span>{t('Cahier', 'Booklet')}</span><input type="checkbox" checked={c.booklet} onChange={(e) => set({ booklet: e.target.checked })} /></label>
              <label className="cmp-f cmp-chk"><span>{t('Couverture', 'Cover')}</span><input type="checkbox" checked={c.cover} onChange={(e) => set({ cover: e.target.checked })} /></label>
              <label className="cmp-f cmp-sm cmp-push"><span>{t('Nb lots', 'Lots')}</span><input className="input num" type="number" min={1} value={c.lots} onChange={(e) => set({ lots: Math.max(1, num(e.target.value)) })} /></label>
              <label className="cmp-f cmp-sm"><span>{t('Nb jeux', 'Sets')}</span><input className="input num" type="number" min={1} value={c.sets} onChange={(e) => set({ sets: Math.max(1, num(e.target.value)) })} /></label>
            </div>

            <hr className="cmp-hr" />
            <div className="cmp-row cmp-end">
              <div className="cmp-f cmp-grow">
                <span>{t('Support à imprimer', 'Stock to print on')}</span>
                <MaterialPicker value={c.materialId ?? ''} options={mats} categories={['carton', 'corrugated', 'rigid', 'plastic']} onChange={(id) => set({ materialId: id || undefined })} />
              </div>
              <div className="cmp-grp">
                <span className="cmp-gt">{t('Format d’impression', 'Print size')}</span>
                <div className="cmp-trio">
                  <label className="cmp-f"><span>{t('Hauteur', 'Height')}</span>{N(c.printSize.h, (h) => set({ printSize: { ...c.printSize, h } }), '0.01')}</label>
                  <i>×</i>
                  <label className="cmp-f"><span>{t('Largeur', 'Width')}</span>{N(c.printSize.w, (w) => set({ printSize: { ...c.printSize, w } }), '0.01')}</label>
                </div>
              </div>
              <div className="cmp-f cmp-sm">
                <span>Ups</span>
                <input className="input num" type="number" min={1} value={c.ups} onChange={(e) => { setUpsManual(true); set({ ups: Math.max(1, num(e.target.value)) }); }} />
                {upsManual && c.ups !== autoUps && (
                  <button className="btn btn-sm" type="button" onClick={() => setUpsManual(false)} title={t('Recalculer', 'Recalculate')}>{t('Auto', 'Auto')}: {autoUps}</button>
                )}
              </div>
            </div>

            <hr className="cmp-hr" />
            <div className="cmp-row">
              <label className="cmp-f cmp-press">
                <span>{t('Presse', 'Press')}</span>
                <select className="select" value={c.pressId ?? ''} onChange={(e) => set({ pressId: e.target.value || undefined })}>
                  <option value="">{t('— Choisir —', '— Choose —')}</option>
                  {pressList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                {press?.maxWidthIn && press.maxHeightIn && (c.printSize.w > press.maxWidthIn || c.printSize.h > press.maxHeightIn) && (
                  <span className="small" style={{ color: 'var(--danger, #c0392b)' }}>{t(`Dépasse la feuille maximale de la presse (${press.maxHeightIn} × ${press.maxWidthIn} po)`, `Larger than the press's maximum sheet (${press.maxHeightIn} × ${press.maxWidthIn} in)`)}</span>
                )}
              </label>
              <label className="cmp-f cmp-diff">
                <span>{t('Niveau difficulté', 'Difficulty')}</span>
                <select className="select" value={c.difficulty} onChange={(e) => set({ difficulty: e.target.value as ItemComponent['difficulty'] })}>
                  <option value="easy">{t('Facile', 'Easy')}</option>
                  <option value="medium">{t('Moyen', 'Medium')}</option>
                  <option value="hard">{t('Difficile', 'Hard')}</option>
                </select>
              </label>
            </div>
            <div className="cmp-row cmp-inks">
              <div className="cmp-f">
                <span>{t('Encres', 'Inks')}</span>
                <label className="cmp-ink"><b>{t('R', 'F')}</b>
                  <select className="select" aria-label={t('Encres — recto', 'Inks — front')} disabled={process === 'none'} value={c.inksFront} onChange={(e) => set({ inksFront: num(e.target.value) })}>
                    {INK_COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <label className="cmp-ink"><b>{t('V', 'B')}</b>
                  <select className="select" aria-label={t('Encres — verso', 'Inks — back')} disabled={process === 'none'} value={c.inksBack} onChange={(e) => set({ inksBack: num(e.target.value) })}>
                    {INK_COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              </div>
              {process === 'digital' && <p className="cmp-note">{t('*Numérique : inclus dans le coût du clic', '*Digital: included in the click cost')}</p>}
            </div>
            <hr className="cmp-hr" />
          </div>
        )}

        {tab === 'prepress' && (
          <div className="pp">
            <div className="pp-cards">
              <section className="pp-card">
                <div className="card-top"><h3>{t('Infographie', 'Graphics')}</h3><NoteButton label={t('Notes d’infographie', 'Graphics notes')} editable={editable} value={c.prepress.graphicsNotes} onChange={(v) => setPrep({ graphicsNotes: v })} /></div>
                <div className="pp-figs">
                  <label className="pp-fig"><span>{t('Temps', 'Time')}</span><TimeBox label={t('Temps d’infographie', 'Graphics time')} value={c.prepress.graphicsHours ?? 0} onChange={(h) => setPrep({ graphicsHours: h })} /></label>
                  <div className="pp-fig"><span>{t('Coûtant total', 'Total cost')}</span><strong>{fmtMoney(pt.graphics.cost)}</strong></div>
                  <div className="pp-fig"><span>{t('Vendant total', 'Total sell')}</span><strong>{fmtMoney(pt.graphics.sell)}</strong></div>
                </div>
              </section>
              <section className="pp-card">
                <div className="card-top"><h3>{t('Traitement des fichiers', 'File processing')}</h3><NoteButton label={t('Notes de traitement des fichiers', 'File processing notes')} editable={editable} value={c.prepress.filesNotes} onChange={(v) => setPrep({ filesNotes: v })} /></div>
                <div className="pp-figs">
                  <label className="pp-fig"><span>{t('Temps', 'Time')}</span><TimeBox label={t('Temps de traitement des fichiers', 'File processing time')} value={c.prepress.hours} onChange={(h) => setPrep({ hours: h })} /></label>
                  <div className="pp-fig"><span>{t('Coûtant total', 'Total cost')}</span><strong>{fmtMoney(pt.files.cost)}</strong></div>
                  <div className="pp-fig"><span>{t('Vendant total', 'Total sell')}</span><strong>{fmtMoney(pt.files.sell)}</strong></div>
                </div>
              </section>
            </div>
            <section className="pp-card pp-dieline">
              <h3>{t('Dieline', 'Dieline')}</h3>
              <Attach label={t('Joindre un fichier', 'Attach a file')} editable={editable} files={c.prepress.dielineFiles ?? []} onChange={(f) => setPrep({ dielineFiles: f })} />
              {(c.prepress.dielineFiles ?? []).length > 0 && (
                <div className="fp-grid">
                  {(c.prepress.dielineFiles ?? []).map((f) => <FilePreview key={f.id} id={f.id} name={f.name} />)}
                </div>
              )}
            </section>
            <section className="pp-card pp-proofs">
              <div className="pp-head">
                <h3>{t('Épreuves', 'Proofs')}</h3>
                <span className="spacer" />
                <AddProofMenu label={t('Ajouter', 'Add')} onAdd={(type) => setProofs([...proofs, { id: uid('prf_'), type, qty: 1, unitSell: 0, cost: 0 }])} />
              </div>
              <table className="pp-table">
                <thead>
                  <tr>
                    <th>{t('Type', 'Type')}</th>
                    <th className="num">{t('Qté', 'Qty')}</th>
                    <th className="num">{t('Vendant unitaire', 'Unit sell')}</th>
                    <th className="num">{t('Coûtant total', 'Total cost')}</th>
                    <th className="num">{t('Vendant total', 'Total sell')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {proofs.map((x) => (
                    <tr key={x.id}>
                      <td>
                        <div className="pp-type">
                          <Attach compact label={t('Joindre un fichier (PDF)', 'Attach a file (PDF)')} editable={editable} files={[]} onChange={(f) => setProof(x.id, { files: [...(x.files ?? []), ...f] })} />
                          <input className="input" list="pp-types" value={x.type} onChange={(e) => setProof(x.id, { type: e.target.value })} aria-label={t('Type d’épreuve', 'Proof type')} />
                        </div>
                        {(x.files?.length ?? 0) > 0 && (
                          <Attach compact listOnly label="" editable={editable} files={x.files ?? []} onChange={(f) => setProof(x.id, { files: f })} />
                        )}
                      </td>
                      <td className="num"><input className="input num" type="number" min={0} value={x.qty} onChange={(e) => setProof(x.id, { qty: num(e.target.value) })} aria-label={t('Quantité', 'Quantity')} /></td>
                      <td className="num"><input className="input num" type="number" min={0} step="0.01" value={x.unitSell || ''} onChange={(e) => setProof(x.id, { unitSell: num(e.target.value) })} aria-label={t('Vendant unitaire', 'Unit sell')} /></td>
                      <td className="num"><input className="input num" type="number" min={0} step="0.01" value={x.cost || ''} onChange={(e) => setProof(x.id, { cost: num(e.target.value) })} aria-label={t('Coûtant total', 'Total cost')} /></td>
                      <td className="num">{fmtMoney(proofSell(x))}</td>
                      <td><button type="button" className="btn btn-ghost btn-sm" aria-label={t('Retirer l’épreuve', 'Remove the proof')} onClick={() => setProofs(proofs.filter((y) => y.id !== x.id))}><Trash2 size={14} /></button></td>
                    </tr>
                  ))}
                  {proofs.length === 0 && (
                    <tr><td colSpan={6} className="faint pp-empty">{t('Aucune épreuve. Ajoutez-en une avec le bouton Ajouter.', 'No proof yet. Add one with the Add button.')}</td></tr>
                  )}
                </tbody>
                {proofs.length > 0 && (
                  <tfoot>
                    <tr><td colSpan={3} className="num">{t('Total des épreuves', 'Proofs total')}</td><td className="num">{fmtMoney(pt.proofs.cost)}</td><td className="num">{fmtMoney(pt.proofs.sell)}</td><td /></tr>
                  </tfoot>
                )}
              </table>
              <datalist id="pp-types">{PROOF_TYPES.map((x) => <option key={x} value={x} />)}</datalist>
            </section>
            <div className="pp-total"><span>{t('Total prépresse', 'Prepress total')}</span><span>{t('Coûtant', 'Cost')} <strong>{fmtMoney(pt.cost)}</strong></span><span>{t('Vendant', 'Sell')} <strong>{fmtMoney(pt.sell)}</strong></span></div>
            <label className="check pp-ready"><input type="checkbox" checked={c.prepress.artworkReady} onChange={(e) => setPrep({ artworkReady: e.target.checked })} /> {t('Fichiers du client prêts à imprimer', 'Client files print-ready')}</label>
            <Field label={t('Notes de prépresse', 'Prepress notes')} span={3}>
              <textarea className="textarea" value={c.prepress.notes} onChange={(e) => setPrep({ notes: e.target.value })} />
            </Field>
          </div>
        )}

        {tab === 'print' && (
          <div className="csh">
            <div className="csh-qty" title={t('Quantité de la composante : quantité de l’item × nombre par item', 'Component quantity: item quantity × number per item')}>{fmtNum(cq)}</div>

            <section className="csh-card">
              <div className="csh-head"><h3>{t('Support à imprimer', 'Stock to print on')}</h3><span className="spacer" />{material?.code && <span className="csh-code">{material.code}</span>}<NoteButton label={t('Notes du support', 'Stock notes')} editable={editable} value={c.supportNotes} onChange={(v) => set({ supportNotes: v })} /></div>
              <MaterialPicker value={c.materialId ?? ''} options={mats} categories={['carton', 'corrugated', 'rigid', 'plastic']} onChange={(id) => set({ materialId: id || undefined })} />
              <div className="csh-row">
                <div className="csh-f"><span>{t('Format d’achat', 'Purchase size')}</span><div className="csh-pair"><div className="csh-ro"><small>{t('Hauteur', 'Height')}</small>{pc.buy.h ? `${pc.buy.h}"` : '—'}</div><i>×</i><div className="csh-ro"><small>{t('Largeur', 'Width')}</small>{pc.buy.w ? `${pc.buy.w}"` : '—'}</div></div></div>
                <div className="csh-f"><span>{t('Format d’impression', 'Print size')}</span><div className="csh-pair">
                  <label><small>{t('Hauteur', 'Height')}</small>{N(c.printSize.h, (h) => set({ printSize: { ...c.printSize, h } }), '0.01')}</label><i>×</i>
                  <label><small>{t('Largeur', 'Width')}</small>{N(c.printSize.w, (w) => set({ printSize: { ...c.printSize, w } }), '0.01')}</label></div></div>
                <label className="csh-f csh-s"><span>{t('Nb mcx', 'Pcs')}</span><input className="input num" type="number" min={1} value={c.pieces ?? 1} onChange={(e) => set({ pieces: Math.max(1, num(e.target.value)) })} /></label>
                <div className="csh-f"><span>{t('Qté base requise', 'Base qty needed')}</span><AutoNum blue wide label={t('Quantité de base requise', 'Base quantity')} value={c.baseQty} auto={pc.autoBase} onChange={(n) => set({ baseQty: n })} /></div>
                <div className="csh-f"><span>{t('Perte sur MET', 'Make-ready waste')}</span><AutoNum label={t('Perte sur mise en train', 'Make-ready waste')} value={c.wasteMet} auto={pc.autoMet} onChange={(n) => set({ wasteMet: n })} /></div>
                <div className="csh-f"><span>{t('Perte sur tirage', 'Run waste')}</span><AutoNum label={t('Perte sur tirage', 'Run waste')} value={c.wasteRun} auto={pc.autoRun} onChange={(n) => set({ wasteRun: n })} /></div>
                <div className="csh-f"><span>{t('Perte sur finition', 'Finishing waste')}</span><AutoNum label={t('Perte sur finition', 'Finishing waste')} value={c.wasteFinish} auto={0} onChange={(n) => set({ wasteFinish: n })} /></div>
                <div className="csh-f csh-fig"><span>{t('Qté finale', 'Final qty')}</span><strong>{fmtNum(pc.final)}</strong></div>
              </div>
              <div className="csh-row csh-end">
                <label className="csh-f csh-s"><span>{t('Surface utilisée', 'Area used')}</span><div className="csh-ro csh-box">{pc.surfacePct ? `${fmtNum(pc.surfacePct)} %` : '—'}</div></label>
                <div className="csh-f"><span>{t('Poids utilisé', 'Weight used')}</span><div className="csh-ro" title={t('Le poids du matériau n’est pas renseigné.', 'The material weight is not entered.')}>—</div></div>
                <div className="csh-f"><span>{t('Prix', 'Price')}</span><AutoNum wide step="0.01" label={t('Prix par feuille', 'Price per sheet')} value={c.unitPrice} auto={pc.autoUnitPrice} suffix="$" onChange={(n) => set({ unitPrice: n })} /></div>
                <div className="csh-f"><span>{t('Unité', 'Unit')}</span><div className="csh-ro">{t('feuille', 'sheet')}</div></div>
                <div className="csh-f csh-checks">
                  <label className="check"><input type="checkbox" checked={!!c.breakCarton} onChange={(e) => set({ breakCarton: e.target.checked })} /> {t('Bris carton', 'Broken carton')}</label>
                  <label className="check"><input type="checkbox" checked={!!c.roundCarton} disabled={!!c.breakCarton} onChange={(e) => set({ roundCarton: e.target.checked })} /> {t('Arrondi', 'Round up')}</label>
                  <span className="csh-carton"><input className="input num" type="number" min={0} aria-label={t('Feuilles par carton', 'Sheets per carton')} value={c.perCarton ?? ''} placeholder="0" onChange={(e) => set({ perCarton: Math.max(0, num(e.target.value)) || undefined })} /> / {t('Carton', 'Carton')}</span>
                </div>
                <div className="csh-f csh-fig"><span>{t('Quantité d’achat', 'Purchase qty')}</span><strong>{fmtNum(pc.buyQty)}</strong></div>
                <div className="csh-f csh-fig"><span>{t('Coûtant', 'Cost')}</span><strong>{fmtMoney(pc.cost)}</strong></div>
                <div className="csh-f csh-s"><span>{t('Marge', 'Margin')}</span><AutoNum label={t('Marge', 'Margin')} step="0.1" suffix="%" value={c.marginPct} auto={pc.marginPct} onChange={(n) => set({ marginPct: n })} /></div>
                <div className="csh-f csh-fig"><span>{t('Vendant', 'Sell')}</span><strong>{fmtMoney(pc.sell)}</strong></div>
              </div>
            </section>

            <section className="csh-card">
              <div className="csh-head"><h3>{t('Impression', 'Printing')}</h3><span className="spacer" /><NoteButton label={t('Notes d’impression', 'Printing notes')} editable={editable} value={c.printNotes} onChange={(v) => set({ printNotes: v })} /></div>
              <div className="csh-print">
                <div className="csh-left">
                  <div className="csh-row csh-end">
                    <label className="csh-f csh-grow"><span>{t('Nom de la presse / Imposition', 'Press / imposition')}</span>
                      <select className="select" value={c.pressId ?? ''} onChange={(e) => set({ pressId: e.target.value || undefined })}>
                        <option value="">{t('— Choisir —', '— Choose —')}</option>
                        {pressList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </label>
                    <div className="csh-f csh-fig"><span>{t('Passes par forme', 'Passes per form')}</span><strong>{pc.passes}</strong></div>
                    <label className="csh-f csh-s"><span>{t('R', 'F')}</span><input className="input num" type="number" min={0} max={12} disabled={process === 'none'} value={c.inksFront} onChange={(e) => set({ inksFront: num(e.target.value) })} /></label>
                    <label className="csh-f csh-s"><span>{t('V', 'B')}</span><input className="input num" type="number" min={0} max={12} disabled={process === 'none'} value={c.inksBack} onChange={(e) => set({ inksBack: num(e.target.value) })} /></label>
                  </div>
                  <div className="csh-row csh-end">
                    <label className="csh-f csh-s"><span>{t('Nb ups', 'Ups')}</span><input className="input num" type="number" min={1} value={c.ups} onChange={(e) => { setUpsManual(true); set({ ups: Math.max(1, num(e.target.value)) }); }} /></label>
                    {upsManual && c.ups !== autoUps && <button className="btn btn-sm" type="button" onClick={() => setUpsManual(false)} title={t('Recalculer', 'Recalculate')}>{t('Auto', 'Auto')}: {autoUps}</button>}
                  </div>
                  <div className="csh-row csh-end">
                    <div className="csh-f csh-s"><span>{t('Efficacité', 'Efficiency')}</span><AutoNum label={t('Efficacité', 'Efficiency')} suffix="%" value={c.efficiency} auto={100} onChange={(n) => set({ efficiency: n })} /></div>
                    <div className="csh-f"><span>{t('Vitesse/heure', 'Speed/hour')}</span><AutoNum wide label={t('Vitesse par heure', 'Speed per hour')} value={c.speed} auto={pc.autoSpeed} onChange={(n) => set({ speed: n })} /></div>
                    <div className="csh-f csh-s"><span>{t('Temps minimum', 'Minimum time')}</span><TimeBox label={t('Temps minimum', 'Minimum time')} value={c.minHours ?? 0.5} onChange={(h) => set({ minHours: h })} /></div>
                    <div className="csh-f csh-fig"><span>{t('Tirage', 'Run')}</span><strong>{fmtHours(pc.runH)}</strong></div>
                  </div>
                </div>
                <div className="csh-mid">
                  <div className="csh-f"><span>{t('Encres et vernis', 'Inks and varnishes')}</span>
                    <p className="csh-ink">{process === 'none' ? t('Sans impression', 'No printing') : `${process === 'digital' ? t('Numérique', 'Digital') : process === 'offset' ? 'Offset' : 'Flexo'} ${t('couleur', 'colour')} ${c.inksBack > 0 ? t('recto-verso', 'both sides') : t('recto', 'front')}${c.bleed ? ` (${t('marges perdues', 'lost margins')})` : ''}`}</p>
                  </div>
                  <div className="csh-f csh-fig"><span>{t('Impression', 'Printing')}</span><strong>{fmtNum(pc.final)}</strong></div>
                  <div className="csh-times">
                    <div className="csh-f csh-fig"><span>{t('Total', 'Total')}</span><strong>{fmtHours(pc.totalH)}</strong></div>
                    <div className="csh-f csh-fig"><span>{t('Clics (total)', 'Clicks (total)')}</span><strong>{process === 'digital' ? fmtNum(pc.clicks) : '—'}</strong></div>
                  </div>
                </div>
                <div className="csh-right">
                  <label className="csh-f"><span>{t('Opérations simultanées', 'Simultaneous operations')}</span><textarea className="textarea" rows={3} value={c.simultaneous ?? ''} onChange={(e) => set({ simultaneous: e.target.value })} /></label>
                  <table className="csh-costs">
                    <thead><tr><th /><th className="num">{t('Coûtant', 'Cost')}</th><th className="num">{t('Vendant', 'Sell')}</th></tr></thead>
                    <tbody>
                      <tr><td>{t('Encres', 'Inks')}</td><td className="num">{fmtMoney(pc.inkCost)}</td><td className="num">{fmtMoney(pc.inkSell)}</td></tr>
                      <tr><td>{t('Imp.', 'Print')}</td><td className="num">{fmtMoney(pc.printCost)}</td><td className="num">{fmtMoney(pc.printSell)}</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
              {process === 'digital' && <p className="cmp-note csh-foot">{t('*Numérique : l’encre est incluse dans le coût du clic.', '*Digital: ink is included in the click cost.')}</p>}
              {(() => {
                const pr2 = press;
                return pr2?.maxWidthIn && pr2.maxHeightIn && (c.printSize.w > pr2.maxWidthIn || c.printSize.h > pr2.maxHeightIn) ? (
                  <p className="small" style={{ color: 'var(--danger, #c0392b)', margin: '8px 0 0' }}>{t(`Dépasse la feuille maximale de la presse (${pr2.maxHeightIn} × ${pr2.maxWidthIn} po)`, `Larger than the press's maximum sheet (${pr2.maxHeightIn} × ${pr2.maxWidthIn} in)`)}</p>
                ) : null;
              })()}
            </section>
          </div>
        )}

        {tab === 'ops' && (
          <section className="csh-card ops-card">
            <div className="csh-head">
              <h3>{t('Opérations', 'Operations')}</h3>
              <span className="spacer" />
              <strong className="ops-total">{fmtMoney(opsCost)}</strong>
              {editable && <button type="button" className="btn btn-sm" onClick={() => setOpsPick((n) => n + 1)}>{t('Ajouter', 'Add')} <Plus size={14} /></button>}
            </div>
            <OperationsEditor compact hideAdd component={c} pickRequest={opsPick} value={c.operations} onChange={(operations) => set({ operations })} qty={cq} quantities={quantities} qtyOf={(q) => compQty(c, q)} editable={editable} />
            <p className="ops-legend"><Handshake size={15} /> {t('Sous-traitance', 'Subcontracting')}</p>
          </section>
        )}
      </fieldset>
    </Modal>
  );
}

/* ---------------------------------------------------------------- the four cards */

function Card({ icon, title, total, action, extra, children }: { icon: ReactNode; title: string; total?: string; action?: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="card prod-card">
      <div className="card-head row">
        {icon}
        <strong className="prod-title">{title}</strong>
        <span className="spacer" />
        {extra}
        {total !== undefined && <strong className="prod-total">{total}</strong>}
        {action}
      </div>
      <div className="prod-body">{children}</div>
    </section>
  );
}

/** Editing sheet of one shipment: the way it goes and what it costs. */
function ShipmentModal({ s, editable, onSave, onRemove, onClose }: { s: ItemShipment; editable: boolean; onSave: (p: Partial<ItemShipment>) => void; onRemove: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const [d, setD] = useState<ItemShipment>(s);
  return (
    <Modal
      open
      onClose={onClose}
      title={`${t('Livraison', 'Delivery')} · ${s.name}`}
      footer={
        <>
          {editable && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={onRemove}><Trash2 size={15} /> {t('Retirer', 'Remove')}</button>}
          <button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          {editable && <button className="btn btn-primary" onClick={() => onSave({ method: d.method || undefined, cost: d.cost, address: d.address })}>{t('Enregistrer', 'Save')}</button>}
        </>
      }
    >
      <fieldset disabled={!editable} className="est-fieldset form-grid">
        <Field label={t('Adresse', 'Address')} span={2}>
          <input className="input" value={d.address ?? ''} onChange={(e) => setD((x) => ({ ...x, address: e.target.value }))} />
        </Field>
        <Field label={t('Mode de transport', 'Shipping method')}>
          <select className="select" value={d.method ?? ''} onChange={(e) => setD((x) => ({ ...x, method: e.target.value || undefined }))}>
            <option value="">—</option>
            {SHIP_METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
        <Field label={t('Coût ($)', 'Cost ($)')}>
          <input className="input num" type="number" min={0} step="0.01" value={d.cost} onChange={(e) => setD((x) => ({ ...x, cost: num(e.target.value) }))} />
        </Field>
      </fieldset>
    </Modal>
  );
}

/** Composantes, global operations, global packaging and transport of one item. */
export function ProductionPanels({ item, onChange, qty, editable }: { item: EstimateItem; onChange: (p: Partial<EstimateItem>) => void; qty: number; editable: boolean }) {
  const { t, fmtMoney } = useI18n();
  const comps = stampedComponents(item.components);
  const ops = item.operations ?? [];
  const packs = item.packaging ?? [];
  const shipping = item.shipping ?? { pickup: false, shipments: [] };
  const [editing, setEditing] = useState<{ c: ItemComponent; isNew: boolean } | null>(null);
  const { rows: mats } = useCollection(materials);
  const { rows: presses } = useCollection(estPresses);
  const compReorder = useReorder(comps, (components) => onChange({ components }), comps.map((c) => c.id), editable);
  const [destPick, setDestPick] = useState(false);
  const [shipEdit, setShipEdit] = useState<string | null>(null);
  /** Header "Ajouter" buttons ask the lists below to open their picker. */
  const [opAsk, setOpAsk] = useState(0);
  const [packAsk, setPackAsk] = useState(0);

  useEffect(() => {
    ensureCatalogs().catch(() => {});
  }, []);

  const setShipping = (p: Partial<typeof shipping>) => onChange({ shipping: { ...shipping, ...p } });
  const patchShipment = (id: string, p: Partial<ItemShipment>) => setShipping({ shipments: shipping.shipments.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  const saveComponent = (c: ItemComponent) => {
    onChange({ components: comps.some((x) => x.id === c.id) ? comps.map((x) => (x.id === c.id ? c : x)) : [...comps, c] });
    setEditing(null);
  };
  const add = (onClick: () => void) => (
    <button
      className="btn btn-sm qs2-add"
      type="button"
      disabled={!editable}
      title={editable ? undefined : t('Soumission verrouillée : passez-la en révision pour modifier.', 'Quote locked: move it to revision to edit.')}
      onClick={onClick}
    >
      {t('Ajouter', 'Add')} <Plus size={14} />
    </button>
  );

  return (
    <div className="prod-grid">
      <Card
        icon={<Layers size={16} />}
        title={t('Composantes', 'Components')}
        action={add(() => setEditing({ c: blankComponent(), isNew: true }))}
      >
        {comps.length === 0 && <div className="prod-empty">{t('Aucune composante : couvercle, base, livret, insertion…', 'No component: lid, base, booklet, insert…')}</div>}
        {comps.length > 0 && (
          <div className={`prod-row ops-colhead comp-cols ${editable ? '' : 'ro'}`} aria-hidden="true">
            {editable && <span />}
            <span />
            <span>{t('Format fini (po)', 'Finished size (in)')}</span>
            <span>{t('Matériau', 'Material')}</span>
            <span>{t('Impression', 'Print')}</span>
            <span className="num">{t('Quantité', 'Quantity')}</span>
            <span className="num">{t('Ups', 'Ups')}</span>
            <span className="num">{t('Opér.', 'Ops')}</span>
          </div>
        )}
        {comps.map((c) => {
          const press = presses.find((p) => p.id === c.pressId);
          const mat = mats.find((m) => m.id === c.materialId);
          const dim = [c.finished.h, c.finished.w, c.finished.d].filter((n, i) => n > 0 || i < 2);
          const size = c.finished.h || c.finished.w ? dim.map((n) => +n.toFixed(3)).join(' × ') : '—';
          const print = c.printProcess === 'none' ? t('Sans impression', 'No print') : [press?.name ?? c.printProcess, `${c.inksFront}/${c.inksBack}`].join(' · ');
          return (
            <div
              key={c.id}
              {...compReorder.row(c.id)}
              className={`prod-row prod-lined clickable comp-cols ${editable ? '' : 'ro'} ${compReorder.row(c.id).className}`}
              role="button"
              tabIndex={0}
              onClick={() => setEditing({ c, isNew: false })}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), setEditing({ c, isNew: false }))}
            >
              {compReorder.grip(c.id, t('Déplacer la composante (glisser, ou flèches haut/bas)', 'Move the component (drag, or up/down arrows)'))}
              <span className="prod-name">{c.name}</span>
              <span className="comp-cell">{size}</span>
              <span className="comp-cell" title={mat?.name}>{mat?.name ?? '—'}</span>
              <span className="comp-cell" title={print}>{print}</span>
              <span className="comp-q" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <input
                  className={`input num ${c.share !== undefined && c.share !== 1 ? 'csh-over' : ''}`}
                  type="number"
                  min={0}
                  step={1}
                  disabled={!editable}
                  aria-label={t(`Quantité de ${c.name || 'la composante'}`, `Quantity of ${c.name || 'the component'}`)}
                  title={t('Quantité de cette composante pour la quantité cochée de l’item (ex. 800 + 200 = 1 000). Vide ou égale à l’item = toute la quantité.', 'Quantity of this component for the ticked item quantity (e.g. 800 + 200 = 1,000). Empty or equal to the item = the whole quantity.')}
                  value={compQty(c, qty)}
                  onChange={(e) => {
                    const v = e.target.value === '' ? undefined : Math.max(0, Math.round(num(e.target.value)));
                    const full = qty * Math.max(1, c.sets || 1);
                    const share = v === undefined || full <= 0 || v === full ? undefined : v / full;
                    onChange({ components: comps.map((x) => (x.id === c.id ? { ...x, share } : x)) });
                  }}
                />
                {c.share !== undefined && c.share !== 1 && editable && (
                  <button type="button" className="csh-reset" title={t('Toute la quantité de l’item', 'The whole item quantity')} aria-label={t('Remettre toute la quantité', 'Back to the whole quantity')} onClick={() => onChange({ components: comps.map((x) => (x.id === c.id ? { ...x, share: undefined } : x)) })}>↺</button>
                )}
              </span>
              <span className="num">{componentUps(c) || '—'}</span>
              <span className="num">{c.operations.length}</span>
            </div>
          );
        })}
      </Card>

      <Card
        icon={<Factory size={16} />}
        title={t('Opérations globales', 'Global operations')}
        total={fmtMoney(ops.reduce((s, o) => s + opCost(o, qty), 0))}
        action={add(() => setOpAsk((n) => n + 1))}
      >
        <OperationsEditor compact value={ops} onChange={(operations) => onChange({ operations })} qty={qty} quantities={item.quantities} editable={editable} pickRequest={opAsk} hideAdd emptyText={t('Aucune opération globale : découpage, collage, finition, sous-traitance…', 'No global operation: cutting, gluing, finishing, subcontracting…')} />
      </Card>

      <Card
        icon={<Box size={16} />}
        title={t('Emballages globaux', 'Global packaging')}
        total={fmtMoney(packs.reduce((s, p) => s + packCost(p, qty), 0))}
        action={add(() => setPackAsk((n) => n + 1))}
      >
        <PackagingEditor value={packs} onChange={(packaging) => onChange({ packaging })} qty={qty} editable={editable} pickRequest={packAsk} hideAdd />
      </Card>

      <Card
        icon={<Truck size={16} />}
        title={t('Transports & Livraisons', 'Transport & delivery')}
        total={fmtMoney(shipCost(shipping))}
        extra={
          <label className="prod-pickup">
            {t('Client vient chercher', 'Customer picks up')}
            <input type="checkbox" disabled={!editable} checked={shipping.pickup} onChange={(e) => setShipping({ pickup: e.target.checked })} />
          </label>
        }
        action={!shipping.pickup ? add(() => setDestPick(true)) : null}
      >
        {shipping.pickup ? (
          <div className="prod-empty">{t('Aucune livraison : le client récupère la commande.', 'No delivery: the customer collects the order.')}</div>
        ) : shipping.shipments.length === 0 ? (
          <div className="prod-empty">{t('Aucune destination. Choisissez un lieu ou cochez « Client vient chercher ».', 'No destination. Pick a place or tick “Customer picks up”.')}</div>
        ) : (
          shipping.shipments.map((s) => (
            <div
              key={s.id}
              className="prod-row prod-lined clickable"
              style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto' }}
              role="button"
              tabIndex={0}
              onClick={() => setShipEdit(s.id)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setShipEdit(s.id))}
            >
              <div>
                <span className="prod-name">{s.name}{s.method ? ` ${t('via', 'via')} ${s.method}` : ''}</span>
                {s.address && <div className="faint small">{s.address}</div>}
              </div>
              <strong className="num">{fmtMoney(s.cost)}</strong>
              <button className="prod-ico" type="button" aria-label={t('Modifier la livraison', 'Edit the delivery')} title={t('Modifier la livraison', 'Edit the delivery')} onClick={(e) => { e.stopPropagation(); setShipEdit(s.id); }}>
                <FilePenLine size={18} />
              </button>
            </div>
          ))
        )}
      </Card>

      {shipEdit && shipping.shipments.find((x) => x.id === shipEdit) && (
        <ShipmentModal
          s={shipping.shipments.find((x) => x.id === shipEdit)!}
          editable={editable}
          onClose={() => setShipEdit(null)}
          onSave={(p) => { patchShipment(shipEdit, p); setShipEdit(null); }}
          onRemove={() => { setShipping({ shipments: shipping.shipments.filter((x) => x.id !== shipEdit) }); setShipEdit(null); }}
        />
      )}
      <DestinationPicker
        open={destPick}
        onClose={() => setDestPick(false)}
        onPick={(d) => {
          setShipping({ shipments: [...shipping.shipments, { id: uid('shp_'), destinationId: d.id, name: d.name, address: d.address, cost: d.defaultCost ?? 0 }] });
          setDestPick(false);
        }}
      />
      {editing && (
        <ComponentModal
          value={editing.c}
          isNew={editing.isNew}
          qty={qty}
          quantities={item.quantities}
          editable={editable}
          onClose={() => setEditing(null)}
          onSave={saveComponent}
          onAutoSave={(c) => onChange({ components: comps.some((x) => x.id === c.id) ? comps.map((x) => (x.id === c.id ? c : x)) : [...comps, c] })}
          onDelete={() => { onChange({ components: comps.filter((x) => x.id !== editing.c.id) }); setEditing(null); }}
          onDuplicate={(c) => {
            onChange({ components: [...comps, { ...structuredClone(c), id: uid('cmp_'), name: `${c.name} (${t('copie', 'copy')})`, operations: c.operations.map((o) => ({ ...o, id: uid('io_') })), packaging: c.packaging.map((p) => ({ ...p, id: uid('ip_') })) }] });
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
