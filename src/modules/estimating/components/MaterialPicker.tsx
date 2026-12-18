import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { accentVars } from '@/components/accentVars';
import { ChevronDown, Search, Warehouse } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { listBcItems } from '../../database/bcItems';
import type { BcItemRow } from '../../database/bcItemTypes';
import { materials } from '../stores';
import { costPerM2From } from '../bcMaterials';
import type { Material } from '../types';

type Cat = Material['category'];
const CAT_LABEL: Record<Cat, { fr: string; en: string }> = {
  carton: { fr: 'Carton plat', en: 'Paperboard' },
  corrugated: { fr: 'Carton ondulé', en: 'Corrugated' },
  rigid: { fr: 'Rigide', en: 'Rigid' },
  plastic: { fr: 'Plastique', en: 'Plastic' },
};

/**
 * Choose the material of an item or of a component. The list holds the materials of Imago (including the ones imported from
 * Business Central) and, below, the items of the Business Central inventory that are not materials yet: choosing one of those
 * makes its Imago material first (sheet size and cost per m²). Nothing is written to Business Central.
 */
export function MaterialPicker({
  value,
  options,
  categories,
  onChange,
  emptyLabel,
}: {
  value: string;
  /** The materials the caller already allows here. */
  options: Material[];
  /** Categories a material created from a BC item may take here (the first is the default). */
  categories: Cat[];
  onChange: (id: string) => void;
  /** Shown when nothing is chosen. */
  emptyLabel?: string;
}) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows: allMats } = useCollection(materials);
  const canCreate = can('estimating.catalog');
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [bc, setBc] = useState<BcItemRow[]>([]);
  const [bcMore, setBcMore] = useState(false);
  const [bcState, setBcState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [pending, setPending] = useState<BcItemRow | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null);
  const seq = useRef(0);

  const current = options.find((m) => m.id === value) ?? allMats.find((m) => m.id === value);
  const label = (m: Material) => `${m.name}${m.caliper ? ` — ${m.caliper}` : ''} (${m.code})`;

  // Place the list under the button; follow it while the window scrolls or resizes.
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      // Under the button, or above it when the window has more room there.
      const below = window.innerHeight - r.bottom - 16;
      const above = r.top - 16;
      const up = below < 260 && above > below;
      setPos({ left: Math.min(r.left, Math.max(8, window.innerWidth - 8 - Math.max(r.width, 360))), width: Math.max(r.width, 360), maxHeight: Math.min(420, Math.max(160, up ? above : below)), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  // A click outside closes the list.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const n = e.target as Node;
      if (popRef.current?.contains(n) || btnRef.current?.contains(n)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  // Business Central inventory, searched after a pause in typing.
  useEffect(() => {
    if (!open) return;
    const my = ++seq.current;
    setBcState('loading');
    const id = setTimeout(
      () => {
        listBcItems(q, 0, { hideBlocked: true })
          .then((r) => {
            if (my !== seq.current) return;
            setBc(r.rows.filter((i) => !/service/i.test(i.type)));
            setBcMore(r.hasMore);
            setBcState('idle');
          })
          .catch(() => {
            if (my !== seq.current) return;
            setBc([]);
            setBcState('error');
          });
      },
      q ? 300 : 0,
    );
    return () => clearTimeout(id);
  }, [open, q]);

  const s = q.trim().toLowerCase();
  const mats = useMemo(() => options.filter((m) => !s || m.name.toLowerCase().includes(s) || m.code.toLowerCase().includes(s)), [options, s]);
  const linked = useMemo(() => new Set(allMats.filter((m) => m.bcNo).map((m) => m.bcNo)), [allMats]);
  const items = bc.filter((i) => !linked.has(i.number));

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setQ('');
  };
  const chooseBc = (i: BcItemRow) => {
    // An item that already became a material (possibly of another category here) is chosen as that material.
    const mat = allMats.find((m) => m.bcNo === i.number);
    if (mat) return choose(mat.id);
    setOpen(false);
    setPending(i);
  };

  return (
    <>
      <button ref={btnRef} type="button" className="select mp-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="mp-cur">{current ? label(current) : emptyLabel ?? t('— Choisir —', '— Choose —')}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>

      {open && pos &&
        createPortal(
          <div ref={popRef} className="mp-pop" style={{ ...accentVars(btnRef.current), left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxHeight }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btnRef.current?.focus(); } }}>
            <div className="mp-search">
              <Search size={15} aria-hidden="true" />
              <input autoFocus className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Rechercher un matériau ou un article BC…', 'Search a material or a BC item…')} aria-label={t('Rechercher', 'Search')} />
            </div>
            <div role="listbox" aria-label={t('Matériaux', 'Materials')}>
              <div className="mp-group">{t('Matériaux', 'Materials')}</div>
              {mats.map((m) => (
                <button key={m.id} type="button" role="option" aria-selected={m.id === value} className="mp-opt" onClick={() => choose(m.id)}>
                  <span>{label(m)}</span>
                  <span className="mp-meta">
                    {m.bcNo && <span className="badge badge-ok">BC</span>}
                    {m.costPerM2 > 0 ? `${fmtMoney(m.costPerM2)}/m²` : <span className="mp-warn">{t('coût à régler', 'cost to set')}</span>}
                  </span>
                </button>
              ))}
              {!mats.length && <div className="mp-none">{t('Aucun matériau ne correspond.', 'No material matches.')}</div>}

              <div className="mp-group"><Warehouse size={12} aria-hidden="true" /> {t('Inventaire Business Central', 'Business Central inventory')}</div>
              {items.map((i) => (
                <button key={i.id} type="button" role="option" aria-selected={false} className="mp-opt" disabled={!canCreate} title={canCreate ? undefined : t('Un gestionnaire du catalogue doit d’abord créer le matériau.', 'A catalogue manager must create the material first.')} onClick={() => chooseBc(i)}>
                  <span><span className="mono">{i.number}</span> · {i.name}</span>
                  <span className="mp-meta">
                    {i.inventory != null && <span className="faint">{t('Stock', 'Stock')} {fmtNum(i.inventory)}</span>}
                    {i.unitCost ? `${fmtMoney(i.unitCost)}/${(i.unit || t('unité', 'unit')).toLowerCase()}` : null}
                  </span>
                </button>
              ))}
              {bcState === 'loading' && !items.length && <div className="mp-none">{t('Chargement de l’inventaire BC…', 'Loading the BC inventory…')}</div>}
              {bcState === 'error' && <div className="mp-none">{t('Inventaire BC indisponible pour le moment.', 'BC inventory not available right now.')}</div>}
              {bcState === 'idle' && !items.length && !bcMore && <div className="mp-none">{t('Aucun article BC à ajouter.', 'No BC item to add.')}</div>}
              {bcMore && <div className="mp-none">{t('D’autres articles existent : précisez la recherche.', 'More items exist: narrow the search.')}</div>}
            </div>
          </div>,
          document.body,
        )}

      {pending && (
        <BcMaterialDialog
          item={pending}
          categories={categories}
          onClose={() => setPending(null)}
          onCreated={(m) => {
            setPending(null);
            onChange(m.id);
            toast(t(`Matériau « ${m.name} » créé et choisi`, `Material "${m.name}" created and chosen`));
          }}
        />
      )}
    </>
  );
}

