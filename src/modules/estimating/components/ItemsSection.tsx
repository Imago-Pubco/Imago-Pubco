import { useEffect, useState } from 'react';
import { Copy, Eye, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react';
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
import { SUPPLIED_MATERIAL } from './ClientSection';
import { ItemModal } from './ItemModal';
import type { Estimate, EstimateItem } from '../types';

interface Props {
  est: Estimate;
  items: EstimateItem[];
  onItems: (items: EstimateItem[]) => void;
  /** Edits the estimate fields shown here (project, description, notes…). */
  onChange: (patch: Partial<Estimate>) => void;
  editable: boolean;
  seeCosts: boolean;
  ensureSaved: () => Promise<Estimate>;
  onSourceFile: (fileId: string) => void;
  /** Present when the estimate is locked but can be moved back to revision (sent or lost). */
  onReopen?: () => Promise<void>;
}

/** The things built for this estimate. Adding one offers the saved library first; each item opens in its own large window. */
export function ItemsSection({ est, items, onItems, onChange, editable, seeCosts, ensureSaved, onSourceFile, onReopen }: Props) {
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
      <div className="qs2-grid">
        {/* ---- left: the project and the notes ---- */}
        <div className="qs2-left">
          <fieldset disabled={!editable} className="est-fieldset">
            <div className="qs2-title">{t('Informations', 'Information')}</div>
            <label className="qs2-field">
              <span>{t('Nom du projet', 'Project name')}</span>
              <input className="qh-input" value={est.project} onChange={(e) => onChange({ project: e.target.value })} placeholder={t('Ex. : Coffret cadeau des fêtes', 'E.g. Holiday gift box')} />
            </label>
            <label className="qs2-field">
              <span>{t('Description du projet', 'Project description')}</span>
              <textarea className="qh-input" rows={3} value={est.projectDescription ?? ''} onChange={(e) => onChange({ projectDescription: e.target.value })} placeholder={t('Ce que le client veut : produit, usage, contraintes, échéance…', 'What the client wants: product, use, constraints, deadline…')} />
            </label>
            <div className="qs2-two">
              <label className="qs2-field">
                <span>{t('Matériel fourni', 'Material supplied')}</span>
                <select className="qh-input" value={est.suppliedMaterial ?? ''} onChange={(e) => onChange({ suppliedMaterial: e.target.value || undefined })}>
                  <option value="">—</option>
                  {SUPPLIED_MATERIAL.map((m) => <option key={m.key} value={m.key}>{t(m.fr, m.en)}</option>)}
                </select>
              </label>
              <label className="qs2-field">
                <span>{t('Date requise', 'Due date')}</span>
                <input className="qh-input" type="date" value={est.dueDate} onChange={(e) => onChange({ dueDate: e.target.value })} />
              </label>
            </div>
            <div className="qs2-title" style={{ marginTop: 18 }}>{t('Notes', 'Notes')}</div>
            <textarea className="qh-input qs2-notes" rows={6} value={est.quoteNotes ?? ''} onChange={(e) => onChange({ quoteNotes: e.target.value })} placeholder={t('Notes pour la soumission', 'Notes for the quote')} />
          </fieldset>
        </div>

        {/* ---- right: the items of the quote ---- */}
        <div className="qs2-right">
          <div className="qs2-title row" style={{ justifyContent: 'space-between' }}>
            <span>{t('Items', 'Items')}</span>
            {(editable || can('estimating.edit')) && (
              <button className="btn btn-sm qs2-add" disabled={!editable && !onReopen} onClick={addClicked}>
                {t('Ajouter', 'Add')} <Plus size={14} />
              </button>
            )}
          </div>
          {items.length ? (
            <div className="qs2-items">
              {items.map((it) => {
                const p = priceOf(it);
                return (
                  <div key={it.id} className="qs2-item" role="button" tabIndex={0} onClick={() => setEditing({ item: it, isNew: false })} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setEditing({ item: it, isNew: false })}>
                    <span className="qs2-no mono">{it.no ?? '—'}</span>
                    <span className="qs2-name">
                      <strong>{it.name || t('Sans nom', 'Unnamed')}</strong>
                      <span className="faint small">{typeName(it)} · {it.spec.lengthMm}×{it.spec.widthMm}×{it.spec.heightMm} mm</span>
                    </span>
                    <span className="qs2-qty small">
                      {t('Quantité(s)', 'Quantity')} : {it.quantities.length ? it.quantities.map((n) => fmtNum(n)).join(' · ') : fmtNum(chosenQty(it))}
                    </span>
                    {seeCosts && (
                      <span className="qs2-price num">
                        <strong>{p ? fmtMoney(p.price) : '—'}</strong>
                        <span className="faint small">{p ? `${fmtMoney(p.unitPrice)} / ${t('unité', 'unit')}` : ''}</span>
                      </span>
                    )}
                    <span className="qs2-actions" onClick={(e) => e.stopPropagation()}>
                      <button className="btn btn-ghost btn-icon btn-sm" aria-label={editable ? t('Modifier', 'Edit') : t('Ouvrir', 'Open')} title={editable ? t('Modifier', 'Edit') : t('Ouvrir', 'Open')} onClick={() => setEditing({ item: it, isNew: false })}>
                        {editable ? <Pencil size={15} /> : <Eye size={15} />}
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
                    </span>
                  </div>
                );
              })}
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
        </div>
      </div>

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

