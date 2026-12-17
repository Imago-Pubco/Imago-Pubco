import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { gridFit, usableArea } from '../pricing';
import type { ImpositionSetup } from '../types';

const IN = 25.4;
const toIn = (mm: number) => Math.round((mm / IN) * 1000) / 1000;
const toMm = (inch: number) => Math.round(inch * IN * 100) / 100;

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Flat blank (trim size), mm. */
  piece: { w: number; h: number };
  sheet: { w: number; h: number };
  gap: number;
  /** The shop's gripper margin: the starting point for every margin of the drawing. */
  grip: number;
  value?: ImpositionSetup;
  editable: boolean;
  onUse: (v: ImpositionSetup) => void;
  onClear: () => void;
}

/** A number box in inches with the small up / down arrows of the shop's imposition screen. */
function InchBox({ label, mm, onChange, disabled, className }: { label: string; mm: number; onChange: (mm: number) => void; disabled?: boolean; className?: string }) {
  const [text, setText] = useState(String(toIn(mm)).replace('.', ','));
  useEffect(() => setText(String(toIn(mm)).replace('.', ',')), [mm]);
  const commit = (s: string) => {
    const n = parseFloat(s.replace(',', '.'));
    onChange(Number.isFinite(n) && n >= 0 ? toMm(n) : 0);
  };
  const bump = (d: number) => onChange(Math.max(0, toMm(toIn(mm) + d)));
  return (
    <label className={`imp-box ${className ?? ''}`}>
      <span>{label}</span>
      <span className="imp-field">
        <input
          inputMode="decimal"
          disabled={disabled}
          value={`${text}"`.replace('""', '"')}
          onChange={(e) => {
            const s = e.target.value.replace('"', '');
            setText(s);
            commit(s);
          }}
        />
        <span className="imp-arrows">
          <button type="button" disabled={disabled} aria-label={`+ ${label}`} onClick={() => bump(0.125)}>▲</button>
          <button type="button" disabled={disabled} aria-label={`− ${label}`} onClick={() => bump(-0.125)}>▼</button>
        </span>
      </span>
    </label>
  );
}

