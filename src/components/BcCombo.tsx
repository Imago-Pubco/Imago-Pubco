import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/i18n';
import { listBcVendors, type BcVendorLite } from '@/modules/purchasing/bcVendors';
import { listBcItems } from '@/modules/database/bcItems';
import type { BcItemRow } from '@/modules/database/bcItemTypes';

/**
 * One way to pick a Business Central record (a vendor, an item) everywhere in the app: type, see the matching records ranked
 * by how well they match (exact code, starts with, a word starts with, contains), pick with the mouse or the keys.
 * Typing a free text stays possible (a supplier that is not in BC yet). READ ONLY: nothing here writes to Business Central.
 */

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** 0 = no match; the higher, the better. */
export function matchScore(query: string, name: string, code = ''): number {
  const q = norm(query);
  if (!q) return 1;
  const n = norm(name);
  const c = norm(code);
  if (c === q || n === q) return 100;
  if (c.startsWith(q)) return 90;
  if (n.startsWith(q)) return 85;
  if (n.split(/[\s\-_/.,()]+/).some((w) => w.startsWith(q))) return 70;
  const toks = q.split(/\s+/).filter(Boolean);
  if (toks.length > 1 && toks.every((x) => n.includes(x) || c.includes(x))) return 55;
  if (n.includes(q) || c.includes(q)) return 40;
  return 0;
}

interface Option {
  key: string;
  title: string;
  sub?: string;
  right?: string;
}

function Combo<T>({
  value, onChange, options, onPick, placeholder, disabled, className, mono, hint, busy, label, id,
}: {
  value: string;
  onChange: (text: string) => void;
  options: { item: T; opt: Option }[];
  onPick: (item: T) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  mono?: boolean;
  hint?: string;
  busy?: boolean;
  label?: string;
  id?: string;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [box, setBox] = useState<CSSProperties>({});
  useEffect(() => setHi(0), [value, options.length]);
  const place = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const h = Math.min(340, Math.max(160, below - 12));
    setBox({ position: 'fixed', left: r.left, width: Math.max(r.width, 300), top: r.bottom + 4, maxHeight: h });
  };
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const on = () => place();
    window.addEventListener('resize', on);
    window.addEventListener('scroll', on, true);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('scroll', on, true); };
  }, [open]);
  const pick = (i: number) => {
    const o = options[i];
    if (!o) return;
    onPick(o.item);
    setOpen(false);
  };
  return (
    <>
      <input
        ref={ref}
        id={id}
        className={`input ${mono ? 'mono' : ''} ${className ?? ''}`}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-label={label}
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(options.length - 1, h + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
          else if (e.key === 'Enter' && open && options[hi]) { e.preventDefault(); pick(hi); }
          else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
        }}
      />
      {open && !disabled && createPortal(
        <ul className="bcc-list" style={box} role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {options.map((o, i) => (
            <li key={o.opt.key} role="option" aria-selected={i === hi} className={`bcc-opt ${i === hi ? 'on' : ''}`} onMouseEnter={() => setHi(i)} onClick={() => pick(i)}>
              <span className="bcc-main"><strong>{o.opt.title}</strong>{o.opt.sub && <span className="bcc-sub">{o.opt.sub}</span>}</span>
              {o.opt.right && <span className="bcc-right">{o.opt.right}</span>}
            </li>
          ))}
          {!options.length && <li className="bcc-none">{busy ? t('Recherche dans Business Central…', 'Searching Business Central…') : hint ?? t('Aucun résultat. Le texte tapé sera gardé tel quel.', 'No result. The text typed is kept as it is.')}</li>}
        </ul>,
        document.body,
      )}
    </>
  );
}

