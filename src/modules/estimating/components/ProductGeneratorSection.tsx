import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Boxes, Check, Droplet, Factory, FileText, ImagePlus, Layers, PenLine, Plus, Ruler, Sparkles, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, uid, useCollection } from '@/data/db';
import { useI18n, type L } from '@/i18n';
import { materials, productCatalog } from '../stores';
import { FILE_REQUESTS, MATERIAL_CATEGORIES, STYLES } from '../catalog';
import { itemPriceBreaks } from '../extras';
import { newItem } from '../items';
import { useEstSettings } from '../ui';
import { generateProduct, type ProductReading } from '../describe';
import { ProductDescribe } from './ProductDescribe';
import { ProductCatalogModal, type AddMode, type Created } from './ProductCatalogModal';
import { QuoteScreen } from './QuoteScreen';
import { Section } from './bits';
import type { EstimateItem, PackagingType, ProductCatalogEntry } from '../types';

/** Photos of the finishes and of the boxes (public/product-generator). */
const PHOTO = `${import.meta.env.BASE_URL}product-generator/`;
/** Drop a photo with the matching name in public/product-generator/ and it shows up (until then: "Photo à venir"). */
const FINISH_PHOTO: Record<string, string> = {
  foil: 'finish-foil.webp',
  lam: 'finish-lamination.webp',
  spotuv: 'finish-spotuv.webp',
  emboss: 'finish-emboss.webp',
  raiseduv: 'finish-raiseduv.webp',
  varnish: 'finish-varnish.webp',
};

function FinishArt({ file, alt, soon }: { file: string; alt: string; soon: string }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <div className="pg-fin-art pg-fin-nophoto">{soon}</div>;
  return <img className="pg-fin-art" src={PHOTO + file} alt={alt} loading="lazy" onError={() => setMissing(true)} />;
}

