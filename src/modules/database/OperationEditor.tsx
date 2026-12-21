import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { estOperations, materials as materialsStore } from '../estimating/stores';
import { bcVendors } from '../accounting/stores';
import { machineOf } from '../estimating/machine';
import type { OperationDef, QtyOp } from '../estimating/types';

const QTY_OPS: { key: QtyOp; label: string }[] = [
  { key: 'x', label: 'X' },
  { key: '/', label: '÷' },
  { key: '+', label: '+' },
];
/** Square feet in one square metre: materials are priced per m², the sheet shows them per sq ft. */
const SQFT_PER_M2 = 10.7639;

/** The standard operation sheet: one layout for every operation of the catalog (internal or external). */

const lab: CSSProperties = { fontSize: 12, color: 'var(--text-2)', display: 'grid', gap: 4, alignContent: 'start' };
const box: CSSProperties = { border: '1px solid var(--border)', borderRadius: 10, padding: 16, background: 'var(--bg-elev)' };
const h4: CSSProperties = { margin: '0 0 10px', fontSize: 14, color: 'var(--accent)' };

function F({ label, children, style }: { label: string; children: ReactNode; style?: CSSProperties }) {
  return <label style={{ ...lab, ...style }}><span>{label}</span>{children}</label>;
}
function Num({ v, on, step = 1, w }: { v: number | undefined; on: (n: number | undefined) => void; step?: number; w?: number }) {
  return (
    <input
      className="input num"
      type="number"
      min={0}
      step={step}
      style={w ? { width: w } : undefined}
      value={v ?? ''}
      onChange={(e) => on(e.target.value === '' ? undefined : +e.target.value)}
    />
  );
}
function Seg<T extends string>({ value, options, on }: { value: T; options: { key: T; label: string }[]; on: (v: T) => void }) {
  return (
    <div className="seg" role="group">
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} className={`chip ${value === o.key ? 'on' : ''}`} onClick={() => on(o.key)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Reduce a picture to at most ~100 kB (JPEG data URL). */
async function shrink(file: File, maxBytes = 100_000): Promise<string> {
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
  for (let i = 0; i < 8; i++) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.82, 0.7, 0.58, 0.46]) {
      const url = c.toDataURL('image/jpeg', q);
      if (url.length * 0.75 <= maxBytes) return url;
    }
    scale *= 0.75;
  }
  throw new Error('too big');
}

