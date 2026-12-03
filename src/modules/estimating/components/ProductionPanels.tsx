import { useEffect, useState, type ReactNode } from 'react';
import { Box, Copy, Layers, Plus, Settings2, Trash2, Truck, X } from 'lucide-react';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { estPresses, materials } from '../stores';
import { ensureCatalogs } from '../items';
import { opCost, packCost, shipCost } from '../extras';
import { SHIP_METHODS } from '../catalogSeeds';
import { Field } from './ClientForm';
import { DestinationPicker, OperationPicker, ProductPicker, UNIT_LABEL } from './pickers';
import type { EstimateItem, ItemComponent, ItemOperation, ItemPackaging, ItemShipment, OperationDef, ProductDef } from '../types';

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
  id: uid('io_'), defId: d.id, name: d.name, family: d.family, kind: d.kind, unit: d.unit, rate: d.rate, setup: d.setup, supplier: d.supplier, amount: 1,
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

/** The operations of a component or of the whole item, each with how much of it is used (hours, times per piece…). */
export function OperationsEditor({ value, onChange, qty, editable = true }: { value: ItemOperation[]; onChange: (v: ItemOperation[]) => void; qty: number; editable?: boolean }) {
  const { t, fmtMoney } = useI18n();
  const [picking, setPicking] = useState(false);
  const patch = (id: string, p: Partial<ItemOperation>) => onChange(value.map((o) => (o.id === id ? { ...o, ...p } : o)));
  return (
    <div>
      {value.length === 0 && <div className="prod-empty">{t('Aucune opération.', 'No operation.')}</div>}
      {value.map((o) => (
        <div key={o.id} className="prod-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto auto' }}>
          <div>
            <strong>{o.name}</strong> <span className={`badge ${o.kind === 'external' ? 'badge-warn' : ''}`}>{o.kind === 'external' ? t('Externe', 'External') : t('Interne', 'Internal')}</span>
            <div className="faint small">{o.family}{o.supplier ? ` · ${o.supplier}` : ''} · {fmtMoney(o.rate)} / {t(UNIT_LABEL[o.unit])}{o.setup ? ` + ${fmtMoney(o.setup)}` : ''}</div>
          </div>
          <label className="row small" style={{ gap: 6 }}>
            <input className="input input-sm num" type="number" min={0} step="0.25" style={{ width: 80 }} disabled={!editable} value={o.amount} onChange={(e) => patch(o.id, { amount: num(e.target.value) })} />
            {o.unit === 'hour' ? t('h', 'h') : o.unit === 'flat' ? t('×', '×') : o.unit === 'thousand' ? t('/ 1 000', '/ 1,000') : t('/ pièce', '/ piece')}
          </label>
          <strong className="num">{fmtMoney(opCost(o, qty))}</strong>
          {editable && (
            <button className="btn btn-ghost btn-sm" type="button" aria-label={t('Retirer', 'Remove')} onClick={() => onChange(value.filter((x) => x.id !== o.id))}><X size={14} /></button>
          )}
        </div>
      ))}
      {editable && (
        <button className="btn btn-sm" type="button" style={{ marginTop: 10 }} onClick={() => setPicking(true)}>
          <Plus size={14} /> {t('Ajouter une opération', 'Add an operation')}
        </button>
      )}
      <OperationPicker open={picking} onClose={() => setPicking(false)} onPick={(d) => { onChange([...value, toOperation(d)]); setPicking(false); }} />
    </div>
  );
}

