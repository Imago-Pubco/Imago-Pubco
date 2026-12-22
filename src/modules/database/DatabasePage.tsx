import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Archive, Boxes, Cog, Factory, Layers, Lock, MapPin, Package, Printer, Truck, Pencil, Plus, Trash2, Users, Warehouse } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE, uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { archiveAccount } from '../sales/accountStore';
import { estClients, estItems, materials, projectTypes } from '../estimating/stores';
import { ClientForm, blankClient } from '../estimating/components/ClientForm';
import { ProjectTypeForm, blankProjectType } from '../estimating/components/ProjectTypeForm';
import { ensureProjectTypes } from '../estimating/items';
import { BcCustomersList } from '../sales/components/BcCustomersList';
import { PACKAGING_TYPES } from '../estimating/catalog';
import { SourceTag, RowSource } from '../estimating/SourceTag';
import { BcSyncButton } from '../estimating/BcSync';
import { BcPushButton } from '../estimating/BcPush';
import { materialSource } from '../estimating/bcMaterials';
import { DestinationsTab, OperationsTab, PressesTab, ProductsTab } from './CatalogTabs';
import { WorkCentresTab } from './WorkCentres';
import { BcItemsTab } from './BcItemsTab';
import type { EstClient, ProjectType } from '../estimating/types';

type TabId = 'clients' | 'types' | 'items' | 'materials' | 'operations' | 'workcentres' | 'products' | 'destinations' | 'presses' | 'bcitems';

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
    { id: 'operations', label: t('Opérations', 'Operations'), icon: <Factory size={15} /> },
    { id: 'workcentres', label: t('Centres de travail', 'Work centres'), icon: <Cog size={15} /> },
    { id: 'products', label: t('Produits d’emballage', 'Packaging products'), icon: <Truck size={15} /> },
    { id: 'destinations', label: t('Destinations', 'Destinations'), icon: <MapPin size={15} /> },
    { id: 'presses', label: t('Presses', 'Presses'), icon: <Printer size={15} /> },
    { id: 'bcitems', label: t('Inventaire BC', 'BC inventory'), icon: <Warehouse size={15} /> },
  ];
  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Base de données', 'Database')}
        title={t('Listes et références', 'Lists and references')}
        subtitle={t('Section temporaire : consulter et gérer les listes utilisées par l’estimation. D’autres listes pourront s’ajouter.', 'Temporary section: view and manage the lists the estimating tool uses. More lists can be added later.')}
      />
      <div role="tablist" className="tabs est-tabs db-tabs" style={{ marginBottom: 16 }}>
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
      {tab === 'operations' && <OperationsTab />}
      {tab === 'workcentres' && <WorkCentresTab />}
      {tab === 'products' && <ProductsTab />}
      {tab === 'destinations' && <DestinationsTab />}
      {tab === 'presses' && <PressesTab />}
      {tab === 'bcitems' && <BcItemsTab />}
    </Page>
  );
}

/** Clients: the Business Central customers (read only) or the clients saved in Imago. */
function ClientsTab() {
  const { t } = useI18n();
  const { can } = useAuth();
  const bcAllowed = can('sales.customers');
  const [source, setSource] = useState<'bc' | 'imago'>(bcAllowed ? 'bc' : 'imago');
  if (!bcAllowed) return <ImagoClients />;
  return (
    <>
      <div className="row row-wrap" style={{ gap: 12, marginBottom: 12, alignItems: 'center' }}>
        <div className="pl-views" role="tablist" aria-label={t('Source des clients', 'Customer source')}>
          <button role="tab" aria-selected={source === 'bc'} className={source === 'bc' ? 'active' : ''} onClick={() => setSource('bc')}>
            {t('Business Central', 'Business Central')}
          </button>
          <button role="tab" aria-selected={source === 'imago'} className={source === 'imago' ? 'active' : ''} onClick={() => setSource('imago')}>
            {t('Clients Imago', 'Imago clients')}
          </button>
        </div>
        <SourceTag kind={source === 'bc' ? 'bc' : 'portal'} />
        {source === 'bc' && (
          <span className="badge" title={t('Imago ne peut rien modifier dans Business Central', 'Imago cannot change anything in Business Central')}>
            <Lock size={12} aria-hidden="true" /> {t('Lecture seule', 'Read only')}
          </span>
        )}
      </div>
      {source === 'bc' ? <BcCustomersList /> : <ImagoClients />}
    </>
  );
}

function ImagoClients() {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows } = useCollection(estClients);
  const [edit, setEdit] = useState<EstClient | null>(null);
  const [q, setQ] = useState('');
  const manage = can('estimating.edit');
  const list = rows.filter((c) => !c.archived && c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));

  const save = async () => {
    if (!edit || !edit.name.trim()) return;
    const c = { ...edit, name: edit.name.trim() };
    if (await estClients.get(c.id)) await estClients.update(c.id, c);
    else await estClients.insert(c);
    setEdit(null);
    toast(t('Client enregistré', 'Client saved'));
  };
  const remove = async (c: EstClient) => {
    if (!window.confirm(t(`Archiver le client « ${c.name} » ? Ses dossiers restent, et il peut être rétabli dans Ventes → Clients → Prospects.`, `Archive client "${c.name}"? Its records stay, and it can be restored in Sales → Customers → Prospects.`))) return;
    try {
      await archiveAccount(c.id, true);
      toast(t('Client archivé', 'Client archived'));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    }
  };

  return (
    <div className="card">
      <div className="card-head">
        <input className="input" style={{ maxWidth: 280 }} placeholder={t('Rechercher un client…', 'Search a client…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <SourceTag kind="portal" />
        <span className="spacer" />
        <BcPushButton kinds={['customers']} />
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
                        {!c.dynamicsNo && (
                          <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Archiver', 'Archive')} title={t('Archiver', 'Archive')} onClick={() => void remove(c)}>
                            <Archive size={15} />
                          </button>
                        )}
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
        <SourceTag kind="portal" />
        {manage && (
          <button className="btn btn-primary" onClick={() => setEdit(blankProjectType(uid('pt_')))}>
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
        wide
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setEdit(null)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={!edit?.name.trim()} onClick={save}>{t('Enregistrer', 'Save')}</button>
          </>
        }
      >
        {edit && <ProjectTypeForm value={edit} onChange={setEdit} />}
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
        <SourceTag kind="portal" />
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
  const nav = useNavigate();
  const { rows } = useCollection(materials);
  const n = (s: 'bc' | 'modified' | 'portal') => rows.filter((m) => materialSource(m) === s).length;
  return (
    <div className="card">
      <div className="card-head">
        <span className="muted small">{t('Modification dans Estimation › Matériaux et tarifs.', 'Edit in Estimating › Materials & rates.')}</span>
        <SourceTag kind="mixed" bc={n('bc')} modified={n('modified')} portal={n('portal')} />
        <span className="spacer" />
        {API_MODE && <BcSyncButton onFirst={() => nav('/estimating/materials')} />}
        <BcPushButton kinds={['materials']} />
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
              <th>Source</th>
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
                <td><RowSource source={materialSource(m)} at={m.bc?.syncedAt} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
