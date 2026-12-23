import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import '@/modules/sales/sales.css';
import './procurement.css';

/** A text or number field that keeps what is typed locally and saves when you leave it (or press Enter): nothing to press. */
export function CommitInput({
  value, onCommit, type = 'text', className = 'input', label, placeholder, disabled, step, min, list, mono,
}: {
  value: string | number | undefined;
  onCommit: (v: string) => void;
  type?: 'text' | 'number' | 'date' | 'email' | 'tel';
  className?: string;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  step?: string;
  min?: number;
  list?: string;
  mono?: boolean;
}) {
  const [v, setV] = useState(value === undefined || value === null ? '' : String(value));
  useEffect(() => setV(value === undefined || value === null ? '' : String(value)), [value]);
  const done = () => { if (v !== (value === undefined || value === null ? '' : String(value))) onCommit(v); };
  return (
    <input
      className={mono ? `${className} mono` : className}
      type={type}
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      step={step}
      min={min}
      list={list}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

/** A thin progress bar: how much of something there is, with a colour for how healthy that is. */
export function Meter({ pct, tone = 'accent' }: { pct: number; tone?: 'ok' | 'warn' | 'bad' | 'accent' }) {
  return (
    <span className="pcu-meter" role="img" aria-label={`${Math.round(pct)} %`}>
      <span className={`pcu-meter-fill pcu-${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

/** A KPI tile in the same look as the other dashboards. */
export function Kpi({ label, value, sub, bad, hero, onClick, active }: { label: string; value: ReactNode; sub?: ReactNode; bad?: boolean; hero?: boolean; onClick?: () => void; active?: boolean }) {
  const cls = `cd-kpi${hero ? ' cd-kpi-hero' : ''}${bad ? ' cd-kpi-bad' : ''}${onClick ? ' pcu-kpi-btn' : ''}${active ? ' pcu-kpi-on' : ''}`;
  const inner = (
    <>
      <span className="cd-kpi-l">{label}</span>
      <strong>{value}</strong>
      {sub != null && <span className="cd-kpi-s">{sub}</span>}
    </>
  );
  return onClick ? <button type="button" className={cls} onClick={onClick} aria-pressed={active}>{inner}</button> : <div className={cls}>{inner}</div>;
}

/** A sortable column header with the ascending / descending arrow. */
export function SortTh<K extends string>({ k, sort, onSort, children, num }: { k: K; sort: { k: K; dir: 1 | -1 }; onSort: (k: K) => void; children: ReactNode; num?: boolean }) {
  const on = sort.k === k;
  return (
    <th className={`pcu-sort${num ? ' num' : ''}`} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(k)}>
        {children}
        {on ? (sort.dir === 1 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />) : <ChevronsUpDown size={12} aria-hidden="true" className="pcu-sort-idle" />}
      </button>
    </th>
  );
}

export function useSort<K extends string>(initial: K, dir: 1 | -1 = 1) {
  const [sort, setSort] = useState<{ k: K; dir: 1 | -1 }>({ k: initial, dir });
  const onSort = (k: K) => setSort((s) => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: 1 }));
  return { sort, onSort };
}

/** Compare two values for sorting: numbers as numbers, text with accents and case ignored, empty last. */
export function cmp(a: string | number | undefined | null, b: string | number | undefined | null): number {
  const ea = a === undefined || a === null || a === '';
  const eb = b === undefined || b === null || b === '';
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'fr', { sensitivity: 'base', numeric: true });
}
