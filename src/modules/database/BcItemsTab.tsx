import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Pencil, Search, Warehouse } from 'lucide-react';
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
        {!err && !loading && <span className="small muted">{t(`${rows.length} article(s) affiché(s)${hasMore ? ' — d’autres à charger' : ''}`, `${rows.length} item(s) shown${hasMore ? ' — more to load' : ''}`)}</span>}
      </div>

      <div className="card">
        {err ? (
          <div className="card-pad" role="alert">
            <strong>{t('Impossible de lire les articles dans Business Central.', 'Could not read the items from Business Central.')}</strong>
            <p className="small muted" style={{ margin: '6px 0 0' }}>{err}</p>
          </div>
        ) : rows.length ? (
          <div className="table-wrap bc-scroll">
            <table className="table sl-table">
              <thead>
                <tr>
                  <th>{t('No', 'No.')}</th>
                  <th>{t('Description', 'Description')}</th>
                  <th>{t('Type', 'Type')}</th>
                  <th>{t('Catégorie', 'Category')}</th>
                  <th>{t('Unité', 'Unit')}</th>
                  <th className="num">{t('En stock', 'In stock')}</th>
                  <th className="num">{t('Coût unitaire', 'Unit cost')}</th>
                  <th className="num">{t('Prix unitaire', 'Unit price')}</th>
                  {canEdit && <th aria-label={t('Actions', 'Actions')} />}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => setOpen(r)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(r)}>
                    <td className="mono">{r.number}</td>
                    <td>
                      {r.name}
                      {r.blocked && <span className="badge badge-warn" style={{ marginLeft: 8 }}>{t('Bloqué', 'Blocked')}</span>}
                      {linkedNos.has(r.number) && <span className="badge" style={{ marginLeft: 8 }} title={t('Cet article a un matériau dans Estimation › Matériaux et tarifs', 'This item has a material in Estimating › Materials & rates')}>{t('Matériau Imago', 'Imago material')}</span>}
                    </td>
                    <td>{typeLabel(r.type)}</td>
                    <td>{r.category || '—'}</td>
                    <td>{r.unit || '—'}</td>
                    <td className="num">{stockCell(r)}</td>
                    <td className="num">{money(r.unitCost)}</td>
                    <td className="num">{money(r.unitPrice)}</td>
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
