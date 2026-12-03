import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Boxes, Layers, Package, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { estClients, estItems, materials, projectTypes } from '../estimating/stores';
import { ClientForm, Field, blankClient } from '../estimating/components/ClientForm';
import { ensureProjectTypes } from '../estimating/items';
import { PACKAGING_TYPES } from '../estimating/catalog';
import type { EstClient, ProjectType } from '../estimating/types';

type TabId = 'clients' | 'types' | 'items' | 'materials';

/** Temporary home of every list the estimating tool uses: clients, project types, saved items, materials. */
export function DatabasePage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as TabId) || 'clients';
  const tabs: { id: TabId; label: string; icon: ReactNode }[] = [
    { id: 'clients', label: t('Clients', 'Clients'), icon: <Users size={15} /> },
    { id: 'types', label: t('Types de projets', 'Project types'), icon: <Boxes size={15} /> },
    { id: 'items', label: t('Items sauvegardés', 'Saved items'), icon: <Package size={15} /> },
    { id: 'materials', label: t('Matériaux', 'Materials'), icon: <Layers size={15} /> },
  ];
  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Base de données', 'Database')}
        title={t('Listes et références', 'Lists and references')}
        subtitle={t('Section temporaire : consulter et gérer les listes utilisées par l’estimation. D’autres listes pourront s’ajouter.', 'Temporary section: view and manage the lists the estimating tool uses. More lists can be added later.')}
      />
      <div role="tablist" className="tabs est-tabs" style={{ marginBottom: 16 }}>
        {tabs.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={`tab ${tab === x.id ? 'active' : ''}`} onClick={() => setParams({ tab: x.id })}>
            {x.icon} {x.label}
          </button>
        ))}
        <button className="tab" disabled title={t('Bientôt : créer une nouvelle liste', 'Soon: create a new list')} style={{ opacity: 0.5 }}>
          <Plus size={15} /> {t('Nouvelle liste', 'New list')}
        </button>
      </div>
      {tab === 'clients' && <ClientsTab />}
      {tab === 'types' && <TypesTab />}
      {tab === 'items' && <ItemsTab />}
      {tab === 'materials' && <MaterialsTab />}
    </Page>
  );
}

function ClientsTab() {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows } = useCollection(estClients);
  const [edit, setEdit] = useState<EstClient | null>(null);
  const [q, setQ] = useState('');
  const manage = can('estimating.edit');
  const list = rows.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));

  const save = async () => {
    if (!edit || !edit.name.trim()) return;
    const c = { ...edit, name: edit.name.trim() };
    if (await estClients.get(c.id)) await estClients.update(c.id, c);
    else await estClients.insert(c);
    setEdit(null);
    toast(t('Client enregistré', 'Client saved'));
  };
  const remove = async (c: EstClient) => {
    if (!window.confirm(t(`Supprimer le client « ${c.name} » ? Les estimations existantes gardent son nom.`, `Delete client "${c.name}"? Existing estimates keep its name.`))) return;
    await estClients.remove(c.id);
    toast(t('Client supprimé', 'Client deleted'));
  };

  return (
    <div className="card">
      <div className="card-head">
        <input className="input" style={{ maxWidth: 280 }} placeholder={t('Rechercher un client…', 'Search a client…')} value={q} onChange={(e) => setQ(e.target.value)} />
        {manage && (
          <button className="btn btn-primary" onClick={() => setEdit(blankClient())}>
            <Plus size={16} /> {t('Nouveau client', 'New client')}
          </button>
        )}
      </div>
      {list.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Client', 'Client')}</th>
                <th>{t('Ville', 'City')}</th>
                <th>{t('Contacts', 'Contacts')}</th>
                <th>Dynamics 365</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                    {c.businessNo && <div className="faint small mono">{c.businessNo}</div>}
                  </td>
                  <td className="muted">{[c.city, c.province].filter(Boolean).join(', ') || '—'}</td>
                  <td className="small">{c.contacts.map((x) => x.name).filter(Boolean).join(', ') || '—'}</td>
                  <td>
                    {c.syncDynamics === 'synced' ? (
                      <span className="badge badge-ok">{t('Synchronisé', 'Synced')}</span>
                    ) : c.syncDynamics === 'pending' ? (
                      <span className="badge badge-warn">{t('En attente', 'Pending')}</span>
                    ) : (
                      <span className="faint">—</span>
                    )}
                  </td>
                  <td className="num">
                    {manage && (
                      <>
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Modifier', 'Edit')} onClick={() => setEdit(c)}>
                          <Pencil size={15} />
                        </button>
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Supprimer', 'Delete')} onClick={() => remove(c)}>
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<Users size={36} />} title={t('Aucun client', 'No clients')} />
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit && rows.some((r) => r.id === edit.id) ? t('Modifier le client', 'Edit client') : t('Nouveau client', 'New client')}
        large
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setEdit(null)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={!edit?.name.trim()} onClick={save}>{t('Enregistrer', 'Save')}</button>
          </>
        }
      >
        {edit && <ClientForm value={edit} onChange={setEdit} />}
      </Modal>
    </div>
  );
}