/** Imposition drawing: margins and bleed around the pieces on the press sheet, with the number of ups it gives. */
export function ImpositionModal({ open, onClose, title, piece, sheet, gap, grip, value, editable, onUse, onClear }: Props) {
  const { t } = useI18n();
  const start: ImpositionSetup = value ?? { bleedMm: 3.175, colorbarMm: grip, leftMm: grip, rightMm: grip, gripperMm: grip };
  const [v, setV] = useState<ImpositionSetup>(start);
  useEffect(() => {
    if (open) setV(value ?? { bleedMm: 3.175, colorbarMm: grip, leftMm: grip, rightMm: grip, gripperMm: grip });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (p: Partial<ImpositionSetup>) => setV((x) => ({ ...x, ...p }));

  const area = usableArea(v, sheet.w, sheet.h, grip);
  const g = gridFit(piece.w + 2 * v.bleedMm, piece.h + 2 * v.bleedMm, area.w, area.h, gap);
  const W = 520;
  const k = W / sheet.w;
  const H = sheet.h * k;
  const totalW = g.cols * g.a + Math.max(0, g.cols - 1) * gap;
  const totalH = g.rows * g.b + Math.max(0, g.rows - 1) * gap;
  const ox = area.x + (area.w - totalW) / 2;
  const oy = area.y + (area.h - totalH) / 2;
  const cells: { x: number; y: number }[] = [];
  if (g.n > 0) for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) cells.push({ x: ox + c * (g.a + gap), y: oy + r * (g.b + gap) });
  const inset = v.bleedMm;
  const reset = () => setV({ bleedMm: 3.175, colorbarMm: grip, leftMm: grip, rightMm: grip, gripperMm: grip });
  const fmtIn = (mm: number) => `${(Math.round((mm / IN) * 100) / 100).toString().replace('.', ',')}"`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      large
      footer={
        <>
          {value && editable && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={() => { onClear(); onClose(); }}>{t('Revenir aux réglages de l’atelier', 'Back to shop settings')}</button>}
          <button className="btn btn-ghost" onClick={onClose}>{t('Fermer', 'Close')}</button>
          <button className="btn btn-primary" disabled={!editable || g.n < 1} onClick={() => { onUse(v); onClose(); }}>
            {t('Utiliser Ups et Bleed du dessin', 'Use the drawing’s ups and bleed')}
          </button>
        </>
      }
    >
      <div className="imp-wrap">
        <div className="imp-top">
          <InchBox label="Bleed" mm={v.bleedMm} disabled={!editable} onChange={(x) => set({ bleedMm: x })} />
          <InchBox label={t('Marge Colorbar', 'Colour-bar margin')} mm={v.colorbarMm} disabled={!editable} onChange={(x) => set({ colorbarMm: x })} />
          <button type="button" className="imp-refresh" disabled={!editable} onClick={reset} title={t('Remettre les marges de l’atelier', 'Reset to the shop margins')} aria-label={t('Remettre les marges de l’atelier', 'Reset to the shop margins')}>
            <RefreshCw size={22} />
          </button>
        </div>

        <div className="imp-mid">
          <InchBox label={t('Marge Gauche', 'Left margin')} mm={v.leftMm} disabled={!editable} onChange={(x) => set({ leftMm: x })} className="imp-left" />
          <div className="imp-sheet">
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Dessin d’imposition', 'Imposition drawing')}>
              <defs>
                <radialGradient id="imp-shade" cx="50%" cy="50%" r="70%">
                  <stop offset="0%" stopColor="#d4d4d8" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect x={0} y={0} width={W} height={H} fill="#ffffff" stroke="#9ca3af" />
              <rect x={0} y={0} width={W} height={H} fill="url(#imp-shade)" />
              <rect x={area.x * k} y={area.y * k} width={area.w * k} height={area.h * k} fill="none" stroke="#2a7f55" strokeDasharray="5 4" strokeWidth={0.9} />
              {cells.map((c, i) => (
                <g key={i}>
                  <rect x={c.x * k} y={c.y * k} width={g.a * k} height={g.b * k} fill="#ffffff" stroke="#111" strokeWidth={1.6} />
                  <rect x={(c.x + inset) * k} y={(c.y + inset) * k} width={Math.max(0, g.a - 2 * inset) * k} height={Math.max(0, g.b - 2 * inset) * k} fill="#ffffff" stroke="#2f6b2f" strokeWidth={0.8} />
                </g>
              ))}
              {/* gripper marks along the bottom edge */}
              {[0.07, 0.93].map((p) => (
                <g key={p} transform={`translate(${W * p} ${H - 9})`} stroke="#111" fill="none" strokeWidth={1.2}>
                  <path d="M-8 8 H8 M0 8 V-2 M-4 -2 H4 M-3 -2 L-5 -8 M3 -2 L5 -8" />
                </g>
              ))}
              <text x={W / 2} y={18} textAnchor="middle" fontFamily="Georgia, serif" fontWeight={700} fontSize={19} fill="#111">{g.n > 0 ? `${g.n} up` : t('Aucune pièce ne rentre', 'No piece fits')}</text>
              <text x={W / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="#111" fontFamily="Georgia, serif">{fmtIn(sheet.w)}</text>
              <text transform={`translate(9 ${H / 2}) rotate(-90)`} textAnchor="middle" fontSize={11} fill="#111" fontFamily="Georgia, serif">{fmtIn(sheet.h)}</text>
            </svg>
          </div>
          <InchBox label={t('Marge Droite', 'Right margin')} mm={v.rightMm} disabled={!editable} onChange={(x) => set({ rightMm: x })} className="imp-right" />
        </div>

        <div className="imp-bottom">
          <InchBox label={t('Marge Gripper', 'Gripper margin')} mm={v.gripperMm} disabled={!editable} onChange={(x) => set({ gripperMm: x })} />
        </div>
        <p className="faint small imp-note">
          {g.n > 0
            ? t(`${g.cols} × ${g.rows} = ${g.n} pièces de ${fmtIn(piece.w)} × ${fmtIn(piece.h)} (plus ${fmtIn(v.bleedMm)} de bleed)${g.rotated ? ', tournées de 90°' : ''}. Ce nombre d’ups sert au prix de l’item une fois « Utiliser » cliqué.`, `${g.cols} × ${g.rows} = ${g.n} pieces of ${fmtIn(piece.w)} × ${fmtIn(piece.h)} (plus ${fmtIn(v.bleedMm)} bleed)${g.rotated ? ', rotated 90°' : ''}. These ups are used for the item price once “Use” is clicked.`)
            : t('Le plan à plat avec son bleed ne rentre pas sur cette feuille avec ces marges.', 'The flat blank with its bleed does not fit this sheet with these margins.')}
        </p>
      </div>
    </Modal>
  );
}