export function OperationEditor({
  value, isNew, onChange, onSave, onDelete, onDuplicate, onClose,
}: {
  value: OperationDef | null;
  isNew: boolean;
  onChange: (v: OperationDef) => void;
  onSave: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const { rows: mats } = useCollection(materialsStore);
  const { rows: allOps } = useCollection(estOperations);
  const { rows: vendors } = useCollection(bcVendors);
  const suppliers = useMemo(() => [...new Set([...vendors.map((x) => x.name), ...allOps.map((o) => o.supplier ?? '')].map((x) => x.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [vendors, allOps]);
  const machines = useMemo(() => [...new Set(allOps.map(machineOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })), [allOps]);
  const [busy, setBusy] = useState(false);
  const v = value;
  const set = (patch: Partial<OperationDef>) => v && onChange({ ...v, ...patch });
  const ok = !!v && !!v.name.trim() && !!v.family.trim();

  const pickImage = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      set({ image: await shrink(f) });
    } catch {
      toast(t('Image trop lourde ou illisible (100 ko max.).', 'Image too large or unreadable (100 kB max).'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const unitFor = (calc: 'hour' | 'area') => (calc === 'area' ? 'unit' : 'hour');

  return (
    <Modal
      open={!!v}
      onClose={onClose}
      wide
      title={v ? (isNew ? t('Nouvelle opération', 'New operation') : v.name || t('Opération', 'Operation')) : ''}
      footer={
        <>
          <button className="btn" disabled={isNew} onClick={onDelete}><Trash2 size={15} /> {t('Supprimer', 'Delete')}</button>
          <button className="btn" disabled={isNew} onClick={onDuplicate}>{t('Dupliquer', 'Duplicate')}</button>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={!ok} onClick={onSave}>{t('Enregistrer', 'Save')}</button>
        </>
      }
    >
      {v && (
        <div style={{ display: 'grid', gap: 14 }}>
          {/* Identity */}
          <div style={box}>
            <div className="row row-wrap" style={{ gap: 18, marginBottom: 10 }}>
              <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={v.kind === 'internal'} onChange={() => set({ kind: 'internal', supplier: undefined })} /> {t('Interne', 'Internal')}</label>
              <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={v.kind === 'external'} onChange={() => set({ kind: 'external', supplier: v.supplier ?? '' })} /> {t('Externe', 'External')}</label>
              <span className="spacer" />
              <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={v.active !== false} onChange={(e) => set({ active: e.target.checked })} /> {t('Actif', 'Active')}</label>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <F label={t('Famille', 'Family')}><input className="input" value={v.family} onChange={(e) => set({ family: e.target.value })} /></F>
              <F label={t('Machine', 'Machine')}><input className="input" list="op-machines" value={v.machine ?? ''} placeholder={machineOf({ ...v, machine: undefined }) || t('ex. Eve, Lamineuse AMIGA', 'e.g. Eve, AMIGA laminator')} onChange={(e) => set({ machine: e.target.value || undefined })} /><datalist id="op-machines">{machines.map((c) => <option key={c} value={c} />)}</datalist></F>
              <F label={t('Nom interne', 'Internal name')}><input className="input" value={v.name} onChange={(e) => set({ name: e.target.value })} /></F>
              <F label={t('Nom client (Français)', 'Customer name (French)')}><input className="input" value={v.nameFr ?? ''} onChange={(e) => set({ nameFr: e.target.value })} /></F>
              <F label={t('Nom client (Anglais)', 'Customer name (English)')}><input className="input" value={v.nameEn ?? ''} onChange={(e) => set({ nameEn: e.target.value })} /></F>
            </div>
            <div style={{ marginTop: 12 }}>
              <F label={t('Notes (machine, capacité, limites)', 'Notes (machine, capacity, limits)')}>
                <textarea className="input" rows={v.notes ? Math.min(8, v.notes.split('\n').length + 1) : 2} style={{ resize: 'vertical' }} value={v.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} />
              </F>
            </div>
          </div>

          {/* External (supplier) operation: cost-based sheet */}
          {v.kind === 'external' && (
            <div style={box}>
              <h4 style={h4}>{t('Externe', 'External')}</h4>
              <label className="row" style={{ gap: 8, marginBottom: 12, fontSize: 13 }}>
                <input type="checkbox" checked={!!v.showOnProposal} onChange={(e) => set({ showOnProposal: e.target.checked })} />
                {t('Afficher sur proposition client', 'Show on the customer proposal')}
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 1.6fr) repeat(3, minmax(120px, 1fr)) minmax(120px, 1fr)', gap: 12 }}>
                <F label={t('Fournisseur par défaut', 'Default supplier')}>
                  <input className="input" list="op-suppliers" value={v.supplier ?? ''} placeholder={t('Choisir ou écrire…', 'Pick or type…')} onChange={(e) => set({ supplier: e.target.value })} />
                  <datalist id="op-suppliers">{suppliers.map((n) => <option key={n} value={n} />)}</datalist>
                </F>
                <F label={t('Coûtant minimum ($)', 'Minimum cost ($)')}><Num v={v.minCost} step={0.01} on={(n) => set({ minCost: n })} /></F>
                <F label={t('Mise en train ($)', 'Set-up ($)')}><Num v={v.setup} step={0.01} on={(n) => set({ setup: n ?? 0 })} /></F>
                <F label={t('Coûtant unitaire ($)', 'Unit cost ($)')}><Num v={v.rate} step={0.0001} on={(n) => set({ rate: n ?? 0 })} /></F>
                <F label={t('Unité', 'Unit')}>
                  <select className="select" value={v.unit} onChange={(e) => set({ unit: e.target.value as OperationDef['unit'] })}>
                    <option value="thousand">{t('mille', 'thousand')}</option>
                    <option value="unit">{t('unité', 'unit')}</option>
                    <option value="hour">{t('heure', 'hour')}</option>
                    <option value="flat">{t('forfait', 'flat charge')}</option>
                  </select>
                </F>
              </div>
            </div>
          )}

          {/* Calculation */}
          {v.kind !== 'external' && (
          <div style={box}>
            <div className="row row-wrap" style={{ gap: 16, marginBottom: 12 }}>
              <Seg
                value={v.calc ?? 'hour'}
                options={[{ key: 'hour', label: t('Calcul à l’heure', 'Hourly') }, { key: 'area', label: t('Calcul au pi²', 'Per sq ft') }]}
                on={(calc) => set({ calc, unit: unitFor(calc) })}
              />
              <Seg
                value={v.basis ?? 'finished'}
                options={[{ key: 'finished', label: t('Produit fini', 'Finished product') }, { key: 'sheets', label: t('Feuilles de presse', 'Press sheets') }]}
                on={(basis) => set({ basis })}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12 }}>
              <F label={t('Taux horaire coûtant ($)', 'Cost rate ($/h)')}><Num v={v.costRate} step={0.01} on={(n) => set({ costRate: n })} /></F>
              <F label={t('Taux horaire vendant ($)', 'Selling rate ($/h)')}><Num v={v.rate} step={0.01} on={(n) => set({ rate: n ?? 0 })} /></F>
              <F label={t('Vitesse', 'Speed')}><Num v={v.speed} on={(n) => set({ speed: n })} /></F>
              <F label={t('Unité vitesse par heure', 'Speed unit per hour')}>
                <select className="select" value={v.speedUnit ?? 'unit'} onChange={(e) => set({ speedUnit: e.target.value as OperationDef['speedUnit'] })}>
                  <option value="unit">{t('unité', 'unit')}</option>
                  <option value="sheet">{t('feuille', 'sheet')}</option>
                  <option value="sqft">{t('pi²', 'sq ft')}</option>
                  <option value="m">{t('mètre', 'metre')}</option>
                </select>
              </F>
              <F label={t('Temps min. d’opération', 'Minimum run time')}><input className="input num" placeholder="00:00:00" value={v.minTime ?? ''} onChange={(e) => set({ minTime: e.target.value })} /></F>
              <F label={t('Temps MET', 'Make-ready time')}><input className="input num" placeholder="00:00:00" value={v.makeReady ?? ''} onChange={(e) => set({ makeReady: e.target.value })} /></F>
              <F label={t('Mise en train par lot add’l', 'Make-ready per extra lot')}><input className="input num" placeholder="00:00:00" value={v.makeReadyLot ?? ''} onChange={(e) => set({ makeReadyLot: e.target.value })} /></F>
              <F label={t('Mise en route ($)', 'Set-up ($)')}><Num v={v.setup} step={0.01} on={(n) => set({ setup: n ?? 0 })} /></F>
              <F label={t('Employés', 'Staff')}><Num v={v.crew} on={(n) => set({ crew: n })} /></F>
              <F label={t('Quantité · Opér.', 'Quantity · Oper.')}>
                <select className="select" value={v.qtyOp ?? ''} onChange={(e) => set({ qtyOp: (e.target.value || undefined) as QtyOp | undefined })}>
                  <option value="">—</option>
                  {QTY_OPS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </F>
              <F label={t('Facteur Qté', 'Qty factor')}><Num v={v.qtyFactor} step={0.01} on={(n) => set({ qtyFactor: n })} /></F>
            </div>
          </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            {/* Formats and speed penalty */}
            <div style={box}>
              <h4 style={h4}>{t('Formats (facultatif)', 'Formats (optional)')}</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1fr', gap: 8, alignItems: 'center' }}>
                <span />
                <span className="faint small">{t('Largeur', 'Width')}</span>
                <span className="faint small">{t('Hauteur', 'Height')}</span>
                <span className="small">{t('Maximum papier', 'Max paper')}</span>
                <Num v={v.paperMax?.w} on={(n) => set({ paperMax: { w: n ?? 0, h: v.paperMax?.h ?? 0 } })} />
                <Num v={v.paperMax?.h} on={(n) => set({ paperMax: { w: v.paperMax?.w ?? 0, h: n ?? 0 } })} />
                <span className="small">{t('Minimum papier', 'Min paper')}</span>
                <Num v={v.paperMin?.w} on={(n) => set({ paperMin: { w: n ?? 0, h: v.paperMin?.h ?? 0 } })} />
                <Num v={v.paperMin?.h} on={(n) => set({ paperMin: { w: v.paperMin?.w ?? 0, h: n ?? 0 } })} />
              </div>
              <h4 style={{ ...h4, marginTop: 16 }}>{t('Pénalité sur la vitesse (facultatif)', 'Speed penalty (optional)')}</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                <F label={t('Épaisseur < que (po)', 'Caliper < (in)')}><Num v={v.slowThinBelow} step={0.001} on={(n) => set({ slowThinBelow: n })} /></F>
                <F label={t('Réduction (%)', 'Reduction (%)')}><Num v={v.slowThinPct} on={(n) => set({ slowThinPct: n })} /></F>
                <F label={t('Épaisseur > que (po)', 'Caliper > (in)')}><Num v={v.slowThickAbove} step={0.001} on={(n) => set({ slowThickAbove: n })} /></F>
                <F label={t('Réduction (%)', 'Reduction (%)')}><Num v={v.slowThickPct} on={(n) => set({ slowThickPct: n })} /></F>
              </div>
            </div>

            {/* Waste and run tiers */}
            <div style={box}>
              <h4 style={h4}>{t('Pertes applicables', 'Applicable waste')}</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                <F label={v.kind === 'external' ? t('Départ (unités)', 'Start (units)') : t('Départ (feuilles presse)', 'Start (press sheets)')}><Num v={v.wasteStart} on={(n) => set({ wasteStart: n })} /></F>
                <F label={v.kind === 'external' ? t('Minimum (unités)', 'Minimum (units)') : t('Minimum (feuilles presse)', 'Minimum (press sheets)')}><Num v={v.wasteMin} on={(n) => set({ wasteMin: n })} /></F>
              </div>
              <div className="row" style={{ margin: '14px 0 6px' }}>
                <strong className="small">{t('Tirage', 'Run length')}</strong>
                <span className="spacer" />
                <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Ajouter un palier', 'Add a tier')} onClick={() => set({ runs: [...(v.runs ?? []), { id: uid('r'), from: 0, to: 0, pct: 0, speed: 0 }] })}><Plus size={16} /></button>
              </div>
              <table className="table">
                <thead><tr><th>{t('De', 'From')}</th><th>{t('À', 'To')}</th><th>%</th><th>{t('Vitesse', 'Speed')}</th><th /></tr></thead>
                <tbody>
                  {(v.runs ?? []).map((r) => {
                    const up = (patch: Partial<typeof r>) => set({ runs: (v.runs ?? []).map((x) => (x.id === r.id ? { ...x, ...patch } : x)) });
                    return (
                      <tr key={r.id}>
                        <td><Num w={84} v={r.from} on={(n) => up({ from: n ?? 0 })} /></td>
                        <td><Num w={84} v={r.to} on={(n) => up({ to: n ?? 0 })} /></td>
                        <td><Num w={72} v={r.pct} step={0.1} on={(n) => up({ pct: n ?? 0 })} /></td>
                        <td><Num w={84} v={r.speed} on={(n) => up({ speed: n ?? 0 })} /></td>
                        <td><button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer', 'Remove')} onClick={() => set({ runs: (v.runs ?? []).filter((x) => x.id !== r.id) })}><X size={14} /></button></td>
                      </tr>
                    );
                  })}
                  {!(v.runs ?? []).length && <tr><td colSpan={5} className="faint small">{t('Si aucune vitesse n’est précisée ici, la vitesse globale sera utilisée.', 'If no speed is given here, the global speed is used.')}</td></tr>}
                </tbody>
              </table>
            </div>

            {/* Image */}
            <div style={box}>
              <h4 style={h4}>{t('Image', 'Image')}</h4>
              <div
                style={{ border: '1px dashed var(--border-strong)', borderRadius: 10, minHeight: 190, display: 'grid', placeItems: 'center', background: 'var(--bg-sunken)', overflow: 'hidden' }}
              >
                {v.image ? <img src={v.image} alt={v.name} style={{ maxWidth: '100%', maxHeight: 240, objectFit: 'contain' }} /> : <span className="faint small">{t('Aucune image', 'No image')}</span>}
              </div>
              <div className="row" style={{ marginTop: 8, gap: 8 }}>
                <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ''; }} />
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => file.current?.click()}><ImagePlus size={14} /> {v.image ? t('Remplacer', 'Replace') : t('Ajouter', 'Add')}</button>
                {v.image && <button type="button" className="btn btn-sm" onClick={() => set({ image: undefined })}><Trash2 size={14} /> {t('Retirer', 'Remove')}</button>}
              </div>
              <p className="faint small" style={{ margin: '6px 0 0' }}>{t('*max. 100 ko par image, sera réduite', '*max. 100 kB per image, will be reduced')}</p>
            </div>
          </div>

          {/* Materials */}
          {v.kind !== 'external' && (
          <div style={box}>
            <div className="row" style={{ marginBottom: 8 }}>
              <h4 style={{ ...h4, margin: 0 }}>{t('Matériel relié à cette opération', 'Material linked to this operation')}</h4>
              <span className="spacer" />
              <button type="button" className="btn btn-sm" onClick={() => set({ materials: [...(v.materials ?? []), { id: uid('m'), materialId: '', factor: 1 }] })}><Plus size={14} /> {t('Matériel', 'Material')}</button>
            </div>
            {(v.materials ?? []).length ? (
              <table className="table">
                <thead><tr><th>{t('Matériel relié à cette opération', 'Material linked to this operation')}</th><th style={{ width: 90 }}>{t('Opér.', 'Oper.')}</th><th style={{ width: 130 }}>{t('Facteur Qté', 'Qty factor')}</th><th className="num" style={{ width: 130 }}>{t('Coûtant', 'Cost')}</th><th style={{ width: 70 }}>{t('Unité', 'Unit')}</th><th /></tr></thead>
                <tbody>
                  {(v.materials ?? []).map((m) => {
                    const mat = mats.find((x) => x.id === m.materialId);
                    const up = (patch: Partial<typeof m>) => set({ materials: (v.materials ?? []).map((x) => (x.id === m.id ? { ...x, ...patch } : x)) });
                    return (
                      <tr key={m.id}>
                        <td>
                          <select className="select" value={m.materialId} onChange={(e) => up({ materialId: e.target.value })}>
                            <option value="">—</option>
                            {mats.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
                          </select>
                        </td>
                        <td>
                          <select className="select" aria-label={t('Opérateur', 'Operator')} value={m.op ?? 'x'} onChange={(e) => up({ op: e.target.value as QtyOp })}>
                            {QTY_OPS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                          </select>
                        </td>
                        <td><Num v={m.factor} step={0.01} on={(n) => up({ factor: n ?? 0 })} /></td>
                        <td className="num">{mat ? `${(mat.costPerM2 / SQFT_PER_M2).toFixed(4).replace('.', ',')} $` : '—'}</td>
                        <td className="muted">{mat ? t('pi²', 'sq ft') : ''}</td>
                        <td><button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer', 'Remove')} onClick={() => set({ materials: (v.materials ?? []).filter((x) => x.id !== m.id) })}><X size={14} /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="faint small" style={{ margin: 0 }}>{t('Aucun matériel relié.', 'No linked material.')}</p>
            )}
          </div>
          )}
        </div>
      )}
    </Modal>
  );
}