/** A photographed model of a product style: its picture, a typical size (inches) and what it implies for the spec. */
interface Variant {
  id: string;
  name: L;
  photo: string;
  dims: [number, number, number];
  /** Industry style code when it differs from the style's own. */
  code?: string;
  options?: string[];
  /** Show the whole picture on a light background instead of filling the frame (cut-out products). */
  contain?: boolean;
  /** Id of the catalog entry when added by the user (can be deleted); the photo is then a data URL, or empty. */
  custom?: string;
}
const V = (id: string, fr: string, en: string, photo: string, dims: [number, number, number], extra: Partial<Variant> = {}): Variant => ({ id, name: { fr, en }, photo, dims, ...extra });
const FOLDING_VARIANTS: Variant[] = [
  V('square', 'Boîte carrée', 'Square box', 'style-square.png', [5, 5, 2]),
  V('rectangular', 'Boîte rectangulaire', 'Rectangular box', 'style-rectangular.png', [8, 4, 2]),
  V('separate-lid', 'Couvercle séparé', 'Separate lid', 'style-separate-lid.png', [5, 5, 2], { code: 'ECMA F42' }),
  V('window', 'Fenêtre sur le dessus', 'Window on top', 'style-window.png', [5, 5, 2], { options: ['window'] }),
  V('insert', 'Insert quatre produits', 'Four-product insert', 'style-insert.png', [6, 6, 2.5], { options: ['insert'] }),
];
const RIGID_VARIANTS: Variant[] = [
  V('separate-lid', 'Couvercle séparé', 'Separate lid', 'rigid-separate-lid.webp', [6, 6, 3], { code: 'RIG-LID' }),
  V('hinged-lid', 'Couvercle à charnière', 'Hinged lid', 'rigid-hinged-lid.webp', [7, 6, 3], { code: 'RIG-MAG' }),
  V('shoulder', 'Boîte à épaulement', 'Shoulder box', 'rigid-shoulder.webp', [6, 6, 2.5], { code: 'RIG-LID' }),
  V('magnetic', 'Fermeture aimantée', 'Magnetic closure', 'rigid-magnetic.webp', [9, 4, 2.5], { code: 'RIG-MAG' }),
  V('drawer', 'Tiroir avec ruban', 'Drawer with ribbon', 'rigid-drawer.webp', [8, 4, 2], { code: 'RIG-DRAW' }),
  V('double', 'Double ouverture', 'Double opening', 'rigid-double.webp', [8, 5, 3], { code: 'RIG-MAG' }),
];
const BLISTER_VARIANTS: Variant[] = [
  V('baseball-simple', 'Ruban de baseball · Simple', 'Baseball tape · Single', 'blister-baseball-simple.webp', [5, 8, 2]),
  V('baseball-duo', 'Ruban de baseball · Duo', 'Baseball tape · Duo', 'blister-baseball-duo.webp', [5, 9, 3]),
  V('toothbrush-simple', 'Brosse à dents · Simple', 'Toothbrush · Single', 'blister-toothbrush-simple.webp', [3, 9, 1.5]),
  V('toothbrush-duo', 'Brosse à dents · Duo', 'Toothbrush · Duo', 'blister-toothbrush-duo.webp', [4.5, 9, 1.5]),
  V('goggles', 'Lunettes de natation', 'Swim goggles', 'blister-goggles.webp', [6, 8, 2]),
  V('cord', 'Cordon de lunettes', 'Eyewear cord', 'blister-cord.webp', [5, 8, 1]),
];
const CORRUGATED_VARIANTS: Variant[] = [
  V('mailer-printed', 'Boîte postale · Imprimée laminée', 'Mailer · Printed laminated', 'corrugated-mailer-printed.webp', [10, 8, 3], { code: 'FEFCO 0427' }),
  V('mailer-kraft', 'Boîte postale · Kraft', 'Mailer · Kraft', 'corrugated-mailer-kraft.webp', [10, 8, 3], { code: 'FEFCO 0427' }),
  V('rsc-kraft', "Caisse d'expédition · Kraft", 'Shipping case · Kraft', 'corrugated-rsc-kraft.webp', [12, 9, 8], { code: 'FEFCO 0201' }),
  V('tray-kraft', 'Plateau présentoir · Kraft', 'Display tray · Kraft', 'corrugated-tray-kraft.webp', [12, 9, 4], { code: 'FEFCO 0711' }),
  V('mailer-white', 'Boîte postale · Blanc', 'Mailer · White', 'corrugated-mailer-white.webp', [10, 8, 3], { code: 'FEFCO 0427' }),
  V('rsc-white', "Caisse d'expédition · Blanc", 'Shipping case · White', 'corrugated-rsc-white.webp', [12, 9, 8], { code: 'FEFCO 0201' }),
  V('tray-white', 'Plateau présentoir · Blanc', 'Display tray · White', 'corrugated-tray-white.webp', [12, 9, 4], { code: 'FEFCO 0711' }),
];
const GIFT_TWO_VARIANTS: Variant[] = [V('two', 'Folder · 2 panneaux', 'Folder · 2 panels', 'giftset-two.webp', [9, 12, 1])];
const GIFT_THREE_VARIANTS: Variant[] = [V('three', 'Folder · 3 panneaux', 'Folder · 3 panels', 'giftset-three.webp', [13.5, 12, 1])];
const COUNTER_VARIANTS: Variant[] = [
  V('c1', 'Escalier 4 niveaux', 'Four-step riser', 'display-counter-1.webp', [12, 8, 16], { contain: true }),
  V('c2', 'Casiers inclinés', 'Angled bins', 'display-counter-2.webp', [14, 10, 16], { contain: true }),
  V('c3', 'Bac ouvert', 'Open bin', 'display-counter-3.webp', [14, 10, 12], { contain: true }),
  V('c4', 'Casiers à gradins', 'Tiered bins', 'display-counter-4.webp', [14, 10, 16], { contain: true }),
  V('c5', 'Crochets', 'Hook rack', 'display-counter-5.webp', [10, 8, 14], { contain: true }),
];
const FLOOR_VARIANTS: Variant[] = [
  V('f1', 'Tablettes 5 niveaux', 'Five shelves', 'display-floor-1.webp', [20, 16, 60], { contain: true }),
  V('f2', 'Haut arrondi', 'Curved top', 'display-floor-2.webp', [24, 16, 64], { contain: true }),
  V('f3', 'Étroit, tablettes inclinées', 'Slim, angled shelves', 'display-floor-3.webp', [14, 12, 60], { contain: true }),
  V('f4', 'Panneau perforé', 'Pegboard hooks', 'display-floor-4.webp', [20, 14, 60], { contain: true }),
  V('f5', 'Tablettes ouvertes', 'Open shelves', 'display-floor-5.webp', [18, 14, 64], { contain: true }),
];
const PALLET_VARIANTS: Variant[] = [V('p1', 'Display de palette', 'Pallet display', 'display-pallet-1.webp', [48, 40, 60], { contain: true })];
const SIDEKICK_VARIANTS: Variant[] = [
  V('s1', 'Crochets latéraux', 'Side hooks', 'display-sidekick-1.webp', [8, 6, 48], { contain: true }),
  V('s2', 'Panneau à crochets', 'Hook panel', 'display-sidekick-2.webp', [14, 3, 36], { contain: true }),
  V('s3', 'Suspendu, casiers', 'Hanging bins', 'display-sidekick-3.webp', [14, 8, 24], { contain: true }),
  V('s4', 'Panneau à fentes', 'Slatwall panel', 'display-sidekick-4.webp', [18, 4, 24], { contain: true }),
];
const IN = 25.4;
/** Product types, and for each the styles offered. A type with a single style shows no style row. */
interface ProductStyle {
  key: string;
  label: L;
  /** Packaging family used by the pricing model. */
  type: PackagingType;
  code: string;
  /** Typical size, inches. */
  dims: [number, number, number];
  /** Photographed models offered for this style. */
  variants?: Variant[];
  /** Id of the catalog entry when added by the user. */
  custom?: string;
}
interface ProductKind {
  key: string;
  label: L;
  styles: ProductStyle[];
  /** Id of the catalog entry when added by the user. */
  custom?: string;
}
const PRODUCT_TYPES: ProductKind[] = [
  {
    key: 'box', label: { fr: 'Boîte', en: 'Box' },
    styles: [
      { key: 'folding', label: { fr: 'Boîte pliante', en: 'Folding carton' }, type: 'folding', code: 'ECMA A20.20.03.01', dims: [5, 5, 2], variants: FOLDING_VARIANTS },
      { key: 'rigid', label: { fr: 'Boîte rigide', en: 'Rigid box' }, type: 'rigid', code: 'RIG-LID', dims: [6, 6, 3], variants: RIGID_VARIANTS },
      { key: 'corrugated', label: { fr: 'Ondulé', en: 'Corrugated' }, type: 'corrugated', code: 'FEFCO 0427', dims: [10, 8, 3], variants: CORRUGATED_VARIANTS },
    ],
  },
  {
    key: 'display', label: { fr: 'Display', en: 'Display' },
    styles: [
      { key: 'counter', label: { fr: 'Counter display', en: 'Counter display' }, type: 'display', code: 'DSP-CTR', dims: [12, 8, 16], variants: COUNTER_VARIANTS },
      { key: 'floor', label: { fr: 'Floor display', en: 'Floor display' }, type: 'display', code: 'DSP-FLR', dims: [20, 16, 60], variants: FLOOR_VARIANTS },
      { key: 'pallet', label: { fr: 'Pallet display', en: 'Pallet display' }, type: 'display', code: 'DSP-PLT', dims: [48, 40, 60], variants: PALLET_VARIANTS },
      { key: 'sidekick', label: { fr: 'Sidekick / Hangsell', en: 'Sidekick / Hangsell' }, type: 'display', code: 'DSP-SDK', dims: [8, 6, 48], variants: SIDEKICK_VARIANTS },
    ],
  },
  {
    key: 'giftset', label: { fr: 'Gift set folder', en: 'Gift set folder' },
    styles: [
      { key: 'two', label: { fr: 'Two panel', en: 'Two panel' }, type: 'folding', code: 'GSF-2P', dims: [9, 12, 1], variants: GIFT_TWO_VARIANTS },
      { key: 'three', label: { fr: '3 panel', en: '3 panel' }, type: 'folding', code: 'GSF-3P', dims: [13.5, 12, 1], variants: GIFT_THREE_VARIANTS },
    ],
  },
  { key: 'blister', label: { fr: 'Blister pack', en: 'Blister pack' }, styles: [{ key: 'blister', label: { fr: 'Blister pack', en: 'Blister pack' }, type: 'copacking', code: 'CPK-BLS', dims: [5, 7, 1], variants: BLISTER_VARIANTS }] },
  { key: 'signage', label: { fr: 'Affichage', en: 'Signage' }, styles: [{ key: 'signage', label: { fr: 'Affichage', en: 'Signage' }, type: 'display', code: 'DSP-SGN', dims: [24, 36, 0.5] }] },
  { key: 'fulfilment', label: { fr: 'Fulfilment', en: 'Fulfilment' }, styles: [{ key: 'fulfilment', label: { fr: 'Fulfilment', en: 'Fulfilment' }, type: 'copacking', code: 'CPK-FUL', dims: [8, 6, 4] }] },
];
/** The built-in types with what the user added: custom types, custom styles under any type, custom box styles under any style. */
function mergeCatalog(rows: ProductCatalogEntry[]): ProductKind[] {
  const out: ProductKind[] = PRODUCT_TYPES.map((k) => ({ ...k, styles: k.styles.map((st) => ({ ...st, variants: st.variants ? [...st.variants] : undefined })) }));
  const nm = (r: ProductCatalogEntry): L => ({ fr: r.name, en: r.name });
  const order = [...rows].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  for (const r of order) if (r.kind === 'type') out.push({ key: r.id, label: nm(r), styles: [], custom: r.id });
  for (const r of order) {
    if (r.kind !== 'style') continue;
    const k = out.find((x) => x.key === r.parent);
    if (!k) continue;
    const fam = r.family ?? 'folding';
    k.styles.push({ key: r.id, label: nm(r), type: fam, code: r.code ?? STYLES[fam][0].code, dims: r.dims ?? [5, 5, 2], variants: [], custom: r.id });
  }
  for (const r of order) {
    if (r.kind !== 'variant') continue;
    const st = out.flatMap((k) => k.styles).find((x) => x.key === r.parent);
    if (!st) continue;
    st.variants = [...(st.variants ?? []), { id: r.id, name: nm(r), photo: r.photo ?? '', dims: r.dims ?? st.dims, code: r.code && r.code !== st.code ? r.code : undefined, contain: r.contain, custom: r.id }];
  }
  return out.filter((k) => k.styles.length > 0);
}

