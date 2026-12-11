import { useEffect, useState } from 'react';
import { Copy, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Empty, Modal } from '@/components/ui';
import { estItems, materials, projectTypes } from '../stores';
import { PACKAGING_TYPES } from '../catalog';
import { itemChosenPrice } from '../extras';
import { chosenQty, ensureProjectTypes, newItem } from '../items';
import { useEstSettings } from '../ui';
import { Section } from './bits';
import { ItemModal } from './ItemModal';
import type { Estimate, EstimateItem } from '../types';

interface Props {
  est: Estimate;
  items: EstimateItem[];
  onItems: (items: EstimateItem[]) => void;
  editable: boolean;
  seeCosts: boolean;
  ensureSaved: () => Promise<Estimate>;
  onSourceFile: (fileId: string) => void;
  /** Present when the estimate is locked but can be moved back to revision (sent or lost). */
  onReopen?: () => Promise<void>;
}

/** The things built for this estimate. Adding one offers the saved library first; each item opens in its own large window. */
export function ItemsSection({ est, items, onItems, editable, seeCosts, ensureSaved, onSourceFile, onReopen }: Props) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { can } = useAuth();
  const settings = useEstSettings();
  const { rows: mats } = useCollection(materials);
  const { rows: library } = useCollection(estItems);
  const { rows: types } = useCollection(projectTypes);
  // First use: fill the project-type list (a user without the catalog right just sees the defaults).
  useEffect(() => {
    ensureProjectTypes().catch(() => {});
  }, []);
  const [chooser, setChooser] = useState(false);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<{ item: EstimateItem; isNew: boolean } | null>(null);

  const startNew = () => {
    setChooser(false);
    const first = types.find((p) => p.active);
    const family = first?.family ?? 'folding';
    const mat = mats.find((m) => (family === 'rigid' ? m.category === 'rigid' : family === 'corrugated' ? m.category === 'corrugated' : m.category === 'carton'));
    setEditing({ item: newItem({ type: family, materialId: mat?.id ?? mats[0]?.id ?? '', marginPct: settings.defaultMarginPct, projectTypeId: first?.id }), isNew: true });
  };
  const add = () => (library.length ? setChooser(true) : startNew());
  /** A sent quote is locked: adding an item first moves it back to revision, after the user agrees. */
  const addClicked = async () => {
    if (!editable) {
      if (!onReopen) return;
      if (!window.confirm(t('Cette soumission est déjà envoyée. La passer en révision pour ajouter un item ?', 'This quote has already been sent. Move it back to revision to add an item?'))) return;
      await onReopen();
    }
    add();
  };
  const fromLibrary = (l: EstimateItem) => {
    setChooser(false);
    setEditing({ item: { ...structuredClone(l), id: uid('itm_'), no: undefined }, isNew: true });
  };

  const commit = (item: EstimateItem) => {
    const exists = items.some((x) => x.id === item.id);
    onItems(exists ? items.map((x) => (x.id === item.id ? item : x)) : [...items, item]);
    setEditing(null);
  };
  const duplicate = (it: EstimateItem) => onItems([...items, { ...structuredClone(it), id: uid('itm_'), no: undefined, name: `${it.name} (copie)` }]);
  const remove = (it: EstimateItem) => {
    if (!window.confirm(t(`Retirer l’item « ${it.name || it.no} » ?`, `Remove item "${it.name || it.no}"?`))) return;
    onItems(items.filter((x) => x.id !== it.id));
  };

  const priceOf = (it: EstimateItem) => {
    const material = mats.find((m) => m.id === it.spec.materialId);
    return itemChosenPrice(it, material, settings);
  };
  const total = items.reduce((s, it) => s + (priceOf(it)?.price ?? 0), 0);
  const typeName = (it: EstimateItem) => types.find((p) => p.id === it.projectTypeId)?.name ?? t(PACKAGING_TYPES.find((p) => p.key === it.spec.type)!.label);
  const shown = library.filter((l) => !q || l.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <Section
      id="items"
      title={t('Soumission', 'Quote')}
      icon={<Package size={16} />}
      badge={items.length > 0 && seeCosts ? <span className="badge">{t('Total', 'Total')} {fmtMoney(total)}</span> : undefined}
      actions={
        (editable || can('estimating.edit')) && (
          <button
            className="btn btn-primary btn-sm"
            disabled={!editable && !onReopen}
            title={!editable && !onReopen ? t('Estimation verrouillée : elle doit être rouverte en révision pour ajouter un item.', 'Estimate locked: it has to be reopened for revision before an item can be added.') : undefined}
            onClick={addClicked}
          >
            <Plus size={14} /> {t('Ajouter un item', 'Add item')}
          </button>
        )
      }
    >
      {items.length ? (
        <div className="table-wrap">
          <table className="table items-table">
            <thead>
              <tr>
                <th>{t('Item', 'Item')}</th>
                <th>{t('Type', 'Type')}</th>
                <th>{t('Dimensions', 'Dimensions')}</th>
                <th className="num">{t('Quantité', 'Quantity')}</th>
                <th className="num">{t('Prix unitaire', 'Unit price')}</th>
                <th className="num">{t('Total', 'Total')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const p = priceOf(it);
                return (
                  <tr key={it.id} className="clickable" onClick={() => setEditing({ item: it, isNew: false })}>
                    <td>
                      <strong>{it.name || t('Sans nom', 'Unnamed')}</strong>
                      {it.no && <div className="faint small mono">{it.no}</div>}
                    </td>
                    <td className="muted">{typeName(it)}</td>
                    <td className="mono small">{it.spec.lengthMm}×{it.spec.widthMm}×{it.spec.heightMm} mm</td>
                    <td className="num">{fmtNum(chosenQty(it))}</td>
                    <td className="num">{p ? fmtMoney(p.unitPrice) : '—'}</td>
                    <td className="num">{p ? fmtMoney(p.price) : '—'}</td>
                    <td className="num" onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn btn-ghost btn-icon btn-sm" aria-label={editable ? t('Modifier', 'Edit') : t('Ouvrir', 'Open')} onClick={() => setEditing({ item: it, isNew: false })}>
                        <Pencil size={15} />
                      </button>
                      {editable && (
                        <>
                          <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Dupliquer', 'Duplicate')} onClick={() => duplicate(it)}>
                            <Copy size={15} />
                          </button>
                          <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer', 'Remove')} onClick={() => remove(it)}>
                            <Trash2 size={15} />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<Package size={32} />} title={t('Aucun item', 'No items')}>
          {editable && (
            <button className="btn btn-primary btn-sm" onClick={add}>
              <Plus size={14} /> {t('Ajouter un item', 'Add item')}
            </button>
          )}
        </Empty>
      )}

      <Modal
        open={chooser}
        onClose={() => setChooser(false)}
        title={t('Ajouter un item', 'Add an item')}
        large
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setChooser(false)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" onClick={startNew}>
              <Plus size={16} /> {t('Créer un nouvel item', 'Create a new item')}
            </button>
          </>
        }
      >
        <p className="small muted" style={{ marginTop: 0 }}>{t('Choisissez un item déjà enregistré ou créez-en un nouveau.', 'Pick a saved item or create a new one.')}</p>
        <div style={{ position: 'relative', marginBottom: 12 }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 34 }} placeholder={t('Rechercher un item…', 'Search an item…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {shown.map((l) => (
                <tr key={l.id} className="clickable" onClick={() => fromLibrary(l)}>
                  <td><strong>{l.name}</strong></td>
                  <td className="muted">{typeName(l)}</td>
                  <td className="mono small">{l.spec.lengthMm}×{l.spec.widthMm}×{l.spec.heightMm} mm</td>
                  <td className="num">{fmtNum(chosenQty(l))}</td>
                  <td className="num"><button className="btn btn-sm">{t('Utiliser', 'Use')}</button></td>
                </tr>
              ))}
              {!shown.length && (
                <tr><td className="faint">{t('Aucun résultat.', 'No result.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Modal>

      {editing && (
        <ItemModal
          key={editing.item.id}
          est={est}
          item={editing.item}
          isNew={editing.isNew}
          editable={editable}
          seeCosts={seeCosts}
          onSave={commit}
          onClose={() => setEditing(null)}
          ensureSaved={ensureSaved}
          onSourceFile={onSourceFile}
        />
      )}
    </Section>
  );
}