/** What the item (or a component) is packed in. */
export function PackagingEditor({ value, onChange, qty, editable = true }: { value: ItemPackaging[]; onChange: (v: ItemPackaging[]) => void; qty: number; editable?: boolean }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const [picking, setPicking] = useState(false);
  const patch = (id: string, p: Partial<ItemPackaging>) => onChange(value.map((o) => (o.id === id ? { ...o, ...p } : o)));
  return (
    <div>
      {value.length === 0 && <div className="prod-empty">{t('Aucun emballage.', 'No packaging.')}</div>}
      {value.map((p) => (
        <div key={p.id} className="prod-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto auto' }}>
          <div>
            <strong className="mono">{p.code}</strong> <span className="faint small">{p.category}</span>
            <div className="small">{p.description}</div>
            <div className="faint small">{fmtNum(Math.ceil(qty / Math.max(1, p.perPackage)))} {t('emballage(s)', 'package(s)')} × {fmtMoney(p.unitCost)}</div>
          </div>
          <label className="row small" style={{ gap: 6 }}>
            {t('Pièces / emb.', 'Pieces / pkg')}
            <input className="input input-sm num" type="number" min={1} style={{ width: 76 }} disabled={!editable} value={p.perPackage} onChange={(e) => patch(p.id, { perPackage: Math.max(1, num(e.target.value)) })} />
          </label>
          <strong className="num">{fmtMoney(packCost(p, qty))}</strong>
          {editable && (
            <button className="btn btn-ghost btn-sm" type="button" aria-label={t('Retirer', 'Remove')} onClick={() => onChange(value.filter((x) => x.id !== p.id))}><X size={14} /></button>
          )}
        </div>
      ))}
      {editable && (
        <button className="btn btn-sm" type="button" style={{ marginTop: 10 }} onClick={() => setPicking(true)}>
          <Plus size={14} /> {t('Ajouter un emballage', 'Add packaging')}
        </button>
      )}
      <ProductPicker open={picking} onClose={() => setPicking(false)} onPick={(p) => { onChange([...value, toPackaging(p)]); setPicking(false); }} />
    </div>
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

function Card({ icon, title, total, action, children }: { icon: ReactNode; title: string; total: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card prod-card">
      <div className="card-head row">
        {icon}
        <strong>{title}</strong>
        <span className="spacer" />
        <strong>{total}</strong>
        {action}
      </div>
      <div className="prod-body">{children}</div>
    </section>
  );
}

/** Composantes, global operations, global packaging and transport of one item. */
export function ProductionPanels({ item, onChange, qty, editable }: { item: EstimateItem; onChange: (p: Partial<EstimateItem>) => void; qty: number; editable: boolean }) {
  const { t, fmtMoney } = useI18n();
  const comps = item.components ?? [];
  const ops = item.operations ?? [];
  const packs = item.packaging ?? [];
  const shipping = item.shipping ?? { pickup: false, shipments: [] };
  const [editing, setEditing] = useState<{ c: ItemComponent; isNew: boolean } | null>(null);
  const [destPick, setDestPick] = useState(false);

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
  const add = (onClick: () => void) =>
    editable ? (
      <button className="btn btn-sm" type="button" onClick={onClick}><Plus size={14} /> {t('Ajouter', 'Add')}</button>
    ) : null;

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
          <div key={c.id} className="prod-row clickable" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }} onClick={() => setEditing({ c, isNew: false })}>
            <div>
              <strong>{c.name}</strong>
              <div className="faint small">
                {c.finished.h || c.finished.w ? `${c.finished.h} × ${c.finished.w} po · ` : ''}
                {c.printProcess === 'none' ? t('Sans impression', 'No print') : `${c.printProcess} ${c.inksFront}/${c.inksBack}`} · {c.operations.length} {t('op.', 'op.')} · {c.packaging.length} {t('emb.', 'pkg.')}
              </div>
            </div>
            <strong className="num">{fmtMoney(compCost(c))}</strong>
          </div>
        ))}
      </Card>

      <Card
        icon={<Settings2 size={16} />}
        title={t('Opérations globales', 'Global operations')}
        total={fmtMoney(ops.reduce((s, o) => s + opCost(o, qty), 0))}
      >
        <OperationsEditor value={ops} onChange={(operations) => onChange({ operations })} qty={qty} editable={editable} />
      </Card>

      <Card
        icon={<Box size={16} />}
        title={t('Emballages globaux', 'Global packaging')}
        total={fmtMoney(packs.reduce((s, p) => s + packCost(p, qty), 0))}
      >
        <PackagingEditor value={packs} onChange={(packaging) => onChange({ packaging })} qty={qty} editable={editable} />
      </Card>

      <Card
        icon={<Truck size={16} />}
        title={t('Transports & Livraisons', 'Transport & delivery')}
        total={fmtMoney(shipCost(shipping))}
        action={editable && !shipping.pickup ? <button className="btn btn-sm" type="button" onClick={() => setDestPick(true)}><Plus size={14} /> {t('Ajouter', 'Add')}</button> : null}
      >
        <label className="check" style={{ padding: '4px 4px 10px' }}>
          <input type="checkbox" disabled={!editable} checked={shipping.pickup} onChange={(e) => setShipping({ pickup: e.target.checked })} /> {t('Client vient chercher', 'Customer picks up')}
        </label>
        {shipping.pickup ? (
          <div className="prod-empty">{t('Aucune livraison : le client récupère la commande.', 'No delivery: the customer collects the order.')}</div>
        ) : shipping.shipments.length === 0 ? (
          <div className="prod-empty">{t('Aucune destination. Choisissez un lieu ou cochez « Client vient chercher ».', 'No destination. Pick a place or tick “Customer picks up”.')}</div>
        ) : (
          shipping.shipments.map((s) => (
            <div key={s.id} className="prod-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto auto' }}>
              <div>
                <strong>{s.name}</strong>
                {s.address && <div className="faint small">{s.address}</div>}
              </div>
              <select className="select input-sm" disabled={!editable} value={s.method ?? ''} onChange={(e) => patchShipment(s.id, { method: e.target.value || undefined })} aria-label={t('Mode', 'Method')}>
                <option value="">{t('Mode…', 'Method…')}</option>
                {SHIP_METHODS.map((m) => <option key={m}>{m}</option>)}
              </select>
              <input className="input input-sm num" type="number" min={0} step="0.01" disabled={!editable} value={s.cost} onChange={(e) => patchShipment(s.id, { cost: num(e.target.value) })} aria-label={t('Coût', 'Cost')} />
              {editable && <button className="btn btn-ghost btn-sm" type="button" aria-label={t('Retirer', 'Remove')} onClick={() => setShipping({ shipments: shipping.shipments.filter((x) => x.id !== s.id) })}><X size={14} /></button>}
            </div>
          ))
        )}
      </Card>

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
