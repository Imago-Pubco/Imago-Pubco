import { useEffect, useState, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection, type Collection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Empty, Modal, useToast } from '@/components/ui';
import { estDestinations, estOperations, estPresses, estProducts } from '../estimating/stores';
import { ensureCatalogs } from '../estimating/items';
import { Field } from '../estimating/components/ClientForm';
import { UNIT_LABEL } from '../estimating/components/pickers';
import type { Destination, OperationDef, OpUnit, Press, ProductDef } from '../estimating/types';

interface Col<T> {
  head: string;
  cell: (r: T) => ReactNode;
  num?: boolean;
}

/** One editable list of the database: search, table, add / edit / delete. */
function CatalogTab<T extends { id: string }>({
  store, blank, cols, search, form, valid, labelOf, newLabel, emptyLabel,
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
        <span className="spacer" />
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

export function OperationsTab() {
  const { t, fmtMoney } = useI18n();
  return (
    <CatalogTab<OperationDef>
      store={estOperations}
      blank={() => ({ id: uid('op_'), name: '', family: '', kind: 'internal', unit: 'hour', rate: 0, setup: 0 })}
      search={(r) => `${r.family} ${r.name} ${r.supplier ?? ''}`}
      labelOf={(r) => r.name}
      newLabel={t('Nouvelle opération', 'New operation')}
      emptyLabel={t('Aucune opération', 'No operations')}
      valid={(v) => !!v.name.trim() && !!v.family.trim()}
      cols={[
        { head: t('Type', 'Kind'), cell: (r) => <span className={`badge ${r.kind === 'external' ? 'badge-warn' : ''}`}>{r.kind === 'external' ? t('Externe', 'External') : t('Interne', 'Internal')}</span> },
        { head: t('Famille', 'Family'), cell: (r) => <strong>{r.family}</strong> },
        { head: t('Opération', 'Operation'), cell: (r) => r.name },
        { head: t('Unité', 'Unit'), cell: (r) => t(UNIT_LABEL[r.unit]) },
        { head: t('Tarif', 'Rate'), cell: (r) => fmtMoney(r.rate), num: true },
        { head: t('Mise en route', 'Set-up'), cell: (r) => fmtMoney(r.setup), num: true },
        { head: t('Fournisseur', 'Supplier'), cell: (r) => r.supplier || '—' },
      ]}
      form={(v, set) => (
        <div className="form-grid">
          <Field label={t('Type', 'Kind')}>
            <select className="select" value={v.kind} onChange={(e) => set({ ...v, kind: e.target.value as OperationDef['kind'] })}>
              <option value="internal">{t('Interne (atelier)', 'Internal (shop)')}</option>
              <option value="external">{t('Externe (fournisseur)', 'External (supplier)')}</option>
            </select>
          </Field>
          <Field label={t('Famille', 'Family')} span={2}><input className="input" value={v.family} onChange={(e) => set({ ...v, family: e.target.value })} /></Field>
          <Field label={t('Opération', 'Operation')} span={3}><input className="input" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></Field>
          <Field label={t('Unité', 'Unit')}>
            <select className="select" value={v.unit} onChange={(e) => set({ ...v, unit: e.target.value as OpUnit })}>
              {(Object.keys(UNIT_LABEL) as OpUnit[]).map((u) => <option key={u} value={u}>{t(UNIT_LABEL[u])}</option>)}
            </select>
          </Field>
          <Field label={t('Tarif ($)', 'Rate ($)')}><input className="input num" type="number" min={0} step="0.01" value={v.rate} onChange={(e) => set({ ...v, rate: +e.target.value })} /></Field>
          <Field label={t('Mise en route ($)', 'Set-up ($)')}><input className="input num" type="number" min={0} step="0.01" value={v.setup} onChange={(e) => set({ ...v, setup: +e.target.value })} /></Field>
          {v.kind === 'external' && <Field label={t('Fournisseur', 'Supplier')} span={3}><input className="input" value={v.supplier ?? ''} onChange={(e) => set({ ...v, supplier: e.target.value })} /></Field>}
        </div>
      )}
    />
  );
}

export function ProductsTab() {
  const { t, fmtMoney } = useI18n();
  return (
    <CatalogTab<ProductDef>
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
