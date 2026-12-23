import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Eye, Layers, Package, Plus, Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { estItems, materials, projectTypes } from '../stores';
import { PACKAGING_TYPES } from '../catalog';
import { itemChosenPrice } from '../extras';
import { chosenQty, ensureProjectTypes, newItem } from '../items';
import { useEstSettings } from '../ui';
import { Section } from './bits';
import { ClientSection, SUPPLIED_MATERIAL } from './ClientSection';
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
  /** Creates a revision of the quote (a copy numbered -R1, -R2…); absent when the user may not edit quotes. */
  onRevise?: () => Promise<void>;
  /** Creates the production file of an item; absent when the user may not create files. */
  onCreateFile?: (item: EstimateItem) => Promise<void>;
}

/** The things built for this estimate. Adding one offers the saved library first; each item opens in its own large window. */
export function ItemsSection({ est, items, onItems, onChange, editable, seeCosts, ensureSaved, onSourceFile, onReopen, onRevise, onCreateFile }: Props) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { can, user } = useAuth();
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
  /** Item whose calendar (required date) is open. */
  const [dueOpen, setDueOpen] = useState<string | null>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  /** "Ajouter" under Notes: starts a new dated line signed by the user, like the notes list of the shop's quote screen. */
  const addNote = () => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}${user?.displayName ? ` · ${user.displayName}` : ''} : `;
    const cur = (est.quoteNotes ?? '').replace(/\s+$/, '');
    const next = cur ? `${cur}\n${stamp}` : stamp;
    onChange({ quoteNotes: next });
    window.setTimeout(() => {
      const el = notesRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
      el.scrollTop = el.scrollHeight;
    }, 0);
  };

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
  const remove = (it: EstimateItem): boolean => {
    if (!window.confirm(t(`Retirer l’item « ${it.name || it.no} » ?`, `Remove item "${it.name || it.no}"?`))) return false;
    onItems(items.filter((x) => x.id !== it.id));
    return true;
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
    >
      {/* ---- top: sold to, billed to, date / language / number / team ---- */}
      <ClientSection est={est} onChange={onChange} editable={editable} />

      {/* ---- at a glance ---- */}
      <div className="qs2-stats" role="group" aria-label={t('Résumé de la soumission', 'Quote summary')}>
        <div className="qs2-stat">
          <span className="qs2-stat-ico"><Layers size={16} /></span>
          <span><b>{items.length}</b><small>{items.length === 1 ? t('item', 'item') : t('items', 'items')}</small></span>
        </div>
        <div className="qs2-stat">
          <span className="qs2-stat-ico"><Package size={16} /></span>
          <span><b>{fmtNum(items.reduce((n, it) => n + (it.quantities.length ? it.quantities[0] : chosenQty(it)), 0))}</b><small>{t('unités (1re quantité)', 'units (first quantity)')}</small></span>
        </div>
        <div className="qs2-stat">
          <span className="qs2-stat-ico"><CalendarDays size={16} /></span>
          <span><b>{est.dueDate || '—'}</b><small>{t('date requise', 'due date')}</small></span>
        </div>
        {seeCosts && (
          <div className="qs2-stat qs2-stat-total">
            <span><b>{fmtMoney(total)}</b><small>{t('total de la soumission', 'quote total')}</small></span>
          </div>
        )}
      </div>

      <div className="qs2-grid">
        {/* ---- left: the project and the notes ---- */}
        <div className="qs2-left">
          <fieldset disabled={!editable} className="est-fieldset">
            <div className="qs2-title">{t('Informations', 'Information')}</div>
            <label className="qs2-field">
              <span>{t('Description du projet', 'Project description')}</span>
              <input className="qh-input qs2-line" value={est.project} onChange={(e) => onChange({ project: e.target.value })} placeholder={t('Ex. : Coffret cadeau des fêtes — 2 lots', 'E.g. Holiday gift box — 2 lots')} />
            </label>
            {est.projectDescription?.trim() && (
              <label className="qs2-field">
                <span>{t('Détails du projet', 'Project details')}</span>
                <textarea className="qh-input" rows={3} value={est.projectDescription} onChange={(e) => onChange({ projectDescription: e.target.value })} />
              </label>
            )}
            <label className="qs2-field qs2-gap">
              <span>{t('Matériel fourni', 'Material supplied')}</span>
              <select className="qh-input qs2-line" value={est.suppliedMaterial ?? ''} onChange={(e) => onChange({ suppliedMaterial: e.target.value || undefined })}>
                <option value="">—</option>
                {SUPPLIED_MATERIAL.map((m) => <option key={m.key} value={m.key}>{t(m.fr, m.en)}</option>)}
              </select>
            </label>
            <div className="qs2-title qs2-head">
              <span>{t('Notes', 'Notes')}</span>
              <button type="button" className="btn btn-sm qs2-add" onClick={addNote}>
                {t('Ajouter', 'Add')} <Plus size={14} />
              </button>
            </div>
            <textarea ref={notesRef} className="qs2-notes" value={est.quoteNotes ?? ''} onChange={(e) => onChange({ quoteNotes: e.target.value })} aria-label={t('Notes', 'Notes')} />
          </fieldset>
        </div>

        {/* ---- right: the items of the quote ---- */}
        <div className="qs2-right">
          <div className="qs2-title qs2-head">
            <span>{t('Items', 'Items')}</span>
            {(editable || can('estimating.edit')) && (
              <button type="button" className="btn btn-sm qs2-add" disabled={!editable && !onReopen} onClick={addClicked}>
                {t('Ajouter', 'Add')} <Plus size={14} />
              </button>
            )}
          </div>
          <div className="qs2-items">
            {items.map((it) => (
              <div
                key={it.id}
                className="qs2-item"
                role="button"
                tabIndex={0}
                title={`${typeName(it)} · ${it.spec.lengthMm}×${it.spec.widthMm}×${it.spec.heightMm} mm`}
                onClick={() => setEditing({ item: it, isNew: false })}
                onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && setEditing({ item: it, isNew: false })}
              >
                <span className="qs2-no mono">{it.no ?? '—'}</span>
                <span className="qs2-main">
                  <span className="qs2-name">{it.name || t('Sans nom', 'Unnamed')}</span>
                  <span className="qs2-sub">
                    {typeName(it)} · {it.spec.lengthMm}×{it.spec.widthMm}×{it.spec.heightMm} mm
                    {mats.find((m) => m.id === it.spec.materialId)?.name ? ` · ${mats.find((m) => m.id === it.spec.materialId)?.name}` : ''}
                  </span>
                  <span className="qs2-qtys">
                    {(it.quantities.length ? it.quantities : [chosenQty(it)]).map((n) => (
                      <span key={n} className={`qs2-chip ${n === chosenQty(it) ? 'is-main' : ''}`}>{fmtNum(n)}</span>
                    ))}
                  </span>
                </span>
                {seeCosts && <span className="qs2-price">{priceOf(it)?.price ? fmtMoney(priceOf(it)?.price ?? 0) : <span className="faint">—</span>}<small>{t('prix retenu', 'chosen price')}</small></span>}
                <span className="qs2-actions" onClick={(e) => e.stopPropagation()}>
                  <span
                    className="qs2-due"
                    onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDueOpen(null)}
                    onKeyDown={(e) => e.key === 'Escape' && dueOpen === it.id && (e.stopPropagation(), setDueOpen(null))}
                  >
                    <button type="button" className="qs2-icon" aria-expanded={dueOpen === it.id} aria-label={t('Date requise', 'Due date')} title={est.dueDate ? `${t('Date requise', 'Due date')} : ${est.dueDate}` : t('Date requise', 'Due date')} onClick={() => setDueOpen((v) => (v === it.id ? null : it.id))}>
                      <CalendarDays size={19} />
                    </button>
                    {dueOpen === it.id && (
                      <div className="qs2-due-pop" role="dialog" aria-label={t('Date requise', 'Due date')}>
                        <label className="qs2-field" style={{ margin: 0 }}>
                          <span>{t('Date requise', 'Due date')}</span>
                          <input autoFocus className="qh-input" type="date" disabled={!editable} value={est.dueDate} onChange={(e) => onChange({ dueDate: e.target.value })} />
                        </label>
                      </div>
                    )}
                  </span>
                  <button type="button" className="qs2-icon" aria-label={editable ? t('Modifier', 'Edit') : t('Ouvrir', 'Open')} title={editable ? t('Modifier', 'Edit') : t('Ouvrir', 'Open')} onClick={() => setEditing({ item: it, isNew: false })}>
                    <Eye size={19} />
                  </button>
                </span>
              </div>
            ))}
            {!items.length && (
              <div className="qs2-emptybox">
                <Package size={30} aria-hidden="true" />
                <strong>{t('Aucun item pour l’instant', 'No item yet')}</strong>
                <span className="faint small">{t('Ajoutez le premier produit de cette soumission : boîte, étiquette, présentoir…', 'Add the first product of this quote: box, label, display…')}</span>
                {(editable || can('estimating.edit')) && (
                  <button type="button" className="btn btn-primary btn-sm" disabled={!editable && !onReopen} onClick={addClicked}>
                    <Plus size={14} /> {t('Ajouter un item', 'Add an item')}
                  </button>
                )}
              </div>
            )}
          </div>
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
          onAutoSave={(it) => onItems(items.some((x) => x.id === it.id) ? items.map((x) => (x.id === it.id ? it : x)) : items)}
          onClose={() => setEditing(null)}
          ensureSaved={ensureSaved}
          onSourceFile={onSourceFile}
          onCreateFile={onCreateFile}
          onDuplicate={(it) => {
            duplicate(it);
            setEditing(null);
          }}
          onRemove={(it) => {
            if (remove(it)) setEditing(null);
          }}
          onRevise={onRevise}
          onUnlock={!editable ? onReopen : undefined}
        />
      )}
    </Section>
  );
}

