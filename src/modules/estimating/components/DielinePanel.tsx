import { useRef, useState } from 'react';
import { FileText, LayoutGrid, Minus, Paperclip, Plus, Ruler, Trash2, Upload } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { fileUrl } from '@/modules/sales/stores';
import { estPresses } from '../stores';
import { FAMILY_LABEL, STYLES, styleFamily } from '../catalog';
import { Dieline, buildGeometry } from '../Dieline';
import { uploadEstimateFile } from '../ai';
import { gridFit, usableArea } from '../pricing';
import { ImpositionModal } from './ImpositionModal';
import { SourceFiles } from './bits';
import type { EstimateItem, EstimatingSettings, Material, PackagingSpec } from '../types';

interface Props {
  draft: EstimateItem;
  /** Dielines already attached to the estimate (read only here). */
  inheritedFileIds: string[];
  material?: Material;
  settings: EstimatingSettings;
  qty: number;
  editable: boolean;
  setSpec: (patch: Partial<PackagingSpec>) => void;
  onFiles: (ids: string[]) => void;
}

const num = (v: string) => {
  const n = parseFloat(v.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

/**
 * Side panel of the Dieline tab: the measurements, the look of the box (style), the press sheet with how many pieces
 * fit on it (drawn to scale), and the files attached to the item (client dielines, sketches, artwork).
 */
export function DielinePanel({ draft, inheritedFileIds, material, settings, qty, editable, setSpec, onFiles }: Props) {
  const { t, fmtNum } = useI18n();
  const toast = useToast();
  const { rows: presses } = useCollection(estPresses);
  const spec = draft.spec;
  const [attach, setAttach] = useState(false);
  const [busy, setBusy] = useState(false);
  const [impo, setImpo] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const geo = buildGeometry(spec);
  const own = draft.dielineFileIds ?? [];
  const grip = settings.gripperMarginMm ?? 10;
  const gap = settings.gutterMm ?? 5;
  const matW = material?.sheetWidthMm && material.sheetWidthMm > 0 ? material.sheetWidthMm : undefined;
  const matH = material?.sheetHeightMm && material.sheetHeightMm > 0 ? material.sheetHeightMm : undefined;
  const defaultW = matW ?? settings.sheetWidthMm ?? 0;
  const defaultH = matH ?? settings.sheetHeightMm ?? 0;
  const custom = !!(spec.sheetWidthMm && spec.sheetHeightMm);
  const sheetW = custom ? spec.sheetWidthMm! : defaultW;
  const sheetH = custom ? spec.sheetHeightMm! : defaultH;
  const area = usableArea(spec.imposition, sheetW, sheetH, grip);
  const bleed = spec.imposition?.bleedMm ?? 0;
  const g = geo ? gridFit(geo.w + 2 * bleed, geo.h + 2 * bleed, area.w, area.h, gap) : null;
  const ups = g ? Math.max(1, g.n) : 1;
  const fits = !!g && g.n > 0;
  const used = geo && fits ? (ups * (geo.w + 2 * bleed) * (geo.h + 2 * bleed)) / (sheetW * sheetH) : 0;
  const sheetsNeeded = qty > 0 ? Math.ceil(qty / ups) : 0;
  const mm = (inch: number) => Math.round(inch * 25.4 * 10) / 10;
  const inch = (v: number) => (v / 25.4).toFixed(2);

  const presets: { key: string; label: string; w: number; h: number }[] = [
    ...(defaultW && defaultH ? [{ key: 'def', label: matW ? t('Feuille du carton', 'Board sheet') : t('Feuille du réglage', 'Default sheet'), w: defaultW, h: defaultH }] : []),
    ...presses
      .filter((p) => p.maxWidthIn && p.maxHeightIn)
      .map((p) => ({ key: p.id, label: p.name, w: mm(p.maxWidthIn!), h: mm(p.maxHeightIn!) })),
  ];

  const styles = STYLES[spec.type];

  const addFiles = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setBusy(true);
    try {
      const ids: string[] = [];
      for (const f of Array.from(list)) {
        if (f.size > 8 * 1024 * 1024) {
          toast(t(`« ${f.name} » dépasse 8 Mo.`, `"${f.name}" is over 8 MB.`), 'err');
          continue;
        }
        ids.push(await uploadEstimateFile(f));
      }
      if (ids.length) {
        onFiles([...own, ...ids]);
        toast(t(`${ids.length} fichier(s) ajouté(s)`, `${ids.length} file(s) added`));
      }
    } catch {
      toast(t('Envoi impossible', 'Upload failed'), 'err');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // Measurements are kept in mm; the panel shows and accepts either mm or inches (choice remembered).
  const [unit, setUnitState] = useState<'mm' | 'in'>(() => (localStorage.getItem('imago:ui:est-dl-unit') === 'in' ? 'in' : 'mm'));
  const setUnit = (u: 'mm' | 'in') => {
    setUnitState(u);
    localStorage.setItem('imago:ui:est-dl-unit', u);
  };
  const inch3 = unit === 'in';
  const show = (v: number) => (inch3 ? Math.round((v / 25.4) * 1000) / 1000 : Math.round(v * 10) / 10);
  const parse = (s: string) => {
    const n = num(s);
    return inch3 ? Math.round(n * 25.4 * 100) / 100 : n;
  };
  const step = inch3 ? 25.4 / 8 : 1;
  const uLabel = inch3 ? 'po' : 'mm';
  const other = (v: number) => (inch3 ? `${Math.round(v * 10) / 10} mm` : `${inch(v)} po`);
  const stepDim = (key: 'lengthMm' | 'widthMm' | 'heightMm', d: number) => setSpec({ [key]: Math.max(1, Math.round((spec[key] + d * step) * 100) / 100) });
  const DIMS: { key: 'lengthMm' | 'widthMm' | 'heightMm'; label: string }[] = [
    { key: 'lengthMm', label: t('Longueur', 'Length') },
    { key: 'widthMm', label: t('Largeur', 'Width') },
    { key: 'heightMm', label: t('Hauteur', 'Height') },
  ];

  return (
    <div className="dl-panel">
      {/* ---------- measurements ---------- */}
      <section className="dl-card">
        <h4>
          <Ruler size={15} /> {t('Mesures', 'Measurements')}
          <span className="dl-unit" role="group" aria-label={t('Unité', 'Unit')}>
            <button type="button" className={!inch3 ? 'on' : ''} aria-pressed={!inch3} onClick={() => setUnit('mm')}>mm</button>
            <button type="button" className={inch3 ? 'on' : ''} aria-pressed={inch3} onClick={() => setUnit('in')}>{t('po', 'in')}</button>
          </span>
        </h4>
        <div className="dl-dims">
          {DIMS.map((d) => (
            <div key={d.key} className="dl-dim">
              <span className="dl-label">{d.label} ({inch3 ? t('po', 'in') : 'mm'})</span>
              <div className="dl-stepper">
                <button type="button" disabled={!editable} onClick={() => stepDim(d.key, -1)} aria-label={`− ${d.label}`}><Minus size={14} /></button>
                <input type="number" min={0} step={inch3 ? 0.125 : 0.5} disabled={!editable} value={spec[d.key] ? show(spec[d.key]) : ''} onChange={(e) => setSpec({ [d.key]: parse(e.target.value) })} />
                <button type="button" disabled={!editable} onClick={() => stepDim(d.key, 1)} aria-label={`+ ${d.label}`}><Plus size={14} /></button>
              </div>
              <span className="faint small">{other(spec[d.key])}</span>
            </div>
          ))}
        </div>
        {geo && (
          <p className="faint small" style={{ margin: '10px 0 0' }}>
            {t('À plat', 'Flat')}{' '}
            <strong>{inch3 ? `${show(geo.w)} × ${show(geo.h)} ${t('po', 'in')}` : `${fmtNum(geo.w, 0)} × ${fmtNum(geo.h, 0)} mm`}</strong>{' '}
            ({inch3 ? `${fmtNum(geo.w, 0)} × ${fmtNum(geo.h, 0)} mm` : `${inch(geo.w)} × ${inch(geo.h)} ${t('po', 'in')}`})
          </p>
        )}
      </section>

      {/* ---------- look of the box ---------- */}
      <section className="dl-card">
        <h4>{t('Visuel — style de boîte', 'Look — box style')}</h4>
        <div className="dl-styles">
          {styles.map((s) => {
            const on = s.code === spec.style;
            return (
              <button key={s.code} type="button" disabled={!editable} className={`dl-style ${on ? 'on' : ''}`} aria-pressed={on} title={t(s.label)} onClick={() => setSpec({ style: s.code })}>
                <span className="dl-style-art"><Dieline spec={{ ...spec, style: s.code }} showDims={false} /></span>
                <span className="dl-style-name small">{t(s.label)}</span>
              </button>
            );
          })}
        </div>
        <p className="faint small" style={{ margin: '8px 0 0' }}>{t(FAMILY_LABEL[styleFamily(spec.style)])}</p>
      </section>

      {/* ---------- press sheet and ups ---------- */}
      <section className="dl-card">
        <h4>{t('Feuille et pièces par feuille', 'Sheet and pieces per sheet')}</h4>
        <div className="dl-ups">
          <div className={`dl-ups-n ${fits ? '' : 'bad'}`}>
            <strong>{fits ? ups : '—'}</strong>
            <span className="small">{t('up par feuille', 'up per sheet')}</span>
          </div>
          <dl className="dl-facts small">
            <dt>{t('Feuille', 'Sheet')}</dt>
            <dd>{inch3 ? `${show(sheetW)} × ${show(sheetH)} ${t('po', 'in')}` : `${fmtNum(sheetW, 0)} × ${fmtNum(sheetH, 0)} mm`}</dd>
            <dt>{t('Utilisation', 'Use')}</dt>
            <dd>{fits ? `${Math.round(used * 100)} %` : '—'}</dd>
            {qty > 0 && (
              <>
                <dt>{t(`Feuilles pour ${fmtNum(qty)}`, `Sheets for ${fmtNum(qty)}`)}</dt>
                <dd>{fits ? fmtNum(sheetsNeeded) : '—'}</dd>
              </>
            )}
          </dl>
        </div>
        {!fits && geo && <p className="small" style={{ color: 'var(--danger, #c0392b)', margin: '8px 0 0' }}>{t('Le plan à plat ne rentre pas sur cette feuille : choisis une feuille plus grande.', 'The flat blank does not fit this sheet: pick a larger sheet.')}</p>}

        <div className="dl-label" style={{ marginTop: 12 }}>{t('Choisir la feuille', 'Pick the sheet')}</div>
        <div className="dl-presets">
          {presets.map((p) => {
            const on = custom ? spec.sheetWidthMm === p.w && spec.sheetHeightMm === p.h : p.key === 'def';
            return (
              <button key={p.key} type="button" disabled={!editable} className={`dl-chip ${on ? 'on' : ''}`} onClick={() => (p.key === 'def' ? setSpec({ sheetWidthMm: undefined, sheetHeightMm: undefined }) : setSpec({ sheetWidthMm: p.w, sheetHeightMm: p.h }))}>
                {p.label} <span className="faint">{inch3 ? `${show(p.w)}×${show(p.h)}` : `${fmtNum(p.w, 0)}×${fmtNum(p.h, 0)}`}</span>
              </button>
            );
          })}
        </div>
        <div className="dl-two" style={{ marginTop: 10 }}>
          <label className="dl-dim">
            <span className="dl-label">{t('Feuille, largeur', 'Sheet width')} ({uLabel === 'po' ? t('po', 'in') : 'mm'})</span>
            <input className="dl-input" type="number" min={0} step={inch3 ? 0.125 : 1} disabled={!editable} value={sheetW ? show(sheetW) : ''} onChange={(e) => setSpec({ sheetWidthMm: parse(e.target.value) || undefined, sheetHeightMm: spec.sheetHeightMm ?? (sheetH || undefined) })} />
          </label>
          <label className="dl-dim">
            <span className="dl-label">{t('Feuille, hauteur', 'Sheet height')} ({uLabel === 'po' ? t('po', 'in') : 'mm'})</span>
            <input className="dl-input" type="number" min={0} step={inch3 ? 0.125 : 1} disabled={!editable} value={sheetH ? show(sheetH) : ''} onChange={(e) => setSpec({ sheetHeightMm: parse(e.target.value) || undefined, sheetWidthMm: spec.sheetWidthMm ?? (sheetW || undefined) })} />
          </label>
        </div>
        <p className="faint small" style={{ margin: '8px 0 0' }}>
          {t(`Pince ${grip} mm de chaque côté, ${gap} mm entre les pièces (réglages de l’atelier).`, `${grip} mm gripper on each side, ${gap} mm between pieces (shop settings).`)}
          {custom ? ` ${t('Cette feuille sert au prix de l’item.', 'This sheet is used for the item price.')}` : ''}
        </p>

        {geo && sheetW > 0 && sheetH > 0 && (
          <button type="button" className="btn btn-sm" style={{ marginTop: 12 }} onClick={() => setImpo(true)}>
            <LayoutGrid size={14} /> {t('Dessin d’imposition', 'Imposition drawing')}{spec.imposition ? ` · ${t('utilisé', 'in use')}` : ''}
          </button>
        )}
        {geo && sheetW > 0 && sheetH > 0 && (
          <ImpositionView geo={geo} sheetW={sheetW} sheetH={sheetH} area={area} gap={gap} g={g} t={t} />
        )}
      </section>

      {geo && (
        <ImpositionModal
          open={impo}
          onClose={() => setImpo(false)}
          title={`${t('Dessin d’imposition pour', 'Imposition drawing for')} ${draft.name || t('l’item', 'the item')}`}
          piece={{ w: geo.w, h: geo.h }}
          sheet={{ w: sheetW, h: sheetH }}
          gap={gap}
          grip={grip}
          value={spec.imposition}
          editable={editable}
          onUse={(v) => setSpec({ imposition: v })}
          onClear={() => setSpec({ imposition: undefined })}
        />
      )}

      {/* ---------- attachments ---------- */}
      <section className="dl-card">
        <h4><Paperclip size={15} /> {t('Pièces jointes', 'Attachments')}</h4>
        {own.length + inheritedFileIds.length > 0 ? (
          <SourceFiles ids={[...inheritedFileIds, ...own]} title="" />
        ) : (
          <p className="faint small" style={{ margin: 0 }}>{t('Aucun fichier joint : gabarit du client, croquis, fichier d’artwork.', 'No file attached: client dieline, sketch, artwork.')}</p>
        )}
        <button type="button" className="btn btn-sm" style={{ marginTop: 10 }} onClick={() => setAttach(true)}>
          <Paperclip size={14} /> {t('Gérer les pièces jointes', 'Manage attachments')}{own.length ? ` (${own.length})` : ''}
        </button>
      </section>

      <Modal
        open={attach}
        onClose={() => setAttach(false)}
        title={t('Pièces jointes de l’item', 'Item attachments')}
        footer={<button className="btn btn-primary" onClick={() => setAttach(false)}>{t('Terminer', 'Done')}</button>}
      >
        <p className="small muted" style={{ marginTop: 0 }}>{t('Images ou PDF : gabarit du client, croquis, artwork, photos. 8 Mo chacun.', 'Images or PDFs: client dieline, sketches, artwork, photos. 8 MB each.')}</p>
        <div
          className="dl-drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (editable) addFiles(e.dataTransfer.files);
          }}
        >
          <Upload size={20} />
          <span>{busy ? t('Envoi…', 'Uploading…') : t('Glisse des fichiers ici', 'Drop files here')}</span>
          <button type="button" className="btn btn-sm" disabled={!editable || busy} onClick={() => fileRef.current?.click()}>{t('Choisir des fichiers', 'Choose files')}</button>
          <input ref={fileRef} type="file" multiple hidden accept="image/*,application/pdf,.ai,.eps,.dxf,.svg" onChange={(e) => addFiles(e.target.files)} />
        </div>
        {inheritedFileIds.length > 0 && <SourceFiles ids={inheritedFileIds} title={t('Déjà joints à la soumission', 'Already on the quote')} />}
        {own.length > 0 && (
          <div className="dl-files">
            <div className="label" style={{ margin: '12px 0 6px' }}>{t('Joints à cet item', 'On this item')}</div>
            {own.map((id) => (
              <div key={id} className="dl-file">
                <FileText size={16} />
                <a href={fileUrl(id)} target="_blank" rel="noreferrer" className="small">{t('Ouvrir le fichier', 'Open file')} · {id.slice(-6)}</a>
                {editable && (
                  <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer', 'Remove')} onClick={() => onFiles(own.filter((x) => x !== id))}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}

/** The sheet drawn to scale with the pieces laid out on it. */
function ImpositionView({ geo, sheetW, sheetH, area, gap, g, t }: { geo: { w: number; h: number }; sheetW: number; sheetH: number; area: { x: number; y: number; w: number; h: number }; gap: number; g: ReturnType<typeof gridFit> | null; t: (fr: string, en: string) => string }) {
  const W = 320;
  const k = W / sheetW;
  const H = sheetH * k;
  const cells: { x: number; y: number }[] = [];
  if (g && g.n > 0) {
    const totalW = g.cols * g.a + (g.cols - 1) * gap;
    const totalH = g.rows * g.b + (g.rows - 1) * gap;
    const ox = area.x + (area.w - totalW) / 2;
    const oy = area.y + (area.h - totalH) / 2;
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) cells.push({ x: ox + c * (g.a + gap), y: oy + r * (g.b + gap) });
  }
  return (
    <figure className="dl-impo">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Feuille avec les pièces', 'Sheet with the pieces')}>
        <rect x={0} y={0} width={W} height={H} fill="var(--bg)" stroke="var(--border-strong, #999)" />
        <rect x={area.x * k} y={area.y * k} width={area.w * k} height={area.h * k} fill="none" stroke="#da291c" strokeDasharray="4 3" strokeWidth={0.8} />
        {cells.map((c, i) => (
          <rect key={i} x={c.x * k} y={c.y * k} width={(g?.a ?? 0) * k} height={(g?.b ?? 0) * k} fill="rgba(218, 41, 28, .16)" stroke="#da291c" strokeWidth={0.8} />
        ))}
      </svg>
      <figcaption className="faint small">
        {g && g.n > 0
          ? t(`${g.cols} × ${g.rows} = ${g.n} pièces${g.rotated ? ' (pièce tournée de 90°)' : ''} · zone pointillée = surface utile`, `${g.cols} × ${g.rows} = ${g.n} pieces${g.rotated ? ' (piece rotated 90°)' : ''} · dashed = usable area`)
          : t('Aucune pièce ne rentre.', 'No piece fits.')}
        {' · '}{geo.w.toFixed(0)} × {geo.h.toFixed(0)} mm
      </figcaption>
    </figure>
  );
}