const PRINTS: { key: string; label: L; process: 'offset' | 'digital' | 'none'; outside: number; inside: number }[] = [
  { key: 'cmyk', label: { fr: 'CMYK', en: 'CMYK' }, process: 'offset', outside: 4, inside: 0 },
  { key: 'cmyk2', label: { fr: 'CMYK recto-verso', en: 'CMYK both sides' }, process: 'offset', outside: 4, inside: 4 },
  { key: 'pantone', label: { fr: 'Pantone (1 couleur)', en: 'Pantone (1 colour)' }, process: 'offset', outside: 1, inside: 0 },
  { key: 'digital', label: { fr: 'Numérique CMYK', en: 'Digital CMYK' }, process: 'digital', outside: 4, inside: 0 },
  { key: 'none', label: { fr: 'Sans impression', en: 'No print' }, process: 'none', outside: 0, inside: 0 },
];

type Lam = 'matte' | 'gloss';
type Varnish = 'aqueous' | 'uv';
interface Config {
  /** Product type and style (keys of PRODUCT_TYPES). */
  product: string;
  style: string;
  materialId: string;
  l: number;
  w: number;
  h: number;
  print: string;
  qtys: string;
  foil: boolean;
  lam: boolean;
  lamKind: Lam;
  spotuv: boolean;
  emboss: boolean;
  raiseduv: boolean;
  varnish: boolean;
  varnishKind: Varnish;
  /** Photographed model of the style (see Variant). */
  variantId: string;
}

const DEFAULT: Config = { product: 'box', style: 'folding', variantId: 'square', materialId: 'mat1', l: 5, w: 5, h: 2, print: 'cmyk', qtys: '5000, 10000, 25000', foil: false, lam: false, lamKind: 'matte', spotuv: false, emboss: false, raiseduv: false, varnish: false, varnishKind: 'aqueous' };

const parseQtys = (s: string): number[] => [...new Set(s.split(/[^0-9]+/).map(Number).filter((n) => n > 0))].sort((a, b) => a - b).slice(0, 6);
const finishKeys = (c: Config): string[] => [
  ...(c.foil ? ['foil'] : []),
  ...(c.lam ? [c.lamKind] : []),
  ...(c.spotuv ? ['spotuv'] : []),
  ...(c.emboss ? ['emboss'] : []),
  ...(c.raiseduv ? ['raiseduv'] : []),
  ...(c.varnish ? [c.varnishKind] : []),
];
type FinishId = 'foil' | 'lam' | 'spotuv' | 'emboss' | 'raiseduv' | 'varnish';
const isOn = (c: Config, k: FinishId): boolean => c[k];

