import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { useI18n } from '@/i18n';
import { accentVars } from './accentVars';
import './columnMenu.css';

/** The list of values of one column, to tick (like a spreadsheet's header filter). */
export function ColumnMenu({ anchor, title, values, counts, selected, searchable, onChange, onClose }: { anchor: HTMLElement; title: string; values: string[]; counts: Map<string, number>; selected?: Set<string>; searchable: boolean; onChange: (next: Set<string> | null) => void; onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  useEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 16;
      const above = r.top - 16;
      const up = below < 280 && above > below;
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 288)), maxHeight: Math.min(420, Math.max(200, up ? above : below)), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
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

  const shown = values.filter((v) => !q.trim() || v.toLowerCase().includes(q.trim().toLowerCase()));
  const on = (v: string) => !selected || selected.has(v);
  const toggle = (v: string) => {
    const next = new Set(selected ?? values);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(next);
  };
  if (!pos) return null;
  return createPortal(
    <div ref={ref} className="cm" role="dialog" aria-label={t(`Filtrer : ${title}`, `Filter: ${title}`)} style={{ ...accentVars(anchor), left: pos.left, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}>
      {searchable && (
        <div className="cm-search">
          <Search size={14} aria-hidden="true" />
          <input autoFocus className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Rechercher…', 'Search…')} aria-label={t('Rechercher une valeur', 'Search a value')} />
        </div>
      )}
      <div className="cm-bar">
        <button type="button" onClick={() => onChange(new Set(shown.length === values.length ? values : [...(selected ?? values), ...shown]))}>{t('Tout cocher', 'Tick all')}</button>
        <button type="button" onClick={() => onChange(new Set(shown.length === values.length ? [] : (selected ? [...selected] : values).filter((v) => !shown.includes(v))))}>{t('Tout décocher', 'Untick all')}</button>
      </div>
      <div className="cm-body">
        {shown.map((v) => (
          <label key={v} className="cm-opt">
            <input type="checkbox" checked={on(v)} onChange={() => toggle(v)} />
            <span>{v}</span>
            <span className="cm-count">{counts.get(v)}</span>
          </label>
        ))}
        {!shown.length && <p className="muted cm-none">{t('Aucune valeur', 'No value')}</p>}
      </div>
      <div className="cm-foot">
        <button type="button" className="btn btn-sm" disabled={!selected} onClick={() => onChange(null)}>{t('Effacer le filtre', 'Clear the filter')}</button>
        <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>{t('Fermer', 'Close')}</button>
      </div>
    </div>,
    document.body,
  );
}
