import { useEffect, useState, type ReactNode } from 'react';
import { Box, Copy, FilePenLine, GripVertical, Handshake, Layers, Plus, SlidersHorizontal, Trash2, Truck, X } from 'lucide-react';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { estPresses, materials } from '../stores';
import { ensureCatalogs } from '../items';
import { opCost, opHours, opQtyFromDef, opTotalQty, packCost, packCount, packLabourCost, packMaterialCost, shipCost } from '../extras';
import { SHIP_METHODS } from '../catalogSeeds';
import { Field } from './ClientForm';
import { DestinationPicker, OperationPicker, ProductPicker, UNIT_LABEL } from './pickers';
import type { EstimateItem, ItemComponent, ItemOperation, ItemPackaging, ItemShipment, OpKind, OperationDef, ProductDef } from '../types';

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
  id: uid('io_'), defId: d.id, name: d.name, family: d.family, kind: d.kind, unit: d.unit, rate: d.rate, setup: d.setup, supplier: d.supplier, amount: 1, ...opQtyFromDef(d),
});
const toPackaging = (p: ProductDef): ItemPackaging => ({
  id: uid('ip_'), productId: p.id, code: p.code, category: p.category, description: p.description, unitCost: p.unitCost, perPackage: 1,
});

/** Pieces that fit on a sheet (best of both orientations), margins included. */
export function calcUps(sheet: { h: number; w: number }, piece: { h: number; w: number }, bleed: number): number {
  const ph = piece.h + 2 * bleed;
  const pw = piece.w + 2 * bleed;
  if (!(sheet.h > 0 && sheet.w > 0 && ph > 0 && pw > 0)) return 1;
  const a = Math.floor(sheet.w / pw) * Math.floor(sheet.h / ph);
  const b = Math.floor(sheet.w / ph) * Math.floor(sheet.h / pw);
  return Math.max(1, a, b);
}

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
export function OperationsEditor({ value, onChange, qty, editable = true, pickRequest = 0, hideAdd = false, onlyKind, emptyText }: { value: ItemOperation[]; onChange: (v: ItemOperation[]) => void; qty: number; editable?: boolean; /** Goes up by one each time the card header's Add button is pressed. */ pickRequest?: number; hideAdd?: boolean; /** Lists, and offers, one kind of operation only. */ onlyKind?: OpKind; emptyText?: string }) {
  const { t, fmtMoney } = useI18n();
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
      {shown.map((o) => {
        const hours = opHours(o, qty);
        return (
          <div key={o.id} {...reorder.row(o.id)} className={`prod-row prod-lined ${reorder.row(o.id).className}`} style={{ gridTemplateColumns: editable ? '20px minmax(0,1fr) auto auto auto' : 'minmax(0,1fr) auto auto auto' }}>
            {reorder.grip(o.id, t('Glisser pour changer l’ordre (ou flèches haut / bas)', 'Drag to reorder (or up / down arrows)'))}
            <div
              className={editable ? 'prod-open' : undefined}
              role={editable ? 'button' : undefined}
              tabIndex={editable ? 0 : undefined}
              title={editable ? t('Ouvrir pour saisir le taux, la mise en route, l’unité…', 'Open to enter rate, set-up, unit…') : undefined}
              onClick={editable ? () => setEditId(o.id) : undefined}
              onKeyDown={editable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditId(o.id); } } : undefined}
            >
              <strong>{o.name}</strong> <span className={`badge ${o.kind === 'external' ? 'badge-warn' : ''}`}>{o.kind === 'external' ? t('Externe', 'External') : t('Interne', 'Internal')}</span>
              <div className="faint small">
                {o.family}{o.supplier ? ` · ${o.supplier}` : ''} · {fmtMoney(o.rate)} / {t(UNIT_LABEL[o.unit])}{o.setup ? ` + ${fmtMoney(o.setup)}` : ''} ·{' '}
                {hours !== null ? `${Math.round(hours * 100) / 100} ${t('h', 'h')}` : `${o.amount} ${o.unit === 'hour' ? t('h', 'h') : o.unit === 'flat' ? t('×', '×') : o.unit === 'thousand' ? t('/ 1 000', '/ 1,000') : t('/ pièce', '/ piece')}`}
              </div>
            </div>
            <strong className="num">{fmtMoney(opCost(o, qty))}</strong>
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
      {editing && <OperationModal op={editing} qty={qty} onClose={() => setEditId(null)} onSave={(p) => { patch(editing.id, p); setEditId(null); }} />}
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
function OperationModal({ op, qty, onSave, onClose }: { op: ItemOperation; qty: number; onSave: (p: Partial<ItemOperation>) => void; onClose: () => void }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const [d, setD] = useState<ItemOperation>(op);
  const set = (p: Partial<ItemOperation>) => setD((x) => ({ ...x, ...p }));
  const hoursNow = opHours(d, qty);
  const per = d.unit === 'hour' ? t('heures', 'hours') : d.unit === 'flat' ? t('fois', 'times') : d.unit === 'thousand' ? t('par 1 000 pièces', 'per 1,000 pieces') : t('par pièce', 'per piece');
  return (
    <Modal
      open
      onClose={onClose}
      title={`${t('Opération', 'Operation')} · ${d.name || ''}`}
      footer={
        <>
          <span className="spacer" />
          <button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button
            className="btn btn-primary"
            onClick={() =>
              onSave({
                name: d.name.trim() || op.name,
                kind: d.kind,
                supplier: d.supplier?.trim() || undefined,
                unit: d.unit,
                rate: d.rate,
                setup: d.setup,
                amount: d.amount,
                notes: d.notes?.trim() || undefined,
                units: d.units || undefined,
                waste: d.waste || undefined,
                qtyOp: d.qtyOp,
                qtyFactor: d.qtyFactor,
                speed: d.speed || undefined,
                speedUnit: d.speedUnit,
                efficiency: d.efficiency,
                crew: d.crew || undefined,
                makeReadyMin: d.makeReadyMin || undefined,
              })
            }
          >
            {t('Enregistrer', 'Save')}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label={t('Nom', 'Name')} span={3}>
          <input className="input" autoFocus value={d.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label={t('Type', 'Type')}>
          <select className="select" value={d.kind} onChange={(e) => set({ kind: e.target.value as ItemOperation['kind'] })}>
            <option value="internal">{t('Interne (atelier)', 'Internal (shop)')}</option>
            <option value="external">{t('Externe (sous-traitance)', 'External (subcontract)')}</option>
          </select>
        </Field>
        <Field label={t('Fournisseur', 'Supplier')} span={2}>
          <input className="input" disabled={d.kind !== 'external'} value={d.supplier ?? ''} onChange={(e) => set({ supplier: e.target.value })} placeholder={d.kind === 'external' ? t('Nom du sous-traitant', 'Subcontractor name') : '—'} />
        </Field>
        <div className="op-qty" style={{ gridColumn: '1 / -1' }}>
          <div className="op-qty-title">{t('Quantité de l’opération', 'Operation quantity')}</div>
          <div className="op-qty-grid">
            <label>
              <span>{t('Unités', 'Units')}</span>
              <input className="input num" type="number" min={0} value={d.units ?? ''} placeholder={fmtNum(qty)} onChange={(e) => set({ units: e.target.value === '' ? undefined : num(e.target.value) })} />
            </label>
            <label>
              <span>{t('Perte requise', 'Waste')}</span>
              <input className="input num" type="number" min={0} value={d.waste ?? ''} onChange={(e) => set({ waste: e.target.value === '' ? undefined : num(e.target.value) })} />
            </label>
            <label>
              <span>{t('Opér.', 'Op.')}</span>
              <select className="select" value={d.qtyOp ?? ''} onChange={(e) => set({ qtyOp: (e.target.value || undefined) as ItemOperation['qtyOp'] })}>
                <option value="">—</option>
                <option value="x">×</option>
                <option value="/">÷</option>
                <option value="+">+</option>
              </select>
            </label>
            <label>
              <span>{t('Facteur', 'Factor')}</span>
              <input className="input num" type="number" min={0} step="0.01" value={d.qtyFactor ?? ''} onChange={(e) => set({ qtyFactor: e.target.value === '' ? undefined : num(e.target.value) })} />
            </label>
            <div className="op-qty-ro">
              <span>{t('Qté totale', 'Total qty')}</span>
              <strong>{fmtNum(opTotalQty(d, qty), 2)}</strong>
            </div>
            <label>
              <span>{t('Vitesse / h', 'Speed / h')}</span>
              <input className="input num" type="number" min={0} step="0.1" value={d.speed ?? ''} onChange={(e) => set({ speed: e.target.value === '' ? undefined : num(e.target.value) })} />
            </label>
            <label>
              <span>{t('Unité de vitesse', 'Speed unit')}</span>
              <select className="select" value={d.speedUnit ?? 'unit'} onChange={(e) => set({ speedUnit: e.target.value as ItemOperation['speedUnit'] })}>
                <option value="unit">{t('unités', 'units')}</option>
                <option value="sheet">{t('feuilles', 'sheets')}</option>
                <option value="sqft">pi²</option>
                <option value="m">m</option>
              </select>
            </label>
            <label>
              <span>{t('Efficacité %', 'Efficiency %')}</span>
              <input className="input num" type="number" min={1} max={200} value={d.efficiency ?? 100} onChange={(e) => set({ efficiency: num(e.target.value) || 100 })} />
            </label>
            <label>
              <span>{t('Mise en route (min)', 'Make-ready (min)')}</span>
              <input className="input num" type="number" min={0} step="1" value={d.makeReadyMin ?? ''} onChange={(e) => set({ makeReadyMin: e.target.value === '' ? undefined : num(e.target.value) })} />
            </label>
            <label>
              <span>{t('Aide(s) requis', 'Helpers')}</span>
              <input className="input num" type="number" min={0} value={d.crew ?? ''} onChange={(e) => set({ crew: e.target.value === '' ? undefined : num(e.target.value) })} />
            </label>
            <div className="op-qty-ro">
              <span>{t('Temps total', 'Total time')}</span>
              <strong>{hoursNow === null ? '—' : fmtHM(hoursNow * 60)}</strong>
            </div>
          </div>
          <p className="faint small" style={{ margin: '6px 0 0' }}>
            {t('Avec une vitesse, les heures se calculent : mise en route + quantité totale ÷ (vitesse × efficacité). « Unités » vide = la quantité de l’item. Les aides requis sont informatifs.', 'With a speed, hours are calculated: make-ready + total quantity ÷ (speed × efficiency). Empty “Units” = the item quantity. Helpers are informational.')}
          </p>
        </div>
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
        <Field label={`${t('Quantité utilisée', 'Amount used')} (${per})`}>
          <input className="input num" type="number" min={0} step="0.25" disabled={hoursNow !== null} value={hoursNow !== null ? Math.round(hoursNow * 100) / 100 : d.amount || ''} onChange={(e) => set({ amount: num(e.target.value) })} title={hoursNow !== null ? t('Calculé avec la vitesse', 'Calculated from the speed') : undefined} />
        </Field>
        <Field label={t('Notes', 'Notes')} span={3}>
          <textarea className="textarea" value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <div className="card" style={{ gridColumn: '1 / -1', padding: 12 }}>
          <span className="small muted">{t('Coût à la quantité choisie', 'Cost at the chosen quantity')} ({fmtNum(qty)}) : </span>
          <strong>{fmtMoney(opCost(d, qty))}</strong>
        </div>
      </div>
      <p className="faint small" style={{ marginBottom: 0 }}>{t('Ces valeurs ne s’appliquent qu’à cet item : le catalogue des opérations n’est pas modifié.', 'These values apply to this item only: the operations catalog is not changed.')}</p>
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
/** Selling price that gives a margin on the selling price. */
const sellOf = (cost: number, marginPct: number) => (marginPct >= 100 ? cost : cost / (1 - marginPct / 100));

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

function Pair({ a, b, onA, onB, step = '0.001' }: { a: number; b: number; onA: (n: number) => void; onB: (n: number) => void; step?: string }) {
  return (
    <div className="row" style={{ gap: 6 }}>
      <input className="input num" type="number" min={0} step={step} value={a || ''} onChange={(e) => onA(num(e.target.value))} />
      <span className="faint">×</span>
      <input className="input num" type="number" min={0} step={step} value={b || ''} onChange={(e) => onB(num(e.target.value))} />
    </div>
  );
}

export function ComponentModal({
  value, qty, isNew, editable, onSave, onDelete, onDuplicate, onClose,
}: {
  value: ItemComponent;
  qty: number;
  isNew: boolean;
  editable: boolean;
  onSave: (c: ItemComponent) => void;
  onDelete: () => void;
  onDuplicate: (c: ItemComponent) => void;
  onClose: () => void;
}) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { rows: presses } = useCollection(estPresses);
  const { rows: mats } = useCollection(materials);
  const [c, setC] = useState<ItemComponent>(value);
  const [tab, setTab] = useState<CTab>('base');
  const [upsManual, setUpsManual] = useState(false);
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
  const sheets = c.ups > 0 ? Math.ceil((qty * c.sets) / c.ups) : 0;
  const opsCost = c.operations.reduce((s, o) => s + opCost(o, qty), 0);
  const packsCost = c.packaging.reduce((s, p) => s + packCost(p, qty), 0);

  const tabs: { id: CTab; label: string }[] = [
    { id: 'base', label: t('Informations de base', 'Basic information') },
    { id: 'prepress', label: t('Prépresse', 'Prepress') },
    { id: 'print', label: t('Support & Impression', 'Stock & print') },
    { id: 'ops', label: t('Opérations et emballages', 'Operations & packaging') },
  ];
  const process = c.printProcess;
  const press = presses.find((p) => p.id === c.pressId);
  const pressList = presses.filter((p) => process === 'none' || p.process === process);

  const save = () => onSave({ ...c, name: c.name.trim() || t('Composante', 'Component') });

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
          <button className="btn btn-ghost" onClick={onClose}>{editable ? t('Annuler', 'Cancel') : t('Fermer', 'Close')}</button>
          {editable && <button className="btn btn-primary" onClick={save}>{t('Enregistrer', 'Save')}</button>}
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
          <div className="form-grid">
            <Field label={t('Nom de la composante', 'Component name')} span={3}>
              <input className="input" autoFocus value={c.name} onChange={(e) => set({ name: e.target.value })} placeholder={t('Ex. : Couvercle, base, livret…', 'E.g. Lid, base, booklet…')} />
            </Field>
            <Field label={t('Format fini — H × L (po)', 'Finished size — H × W (in)')}>
              <Pair a={c.finished.h} b={c.finished.w} onA={(h) => set({ finished: { ...c.finished, h } })} onB={(w) => set({ finished: { ...c.finished, w } })} />
            </Field>
            <Field label={t('Profondeur (po)', 'Depth (in)')}>
              <input className="input num" type="number" min={0} step="0.001" value={c.finished.d || ''} onChange={(e) => set({ finished: { ...c.finished, d: num(e.target.value) } })} />
            </Field>
            <Field label={t('Format ouvert — H × L (po)', 'Open size — H × W (in)')}>
              <Pair a={c.open.h} b={c.open.w} onA={(h) => set({ open: { ...c.open, h } })} onB={(w) => set({ open: { ...c.open, w } })} />
            </Field>
            <Field label={t('Procédé d’impression', 'Print process')}>
              <select className="select" value={c.printProcess} onChange={(e) => set({ printProcess: e.target.value as ItemComponent['printProcess'], pressId: undefined })}>
                <option value="digital">{t('Numérique', 'Digital')}</option>
                <option value="offset">Offset</option>
                <option value="flexo">Flexo</option>
                <option value="none">{t('Aucun', 'None')}</option>
              </select>
            </Field>
            <Field label={t('Marges perdues', 'Lost margins')}>
              <div className="row" style={{ gap: 8 }}>
                <label className="check"><input type="checkbox" checked={c.bleed} onChange={(e) => set({ bleed: e.target.checked })} /> {t('Oui', 'Yes')}</label>
                <input className="input num" type="number" min={0} step="0.001" disabled={!c.bleed} value={c.bleedIn} onChange={(e) => set({ bleedIn: num(e.target.value) })} />
                <span className="faint small">po</span>
              </div>
            </Field>
            <Field label={t('Nombre de formes', 'Number of forms')}>
              <input className="input num" type="number" min={1} value={c.forms} onChange={(e) => set({ forms: Math.max(1, num(e.target.value)) })} />
            </Field>
            <Field label={t('Pages par forme', 'Pages per form')}>
              <input className="input num" type="number" min={1} value={c.pagesPerForm} onChange={(e) => set({ pagesPerForm: Math.max(1, num(e.target.value)) })} />
            </Field>
            <Field label={t('Total de pages', 'Total pages')}>
              <input className="input num" value={totalPages} readOnly />
            </Field>
            <Field label={t('Type', 'Kind')}>
              <div className="row" style={{ gap: 16, height: 38 }}>
                <label className="check"><input type="checkbox" checked={c.booklet} onChange={(e) => set({ booklet: e.target.checked })} /> {t('Cahier', 'Booklet')}</label>
                <label className="check"><input type="checkbox" checked={c.cover} onChange={(e) => set({ cover: e.target.checked })} /> {t('Couverture', 'Cover')}</label>
              </div>
            </Field>
            <Field label={t('Nombre de lots', 'Number of lots')}>
              <input className="input num" type="number" min={1} value={c.lots} onChange={(e) => set({ lots: Math.max(1, num(e.target.value)) })} />
            </Field>
            <Field label={t('Nombre de jeux', 'Number of sets')}>
              <input className="input num" type="number" min={1} value={c.sets} onChange={(e) => set({ sets: Math.max(1, num(e.target.value)) })} />
            </Field>
          </div>
        )}

        {tab === 'prepress' && (
          <div className="form-grid">
            <Field label={t('Épreuve', 'Proof')}>
              <select className="select" value={c.prepress.proof} onChange={(e) => set({ prepress: { ...c.prepress, proof: e.target.value as ItemComponent['prepress']['proof'] } })}>
                <option value="none">{t('Aucune', 'None')}</option>
                <option value="digital">{t('Épreuve numérique (PDF)', 'Digital proof (PDF)')}</option>
                <option value="physical">{t('Épreuve physique', 'Physical proof')}</option>
              </select>
            </Field>
            <Field label={t('Heures de prépresse', 'Prepress hours')}>
              <input className="input num" type="number" min={0} step="0.25" value={c.prepress.hours} onChange={(e) => set({ prepress: { ...c.prepress, hours: num(e.target.value) } })} />
            </Field>
            <label className="check" style={{ alignSelf: 'end', height: 38 }}>
              <input type="checkbox" checked={c.prepress.artworkReady} onChange={(e) => set({ prepress: { ...c.prepress, artworkReady: e.target.checked } })} /> {t('Fichiers du client prêts à imprimer', 'Client files print-ready')}
            </label>
            <Field label={t('Notes de prépresse', 'Prepress notes')} span={3}>
              <textarea className="textarea" value={c.prepress.notes} onChange={(e) => set({ prepress: { ...c.prepress, notes: e.target.value } })} />
            </Field>
          </div>
        )}

        {tab === 'print' && (
          <div className="form-grid">
            <Field label={t('Support à imprimer', 'Stock to print on')} span={3}>
              <select className="select" value={c.materialId ?? ''} onChange={(e) => set({ materialId: e.target.value || undefined })}>
                <option value="">{t('— Choisir —', '— Choose —')}</option>
                {mats.map((m) => <option key={m.id} value={m.id}>{m.name} — {m.caliper} ({m.code})</option>)}
              </select>
            </Field>
            <Field label={t('Format d’impression — H × L (po)', 'Print size — H × W (in)')}>
              <Pair a={c.printSize.h} b={c.printSize.w} onA={(h) => set({ printSize: { ...c.printSize, h } })} onB={(w) => set({ printSize: { ...c.printSize, w } })} step="0.01" />
            </Field>
            <Field label={t('Pièces par feuille (ups)', 'Pieces per sheet (ups)')}>
              <div className="row" style={{ gap: 8 }}>
                <input className="input num" type="number" min={1} value={c.ups} onChange={(e) => { setUpsManual(true); set({ ups: Math.max(1, num(e.target.value)) }); }} />
                {upsManual && c.ups !== autoUps && (
                  <button className="btn btn-sm" type="button" onClick={() => setUpsManual(false)} title={t('Recalculer', 'Recalculate')}>{t('Auto', 'Auto')}: {autoUps}</button>
                )}
              </div>
            </Field>
            <Field label={t('Presse', 'Press')}>
              <select className="select" value={c.pressId ?? ''} onChange={(e) => set({ pressId: e.target.value || undefined })}>
                <option value="">{t('— Choisir —', '— Choose —')}</option>
                {pressList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              {press?.maxWidthIn && press.maxHeightIn && (c.printSize.w > press.maxWidthIn || c.printSize.h > press.maxHeightIn) && (
                <span className="small" style={{ color: 'var(--danger, #c0392b)' }}>{t(`Dépasse la feuille maximale de la presse (${press.maxHeightIn} × ${press.maxWidthIn} po)`, `Larger than the press's maximum sheet (${press.maxHeightIn} × ${press.maxWidthIn} in)`)}</span>
              )}
            </Field>
            <Field label={t('Niveau de difficulté', 'Difficulty level')}>
              <select className="select" value={c.difficulty} onChange={(e) => set({ difficulty: e.target.value as ItemComponent['difficulty'] })}>
                <option value="easy">{t('Facile', 'Easy')}</option>
                <option value="medium">{t('Moyen', 'Medium')}</option>
                <option value="hard">{t('Difficile', 'Hard')}</option>
              </select>
            </Field>
            <Field label={t('Encres — recto', 'Inks — front')}>
              <input className="input num" type="number" min={0} max={12} disabled={process === 'none'} value={c.inksFront} onChange={(e) => set({ inksFront: num(e.target.value) })} />
            </Field>
            <Field label={t('Encres — verso', 'Inks — back')}>
              <input className="input num" type="number" min={0} max={12} disabled={process === 'none'} value={c.inksBack} onChange={(e) => set({ inksBack: num(e.target.value) })} />
            </Field>
            {process === 'digital' && (
              <p className="faint small" style={{ gridColumn: '1 / -1', margin: 0 }}>{t('Numérique : l’encre est incluse dans le coût du clic.', 'Digital: ink is included in the click cost.')}</p>
            )}
            <div className="card" style={{ gridColumn: '1 / -1', padding: 12 }}>
              <span className="small muted">{t('Feuilles nécessaires pour la quantité choisie', 'Sheets needed for the chosen quantity')} ({fmtNum(qty)} × {c.sets}) : </span>
              <strong>{fmtNum(sheets)}</strong>
            </div>
          </div>
        )}

        {tab === 'ops' && (
          <div className="stack" style={{ gap: 24 }}>
            <div>
              <div className="row" style={{ marginBottom: 6 }}><strong>{t('Opérations de cette composante', 'Operations of this component')}</strong><span className="spacer" /><strong>{fmtMoney(opsCost)}</strong></div>
              <OperationsEditor value={c.operations} onChange={(operations) => set({ operations })} qty={qty} editable={editable} />
            </div>
            <div>
              <div className="row" style={{ marginBottom: 6 }}><strong>{t('Emballages de cette composante', 'Packaging of this component')}</strong><span className="spacer" /><strong>{fmtMoney(packsCost)}</strong></div>
              <PackagingEditor value={c.packaging} onChange={(packaging) => set({ packaging })} qty={qty} editable={editable} />
            </div>
          </div>
        )}
      </fieldset>
    </Modal>
  );
}

/* ---------------------------------------------------------------- the four cards */

function Card({ icon, title, total, action, extra, children }: { icon: ReactNode; title: string; total: string; action?: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="card prod-card">
      <div className="card-head row">
        {icon}
        <strong className="prod-title">{title}</strong>
        <span className="spacer" />
        {extra}
        <strong className="prod-total">{total}</strong>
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
  const comps = item.components ?? [];
  const ops = item.operations ?? [];
  const subOps = ops.filter((o) => o.kind === 'external');
  const inOps = ops.filter((o) => o.kind !== 'external');
  const packs = item.packaging ?? [];
  const shipping = item.shipping ?? { pickup: false, shipments: [] };
  const [editing, setEditing] = useState<{ c: ItemComponent; isNew: boolean } | null>(null);
  const [destPick, setDestPick] = useState(false);
  const [shipEdit, setShipEdit] = useState<string | null>(null);
  /** Header "Ajouter" buttons ask the lists below to open their picker. */
  const [opAsk, setOpAsk] = useState(0);
  const [packAsk, setPackAsk] = useState(0);

  useEffect(() => {
    ensureCatalogs().catch(() => {});
  }, []);

  const compCost = (c: ItemComponent) => c.operations.reduce((s, o) => s + opCost(o, qty), 0) + c.packaging.reduce((s, p) => s + packCost(p, qty), 0);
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
        total={fmtMoney(comps.reduce((s, c) => s + compCost(c), 0))}
        action={add(() => setEditing({ c: blankComponent(), isNew: true }))}
      >
        {comps.length === 0 && <div className="prod-empty">{t('Aucune composante : couvercle, base, livret, insertion…', 'No component: lid, base, booklet, insert…')}</div>}
        {comps.map((c) => (
          <div
            key={c.id}
            className="prod-row prod-lined clickable"
            style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}
            role="button"
            tabIndex={0}
            title={`${c.finished.h || c.finished.w ? `${c.finished.h} × ${c.finished.w} po · ` : ''}${c.printProcess === 'none' ? t('Sans impression', 'No print') : `${c.printProcess} ${c.inksFront}/${c.inksBack}`} · ${c.operations.length} ${t('op.', 'op.')} · ${c.packaging.length} ${t('emb.', 'pkg.')}`}
            onClick={() => setEditing({ c, isNew: false })}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setEditing({ c, isNew: false }))}
          >
            <span className="prod-name">{c.name}</span>
            <strong className="num">{fmtMoney(compCost(c))}</strong>
          </div>
        ))}
      </Card>

      <Card
        icon={<Handshake size={16} />}
        title={t('Sous-traitance', 'Subcontracting')}
        total={fmtMoney(subOps.reduce((s, o) => s + opCost(o, qty), 0))}
        action={add(() => setOpAsk((n) => n + 1))}
      >
        <OperationsEditor value={ops} onChange={(operations) => onChange({ operations })} qty={qty} editable={editable} pickRequest={opAsk} hideAdd onlyKind="external" emptyText={t('Aucune sous-traitance.', 'No subcontracting.')} />
        {inOps.length > 0 && (
          <div className="prod-note">
            {inOps.length} {t('opération(s) interne(s) du gabarit', 'internal operation(s) from the template')} · {fmtMoney(inOps.reduce((s, o) => s + opCost(o, qty), 0))} — {t('comptées dans le prix, visibles dans la grille de chiffrage', 'counted in the price, shown in the costing grid')}
          </div>
        )}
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
          editable={editable}
          onClose={() => setEditing(null)}
          onSave={saveComponent}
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