/* ---------------------------------------------------------------- the section */

interface Props {
  items: EstimateItem[];
  onItems: (items: EstimateItem[]) => void;
  editable: boolean;
  seeCosts: boolean;
}

/** Product configurator: pick a kind of product, fill the request details, get a budget price and create a ready-to-quote item. */
/** A dimension in inches: keeps what is typed (so it can be emptied and retyped) and only commits a valid number. */
function DimField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (Number(text.replace(',', '.')) !== value) setText(String(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (raw: string) => {
    setText(raw);
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) onChange(n);
  };
  const nudge = (d: number) => {
    const n = Math.max(0.125, Math.round(((Number(text.replace(',', '.')) || value) + d) * 1000) / 1000);
    setText(String(n));
    onChange(n);
  };
  return (
    <div className="pg-dim">
      <span className="pg-dim-label">{label}</span>
      <div className="pg-dim-box">
        <button type="button" className="pg-step" tabIndex={-1} aria-label={`${label} −`} onClick={() => nudge(-0.125)}>−</button>
        <input
          className="pg-dim-input"
          inputMode="decimal"
          value={text}
          aria-label={label}
          onChange={(e) => commit(e.target.value)}
          onBlur={() => setText(String(value))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0.125); }
            if (e.key === 'ArrowDown') { e.preventDefault(); nudge(-0.125); }
          }}
        />
        <button type="button" className="pg-step" tabIndex={-1} aria-label={`${label} +`} onClick={() => nudge(0.125)}>+</button>
      </div>
    </div>
  );
}
export function ProductGeneratorSection({ items, onItems, editable, seeCosts }: Props) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const settings = useEstSettings();
  const { rows: mats } = useCollection(materials);
  const { can } = useAuth();
  const canAdd = editable && (can('estimating.catalog') || can('estimating.edit'));
  const { rows: custom } = useCollection(productCatalog);
  const kinds = useMemo(() => mergeCatalog(custom), [custom]);
  const [adding, setAdding] = useState<AddMode | null>(null);
  const [c, setC] = useState<Config>(DEFAULT);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [got, setGot] = useState<Record<string, boolean>>({});
  const set = (patch: Partial<Config>) => setC((x) => ({ ...x, ...patch }));
  /** 'form' = the configurator; 'text' = the product written as a description, configured by the AI. */
  const [mode, setMode] = useState<'form' | 'text'>('form');
  const [desc, setDesc] = useState('');
  const [descFiles, setDescFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [genError, setGenError] = useState('');
  const [reading, setReading] = useState<ProductReading | null>(null);
  /** The description kept as the item's notes once the AI configured the product. */
  const [notes, setNotes] = useState('');

  const kind = kinds.find((k) => k.key === c.product) ?? kinds[0];
  const ps = kind.styles.find((x) => x.key === c.style) ?? kind.styles[0];
  const typeMats = mats.filter((m) => MATERIAL_CATEGORIES[ps.type].includes(m.category));
  const material = mats.find((m) => m.id === c.materialId) ?? typeMats[0];
  const pr = PRINTS.find((p) => p.key === c.print) ?? PRINTS[0];
  const qtys = parseQtys(c.qtys);
  const boxStyle = ps.variants?.find((v) => v.id === c.variantId) ?? ps.variants?.[0];
  /** Box products call their models "box styles": the built-in box type, and a type added by the user on a box family. */
  const isBox = kind.key === 'box' || (!!kind.custom && ['folding', 'rigid', 'corrugated'].includes(ps.type));

  const draft = useMemo((): EstimateItem => {
    const base = newItem({ type: ps.type, materialId: material?.id ?? c.materialId, marginPct: settings.defaultMarginPct });
    const q = qtys.length ? qtys : [5000];
    return {
      ...base,
      name: `${t(boxStyle ? boxStyle.name : ps.label)} ${c.l} × ${c.w} × ${c.h} po`,
      quantity: q[0],
      quantities: q,
      spec: {
        ...base.spec,
        type: ps.type, style: boxStyle?.code ?? ps.code, options: boxStyle?.options ?? [], materialId: material?.id ?? c.materialId,
        lengthMm: Math.round(c.l * IN), widthMm: Math.round(c.w * IN), heightMm: Math.round(c.h * IN),
        printProcess: pr.process, colorsOutside: pr.outside, colorsInside: pr.inside, finishes: finishKeys(c),
        ...(notes ? { notes } : {}),
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, material?.id, settings.defaultMarginPct, notes]);

  const prices = useMemo(() => (qtys.length ? itemPriceBreaks(draft, material, settings, qtys) : []), [draft, material, settings, qtys.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickStyleOf = (k: ProductKind, st: ProductStyle) => {
    const first = mats.find((m) => MATERIAL_CATEGORIES[st.type].includes(m.category));
    const v = st.variants?.[0];
    const d = v?.dims ?? st.dims;
    set({ product: k.key, style: st.key, variantId: v?.id ?? '', l: d[0], w: d[1], h: d[2], materialId: first?.id ?? c.materialId });
  };
  /** Selects what the user has just added. */
  const selectCreated = (n: Created) => {
    const first = mats.find((m) => MATERIAL_CATEGORIES[n.family].includes(m.category));
    set({ product: n.product, style: n.style, variantId: n.variantId, l: n.dims[0], w: n.dims[1], h: n.dims[2], materialId: first?.id ?? c.materialId });
  };
  /** Deletes something the user added (and what hangs under it). If it was selected, falls back to the nearest choice: the style's first model, the type's first style, or the first built-in type. */
  const removeCustom = async (what: 'type' | 'style' | 'variant', id: string, label: string) => {
    if (!window.confirm(t(`Supprimer « ${label} » du générateur ? Les soumissions déjà faites ne changent pas.`, `Delete "${label}" from the generator? Quotes already made do not change.`))) return;
    const under = (pid: string) => custom.filter((r) => r.parent === pid).map((r) => r.id);
    const styles = what === 'type' ? under(id) : [];
    const ids = [id, ...(what === 'type' ? [...styles, ...styles.flatMap(under)] : what === 'style' ? under(id) : [])];
    for (const x of ids) await productCatalog.remove(x);
    if (what === 'variant') {
      if (c.variantId === id) set({ variantId: '' });
    } else if (what === 'style') {
      if (c.style === id) {
        const next = kind.styles.find((x) => x.key !== id) ?? PRODUCT_TYPES[0].styles[0];
        pickStyleOf(kinds.find((k) => k.styles.includes(next)) ?? PRODUCT_TYPES[0], next);
      }
    } else if (c.product === id) pickStyleOf(PRODUCT_TYPES[0], PRODUCT_TYPES[0].styles[0]);
  };
  const pickVariant = (v: Variant) => set({ variantId: v.id, l: v.dims[0], w: v.dims[1], h: v.dims[2] });
  const create = () => {
    const item = { ...structuredClone(draft), id: uid('itm_') };
    onItems([...items, item]);
    setLastId(item.id);
    setStep(2);
  };
  /** Item whose quote template is open (proposal, review, confirmation). */
  const [planId, setPlanId] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  const planItem = items.find((i) => i.id === planId);
  const planBadge = (it: EstimateItem) =>
    it.production?.status === 'confirmed' ? { cls: 'badge-ok', label: t('Confirmé', 'Confirmed') } : it.production ? { cls: 'badge-warn', label: t('À confirmer', 'To confirm') } : { cls: '', label: t('Aucun gabarit', 'No template') };

  /** Puts what the AI understood into the configurator; the price table and the item follow from it. */
  const applyReading = (r: ProductReading) => {
    let k: ProductKind | undefined;
    let st: ProductStyle | undefined;
    for (const kk of PRODUCT_TYPES) for (const ss of kk.styles) if (!st && (ss.code === r.style || ss.variants?.some((v) => v.code === r.style))) { k = kk; st = ss; }
    if (!st && r.type) for (const kk of PRODUCT_TYPES) for (const ss of kk.styles) if (!st && ss.type === r.type) { k = kk; st = ss; }
    if (!k || !st) { k = kind; st = ps; }
    const v = st.variants?.find((x) => x.code === r.style) ?? st.variants?.[0];
    const d = v?.dims ?? st.dims;
    const inch = (mm: number, def: number) => (mm > 0 ? Math.max(0.25, Math.round((mm / IN) * 4) / 4) : def);
    const cats = MATERIAL_CATEGORIES[st.type];
    const m = mats.find((x) => x.id === r.materialId && cats.includes(x.category)) ?? mats.find((x) => cats.includes(x.category));
    const fin = new Set(r.finishes);
    const print = r.printProcess === 'none' ? 'none' : r.printProcess === 'digital' ? 'digital' : r.colorsInside > 0 ? 'cmyk2' : r.colorsOutside > 0 && r.colorsOutside <= 1 ? 'pantone' : 'cmyk';
    const q = r.quantities.filter((n) => n > 0);
    setC((x) => ({
      ...x,
      product: k.key, style: st.key, variantId: v?.id ?? '',
      l: inch(r.lengthMm, d[0]), w: inch(r.widthMm, d[1]), h: inch(r.heightMm, d[2]),
      materialId: m?.id ?? x.materialId,
      print,
      qtys: q.length ? q.join(', ') : x.qtys,
      foil: fin.has('foil'),
      lam: fin.has('matte') || fin.has('gloss'), lamKind: fin.has('gloss') ? 'gloss' : 'matte',
      spotuv: fin.has('spotuv'), emboss: fin.has('emboss'), raiseduv: fin.has('raiseduv'),
      varnish: fin.has('uv') || fin.has('aqueous'), varnishKind: fin.has('uv') ? 'uv' : 'aqueous',
    }));
  };
  const generate = async () => {
    setBusy(true);
    setGenError('');
    try {
      const r = await generateProduct(desc.trim(), descFiles);
      applyReading(r);
      setReading(r);
      setNotes(desc.trim());
      setStep(1);
      setMode('form');
    } catch (e) {
      const s = e instanceof ApiError ? e.status : 0;
      setGenError(
        s === 503 ? t('L’IA n’est pas activée sur le serveur.', 'AI is not enabled on the server.')
          : s === 429 ? t('Le quota d’utilisation de l’IA est atteint.', 'The AI usage allowance is used up.')
            : s === 400 ? t('Le texte ou les fichiers n’ont pas pu être lus.', 'The text or files could not be read.')
              : t('La configuration par l’IA a échoué. Réessayez ou utilisez le configurateur.', 'The AI configuration failed. Try again or use the configurator.'),
      );
    } finally {
      setBusy(false);
    }
  };

  const finishes: { key: FinishId; title: L; sub: L }[] = [
    { key: 'foil', title: { fr: 'Estampage', en: 'Foil stamping' }, sub: { fr: 'Dorure à chaud', en: 'Hot foil' } },
    { key: 'lam', title: { fr: 'Lamination', en: 'Lamination' }, sub: { fr: 'Mat ou brillant', en: 'Matte or gloss' } },
    { key: 'spotuv', title: { fr: 'Spot UV', en: 'Spot UV' }, sub: { fr: 'Vernis brillant sélectif', en: 'Selective gloss varnish' } },
    { key: 'emboss', title: { fr: 'Embossage', en: 'Embossing' }, sub: { fr: 'Gaufrage en relief', en: 'Raised relief' } },
    { key: 'raiseduv', title: { fr: 'Raised UV', en: 'Raised UV' }, sub: { fr: 'UV épais en relief', en: 'Thick tactile UV' } },
    { key: 'varnish', title: { fr: 'Vernis', en: 'Varnish' }, sub: { fr: 'Aqueux ou UV', en: 'Aqueous or UV' } },
  ];

  const priceTable = (
    <div className="pg-price-rows">
      {prices.map((p) => (
        <div key={p.quantity} className="pg-price-row">
          <span>{fmtNum(p.quantity)}</span>
          <strong>{seeCosts ? fmtMoney(p.unitPrice) : '—'}</strong>
        </div>
      ))}
      {!prices.length && <div className="faint small">{t('Entrez au moins une quantité.', 'Enter at least one quantity.')}</div>}
    </div>
  );

  return (
    <Section
      id="product-generator"
      title={t('Générateur de produits', 'Product generator')}
      icon={<Sparkles size={16} />}
      actions={
        <div className="pg-mode" role="tablist" aria-label={t('Mode', 'Mode')}>
          <button type="button" role="tab" aria-selected={mode === 'form'} className={mode === 'form' ? 'on' : ''} onClick={() => setMode('form')}>
            <Layers size={14} /> {t('Configurateur', 'Configurator')}
          </button>
          <button type="button" role="tab" aria-selected={mode === 'text'} className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')}>
            <PenLine size={14} /> {t('Par description', 'By description')}
          </button>
        </div>
      }
    >
      {mode === 'text' && (
        <ProductDescribe text={desc} onText={setDesc} files={descFiles} onFiles={setDescFiles} busy={busy} error={genError} editable={editable} onGenerate={generate} />
      )}
      <ProductCatalogModal mode={adding} onClose={() => setAdding(null)} kindKey={kind.key} boxWording={isBox} style={{ key: ps.key, family: ps.type, code: ps.code, dims: ps.dims }} onCreated={selectCreated} />
      <div className="pg" style={mode === 'text' ? { display: 'none' } : undefined}>
        <div className="pg-main">
          {reading && step === 1 && (
            <div className="pg-card pg-reading">
              <div className="row" style={{ gap: 8, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <strong className="row" style={{ gap: 6 }}>
                  <Sparkles size={15} /> {reading.source === 'ai' ? t('Configuré par l’IA — à vérifier', 'Configured by AI — please check') : t('Lecture simple des mots-clés (mode démo)', 'Simple keyword reading (demo mode)')}
                </strong>
                <button type="button" className="btn btn-sm" onClick={() => setMode('text')}>{t('Modifier la description', 'Edit the description')}</button>
              </div>
              {reading.summary && <p style={{ margin: '8px 0 0' }}>{reading.summary}</p>}
              {reading.assumptions.length > 0 && (
                <div className="pg-reading-list">
                  <b>{t('Hypothèses', 'Assumptions')}</b>
                  <ul>{reading.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
                </div>
              )}
              {reading.questions.length > 0 && (
                <div className="pg-reading-list pg-warn-list">
                  <b><AlertTriangle size={13} /> {t('À préciser avec le client', 'To clarify with the customer')}</b>
                  <ul>{reading.questions.map((a, i) => <li key={i}>{a}</li>)}</ul>
                </div>
              )}
            </div>
          )}
          <div className="pg-head">
            <span className="pg-eyebrow">PUBCO</span>
            <h2>{step === 1 ? t('Configurer la demande', 'Configure the request') : step === 2 ? t('Soumission prête', 'Quote ready') : t('Documents à recueillir', 'Documents to collect')}</h2>
          </div>
          {step === 1 && (
            <fieldset disabled={!editable} className="pg-fieldset">
              <div className="pg-card pg-types">
                <strong>{t('Type de produit', 'Product type')}</strong>
                <div className="pg-pills">
                  {kinds.map((k) => (
                    <span key={k.key} className="pg-pillwrap">
                      <button type="button" className={`pg-pill ${c.product === k.key ? 'on' : ''}`} onClick={() => pickStyleOf(k, k.styles[0])}>
                        {t(k.label)}
                      </button>
                      {canAdd && k.custom && <button type="button" className="pg-pill-x" aria-label={`${t('Supprimer', 'Delete')} ${t(k.label)}`} title={t('Supprimer ce type', 'Delete this type')} onClick={() => void removeCustom('type', k.custom!, t(k.label))}><X size={12} /></button>}
                    </span>
                  ))}
                  {canAdd && <button type="button" className="pg-pill pg-pill-add" onClick={() => setAdding('type')}><Plus size={15} /> {t('Ajouter un type', 'Add a type')}</button>}
                </div>
              </div>

              {(kind.styles.length > 1 || canAdd) && (
                <div className="pg-card pg-types">
                  <strong>{t('Style de produit', 'Product style')}</strong>
                  <div className="pg-pills">
                    {kind.styles.map((st) => (
                      <span key={st.key} className="pg-pillwrap">
                        <button type="button" className={`pg-pill ${ps.key === st.key ? 'on' : ''}`} onClick={() => pickStyleOf(kind, st)}>
                          {t(st.label)}
                        </button>
                        {canAdd && st.custom && kind.styles.length > 1 && <button type="button" className="pg-pill-x" aria-label={`${t('Supprimer', 'Delete')} ${t(st.label)}`} title={t('Supprimer ce style', 'Delete this style')} onClick={() => void removeCustom('style', st.custom!, t(st.label))}><X size={12} /></button>}
                      </span>
                    ))}
                    {canAdd && <button type="button" className="pg-pill pg-pill-add" onClick={() => setAdding('style')}><Plus size={15} /> {t('Ajouter un style', 'Add a style')}</button>}
                  </div>
                </div>
              )}

              {((ps.variants && ps.variants.length > 1) || canAdd) && (
                <div className="pg-card pg-library">
                  <h4>{isBox ? t('Style de boîte', 'Box style') : t('Modèles', 'Models')}</h4>
                  <div className="pg-lib-grid">
                    {(ps.variants ?? []).map((v) => (
                      <div key={v.id} className="pg-stylewrap">
                        <button type="button" className={`pg-style ${v.contain ? 'contain' : ''} ${boxStyle?.id === v.id ? 'on' : ''}`} onClick={() => pickVariant(v)} aria-pressed={boxStyle?.id === v.id}>
                          {v.photo ? <img src={v.photo.startsWith('data:') ? v.photo : PHOTO + v.photo} alt="" loading="lazy" /> : <span className="pg-style-ph"><ImagePlus size={22} />{t('Photo à venir', 'Photo to come')}</span>}
                          <span>{t(v.name)}</span>
                        </button>
                        {canAdd && v.custom && <button type="button" className="pg-style-x" aria-label={`${t('Supprimer', 'Delete')} ${t(v.name)}`} title={t('Supprimer ce style de boîte', 'Delete this box style')} onClick={() => void removeCustom('variant', v.custom!, t(v.name))}><X size={14} /></button>}
                      </div>
                    ))}
                    {canAdd && (
                      <button type="button" className="pg-style pg-style-add" onClick={() => setAdding('variant')}>
                        <span className="pg-style-add-ico"><Plus size={26} /></span>
                        <span>{isBox ? t('Ajouter un style de boîte', 'Add a box style') : t('Ajouter un modèle', 'Add a model')}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="pg-card pg-specs">
                <section className="pg-spec pg-spec-wide" aria-labelledby="pg-spec-dims">
                  <div className="pg-spec-head"><Ruler size={20} /><b id="pg-spec-dims">{t('Dimensions', 'Dimensions')}</b><span className="pg-unit-tag">{t('pouces', 'inches')}</span></div>
                  <div className="pg-dims3">
                    <DimField label={t('Longueur', 'Length')} value={c.l} onChange={(v) => set({ l: v })} />
                    <DimField label={t('Largeur', 'Width')} value={c.w} onChange={(v) => set({ w: v })} />
                    <DimField label={t('Hauteur', 'Height')} value={c.h} onChange={(v) => set({ h: v })} />
                  </div>
                  <p className="pg-hint">{`${Math.round(c.l * 25.4)} × ${Math.round(c.w * 25.4)} × ${Math.round(c.h * 25.4)} mm`}</p>
                </section>
                <label className="pg-spec">
                  <span className="pg-spec-head"><Layers size={20} /><b>{t('Carton', 'Board')}</b></span>
                  <select className="pg-input" value={material?.id ?? ''} onChange={(e) => set({ materialId: e.target.value })}>
                    {typeMats.map((m) => (
                      <option key={m.id} value={m.id}>{m.name} {m.caliper}</option>
                    ))}
                  </select>
                </label>
                <label className="pg-spec">
                  <span className="pg-spec-head"><Droplet size={20} /><b>{t('Impression', 'Printing')}</b></span>
                  <select className="pg-input" value={c.print} onChange={(e) => set({ print: e.target.value })}>
                    {PRINTS.map((p) => (
                      <option key={p.key} value={p.key}>{t(p.label)}</option>
                    ))}
                  </select>
                </label>
                <label className="pg-spec pg-spec-wide">
                  <span className="pg-spec-head"><Boxes size={20} /><b>{t('Quantités', 'Quantities')}</b></span>
                  <input className="pg-input" inputMode="numeric" value={c.qtys} onChange={(e) => set({ qtys: e.target.value })} placeholder="5000, 10000, 25000" />
                  <span className="pg-chips" aria-live="polite">
                    {qtys.length ? qtys.map((q) => <span key={q} className="pg-chip">{fmtNum(q)}</span>) : <span className="pg-hint">{t('Sépare les quantités par une virgule.', 'Separate quantities with a comma.')}</span>}
                  </span>
                </label>
              </div>
              <div className="pg-card pg-finishes">
                <h4>{t('Finitions', 'Finishes')}</h4>
                <div className="pg-fin-grid">
                  {finishes.map((f) => {
                    const on = isOn(c, f.key);
                    const toggle = () => set({ [f.key]: !on } as Partial<Config>);
                    return (
                      <div key={f.key} className={`pg-fin ${on ? 'on' : ''}`}>
                        <button type="button" className="pg-fin-head" onClick={toggle} aria-pressed={on}>
                          <span className="pg-check">{on && <Check size={14} />}</span>
                          <span>
                            <b>{t(f.title)}</b>
                            <small>{t(f.sub)}</small>
                          </span>
                        </button>
                        {f.key === 'lam' && on && (
                          <div className="pg-lam">
                            {(['matte', 'gloss'] as Lam[]).map((k) => (
                              <button key={k} type="button" className={c.lamKind === k ? 'on' : ''} onClick={() => set({ lamKind: k })}>
                                {k === 'matte' ? t('Mat', 'Matte') : t('Brillant', 'Gloss')}
                              </button>
                            ))}
                          </div>
                        )}
                        {f.key === 'varnish' && on && (
                          <div className="pg-lam">
                            {(['aqueous', 'uv'] as Varnish[]).map((k) => (
                              <button key={k} type="button" className={c.varnishKind === k ? 'on' : ''} onClick={() => set({ varnishKind: k })}>
                                {k === 'aqueous' ? t('Aqueux', 'Aqueous') : 'UV'}
                              </button>
                            ))}
                          </div>
                        )}
                        <FinishArt file={FINISH_PHOTO[f.key]} alt={t(f.title)} soon={t('Photo à venir', 'Photo coming')} />
                      </div>
                    );
                  })}
                </div>
              </div>
            </fieldset>
          )}

          {step === 2 && (
            <div className="pg-card pg-summary">
              <p className="pg-ok"><Check size={16} /> {t('L’item est ajouté à l’estimation, prêt pour le chiffrage détaillé.', 'The item was added to the estimate, ready for detailed costing.')}</p>
              <dl>
                <dt>{t('Type', 'Type')}</dt><dd>{t(kind.label)}</dd>
                <dt>{t('Produit', 'Product')}</dt><dd>{draft.name}</dd>
                <dt>{t('Code de style', 'Style code')}</dt><dd>{draft.spec.style}</dd>
                <dt>{t('Carton', 'Board')}</dt><dd>{material ? `${material.name} ${material.caliper}` : '—'}</dd>
                <dt>{t('Impression', 'Printing')}</dt><dd>{t(pr.label)}</dd>
                <dt>{t('Finitions', 'Finishes')}</dt>
                <dd>{finishKeys(c).length ? finishes.filter((f) => isOn(c, f.key)).map((f) => (f.key === 'lam' ? `${t(f.title)} (${c.lamKind === 'matte' ? t('mat', 'matte') : t('brillant', 'gloss')})` : f.key === 'varnish' ? `${t(f.title)} (${c.varnishKind === 'aqueous' ? t('aqueux', 'aqueous') : 'UV'})` : t(f.title))).join(', ') : t('Aucune', 'None')}</dd>
                <dt>{t('Quantités', 'Quantities')}</dt><dd>{qtys.map((q) => fmtNum(q)).join(' / ')}</dd>
              </dl>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {lastId && items.some((i) => i.id === lastId) && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setPlanId(lastId)}><Factory size={14} /> {t('Suggestion gabarit', 'Template suggestion')}</button>
                )}
                <a className="btn btn-sm" href="#items">{t('Voir l’item', 'See the item')}</a>
                <button type="button" className="btn btn-sm" onClick={() => setStep(3)}>{t('Documents à recueillir', 'Documents to collect')}</button>
                <button type="button" className="btn btn-sm" onClick={() => setStep(1)}>{t('Nouvelle configuration', 'New configuration')}</button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="pg-card pg-docs">
              <p className="muted" style={{ marginTop: 0 }}>{t('À obtenir du client pour passer à la soumission :', 'To get from the customer before quoting:')}</p>
              <ul>
                {FILE_REQUESTS.map((f, i) => (
                  <li key={i}>
                    <label>
                      <input type="checkbox" checked={!!got[String(i)]} onChange={(e) => setGot({ ...got, [i]: e.target.checked })} />
                      <FileText size={15} /> {t(f)}
                    </label>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-sm" onClick={() => setStep(2)}>{t('Retour', 'Back')}</button>
            </div>
          )}
        </div>

        <aside className="pg-side">
          <div className="pg-visual">
            {boxStyle || kind.key === 'box' ? (
              <img className={`pg-box-art ${boxStyle?.contain ? 'contain' : ''}`} src={PHOTO + (boxStyle?.photo ?? 'box.png')} alt={boxStyle ? t(boxStyle.name) : t('Boîte Pubco ouverte', 'Open Pubco box')} />
            ) : (
              <div className="pg-no-photo">
                <strong>{t(ps.label)}</strong>
                <span>{t('Photo à venir pour ce style', 'Photo coming for this style')}</span>
              </div>
            )}
          </div>
          <div className="pg-card pg-price">
            <h4>{t('Prix budgétaire', 'Budget price')}</h4>
            {priceTable}
            <p className="faint small" style={{ margin: '6px 0 0' }}>{t('Prix unitaire estimatif, selon les taux actuels.', 'Estimated unit price, from the current rates.')}</p>
            <button type="button" className="pg-cta" onClick={create} disabled={!editable || !qtys.length || step !== 1}>
              {t('Créer la soumission', 'Create the quote')} <ArrowRight size={18} />
            </button>
            {!editable && <p className="faint small" style={{ margin: '6px 0 0' }}>{t('Cette estimation n’est plus modifiable.', 'This estimate can no longer be edited.')}</p>}
          </div>
        </aside>
      </div>

      {items.length > 0 && (
        <div className="pg-plans" style={mode === 'text' ? { display: 'none' } : undefined}>
          <h4><Factory size={16} /> {t('Item configuré', 'Configured item')}</h4>
          <p className="faint small" style={{ margin: '0 0 8px' }}>{t('La méthode de chiffrage proposée pour chaque item (presse, opérations, sous-traitance), d’après vos machines. L’estimateur revoit ce qui a changé puis confirme.', 'The costing method proposed for each item (press, operations, subcontracting), from your machines. The estimator reviews what changed, then confirms.')}</p>
          {items.map((it) => {
            const b = planBadge(it);
            return (
              <div key={it.id} className="pg-plan-row">
                <div className="pg-plan-name"><strong>{it.name || t('Item sans nom', 'Unnamed item')}</strong> <span className={`badge ${b.cls}`}>{b.label}</span></div>
                <button type="button" className="btn btn-sm" onClick={() => setPlanId(it.id)}>
                  {t('Suggestion gabarit', 'Template suggestion')}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {planItem && (
        <QuoteScreen item={planItem} seeCosts={seeCosts} editable={editable} onChange={(it) => onItems(items.map((x) => (x.id === it.id ? it : x)))} onClose={() => setPlanId(null)} />
      )}
    </Section>
  );
}
