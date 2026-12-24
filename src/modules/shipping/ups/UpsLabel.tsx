import { useState, type DragEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, GripVertical, Plus, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { FIELDS, fieldOf, match, rawValue, SERVICES, type Column, type FieldId, type Mapping, type Options, type Shipment } from './batch';

interface Props {
  rows: string[][];
  header: number;
  cols: Column[];
  map: Mapping;
  list: Shipment[];
  options: Options;
  /** `join`: added after the column already there, instead of taking its place. */
  onAssign: (field: FieldId, col: string, join: boolean) => void;
  onRemove: (field: FieldId, col: string) => void;
  /** Typed on the label: for this shipment only. */
  onEdit: (row: number, field: FieldId, value: string) => void;
}

/** The columns of the list on one side, a UPS label on the other: a column dropped on the label fills that spot for every shipment. */
export function UpsLabel({ rows, header, cols, map, list, options, onAssign, onRemove, onEdit }: Props) {
  const { t } = useI18n();
  const [at, setAt] = useState(0);
  /** The column in hand: dragged, or tapped (then the spot is tapped). */
  const [hand, setHand] = useState('');
  const [over, setOver] = useState('');
  const [typing, setTyping] = useState<FieldId>();
  const i = Math.min(at, Math.max(0, list.length - 1));
  const cur = list[i];
  const cells = cur ? rows[cur.row - 1] : (rows[header + 1] ?? []);
  const usedBy = (key: string) => FIELDS.filter((f) => map[f.id]?.cols.includes(key));

  const drop = (id: FieldId, join: boolean) => (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const key = e.dataTransfer.getData('text/plain') || hand;
    setOver('');
    setHand('');
    if (cols.some((c) => c.key === key)) onAssign(id, key, join);
  };
  const tap = (id: FieldId, join: boolean) => {
    if (!hand) return setTyping(id);
    onAssign(id, hand, join);
    setHand('');
  };
  const typed = (id: FieldId, before: string, now: string) => {
    if (cur && now !== before) onEdit(cur.row, id, now);
    setTyping(undefined);
  };
  const slot = (id: FieldId, big = false): ReactNode => {
    const f = fieldOf(id);
    const src = map[id];
    const mine = src?.cols ?? [];
    const value = cur?.values[id] || rawValue(cells, cols, src);
    const m = mine.length ? match(rows, header, map, list, id) : undefined;
    const zone = (key: string, join: boolean) => ({
      onDragOver: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(key); },
      onDragLeave: () => setOver((o) => (o === key ? '' : o)),
      onDrop: drop(id, join),
    });
    const bad = !!m && m.good < m.filled;
    return (
      <div className={`ub-slot${big ? ' is-big' : ''}${mine.length ? ' is-set' : value ? ' is-fixed' : ''}${over === id ? ' is-over' : ''}${hand ? ' is-ready' : ''}`} {...zone(id, false)}>
        {typing === id && cur ? (
          <label className="ub-spot"><small>{t(f.fr, f.en)}</small>
            <input key={cur.row} autoFocus defaultValue={value} maxLength={f.max} onBlur={(e) => typed(id, value, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') typed(id, value, e.currentTarget.value); else if (e.key === 'Escape') setTyping(undefined); }} />
          </label>
        ) : <button type="button" className="ub-spot" disabled={!cur && !hand} aria-label={`${t(f.fr, f.en)}${value ? ` : ${value}` : ''}`} onClick={() => tap(id, false)}>
          <small>{t(f.fr, f.en)}</small>
          <span>{value || (mine.length ? t('(vide sur cette ligne)', '(empty on this row)') : ['length', 'width', 'height'].includes(id) ? '—' : t('Déposer ici', 'Drop here'))}</span>
        </button>}
        {mine.length > 0 && (
          <div className="ub-from">
            {mine.map((k) => <span key={k}>{k}<button type="button" aria-label={t(`Retirer ${k}`, `Remove ${k}`)} onClick={() => onRemove(id, k)}><X size={11} /></button></span>)}
            {m && <em className={bad ? 'is-bad' : m.filled < m.of ? 'is-some' : 'is-ok'} title={t('Lignes où la valeur a la bonne forme', 'Rows whose value looks right')}>{m.good}/{m.of} {bad ? t('à vérifier', 'to check') : '✓'}</em>}
          </div>
        )}
        {hand && mine.length > 0 && !mine.includes(hand) && <button type="button" className={`ub-join${over === `${id}+` ? ' is-over' : ''}`} {...zone(`${id}+`, true)} onClick={() => tap(id, true)}><Plus size={12} /> {t('à la suite', 'add after')}</button>}
      </div>
    );
  };
  return (
    <div className="ub-map">
      <div className="ub-cols">
        <p className="small muted">{t('Glissez une colonne sur l’étiquette. Ou touchez la colonne, puis l’endroit. Pour écrire sur l’étiquette affichée seulement, touchez l’endroit.', 'Drag a column onto the label. Or tap the column, then the spot. To type on the label shown only, tap the spot.')}</p>
        {cols.map((c) => {
          const used = usedBy(c.key);
          return (
            <button key={c.key} type="button" draggable aria-pressed={hand === c.key} className={`ub-chip${used.length ? ' is-used' : ''}`} onClick={() => setHand(hand === c.key ? '' : c.key)}
              onDragStart={(e) => { e.dataTransfer.setData('text/plain', c.key); e.dataTransfer.effectAllowed = 'copy'; setHand(c.key); }} onDragEnd={() => { setHand(''); setOver(''); }}>
              <GripVertical size={14} aria-hidden="true" />
              <span><b>{c.key}</b><small>{cells[c.at] || '—'}</small></span>
              {used.length > 0 && <em>{used.map((f) => t(f.fr, f.en)).join(', ')}</em>}
            </button>
          );
        })}
      </div>
      <div>
        <div className="ub-nav">
          <button type="button" className="btn btn-icon btn-sm" disabled={i <= 0} aria-label={t('Envoi précédent', 'Previous shipment')} onClick={() => setAt(i - 1)}><ChevronLeft size={16} /></button>
          <span>{cur ? t(`Envoi ${i + 1} de ${list.length} · ligne ${cur.row}`, `Shipment ${i + 1} of ${list.length} · row ${cur.row}`) : t('Aucun envoi encore', 'No shipment yet')}</span>
          <button type="button" className="btn btn-icon btn-sm" disabled={i >= list.length - 1} aria-label={t('Envoi suivant', 'Next shipment')} onClick={() => setAt(i + 1)}><ChevronRight size={16} /></button>
        </div>
        <div className="ub-label">
          <div className="ub-from-box"><small>{t('EXPÉDITEUR', 'SHIP FROM')}</small> {t('Choisi sur UPS', 'Chosen on UPS')}</div>
          <div className="ub-box">{slot('weight')}<div className="ub-dims">{slot('length')}{slot('width')}{slot('height')}</div></div>
          <div className="ub-to">
            <strong>{t('LIVRER À', 'SHIP TO')}{cur && <em>{cur.values.residential === '1' ? t('Résidence', 'Residence') : t('Commerce', 'Business')}</em>}</strong>
            {slot('contact')}{slot('company')}
            {slot('address1', true)}{slot('address2')}{slot('address3')}
            <div className="ub-line">{slot('city', true)}{slot('province', true)}{slot('postal', true)}</div>
            <div className="ub-line">{slot('country')}{slot('phone')}{slot('email')}</div>
          </div>
          <div className="ub-service">UPS {SERVICES.find(([c]) => c === options.service)?.[1] ?? t('— service à choisir —', '— service to choose —')}</div>
          <div className="ub-bars" aria-hidden="true" />
          <div className="ub-line">{slot('ref1')}{slot('ref2')}</div>
        </div>
      </div>
    </div>
  );
}
