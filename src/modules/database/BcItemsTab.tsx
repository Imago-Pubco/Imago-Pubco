import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Columns3, Lock, Pencil, Search, Warehouse } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Empty, Modal } from '@/components/ui';
import { materials } from '../estimating/stores';
import type { Material } from '../estimating/types';
import { BC_LIVE_ENV, IS_DEMO } from '../sales/customers';
import { getBcItem, listBcItemCategories, listBcItems } from './bcItems';
import type { BcItemCategory, BcItemFilters, BcItemRow } from './bcItemTypes';

type TypeFilter = NonNullable<BcItemFilters['type']>;

/** The columns of Business Central's own item list (and Imago's own: unit, cost, price), in BC's order. */
const COLS = [
  { key: 'number', fr: 'N°', en: 'No.' },
  { key: 'itemReference', fr: 'Référence article', en: 'Item Reference' },
  { key: 'name', fr: 'Description', en: 'Description' },
  { key: 'reorderPoint', fr: 'Point de commande', en: 'Reorder Point', num: true },
  { key: 'availableInventory', fr: 'Inventaire disponible', en: 'Available Inventory', num: true },
  { key: 'parentCategory', fr: 'Catégorie parente', en: 'Parent Category' },
  { key: 'type', fr: 'Type', en: 'Type' },
  { key: 'inventory', fr: 'Inventaire', en: 'Inventory', num: true },
  { key: 'substitutesExist', fr: 'Substituts', en: 'Substitutes Exist' },
  { key: 'assemblyBom', fr: 'Nomenclature d’assemblage', en: 'Assembly BOM' },
  { key: 'productionBomNo', fr: 'N° nomenclature de production', en: 'Production BOM No.' },
  { key: 'qtyOnProdOrder', fr: 'Qté en production', en: 'Qty. on Prod. Order', num: true },
  { key: 'qtyOnSalesOrder', fr: 'Qté sur commandes de vente', en: 'Qty. on Sales Order', num: true },
  { key: 'routingNo', fr: 'N° de gamme', en: 'Routing No.' },
  { key: 'unit', fr: 'Unité', en: 'Unit' },
  { key: 'category', fr: 'Catégorie', en: 'Category' },
  { key: 'unitCost', fr: 'Coût unitaire', en: 'Unit cost', num: true },
  { key: 'unitPrice', fr: 'Prix unitaire', en: 'Unit price', num: true },
] as const;
type ColKey = (typeof COLS)[number]['key'];
const COLS_KEY = 'imago:ui:bc-items-cols';
const loadCols = (): ColKey[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(COLS_KEY) ?? 'null') as string[] | null;
    if (Array.isArray(saved)) return COLS.filter((c) => saved.includes(c.key)).map((c) => c.key);
  } catch { /* use the default */ }
  return COLS.map((c) => c.key);
};

/**
 * The Imago material that stands for a BC item: the one already linked to it, or a new one made from the item (not saved
 * until the form is saved). Nothing is written to Business Central: the cost per m² and the sheet size are set in Imago.
 */
function materialFor(r: BcItemRow, existing: Material[]): Material {
  const linked = existing.find((m) => m.bcNo === r.number);
  if (linked) return linked;
  const unitCost = r.unitCost ?? 0;
  return {
    id: uid('mat_'), code: r.number, name: r.name, category: 'carton', caliper: '', costPerM2: 0,
    bcNo: r.number, bcCategory: r.category, bcUnitCost: unitCost, bc: { name: r.name, unitCost, syncedAt: new Date().toISOString() },
  };
}

/**
 * Base de données → Inventaire BC: the Business Central items with their stock, to look at only.
 * Search by number or description, filter by type, category, stock; click a row for every field BC gives.
 */