/** Vendors of Business Central. `extra` adds names kept elsewhere (suppliers typed before). */
export function BcVendorInput({
  value, onChange, onPick, placeholder, disabled, className, extra, label, id,
}: {
  value: string;
  onChange: (name: string) => void;
  /** The vendor picked in the list (its number is the Business Central vendor no.). */
  onPick?: (v: BcVendorLite) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  extra?: string[];
  label?: string;
  id?: string;
}) {
  const { t } = useI18n();
  const [all, setAll] = useState<BcVendorLite[]>([]);
  const [busy, setBusy] = useState(true);
  useEffect(() => { listBcVendors().then(setAll).finally(() => setBusy(false)); }, []);
  const pool = useMemo(() => {
    const have = new Set(all.map((v) => norm(v.name)));
    return [...all, ...(extra ?? []).filter((n) => n && !have.has(norm(n))).map((n) => ({ no: '', name: n }))];
  }, [all, extra]);
  const options = useMemo(
    () => pool
      .map((v) => ({ v, s: matchScore(value, v.name, v.no) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.v.name.localeCompare(b.v.name))
      .slice(0, 8)
      .map(({ v }) => ({ item: v, opt: { key: `${v.no}|${v.name}`, title: v.name, sub: v.no || t('Fournisseur déjà utilisé', 'Supplier already used') } })),
    [pool, value, t],
  );
  return (
    <Combo
      id={id} label={label} value={value} onChange={onChange} options={options} busy={busy} disabled={disabled} className={className}
      placeholder={placeholder ?? t('Fournisseur de Business Central…', 'Business Central vendor…')}
      onPick={(v) => { onChange(v.name); onPick?.(v); }}
    />
  );
}

export interface LocalItem { number: string; name: string; unit?: string; unitCost?: number }

/** Items of Business Central (searched live by number or description). `local` adds items kept in the app. */
export function BcItemInput({
  value, onChange, onPick, placeholder, disabled, className, local, label, id,
}: {
  value: string;
  /** The text typed (an item number). */
  onChange: (code: string) => void;
  onPick?: (i: BcItemRow | (LocalItem & { local: true })) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  local?: LocalItem[];
  label?: string;
  id?: string;
}) {
  const { t, fmtNum } = useI18n();
  const [rows, setRows] = useState<BcItemRow[]>([]);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) { setRows([]); setBusy(false); return; }
    const my = ++seq.current;
    setBusy(true);
    const h = window.setTimeout(() => {
      listBcItems(q, 0, { hideBlocked: true })
        .then((r) => { if (my === seq.current) setRows(r.rows); })
        .catch(() => { if (my === seq.current) setRows([]); })
        .finally(() => { if (my === seq.current) setBusy(false); });
    }, 250);
    return () => window.clearTimeout(h);
  }, [value]);
  const options = useMemo(() => {
    const bc = rows.map((i) => ({ s: matchScore(value, i.name, i.number) || 20, item: i as BcItemRow | (LocalItem & { local: true }), opt: { key: `bc${i.number}`, title: i.number, sub: i.name, right: [i.unit, i.inventory != null ? `${fmtNum(i.inventory)} ${t('en stock', 'in stock')}` : ''].filter(Boolean).join(' · ') } }));
    const have = new Set(rows.map((i) => i.number));
    const own = (local ?? [])
      .filter((l) => l.number && !have.has(l.number))
      .map((l) => ({ s: matchScore(value, l.name, l.number), item: { ...l, local: true } as BcItemRow | (LocalItem & { local: true }), opt: { key: `l${l.number}`, title: l.number, sub: l.name, right: t('Catalogue', 'Catalogue') } }))
      .filter((x) => x.s > 0);
    return [...bc, ...own].sort((a, b) => b.s - a.s).slice(0, 8).map(({ item, opt }) => ({ item, opt }));
  }, [rows, local, value, t, fmtNum]);
  return (
    <Combo
      id={id} label={label} mono value={value} onChange={onChange} options={options} busy={busy} disabled={disabled} className={className}
      placeholder={placeholder ?? t('Code ou description…', 'Code or description…')}
      hint={value.trim().length < 2 ? t('Tapez au moins 2 caractères (code ou description).', 'Type at least 2 characters (code or description).') : undefined}
      onPick={(i) => { onChange(i.number); onPick?.(i); }}
    />
  );
}

export type { ReactNode };