function TypesTab() {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows } = useCollection(projectTypes);
  const [edit, setEdit] = useState<ProjectType | null>(null);
  const manage = can('estimating.catalog');
  useEffect(() => {
    if (manage) void ensureProjectTypes();
  }, [manage]);

  const save = async () => {
    if (!edit || !edit.name.trim()) return;
    if (await projectTypes.get(edit.id)) await projectTypes.update(edit.id, edit);
    else await projectTypes.insert(edit);
    setEdit(null);
    toast(t('Type enregistré', 'Type saved'));
  };
  const remove = async (p: ProjectType) => {
    if (!window.confirm(t(`Supprimer le type « ${p.name} » ?`, `Delete type "${p.name}"?`))) return;
    await projectTypes.remove(p.id);
  };

  return (
    <div className="card">
      <div className="card-head">
        <span className="muted small">{t('Ce que l’on peut construire : choisi à la création d’un item.', 'What can be built: picked when an item is created.')}</span>
        {manage && (
          <button className="btn btn-primary" onClick={() => setEdit({ id: uid('pt_'), name: '', family: 'folding', active: true })}>
            <Plus size={16} /> {t('Nouveau type', 'New type')}
          </button>
        )}
      </div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Nom', 'Name')}</th>
                <th>{t('Famille de prix', 'Pricing family')}</th>
                <th>{t('Description', 'Description')}</th>
                <th>{t('Actif', 'Active')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong></td>
                  <td>{t(PACKAGING_TYPES.find((x) => x.key === p.family)?.label ?? { fr: p.family, en: p.family })}</td>
                  <td className="muted small">{p.description || '—'}</td>
                  <td>{p.active ? <span className="badge badge-ok">{t('Oui', 'Yes')}</span> : <span className="faint">{t('Non', 'No')}</span>}</td>
                  <td className="num">
                    {manage && (
                      <>
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Modifier', 'Edit')} onClick={() => setEdit(p)}>
                          <Pencil size={15} />
                        </button>
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Supprimer', 'Delete')} onClick={() => remove(p)}>
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<Boxes size={36} />} title={t('Aucun type de projet', 'No project types')} />
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={t('Type de projet', 'Project type')}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setEdit(null)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={!edit?.name.trim()} onClick={save}>{t('Enregistrer', 'Save')}</button>
          </>
        }
      >
        {edit && (
          <div className="form-grid">
            <Field label={t('Nom', 'Name')} span={3}>
              <input className="input" autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder={t('Ex. : Étui, boîte-cadeau…', 'E.g. Slipcase, gift box…')} />
            </Field>
            <Field label={t('Famille de prix', 'Pricing family')} span={2}>
              <select className="select" value={edit.family} onChange={(e) => setEdit({ ...edit, family: e.target.value as ProjectType['family'] })}>
                {PACKAGING_TYPES.map((p) => (
                  <option key={p.key} value={p.key}>{t(p.label)}</option>
                ))}
              </select>
            </Field>
            <label className="check" style={{ alignSelf: 'end', height: 38 }}>
              <input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> {t('Actif', 'Active')}
            </label>
            <Field label={t('Description', 'Description')} span={3}>
              <input className="input" value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

function ItemsTab() {
  const { t } = useI18n();
  const { can } = useAuth();
  const { rows } = useCollection(estItems);
  const { rows: types } = useCollection(projectTypes);
  const manage = can('estimating.edit');
  return (
    <div className="card">
      <div className="card-head">
        <span className="muted small">{t('Items enregistrés depuis une estimation, à réutiliser dans d’autres.', 'Items saved from an estimate, to reuse in others.')}</span>
      </div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Item', 'Item')}</th>
                <th>{t('Type', 'Type')}</th>
                <th>{t('Dimensions', 'Dimensions')}</th>
                <th>{t('Quantités', 'Quantities')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id}>
                  <td><strong>{i.name || '—'}</strong></td>
                  <td>{types.find((p) => p.id === i.projectTypeId)?.name ?? t(PACKAGING_TYPES.find((p) => p.key === i.spec.type)!.label)}</td>
                  <td className="mono small">{i.spec.lengthMm}×{i.spec.widthMm}×{i.spec.heightMm} mm</td>
                  <td className="small">{i.quantities.join(' · ')}</td>
                  <td className="num">
                    {manage && (
                      <button
                        className="btn btn-ghost btn-icon btn-sm"
                        aria-label={t('Supprimer', 'Delete')}
                        onClick={() => window.confirm(t(`Retirer « ${i.name} » de la bibliothèque ?`, `Remove "${i.name}" from the library?`)) && estItems.remove(i.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<Package size={36} />} title={t('Aucun item sauvegardé', 'No saved items')} />
      )}
    </div>
  );
}

function MaterialsTab() {
  const { t, fmtMoney } = useI18n();
  const { rows } = useCollection(materials);
  return (
    <div className="card">
      <div className="card-head">
        <span className="muted small">{t('Lecture seule ici — la gestion se fait dans Estimation › Matériaux et tarifs.', 'Read-only here — managed in Estimating › Materials & rates.')}</span>
        <Link className="btn btn-sm" to="/estimating/materials">{t('Gérer', 'Manage')}</Link>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('Code', 'Code')}</th>
              <th>{t('Nom', 'Name')}</th>
              <th>{t('Catégorie', 'Category')}</th>
              <th>{t('Épaisseur', 'Caliper')}</th>
              <th className="num">{t('Coût / m²', 'Cost / m²')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="mono">{m.code}</td>
                <td>{m.name}</td>
                <td className="muted">{m.category}</td>
                <td>{m.caliper}</td>
                <td className="num">{fmtMoney(m.costPerM2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
