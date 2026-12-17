import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CloudDownload, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection, type Collection } from '@/data/db';
import { useI18n } from '@/i18n';
import { API_MODE, api } from '@/data/db';
import { Empty, Modal, useToast } from '@/components/ui';
import { SourceTag, RowSource } from '../estimating/SourceTag';
import { BcProductsSyncButton, fetchBcItems } from '../estimating/BcSync';
import { mergeBcProducts, productSource, restoreProduct } from '../estimating/bcProducts';
import { estDestinations, estOperations, estPresses, estProducts } from '../estimating/stores';
import { ensureCatalogs } from '../estimating/items';
import { Field } from '../estimating/components/ClientForm';
import { FoldButton } from '../estimating/components/bits';
import { OperationEditor } from './OperationEditor';
import { CatalogTransfer } from './CatalogTransfer';
import { UNIT_LABEL } from '../estimating/components/pickers';
import type { Destination, OperationDef, Press, ProductDef } from '../estimating/types';

interface Col<T> {
  head: string;
  cell: (r: T) => ReactNode;
  num?: boolean;
}

/** One editable list of the database: search, table, add / edit / delete. */
function CatalogTab<T extends { id: string }>({
  store, blank, cols, search, form, valid, labelOf, newLabel, emptyLabel, tag, headExtra, rowExtra,
}: {
  store: Collection<T>;
  blank: () => T;
  cols: Col<T>[];
  search: (r: T) => string;
  form: (v: T, set: (v: T) => void) => ReactNode;
  valid: (v: T) => boolean;
  labelOf: (r: T) => string;
  newLabel: string;
  emptyLabel: string;
  /** Where the rows come from; a table without a Business Central source says so. */
  tag?: ReactNode;
  headExtra?: ReactNode;
  rowExtra?: (r: T) => ReactNode;
}) {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows } = useCollection(store);
  const [edit, setEdit] = useState<T | null>(null);
  const [q, setQ] = useState('');
  const manage = can('estimating.catalog') || can('estimating.edit');
  const list = rows.filter((r) => search(r).toLowerCase().includes(q.toLowerCase()));

  useEffect(() => {
    ensureCatalogs().catch(() => {});
  }, []);

  const save = async () => {
    if (!edit || !valid(edit)) return;
    if (await store.get(edit.id)) await store.update(edit.id, edit);
    else await store.insert(edit);
    setEdit(null);
    toast(t('Enregistré', 'Saved'));
  };
  const remove = async (r: T) => {
    if (!window.confirm(t(`Supprimer « ${labelOf(r)} » ?`, `Delete "${labelOf(r)}"?`))) return;
    await store.remove(r.id);
    toast(t('Supprimé', 'Deleted'));
  };

  return (
    <div className="card">
      <div className="card-head">
        <input className="input" style={{ maxWidth: 280 }} placeholder={t('Rechercher…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="faint small">{list.length} / {rows.length}</span>
        {tag ?? <SourceTag kind="portal" />}
        <span className="spacer" />
        {headExtra}
        {manage && (
          <button className="btn btn-primary" onClick={() => setEdit(blank())}>
            <Plus size={16} /> {newLabel}
          </button>
        )}
      </div>
      {list.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {cols.map((c) => <th key={c.head} className={c.num ? 'num' : undefined}>{c.head}</th>)}
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  {cols.map((c) => <td key={c.head} className={c.num ? 'num' : undefined}>{c.cell(r)}</td>)}
                  <td className="num" style={{ whiteSpace: 'nowrap' }}>
                    {manage && (
                      <>
                        {rowExtra?.(r)}
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Modifier', 'Edit')} onClick={() => setEdit(r)}><Pencil size={15} /></button>
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Supprimer', 'Delete')} onClick={() => remove(r)}><Trash2 size={15} /></button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={null} title={emptyLabel} />
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit && rows.some((r) => r.id === edit.id) ? t('Modifier', 'Edit') : newLabel}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setEdit(null)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={!edit || !valid(edit)} onClick={save}>{t('Enregistrer', 'Save')}</button>
          </>
        }
      >
        {edit && form(edit, setEdit)}
      </Modal>
    </div>
  );
}

const money = (n: number) => n.toFixed(2);

/** Families whose work is done on a machine listed in the presses catalog. */
const PRESS_FAMILY = /impression|print|numérique|numerique|offset|flexo|water base/i;

export const SPEED_UNIT: Record<NonNullable<OperationDef['speedUnit']>, { fr: string; en: string }> = {
  unit: { fr: 'unités', en: 'units' },
  sheet: { fr: 'feuilles', en: 'sheets' },
  sqft: { fr: 'pi²', en: 'sq ft' },
  m: { fr: 'mètres', en: 'metres' },
};

/** Margin of an operation: selling rate against cost rate, as an amount and as a share of the selling rate. */
export function marginOf(r: OperationDef): { amount: number; pct: number } | null {
  if (!r.costRate || !r.rate) return null;
  return { amount: r.rate - r.costRate, pct: ((r.rate - r.costRate) / r.rate) * 100 };
}

/** Operations sorted into Internal / External, then by family; each family lists its operations and, for press work, its machines. */
export function OperationsTab() {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows } = useCollection(estOperations);
  const { rows: presses } = useCollection(estPresses);
  const [kind, setKind] = useState<OperationDef['kind']>('internal');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<OperationDef | null>(null);
  /** Families whose card is folded (key: kind + family); all open at first. */
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const manage = can('estimating.catalog') || can('estimating.edit');

  useEffect(() => {
    ensureCatalogs().catch(() => {});
  }, []);

  const s = q.trim().toLowerCase();
  const hit = (r: OperationDef) => !s || `${r.family} ${r.name} ${r.supplier ?? ''}`.toLowerCase().includes(s);
  const shown = rows.filter(hit);
  const count = (k: OperationDef['kind']) => shown.filter((r) => r.kind === k).length;

  const families = useMemo(() => {
    const map = new Map<string, OperationDef[]>();
    for (const r of shown.filter((x) => x.kind === kind)) map.set(r.family, [...(map.get(r.family) ?? []), r]);
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }));
  }, [shown, kind]);

  const save = async () => {
    if (!edit || !edit.name.trim() || !edit.family.trim()) return;
    if (await estOperations.get(edit.id)) await estOperations.update(edit.id, edit);
    else await estOperations.insert(edit);
    setEdit(null);
    toast(t('Enregistré', 'Saved'));
  };
  const remove = async (r: OperationDef) => {
    if (!window.confirm(t(`Supprimer « ${r.name} » ?`, `Delete "${r.name}"?`))) return;
    await estOperations.remove(r.id);
    toast(t('Supprimé', 'Deleted'));
  };
  const blank = (family = ''): OperationDef => ({ id: uid('op_'), name: '', family, kind, unit: 'hour', rate: 0, setup: 0 });
  const toggleAll = (open: boolean) => setClosed(open ? new Set() : new Set(rows.map((r) => `${r.kind}:${r.family}`)));
  const toggleFamily = (key: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div className="card">
      <div className="card-head">
        <input className="input" style={{ maxWidth: 280 }} placeholder={t('Rechercher…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="faint small">{shown.length} / {rows.length}</span>
        <SourceTag kind="portal" />
        <span className="spacer" />
        <CatalogTransfer />
        <button className="btn btn-sm" onClick={() => toggleAll(true)}>{t('Tout ouvrir', 'Expand all')}</button>
        <button className="btn btn-sm" onClick={() => toggleAll(false)}>{t('Tout fermer', 'Collapse all')}</button>
        {manage && <button className="btn btn-primary" onClick={() => setEdit(blank())}><Plus size={16} /> {t('Nouvelle opération', 'New operation')}</button>}
      </div>
      <div className="tabs" role="tablist" style={{ padding: '0 16px' }}>
        {(['internal', 'external'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={kind === k} className={`tab ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>
            {k === 'internal' ? t('Interne (atelier)', 'Internal (shop)') : t('Externe (fournisseurs)', 'External (suppliers)')}
            <span className="faint small" style={{ marginLeft: 6 }}>{count(k)}</span>
          </button>
        ))}
      </div>
      {families.length ? (
        <div style={{ padding: '4px 16px 16px', display: 'grid', gap: 10 }}>
          {families.map(([family, ops]) => {
            const machines = kind === 'internal' && PRESS_FAMILY.test(family) ? presses : [];
            const key = `${kind}:${family}`;
            const folded = closed.has(key) && !s;
            return (
              <section key={family} className="card" style={{ background: 'var(--bg-sunken)' }}>
                <div style={{ padding: '10px 14px', display: 'flex', gap: 10, alignItems: 'center' }}>
                  <FoldButton collapsed={folded} onClick={() => toggleFamily(key)} controls={`opfam-${key}`} label={family} />
                  <strong style={{ cursor: 'pointer' }} onClick={() => toggleFamily(key)}>{family}</strong>
                  <span className="badge">{ops.length} {ops.length > 1 ? t('opérations', 'operations') : t('opération', 'operation')}</span>
                  {machines.length > 0 && <span className="badge badge-info">{machines.length} {machines.length > 1 ? t('machines', 'machines') : t('machine', 'machine')}</span>}
                  <span className="spacer" />
                  {manage && (
                    <button className="btn btn-sm" onClick={() => setEdit(blank(family))}>
                      <Plus size={14} /> {t('Opération', 'Operation')}
                    </button>
                  )}
                </div>
                <div className="table-wrap" id={`opfam-${key}`} style={{ padding: '0 14px 12px', ...(folded ? { display: 'none' } : {}) }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t('Opération', 'Operation')}</th><th>{t('Unité', 'Unit')}</th>
                        <th className="num" title={t('Quantité produite par heure, dans l’unité choisie dans la fiche (unités, feuilles, pi² ou mètres)', 'Quantity produced per hour, in the unit chosen on the sheet (units, sheets, sq ft or metres)')}>{t('Vitesse (par heure)', 'Speed (per hour)')}</th><th className="num">{t('Employés', 'Staff')}</th>
                        <th className="num">{t('Coûtant', 'Cost')}</th><th className="num">{t('Vendant', 'Selling')}</th>
                        <th className="num">{t('Marge', 'Margin')}</th><th className="num">{t('Mise en route', 'Set-up')}</th>
                        {kind === 'external' && <th>{t('Fournisseur', 'Supplier')}</th>}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {ops.map((r) => (
                        <tr key={r.id}>
                          <td>{r.name}{r.active === false && <span className="badge" style={{ marginLeft: 8 }}>{t('Inactif', 'Inactive')}</span>}</td>
                          <td>{t(UNIT_LABEL[r.unit])}</td>
                          <td className="num">{r.speed ? `${fmtNum(r.speed)} ${t(SPEED_UNIT[r.speedUnit ?? 'unit'])} / h` : '—'}</td>
                          <td className="num">{r.crew ?? '—'}</td>
                          <td className="num">{r.costRate ? fmtMoney(r.costRate) : '—'}</td>
                          <td className="num">{fmtMoney(r.rate)}</td>
                          <td className="num">
                            {(() => {
                              const m = marginOf(r);
                              if (!m) return '—';
                              return (
                                <span className={`badge ${m.pct < 0 ? 'badge-err' : m.pct < 20 ? 'badge-warn' : 'badge-ok'}`} title={fmtMoney(m.amount)}>
                                  {fmtNum(m.pct, 0)} %
                                </span>
                              );
                            })()}
                            {marginOf(r) && <div className="faint small">{fmtMoney(marginOf(r)!.amount)}</div>}
                          </td>
                          <td className="num">{fmtMoney(r.setup)}</td>
                          {kind === 'external' && <td>{r.supplier || '—'}</td>}
                          <td className="num" style={{ whiteSpace: 'nowrap' }}>
                            {manage && (
                              <>
                                <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Modifier', 'Edit')} onClick={() => setEdit(r)}><Pencil size={15} /></button>
                                <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Supprimer', 'Delete')} onClick={() => remove(r)}><Trash2 size={15} /></button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {machines.length > 0 && (
                    <>
                      <div className="eyebrow" style={{ margin: '12px 0 6px' }}>{t('Machines de cette famille (presses)', 'Machines in this family (presses)')}</div>
                      <table className="table">
                        <thead><tr><th>{t('Machine', 'Machine')}</th><th>{t('Procédé', 'Process')}</th><th>{t('Feuille max. (po)', 'Max sheet (in)')}</th></tr></thead>
                        <tbody>
                          {machines.map((m) => (
                            <tr key={m.id}><td>{m.name}</td><td>{m.process}</td><td>{m.maxHeightIn && m.maxWidthIn ? `${m.maxHeightIn} × ${m.maxWidthIn}` : '—'}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <Empty icon={null} title={t('Aucune opération', 'No operations')} />
      )}
      <OperationEditor
        value={edit}
        isNew={!!edit && !rows.some((r) => r.id === edit.id)}
        onChange={setEdit}
        onSave={save}
        onClose={() => setEdit(null)}
        onDelete={async () => {
          if (!edit) return;
          await remove(edit);
          setEdit(null);
        }}
        onDuplicate={() => edit && setEdit({ ...edit, id: uid('op_'), name: `${edit.name} (${t('copie', 'copy')})` })}
      />
    </div>
  );
}
export function ProductsTab() {
  const { t, fmtMoney } = useI18n();
  const { rows } = useCollection(estProducts);
  const [importing, setImporting] = useState(false);
  const n = (s: 'bc' | 'modified' | 'portal') => rows.filter((p) => productSource(p) === s).length;
  return (
    <>
    {importing && <ProductImport onClose={() => setImporting(false)} />}
    <CatalogTab<ProductDef>
      tag={<SourceTag kind="mixed" bc={n('bc')} modified={n('modified')} portal={n('portal')} />}
      headExtra={API_MODE && (
        <>
          <BcProductsSyncButton onFirst={() => setImporting(true)} />
          <button className="btn" onClick={() => setImporting(true)}><CloudDownload size={16} /> {t('Importer de Business Central', 'Import from Business Central')}</button>
        </>
      )}
      rowExtra={(r) => productSource(r) === 'modified' && (
        <button className="btn btn-ghost btn-icon btn-sm" title={t('Remettre les valeurs de Business Central', 'Restore the Business Central values')} aria-label="Restore" onClick={() => estProducts.update(r.id, restoreProduct(r))}><RotateCcw size={15} /></button>
      )}
      store={estProducts}
      blank={() => ({ id: uid('prod_'), code: '', category: '', description: '', unitCost: 0 })}
      search={(r) => `${r.code} ${r.category} ${r.description}`}
      labelOf={(r) => r.code || r.description}
      newLabel={t('Nouveau produit', 'New product')}
      emptyLabel={t('Aucun produit', 'No products')}
      valid={(v) => !!v.description.trim()}
      cols={[
        { head: 'Code', cell: (r) => <strong className="mono">{r.code}</strong> },
        { head: t('Catégorie', 'Category'), cell: (r) => r.category },
        { head: t('Description', 'Description'), cell: (r) => r.description },
        { head: t('Coût / emballage', 'Cost / package'), cell: (r) => fmtMoney(r.unitCost), num: true },
        { head: 'Source', cell: (r) => <RowSource source={productSource(r)} at={r.bc?.syncedAt} /> },
      ]}
      form={(v, set) => (
        <div className="form-grid">
          <Field label="Code"><input className="input" value={v.code} onChange={(e) => set({ ...v, code: e.target.value })} /></Field>
          <Field label={t('Catégorie', 'Category')}><input className="input" value={v.category} onChange={(e) => set({ ...v, category: e.target.value })} /></Field>
          <Field label={t('Coût par emballage ($)', 'Cost per package ($)')}><input className="input num" type="number" min={0} step="0.01" value={money(v.unitCost)} onChange={(e) => set({ ...v, unitCost: +e.target.value })} /></Field>
          <Field label={t('Description', 'Description')} span={3}><input className="input" value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} /></Field>
        </div>
      )}
    />
    </>
  );
}

/** Imports BC items as packaging products (GET only). */
function ProductImport({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const { rows } = useCollection(estProducts);
  const [cats, setCats] = useState<{ code: string; name: string }[] | null>(null);
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ code: string; name: string }[]>('/bc/item-categories').then(setCats).catch((e: Error) => setError(e.message));
  }, []);
  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const res = mergeBcProducts(rows, await fetchBcItems([category]), new Date().toISOString(), () => uid('prod_'));
      await estProducts.replaceAll(res.products);
      toast(t(`Importé : ${res.added} ajouté(s), ${res.updated} mis à jour, ${res.keptEdits} modification(s) du portail conservée(s)`, `Imported: ${res.added} added, ${res.updated} updated, ${res.keptEdits} portal edit(s) kept`));
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('Importer des produits de Business Central', 'Import products from Business Central')} footer={<><button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" onClick={run} disabled={busy || !cats}>{busy ? t('Importation…', 'Importing…') : t('Importer', 'Import')}</button></>}>
      <p className="muted small" style={{ marginTop: 0 }}>{t('Lecture seule : rien n’est écrit dans Business Central. Les produits non modifiés suivent BC; ceux que vous avez modifiés gardent vos valeurs.', 'Read-only: nothing is written to Business Central. Unedited products follow BC; products you edited keep your values.')}</p>
      <label className="field"><span>{t('Catégorie d’articles BC', 'BC item category')}</span>
        <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} disabled={!cats}>
          <option value="">{t('Toutes les catégories', 'All categories')}</option>
          {(cats ?? []).map((c) => <option key={c.code} value={c.code}>{c.code}{c.name ? ` — ${c.name}` : ''}</option>)}
        </select>
      </label>
      {error && <p style={{ color: 'var(--err, #c0392b)' }}>{error}</p>}
    </Modal>
  );
}

export function DestinationsTab() {
  const { t, fmtMoney } = useI18n();
  return (
    <CatalogTab<Destination>
      store={estDestinations}
      blank={() => ({ id: uid('dest_'), name: '' })}
      search={(r) => `${r.name} ${r.address ?? ''}`}
      labelOf={(r) => r.name}
      newLabel={t('Nouvelle destination', 'New destination')}
      emptyLabel={t('Aucune destination', 'No destinations')}
      valid={(v) => !!v.name.trim()}
      cols={[
        { head: t('Lieu', 'Place'), cell: (r) => <strong>{r.name}</strong> },
        { head: t('Adresse', 'Address'), cell: (r) => r.address || '—' },
        { head: t('Coût habituel', 'Usual cost'), cell: (r) => (r.defaultCost ? fmtMoney(r.defaultCost) : '—'), num: true },
      ]}
      form={(v, set) => (
        <div className="form-grid">
          <Field label={t('Nom du lieu', 'Place name')} span={3}><input className="input" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></Field>
          <Field label={t('Adresse', 'Address')} span={2}><input className="input" value={v.address ?? ''} onChange={(e) => set({ ...v, address: e.target.value })} /></Field>
          <Field label={t('Coût habituel ($)', 'Usual cost ($)')}><input className="input num" type="number" min={0} step="0.01" value={v.defaultCost ?? 0} onChange={(e) => set({ ...v, defaultCost: +e.target.value })} /></Field>
        </div>
      )}
    />
  );
}

export function PressesTab() {
  const { t } = useI18n();
  return (
    <CatalogTab<Press>
      store={estPresses}
      blank={() => ({ id: uid('press_'), name: '', process: 'digital' })}
      search={(r) => `${r.name} ${r.process}`}
      labelOf={(r) => r.name}
      newLabel={t('Nouvelle presse', 'New press')}
      emptyLabel={t('Aucune presse', 'No presses')}
      valid={(v) => !!v.name.trim()}
      cols={[
        { head: t('Presse', 'Press'), cell: (r) => <strong>{r.name}</strong> },
        { head: t('Procédé', 'Process'), cell: (r) => r.process },
        { head: t('Feuille max. (po)', 'Max sheet (in)'), cell: (r) => (r.maxHeightIn && r.maxWidthIn ? `${r.maxHeightIn} × ${r.maxWidthIn}` : '—') },
      ]}
      form={(v, set) => (
        <div className="form-grid">
          <Field label={t('Nom', 'Name')} span={2}><input className="input" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></Field>
          <Field label={t('Procédé', 'Process')}>
            <select className="select" value={v.process} onChange={(e) => set({ ...v, process: e.target.value as Press['process'] })}>
              <option value="digital">{t('Numérique', 'Digital')}</option>
              <option value="offset">Offset</option>
              <option value="flexo">Flexo</option>
            </select>
          </Field>
          <Field label={t('Hauteur max. (po)', 'Max height (in)')}><input className="input num" type="number" min={0} value={v.maxHeightIn ?? ''} onChange={(e) => set({ ...v, maxHeightIn: +e.target.value || undefined })} /></Field>
          <Field label={t('Largeur max. (po)', 'Max width (in)')}><input className="input num" type="number" min={0} value={v.maxWidthIn ?? ''} onChange={(e) => set({ ...v, maxWidthIn: +e.target.value || undefined })} /></Field>
        </div>
      )}
    />
  );
}