/** The sheet size BC writes in the item name ("... 20 x 26 ..." in inches) and its caliper ("18 pts"). */
function sizeFromName(name: string): { w: string; h: string; caliper: string } {
  const m = name.match(/(\d+(?:[.,]\d+)?)\s*["”]?\s*[xX×]\s*(\d+(?:[.,]\d+)?)/);
  const c = name.match(/(\d+(?:[.,]\d+)?)\s*pts?\b/i);
  const num = (v: string) => v.replace(',', '.');
  return { w: m ? num(m[1]) : '', h: m ? num(m[2]) : '', caliper: c ? `${num(c[1])} pts` : '' };
}
const MM_PER_IN = 25.4;

/** Makes the Imago material of a Business Central item: the sheet size turns BC's cost per sheet into a cost per m². */
function BcMaterialDialog({ item, categories, onClose, onCreated }: { item: BcItemRow; categories: Cat[]; onClose: () => void; onCreated: (m: Material) => void }) {
  const { t, fmtMoney } = useI18n();
  const [category, setCategory] = useState<Cat>(categories[0] ?? 'carton');
  // The size is typed in inches; BC gives it in the item name, which fills it in. Stored in mm.
  const fromName = useMemo(() => sizeFromName(item.name), [item.name]);
  const [caliper, setCaliper] = useState(fromName.caliper);
  const [w, setW] = useState(fromName.w);
  const [h, setH] = useState(fromName.h);
  const unitCost = item.unitCost ?? 0;
  const mm = (v: string) => (v === '' || !(+v > 0) ? undefined : Math.round(+v * MM_PER_IN * 10) / 10);
  const sheet = { sheetWidthMm: mm(w), sheetHeightMm: mm(h) };
  const cost = costPerM2From(unitCost, sheet);

  const create = async () => {
    const m: Material = {
      id: uid('mat_'), code: item.number, name: item.name, category, caliper, costPerM2: cost ?? 0, ...sheet,
      bcNo: item.number, bcCategory: item.category, bcUnitCost: unitCost, bc: { name: item.name, unitCost, syncedAt: new Date().toISOString() },
    };
    await materials.insert(m);
    onCreated(m);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Matériau à partir d’un article BC', 'Material from a BC item')}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" onClick={() => void create()}>{t('Créer et choisir', 'Create and choose')}</button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}><span className="mono">{item.number}</span> — {item.name}</p>
      <p className="small muted">{t('Business Central donne un coût par feuille. Le format de la feuille permet de calculer le coût au m² utilisé dans la soumission. Rien n’est écrit dans Business Central.', 'Business Central gives a cost per sheet. The sheet size gives the cost per m² the quote uses. Nothing is written to Business Central.')}</p>
      <div className="form-grid">
        <label className="field">
          <span>{t('Catégorie', 'Category')}</span>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value as Cat)}>
            {categories.map((c) => <option key={c} value={c}>{t(CAT_LABEL[c].fr, CAT_LABEL[c].en)}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('Épaisseur / cannelure', 'Caliper / flute')}</span>
          <input className="input" value={caliper} onChange={(e) => setCaliper(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Largeur de feuille (po)', 'Sheet width (in)')}</span>
          <input className="input num" type="number" min={0} step="0.01" value={w} onChange={(e) => setW(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Hauteur de feuille (po)', 'Sheet height (in)')}</span>
          <input className="input num" type="number" min={0} step="0.01" value={h} onChange={(e) => setH(e.target.value)} />
        </label>
      </div>
      {fromName.w && <p className="faint small" style={{ margin: '0 0 8px' }}>{t('Format lu dans le nom de l’article BC.', 'Size read from the BC item name.')}</p>}
      <p className="small" style={{ marginBottom: 0 }}>
        {t('Coût BC par feuille', 'BC cost per sheet')} : <b>{unitCost ? fmtMoney(unitCost) : '—'}</b> · {t('Coût au m²', 'Cost per m²')} :{' '}
        {cost !== undefined ? <b>{fmtMoney(cost)}</b> : <span className="mp-warn">{t('à régler : saisissez le format de la feuille', 'to set: enter the sheet size')}</span>}
      </p>
    </Modal>
  );
}