export function BcItemsTab() {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { can } = useAuth();
  const nav = useNavigate();
  const { rows: mats } = useCollection(materials);
  const canEdit = can('estimating.catalog');
  const linkedNos = new Set(mats.filter((m) => m.bcNo).map((m) => m.bcNo));
  const editMaterial = (r: BcItemRow) => nav('/estimating/materials', { state: { editMaterial: materialFor(r, mats) } });
  const [q, setQ] = useState('');
  const [type, setType] = useState<TypeFilter>('');
  const [category, setCategory] = useState('');
  const [inStock, setInStock] = useState(false);
  const [hideBlocked, setHideBlocked] = useState(false);
  const [categories, setCategories] = useState<BcItemCategory[]>([]);
  const [rows, setRows] = useState<BcItemRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [listColumns, setListColumns] = useState(true);
  const [cols, setCols] = useState<ColKey[]>(loadCols);
  const [colsOpen, setColsOpen] = useState(false);
  const toggleCol = (k: ColKey) => setCols((c) => { const next = c.includes(k) ? c.filter((x) => x !== k) : COLS.map((x) => x.key).filter((x) => x === k || c.includes(x)); localStorage.setItem(COLS_KEY, JSON.stringify(next)); return next; });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<BcItemRow | null>(null);
  const seq = useRef(0);

  const load = async (query: string, skip: number, f: BcItemFilters) => {
    const my = ++seq.current;
    setLoading(true);
    setErr('');
    try {
      const r = await listBcItems(query, skip, f);
      if (my !== seq.current) return; // a newer search replaced this one
      setRows((prev) => (skip ? [...prev, ...r.rows] : r.rows));
      setHasMore(r.hasMore);
      setListColumns(r.listColumns !== false);
    } catch (e) {
      if (my !== seq.current) return;
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  };
  const filters = (): BcItemFilters => ({ type, category, inStock, hideBlocked });

  // Wait for a pause in typing before asking Business Central; a filter change reloads at once.
  useEffect(() => {
    const id = setTimeout(() => void load(q, 0, { type, category, inStock, hideBlocked }), q ? 350 : 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, type, category, inStock, hideBlocked]);

  useEffect(() => {
    listBcItemCategories().then(setCategories).catch(() => setCategories([]));
  }, []);

  const typeLabel = (v: string) =>
    /^inventory$/i.test(v) ? t('Inventaire', 'Inventory') : /^service$/i.test(v) ? t('Service', 'Service') : /non/i.test(v) ? t('Hors inventaire', 'Non-inventory') : v || '—';
  const stockCell = (r: BcItemRow) => {
    if (r.inventory == null) return <span className="muted">—</span>;
    return r.inventory > 0 ? fmtNum(r.inventory) : <span className="badge badge-warn">{t('En rupture', 'Out of stock')}</span>;
  };
  const money = (v: number | null) => (v == null || v === 0 ? '—' : fmtMoney(v));
  const qtyCell = (v: number | null | undefined) => (v == null ? <span className="muted">—</span> : v === 0 ? <span className="muted">0</span> : fmtNum(v));
  const yesNo = (v: boolean | undefined) => (v ? t('Oui', 'Yes') : t('Non', 'No'));
  const cell = (r: BcItemRow, k: ColKey) => {
    switch (k) {
      case 'number': return <td key={k} className="mono">{r.number}</td>;
      case 'itemReference': return <td key={k} className="mono">{r.itemReference || '—'}</td>;
      case 'name': return (
        <td key={k}>
          {r.name}
          {r.blocked && <span className="badge badge-warn" style={{ marginLeft: 8 }}>{t('Bloqué', 'Blocked')}</span>}
          {linkedNos.has(r.number) && <span className="badge" style={{ marginLeft: 8 }} title={t('Cet article a un matériau dans Estimation › Matériaux et tarifs', 'This item has a material in Estimating › Materials and rates')}>{t('Matériau Imago', 'Imago material')}</span>}
        </td>
      );
      case 'reorderPoint': return <td key={k} className="num">{qtyCell(r.reorderPoint)}</td>;
      case 'availableInventory': return <td key={k} className="num">{qtyCell(r.availableInventory)}</td>;
      case 'parentCategory': return <td key={k}>{r.parentCategory || '—'}</td>;
      case 'type': return <td key={k}>{typeLabel(r.type)}</td>;
      case 'inventory': return <td key={k} className="num">{stockCell(r)}</td>;
      case 'substitutesExist': return <td key={k}>{yesNo(r.substitutesExist)}</td>;
      case 'assemblyBom': return <td key={k}>{yesNo(r.assemblyBom)}</td>;
      case 'productionBomNo': return <td key={k} className="mono">{r.productionBomNo || '—'}</td>;
      case 'qtyOnProdOrder': return <td key={k} className="num">{qtyCell(r.qtyOnProdOrder)}</td>;
      case 'qtyOnSalesOrder': return <td key={k} className="num">{qtyCell(r.qtyOnSalesOrder)}</td>;
      case 'routingNo': return <td key={k} className="mono">{r.routingNo || '—'}</td>;
      case 'unit': return <td key={k}>{r.unit || '—'}</td>;
      case 'category': return <td key={k}>{r.category || '—'}</td>;
      case 'unitCost': return <td key={k} className="num">{money(r.unitCost)}</td>;
      case 'unitPrice': return <td key={k} className="num">{money(r.unitPrice)}</td>;
    }
  };
  const shownCols = COLS.filter((c) => cols.includes(c.key));

  return (
    <>
      <div className="sl-toolbar">
        {IS_DEMO ? (
          <span className="small muted" role="status">{t('Données de démonstration : Business Central n’est pas branché dans cette version.', 'Demo data: Business Central is not connected in this version.')}</span>
        ) : BC_LIVE_ENV ? (
          <span className="badge badge-ok" role="status">{t('Business Central en direct', 'Live Business Central')} · {BC_LIVE_ENV}</span>
        ) : null}
        <span className="badge" title={t('Imago ne peut rien modifier dans Business Central', 'Imago cannot change anything in Business Central')}>
          <Lock size={12} aria-hidden="true" /> {t('Lecture seule', 'Read only')}
        </span>
        <span className="spacer" />
        <div className="sl-search">
          <Search size={16} aria-hidden="true" />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Numéro ou description de l’article…', 'Item number or description…')} aria-label={t('Rechercher un article', 'Search an item')} />
        </div>
      </div>

      <div className="row row-wrap" style={{ gap: 12, margin: '0 0 12px', alignItems: 'center' }}>
        <label className="small row" style={{ gap: 6, alignItems: 'center' }}>
          {t('Type', 'Type')}
          <select className="select" value={type} onChange={(e) => setType(e.target.value as TypeFilter)}>
            <option value="">{t('Tous', 'All')}</option>
            <option value="Inventory">{t('Inventaire', 'Inventory')}</option>
            <option value="Non-Inventory">{t('Hors inventaire', 'Non-inventory')}</option>
            <option value="Service">{t('Service', 'Service')}</option>
          </select>
        </label>
        <label className="small row" style={{ gap: 6, alignItems: 'center' }}>
          {t('Catégorie', 'Category')}
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{t('Toutes', 'All')}</option>
            {categories.map((c) => (
              <option key={c.code} value={c.code}>{c.name ? `${c.code} — ${c.name}` : c.code}</option>
            ))}
          </select>
        </label>
        <label className="small row" style={{ gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> {t('En stock seulement', 'In stock only')}
        </label>
        <label className="small row" style={{ gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={hideBlocked} onChange={(e) => setHideBlocked(e.target.checked)} /> {t('Masquer les bloqués', 'Hide blocked')}
        </label>
        <div style={{ position: 'relative' }}>
          <button type="button" className="btn btn-sm" onClick={() => setColsOpen((o) => !o)} aria-expanded={colsOpen}><Columns3 size={14} aria-hidden="true" /> {t('Colonnes', 'Columns')}</button>
          {colsOpen && (
            <div className="card card-pad" role="menu" style={{ position: 'absolute', zIndex: 30, top: '100%', left: 0, marginTop: 6, minWidth: 260, maxHeight: 360, overflowY: 'auto' }}>
              {COLS.map((c) => (
                <label key={c.key} className="small row" style={{ gap: 8, padding: '3px 0', alignItems: 'center' }}>
                  <input type="checkbox" checked={cols.includes(c.key)} disabled={c.key === 'number'} onChange={() => toggleCol(c.key)} /> {t(c.fr, c.en)}
                </label>
              ))}
              <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => { setCols(COLS.map((c) => c.key)); localStorage.removeItem(COLS_KEY); }}>{t('Tout afficher', 'Show all')}</button>
            </div>
          )}
        </div>
        {!err && !loading && <span className="small muted">{t(`${rows.length} article(s) affiché(s)${hasMore ? ' — d’autres à charger' : ''}`, `${rows.length} item(s) shown${hasMore ? ' — more to load' : ''}`)}</span>}
      </div>

      {!listColumns && !err && (
        <p className="small muted" role="status" style={{ margin: '0 0 10px' }}>{t('Les colonnes Référence, Point de commande, Inventaire disponible, Substituts, Nomenclatures, Quantités et Gamme viennent du service web « Item List » de Business Central : il n’est pas encore publié. Dans Business Central : « Services web » › Nouveau › Type Page, ID 31, nom ItemList, Publié. Imago le trouve alors tout seul.', 'The Reference, Reorder Point, Available Inventory, Substitutes, BOMs, Quantities and Routing columns come from the Business Central “Item List” web service, which is not published yet. In Business Central: “Web Services” › New › Object Type Page, ID 31, Service Name ItemList, Published. Imago then finds it by itself.')}</p>
      )}

      <div className="card">
        {err ? (
          <div className="card-pad" role="alert">
            <strong>{t('Impossible de lire les articles dans Business Central.', 'Could not read the items from Business Central.')}</strong>
            <p className="small muted" style={{ margin: '6px 0 0' }}>{err}</p>
          </div>
        ) : rows.length ? (
          <div className="table-wrap bc-scroll">
            <table className="table sl-table bci-table">
              <thead>
                <tr>
                  {shownCols.map((c) => <th key={c.key} className={'num' in c && c.num ? 'num' : undefined} title={c.en}>{t(c.fr, c.en)}</th>)}
                  {canEdit && <th aria-label={t('Actions', 'Actions')} />}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => setOpen(r)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(r)}>
                    {shownCols.map((c) => cell(r, c.key))}
                    {canEdit && (
                      <td className="num" onClick={(e) => e.stopPropagation()}>
                        <button className="btn btn-sm" onClick={() => editMaterial(r)} title={linkedNos.has(r.number) ? t('Modifier le matériau Imago lié à cet article', 'Edit the Imago material linked to this item') : t('Créer le matériau Imago de cet article et le modifier', 'Create the Imago material for this item and edit it')}>
                          <Pencil size={14} aria-hidden="true" /> {t('Modifier', 'Edit')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : loading ? (
          <div className="card-pad muted">{t('Chargement…', 'Loading…')}</div>
        ) : (
          <Empty icon={<Warehouse size={28} />} title={t('Aucun article trouvé', 'No item found')}>
            {q || type || category || inStock || hideBlocked ? t('Essayez un autre numéro, ou retirez un filtre.', 'Try another number, or remove a filter.') : t('Business Central ne retourne aucun article.', 'Business Central returns no items.')}
          </Empty>
        )}
        {hasMore && !err && (
          <div className="card-pad" style={{ textAlign: 'center' }}>
            <button className="btn" disabled={loading} onClick={() => void load(q, rows.length, filters())}>
              {loading ? t('Chargement…', 'Loading…') : t('Afficher plus', 'Show more')}
            </button>
          </div>
        )}
      </div>

      {open && <ItemSheet row={open} onClose={() => setOpen(null)} onEdit={canEdit ? () => editMaterial(open) : undefined} linked={linkedNos.has(open.number)} />}
    </>
  );
}

/** Every field Business Central gives for the item, read when the sheet opens. */
function ItemSheet({ row, onClose, onEdit, linked }: { row: BcItemRow; onClose: () => void; onEdit?: () => void; linked: boolean }) {
  const { t } = useI18n();
  const [rec, setRec] = useState<Record<string, unknown> | null | undefined>(undefined);
  const [err, setErr] = useState('');
  useEffect(() => {
    getBcItem(row.number).then(setRec).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [row.number]);
  const fields = rec ? Object.entries(rec).filter(([k, v]) => !k.startsWith('@') && typeof v !== 'object' && v !== '' && v !== null) : [];
  const show = (v: unknown) => (typeof v === 'boolean' ? (v ? t('Oui', 'Yes') : t('Non', 'No')) : String(v));
  return (
    <Modal
      open
      onClose={onClose}
      title={`${row.number} — ${row.name}`}
      large
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>
          {onEdit && (
            <button className="btn btn-primary" onClick={onEdit}>
              <Pencil size={14} aria-hidden="true" /> {linked ? t('Modifier le matériau', 'Edit the material') : t('Créer le matériau', 'Create the material')}
            </button>
          )}
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        <Lock size={12} aria-hidden="true" /> {t('Lecture seule : tous les champs viennent de Business Central. « Modifier » règle le matériau dans Imago (format de feuille, coût au m²), sans rien écrire dans Business Central.', 'Read only: every field comes from Business Central. “Edit” sets the material in Imago (sheet size, cost per m²) and writes nothing to Business Central.')}
      </p>
      {err ? (
        <p role="alert">{err}</p>
      ) : rec === undefined ? (
        <p className="muted">{t('Chargement…', 'Loading…')}</p>
      ) : rec === null ? (
        <p className="muted">{t('Cet article n’existe plus dans Business Central.', 'This item no longer exists in Business Central.')}</p>
      ) : (
        <table className="table">
          <tbody>
            {fields.map(([k, v]) => (
              <tr key={k}>
                <td className="mono small" style={{ width: '40%' }}>{k}</td>
                <td>{show(v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
