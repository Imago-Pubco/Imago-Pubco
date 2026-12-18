import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownAZ, ArrowUpAZ, Filter, FilterX, ListFilter } from 'lucide-react';
import { useI18n } from '@/i18n';
import { accentVars } from './accentVars';
import './columnMenu.css';

/**
 * What a table header offers, like the column menu of Business Central: sort ascending or descending, filter by text,
 * filter on chosen values (when the column has a list of values) and clear the filter.
 */
export function ColumnActions({ anchor, title, sort, text, hasValues, valuesOn, onSort, onText, onValues, onClear, onClose }: {
  anchor: HTMLElement;
  title: string;
  sort: 'asc' | 'desc' | null;
  text: string;
  hasValues: boolean;
  valuesOn: boolean;
  onSort: (dir: 'asc' | 'desc' | null) => void;
  onText: (v: string) => void;
  onValues: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [typing, setTyping] = useState(text !== '');
  const [draft, setDraft] = useState(text);
  useEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 248)), top: r.bottom + 4 });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const away = (e: MouseEvent) => {
      const n = e.target as Node;
      if (ref.current?.contains(n) || anchor.contains(n)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key);
    };
  }, [anchor, onClose]);
  if (!pos) return null;
  const active = !!text || valuesOn;
  const pick = (fn: () => void) => () => { fn(); onClose(); };
  return createPortal(
    <div ref={ref} className="ca" role="menu" aria-label={title} style={{ ...accentVars(anchor), left: pos.left, top: pos.top }}>
      <button type="button" role="menuitem" className={sort === 'asc' ? 'on' : ''} onClick={pick(() => onSort(sort === 'asc' ? null : 'asc'))}><ArrowUpAZ size={16} /> {t('Croissant', 'Ascending')}</button>
      <button type="button" role="menuitem" className={sort === 'desc' ? 'on' : ''} onClick={pick(() => onSort(sort === 'desc' ? null : 'desc'))}><ArrowDownAZ size={16} /> {t('Décroissant', 'Descending')}</button>
      <hr />
      <button type="button" role="menuitem" className={text ? 'on' : ''} onClick={() => setTyping(true)}><Filter size={16} /> {t('Filtrer…', 'Filter…')}</button>
      {typing && (
        <form className="ca-text" onSubmit={(e) => { e.preventDefault(); onText(draft.trim()); onClose(); }}>
          <input autoFocus className="input" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('Contient…', 'Contains…')} aria-label={t(`Filtrer ${title} : contient`, `Filter ${title}: contains`)} />
          <button type="submit" className="btn btn-sm btn-primary">{t('OK', 'OK')}</button>
        </form>
      )}
      {hasValues && <button type="button" role="menuitem" className={valuesOn ? 'on' : ''} onClick={onValues}><ListFilter size={16} /> {t('Filtrer sur une valeur…', 'Filter to a value…')}</button>}
      <button type="button" role="menuitem" disabled={!active} onClick={pick(onClear)}><FilterX size={16} /> {t('Effacer le filtre', 'Clear filter')}</button>
    </div>,
    document.body,
  );
}
