import { Fragment, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, ClipboardList, FileText, FolderOpen, LayoutGrid, ListFilter, Plus, Rows3, Search, Star, X } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { useManagers, useUsers, Avatar, DueDate, ProgressBar, WoStatusBadge } from '../ui';
import { nonconformities } from '@/modules/nonconformity/stores';
import { ClientPicker } from '@/modules/estimating/components/ClientPicker';
import { createWorkOrder, workOrders } from '../stores';
import { WO_STATUSES_ALL, WO_STATUS_LABEL, type WorkOrder, type WorkOrderStatus } from '../types';

interface NewForm {
  customer: string;
  accountId?: string;
  project: string;
  contact: string;
  dueDate: string;
  quantity: string;
  managerId: string;
  representativeId: string;
  item: string;
  specSummary: string;
}
const EMPTY_FORM: NewForm = { customer: '', project: '', contact: '', dueDate: '', quantity: '', managerId: '', representativeId: '', item: '', specSummary: '' };

type SortKey = 'no' | 'customer' | 'project' | 'manager' | 'due' | 'status' | 'order';
type GroupKey = '' | 'customer' | 'rep' | 'manager' | 'status' | 'item' | 'dueMonth';
type ViewMode = 'table' | 'cards';
interface SortLevel {
  key: SortKey;
  dir: 1 | -1;
}

/** Everything the filter panel sets. Empty text = no filter; all statuses ticked = no filter. */
interface Filters {
  fav: boolean;
  customer: string;
  rep: string;
  manager: string;
  item: string;
  orderFrom: string;
  orderTo: string;
  dueFrom: string;
  dueTo: string;
  statuses: WorkOrderStatus[];
}
interface Setup {
  filters: Filters;
  groups: [GroupKey, GroupKey];
  sorts: [SortLevel | null, SortLevel | null];
}

const NO_FILTERS: Filters = { fav: false, customer: '', rep: '', manager: '', item: '', orderFrom: '', orderTo: '', dueFrom: '', dueTo: '', statuses: [...WO_STATUSES_ALL] };
const DEFAULT_SETUP: Setup = { filters: NO_FILTERS, groups: ['', ''], sorts: [{ key: 'due', dir: 1 }, null] };
const VIEW_KEY = 'imago:ui:wo-files-view';
export const favKey = (userId: string) => `imago:ui:wo-favs:${userId || 'anon'}`;

const SORT_LABEL: Record<SortKey, [string, string]> = {
  no: ['Dossier #', 'File #'],
  customer: ['Client', 'Client'],
  project: ['Description', 'Description'],
  manager: ['Chargé de projet', 'Project manager'],
  due: ['Date de livraison', 'Delivery date'],
  status: ['Statut', 'Status'],
  order: ['Date de commande', 'Order date'],
};
const GROUP_LABEL: Record<Exclude<GroupKey, ''>, [string, string]> = {
  customer: ['Client', 'Client'],
  rep: ['Représentant', 'Representative'],
  manager: ['Chargé de projet', 'Project manager'],
  status: ['Statut', 'Status'],
  item: ['Item', 'Item'],
  dueMonth: ['Mois de livraison', 'Delivery month'],
};

/** What the file shows for a project: the docket's own entries win over the order's. */
export const fileNo = (wo: WorkOrder) => wo.docket?.bcNo?.trim() || wo.no;
export const fileTitle = (wo: WorkOrder) => wo.docket?.title?.trim() || wo.project;
export const fileCustomer = (wo: WorkOrder) => wo.docket?.client?.trim() || wo.customer;
const orderDay = (wo: WorkOrder) => (wo.createdAt || '').slice(0, 10);

export function loadFavs(userId: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(favKey(userId)) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/**
 * Production files ("dossiers de production"): one line per project — file number, company, description, project manager,
 * delivery and status. The Filters panel narrows (favourites, client, representative, project manager, item, dates,
 * statuses), groups (two levels) and sorts (two levels). A line opens the production file (docket v2); the cards view keeps
 * the longer summary of each project.
 */
export function ProductionFiles() {
  const { t, fmtNum, fmtMoney } = useI18n();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user, can } = useAuth();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [view, setView] = useState<ViewMode>(() => (localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'table'));
  const [setup, setSetup] = useState<Setup>(DEFAULT_SETUP);
  const [draft, setDraft] = useState<Setup>(DEFAULT_SETUP);
  const [panel, setPanel] = useState(false);
  const [favs, setFavs] = useState<Set<string>>(() => loadFavs(user?.id ?? ''));
  const { rows, loading } = useCollection(workOrders);
  const { rows: reports } = useCollection(nonconformities);
  const { byId, active } = useUsers();
  const eligibleManagers = useManagers();
  const canCreate = can('workorders.manage');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<NewForm>(EMPTY_FORM);

  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPanel(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel]);

  // "Créer un dossier" from a file sends people here with ?new=1: open the creation window.
  useEffect(() => {
    if (params.get('new') !== '1') return;
    if (canCreate) {
      setForm(EMPTY_FORM);
      setCreating(true);
    }
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, canCreate]);

  const userName = (id?: string) => (id ? (byId.get(id)?.displayName ?? '') : '');
  const managerName = (wo: WorkOrder) => userName(wo.managerId);
  const repName = (wo: WorkOrder) => userName(wo.representativeId);
  const itemText = (wo: WorkOrder) => (wo.itemNames ?? []).join(', ');

  // The choices of the Attributes lists: what the files really use.
  const choices = useMemo(() => {
    const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
    const ids = (pick: (w: WorkOrder) => string | undefined) =>
      [...new Set(rows.map(pick).filter((x): x is string => !!x))].map((id) => ({ id, name: byId.get(id)?.displayName ?? id })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    return {
      customers: uniq(rows.map(fileCustomer)),
      reps: ids((w) => w.representativeId),
      managers: ids((w) => w.managerId),
      items: uniq(rows.flatMap((w) => w.itemNames ?? [])),
    };
  }, [rows, byId]);

  const f = setup.filters;
  const activeCount = [f.fav, !!f.customer, !!f.rep, !!f.manager, !!f.item, !!(f.orderFrom || f.orderTo), !!(f.dueFrom || f.dueTo), f.statuses.length !== WO_STATUSES_ALL.length].filter(Boolean).length;

  const groupLabel = (wo: WorkOrder, g: GroupKey): string => {
    switch (g) {
      case 'customer': return fileCustomer(wo) || '—';
      case 'rep': return repName(wo) || t('Sans représentant', 'No representative');
      case 'manager': return managerName(wo) || t('Non assigné', 'Unassigned');
      case 'status': return t(WO_STATUS_LABEL[wo.status]);
      case 'item': return itemText(wo) || t('Sans item', 'No item');
      case 'dueMonth': return wo.dueDate ? new Date(`${wo.dueDate}T00:00:00`).toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' }) : t('Sans date', 'No date');
      default: return '';
    }
  };
  const groupSortValue = (wo: WorkOrder, g: GroupKey): string =>
    g === 'status' ? String(WO_STATUSES_ALL.indexOf(wo.status)).padStart(2, '0') : g === 'dueMonth' ? (wo.dueDate || '9999').slice(0, 7) : groupLabel(wo, g);

  const groups = (view === 'table' ? setup.groups.filter(Boolean) : []) as GroupKey[];

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const value = (wo: WorkOrder, key: SortKey): string => {
      switch (key) {
        case 'no': return fileNo(wo);
        case 'customer': return fileCustomer(wo);
        case 'project': return fileTitle(wo);
        case 'manager': return managerName(wo);
        case 'status': return String(WO_STATUSES_ALL.indexOf(wo.status)).padStart(2, '0');
        case 'order': return orderDay(wo) || '9999';
        default: return wo.dueDate || '9999';
      }
    };
    const cmp = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true });
    const levels = setup.sorts.filter((x): x is SortLevel => !!x);
    return rows
      .filter((wo) => !s || [fileNo(wo), wo.no, fileCustomer(wo), fileTitle(wo), wo.contact, wo.specSummary, managerName(wo), repName(wo), itemText(wo)].some((v) => (v ?? '').toLowerCase().includes(s)))
      .filter((wo) => !f.fav || favs.has(wo.id))
      .filter((wo) => !f.customer || fileCustomer(wo) === f.customer)
      .filter((wo) => !f.rep || wo.representativeId === f.rep)
      .filter((wo) => !f.manager || wo.managerId === f.manager)
      .filter((wo) => !f.item || (wo.itemNames ?? []).includes(f.item))
      .filter((wo) => !f.orderFrom || (orderDay(wo) && orderDay(wo) >= f.orderFrom))
      .filter((wo) => !f.orderTo || (orderDay(wo) && orderDay(wo) <= f.orderTo))
      .filter((wo) => !f.dueFrom || (wo.dueDate && wo.dueDate >= f.dueFrom))
      .filter((wo) => !f.dueTo || (wo.dueDate && wo.dueDate <= f.dueTo))
      .filter((wo) => f.statuses.includes(wo.status))
      .sort((a, b) => {
        for (const g of groups) {
          const c = cmp(groupSortValue(a, g), groupSortValue(b, g));
          if (c) return c;
        }
        for (const l of levels) {
          const c = l.dir * cmp(value(a, l.key), value(b, l.key));
          if (c) return c;
        }
        return a.no.localeCompare(b.no);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, setup, favs, byId, view]);

  const headerSort = (key: SortKey) =>
    setSetup((s) => {
      const first = s.sorts[0];
      return { ...s, sorts: [first && first.key === key ? { key, dir: (first.dir * -1) as 1 | -1 } : { key, dir: 1 }, null] };
    });
  const pickView = (v: ViewMode) => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const toggleFav = (id: string) =>
    setFavs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      localStorage.setItem(favKey(user?.id ?? ''), JSON.stringify([...next]));
      return next;
    });
  const openPanel = () => {
    setDraft(setup);
    setPanel(true);
  };
  const apply = () => {
    setSetup(draft);
    setPanel(false);
  };
  const clearFilters = () => {
    const cleared = { ...setup, filters: { ...NO_FILTERS, statuses: [...WO_STATUSES_ALL] } };
    setSetup(cleared);
    setDraft(cleared);
    setPanel(false);
  };
  const setFilter = (patch: Partial<Filters>) => setDraft((d) => ({ ...d, filters: { ...d.filters, ...patch } }));
  const toggleStatus = (s: WorkOrderStatus) =>
    setFilter({ statuses: draft.filters.statuses.includes(s) ? draft.filters.statuses.filter((x) => x !== s) : [...draft.filters.statuses, s] });
  const setGroup = (i: 0 | 1, g: GroupKey) => setDraft((d) => ({ ...d, groups: (i === 0 ? [g, g ? d.groups[1] : ''] : [d.groups[0], g]) as Setup['groups'] }));
  const setSortLevel = (i: 0 | 1, level: SortLevel | null) => setDraft((d) => ({ ...d, sorts: (i === 0 ? [level, d.sorts[1]] : [d.sorts[0], level]) as Setup['sorts'] }));

  const open = (wo: WorkOrder) => nav(`/workorders/dossier/${wo.id}`);

  const startCreate = () => {
    setForm(EMPTY_FORM);
    setCreating(true);
  };
  const submitCreate = async () => {
    if (!form.customer.trim() || !form.project.trim() || saving) return;
    setSaving(true);
    try {
      const wo = await createWorkOrder(
        {
          customer: form.customer,
          accountId: form.accountId,
          project: form.project,
          contact: form.contact,
          dueDate: form.dueDate,
          quantity: Number(form.quantity) || 0,
          specSummary: form.specSummary,
          managerId: form.managerId,
          representativeId: form.representativeId,
          item: form.item,
        },
        user?.id ?? '',
      );
      setCreating(false);
      toast(t(`Dossier ${wo.no} créé.`, `File ${wo.no} created.`), 'ok');
      nav(`/workorders/dossier/${wo.id}`);
    } catch {
      toast(t('Création impossible.', 'Could not create the file.'), 'err');
    } finally {
      setSaving(false);
    }
  };

  const heads: { key: SortKey; label: string }[] = [
    { key: 'no', label: t('Dossier #', 'File #') },
    { key: 'customer', label: t('Client', 'Client') },
    { key: 'project', label: t('Description', 'Description') },
    { key: 'manager', label: t('Chargé de projet', 'Project manager') },
    { key: 'due', label: t('Livraison', 'Delivery') },
    { key: 'status', label: t('Statut', 'Status') },
  ];
  const sortFirst = setup.sorts[0];

  const showNc = can('nc.access');
  const ncCell = (wo: WorkOrder) => {
    const mine = reports.filter((n) => n.workOrderId === wo.id);
    if (!mine.length) return <span className="faint">—</span>;
    const cost = mine.reduce((s, n) => s + n.cost, 0);
    return (
      <span className={mine.some((n) => n.status !== 'closed') ? 'pf-nc is-open' : 'pf-nc'}>
        <b>{mine.length}</b>{cost > 0 && ` · ${fmtMoney(cost)}`}
      </span>
    );
  };

  const rowFor = (wo: WorkOrder) => (
    <tr key={wo.id} onClick={() => open(wo)}>
      <td>
        <span className="pf-no-cell">
          <button
            type="button"
            className={`pf-star ${favs.has(wo.id) ? 'on' : ''}`}
            aria-pressed={favs.has(wo.id)}
            aria-label={favs.has(wo.id) ? t('Retirer des favoris', 'Remove from favourites') : t('Ajouter aux favoris', 'Add to favourites')}
            onClick={(e) => {
              e.stopPropagation();
              toggleFav(wo.id);
            }}
          >
            <Star size={14} aria-hidden="true" />
          </button>
          <Link className="pf-link" to={`/workorders/dossier/${wo.id}`} onClick={(e) => e.stopPropagation()}>
            {fileNo(wo)}
          </Link>
        </span>
      </td>
      <td>{fileCustomer(wo)}</td>
      <td>{fileTitle(wo) || <span className="faint">{t('Sans titre', 'Untitled')}</span>}</td>
      <td>{managerName(wo) || <span className="faint">{t('Non assigné', 'Unassigned')}</span>}</td>
      <td>
        <DueDate wo={wo} />
      </td>
      <td>
        <WoStatusBadge status={wo.status} />
      </td>
      {showNc && <td>{ncCell(wo)}</td>}
    </tr>
  );

  // Body of the table: group header rows (two levels) between the lines.
  const body: ReactElement[] = [];
  if (groups.length) {
    const counts = new Map<string, number>();
    for (const wo of shown) {
      for (let i = 0; i < groups.length; i++) {
        const k = groups.slice(0, i + 1).map((g) => groupLabel(wo, g)).join('\u0001');
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
    let last: string[] = [];
    for (const wo of shown) {
      const labels = groups.map((g) => groupLabel(wo, g));
      for (let i = 0; i < groups.length; i++) {
        if (last[i] !== labels[i] || labels.slice(0, i).some((l, k) => l !== last[k])) {
          const k = labels.slice(0, i + 1).join('\u0001');
          body.push(
            <tr key={`g${i}-${k}`} className={`pf-group pf-group-${i}`}>
              <td colSpan={showNc ? 7 : 6}>
                <span>{labels[i]}</span> <em>({counts.get(k)})</em>
              </td>
            </tr>,
          );
        }
      }
      last = labels;
      body.push(rowFor(wo));
    }
  } else {
    for (const wo of shown) body.push(rowFor(wo));
  }

  const sortSelect = (i: 0 | 1) => {
    const level = draft.sorts[i];
    return (
      <div className="pf-sort-row">
        <span className="pf-sort-n">{i + 1}</span>
        <select
          className="select"
          aria-label={t(`Trier par, niveau ${i + 1}`, `Sort by, level ${i + 1}`)}
          value={level?.key ?? ''}
          onChange={(e) => setSortLevel(i, e.target.value ? { key: e.target.value as SortKey, dir: level?.dir ?? 1 } : null)}
        >
          <option value="" />
          {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
            <option key={k} value={k}>
              {t(SORT_LABEL[k][0], SORT_LABEL[k][1])}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="pf-icon-btn"
          disabled={!level}
          aria-label={level?.dir === -1 ? t('Ordre décroissant', 'Descending') : t('Ordre croissant', 'Ascending')}
          title={level?.dir === -1 ? t('Décroissant', 'Descending') : t('Croissant', 'Ascending')}
          onClick={() => level && setSortLevel(i, { ...level, dir: (level.dir * -1) as 1 | -1 })}
        >
          {level?.dir === -1 ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowUp size={16} aria-hidden="true" />}
        </button>
        <button type="button" className="pf-icon-btn" disabled={!level} aria-label={t('Retirer ce tri', 'Remove this sort')} onClick={() => setSortLevel(i, null)}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    );
  };

  const attrSelect = (label: string, value: string, onChange: (v: string) => void, options: { id: string; name: string }[]) => (
    <label>
      <span>{label}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Page wide>
      <PageHeader eyebrow={t('Production', 'Production')} title={t('Dossier de production', 'Production file')} />

      <div className="pf-toolbar">
        <div className="pf-left">
          <span className="pf-count">
            {t(`${fmtNum(shown.length)} ${shown.length > 1 ? 'fiches' : 'fiche'} sur ${fmtNum(rows.length)}`, `${fmtNum(shown.length)} ${shown.length > 1 ? 'files' : 'file'} of ${fmtNum(rows.length)}`)}
          </span>
          <div className="pf-search">
            <Search size={15} aria-hidden="true" />
            <input type="text" aria-label={t('Rechercher', 'Search')} placeholder={t('Recherche…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
            {q && (
              <button type="button" className="pf-clear" aria-label={t('Effacer la recherche', 'Clear search')} onClick={() => setQ('')}>
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <div className="pf-right">
          <div className="pl-views" role="group" aria-label={t('Affichage', 'View')}>
            <button type="button" className={view === 'table' ? 'on' : ''} aria-pressed={view === 'table'} onClick={() => pickView('table')} title={t('Tableau', 'Table')}>
              <Rows3 size={14} aria-hidden="true" /> {t('Tableau', 'Table')}
            </button>
            <button type="button" className={view === 'cards' ? 'on' : ''} aria-pressed={view === 'cards'} onClick={() => pickView('cards')} title={t('Cartes', 'Cards')}>
              <LayoutGrid size={14} aria-hidden="true" /> {t('Cartes', 'Cards')}
            </button>
          </div>
          <button type="button" className={`btn pf-filter-btn ${panel || activeCount ? 'is-on' : ''}`} aria-expanded={panel} onClick={openPanel}>
            {t('Filtres', 'Filters')}
            {activeCount > 0 && <span> ({activeCount})</span>}
            <ListFilter size={15} aria-hidden="true" />
          </button>
          {canCreate && (
            <button type="button" className="btn btn-primary" onClick={startCreate}>
              <Plus size={16} aria-hidden="true" /> {t('Créer un dossier', 'Create a file')}
            </button>
          )}
        </div>
      </div>

      {shown.length && view === 'table' ? (
        <div className="pf-table-wrap">
          <table className="pf-table">
            <thead>
              <tr>
                {heads.map((h) => (
                  <th key={h.key} aria-sort={sortFirst?.key === h.key ? (sortFirst.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" onClick={() => headerSort(h.key)}>
                      {h.label}
                      {sortFirst?.key === h.key && (sortFirst.dir === 1 ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />)}
                    </button>
                  </th>
                ))}
                {showNc && <th>{t('Non-conformités', 'Nonconformities')}</th>}
              </tr>
            </thead>
            <tbody>
              {body.map((row) => (
                <Fragment key={row.key}>{row}</Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : shown.length ? (
        <div className="pf-grid">
          {shown.map((wo) => {
            const manager = wo.managerId ? byId.get(wo.managerId) : undefined;
            return (
              <article key={wo.id} className="card pf-card" role="button" tabIndex={0} onClick={() => open(wo)} onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && open(wo)}>
                <header className="pf-head">
                  <span className="mono pf-no">{fileNo(wo)}</span>
                  <WoStatusBadge status={wo.status} />
                </header>
                <h3 className="pf-title">{fileTitle(wo) || t('Sans titre', 'Untitled')}</h3>
                <div className="muted small">{[fileCustomer(wo), wo.contact].filter(Boolean).join(' · ')}</div>
                {wo.specSummary && <p className="pf-spec small">{wo.specSummary}</p>}
                <dl className="pf-facts small">
                  <dt>{t('Quantité', 'Quantity')}</dt>
                  <dd>{fmtNum(wo.quantity)}</dd>
                  <dt>{t('Échéance', 'Due')}</dt>
                  <dd>
                    <DueDate wo={wo} />
                  </dd>
                  <dt>{t('Responsable', 'Manager')}</dt>
                  <dd>
                    <span className="row" style={{ gap: 6 }}>
                      <Avatar user={manager} size={20} />
                      {manager?.displayName ?? <span className="faint">{t('Non assigné', 'Unassigned')}</span>}
                    </span>
                  </dd>
                </dl>
                <ProgressBar tasks={wo.tasks} compact />
                <div className="pf-actions">
                  <span className="pf-open">
                    <FileText size={14} aria-hidden="true" /> {t('Ouvrir le dossier', 'Open the file')}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      nav(`/workorders/${wo.id}`);
                    }}
                  >
                    <ClipboardList size={14} aria-hidden="true" /> {t('Projet', 'Project')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <Empty
            icon={<FolderOpen size={36} />}
            title={loading ? t('Chargement…', 'Loading…') : rows.length ? t('Aucune fiche ne correspond', 'No file matches') : t('Aucun dossier de production', 'No production file')}
          />
        </div>
      )}

      {panel && (
        <>
          <div className="pf-scrim" onClick={() => setPanel(false)} aria-hidden="true" />
          <aside className="pf-panel" role="dialog" aria-modal="true" aria-label={t('Filtres', 'Filters')}>
            <header className="pf-panel-head">
              <span>
                {t('Filtres', 'Filters')} <ListFilter size={16} aria-hidden="true" />
              </span>
              <button type="button" aria-label={t('Fermer', 'Close')} onClick={() => setPanel(false)}>
                <X size={20} aria-hidden="true" />
              </button>
            </header>

            <div className="pf-panel-body">
              <h3>{t('État', 'State')}</h3>
              <label className="pf-check">
                <input type="checkbox" checked={draft.filters.fav} onChange={(e) => setFilter({ fav: e.target.checked })} /> {t('Favoris', 'Favourites')}
              </label>

              <h3>{t('Attributs', 'Attributes')}</h3>
              <div className="pf-attr">
                {attrSelect(t('Client', 'Client'), draft.filters.customer, (v) => setFilter({ customer: v }), choices.customers.map((c) => ({ id: c, name: c })))}
                {attrSelect(t('Représentant', 'Representative'), draft.filters.rep, (v) => setFilter({ rep: v }), choices.reps)}
                {attrSelect(t('Chargé projet', 'Project mgr'), draft.filters.manager, (v) => setFilter({ manager: v }), choices.managers)}
                {attrSelect(t('Item', 'Item'), draft.filters.item, (v) => setFilter({ item: v }), choices.items.map((c) => ({ id: c, name: c })))}
              </div>

              <h3>{t('Dates', 'Dates')}</h3>
              <div className="pf-dates">
                <span className="pf-dates-l">{t('Commande', 'Order')}</span>
                <label>
                  <span>{t('Du', 'From')}</span>
                  <input className="input" type="date" value={draft.filters.orderFrom} max={draft.filters.orderTo || undefined} onChange={(e) => setFilter({ orderFrom: e.target.value })} />
                </label>
                <label>
                  <span>{t('Au', 'To')}</span>
                  <input className="input" type="date" value={draft.filters.orderTo} min={draft.filters.orderFrom || undefined} onChange={(e) => setFilter({ orderTo: e.target.value })} />
                </label>
                <span className="pf-dates-l">{t('Livraison', 'Delivery')}</span>
                <label>
                  <span>{t('Du', 'From')}</span>
                  <input className="input" type="date" value={draft.filters.dueFrom} max={draft.filters.dueTo || undefined} onChange={(e) => setFilter({ dueFrom: e.target.value })} />
                </label>
                <label>
                  <span>{t('Au', 'To')}</span>
                  <input className="input" type="date" value={draft.filters.dueTo} min={draft.filters.dueFrom || undefined} onChange={(e) => setFilter({ dueTo: e.target.value })} />
                </label>
              </div>

              <h3>{t('Statuts', 'Statuses')}</h3>
              <div className="pf-statuses">
                {WO_STATUSES_ALL.map((s) => (
                  <label key={s} className="pf-check">
                    <input type="checkbox" checked={draft.filters.statuses.includes(s)} onChange={() => toggleStatus(s)} /> {t(WO_STATUS_LABEL[s])}
                  </label>
                ))}
              </div>

              <h3>{t('Grouper par', 'Group by')}</h3>
              <div className="pf-group-by">
                {([0, 1] as const).map((i) => (
                  <select
                    key={i}
                    className="select"
                    aria-label={t(`Grouper par, niveau ${i + 1}`, `Group by, level ${i + 1}`)}
                    value={draft.groups[i]}
                    disabled={i === 1 && !draft.groups[0]}
                    onChange={(e) => setGroup(i, e.target.value as GroupKey)}
                  >
                    <option value="" />
                    {(Object.keys(GROUP_LABEL) as Exclude<GroupKey, ''>[])
                      .filter((k) => k !== draft.groups[i === 0 ? 1 : 0])
                      .map((k) => (
                        <option key={k} value={k}>
                          {t(GROUP_LABEL[k][0], GROUP_LABEL[k][1])}
                        </option>
                      ))}
                  </select>
                ))}
                {view === 'cards' && <p className="faint small">{t('Le regroupement s’applique à l’affichage Tableau.', 'Grouping applies to the Table view.')}</p>}
              </div>

              <h3>{t('Trier par', 'Sort by')}</h3>
              <div className="pf-sorts">
                {sortSelect(0)}
                {sortSelect(1)}
              </div>
            </div>

            <footer className="pf-panel-foot">
              <button type="button" className="btn pf-danger" onClick={clearFilters}>
                {t('Effacer filtres', 'Clear filters')}
              </button>
              <button type="button" className="btn" onClick={apply}>
                {t('Appliquer', 'Apply')}
              </button>
            </footer>
          </aside>
        </>
      )}

      <Modal
        open={creating}
        onClose={() => !saving && setCreating(false)}
        title={t('Créer un dossier', 'Create a file')}
        footer={
          <>
            <button type="button" className="btn" disabled={saving} onClick={() => setCreating(false)}>
              {t('Annuler', 'Cancel')}
            </button>
            <button type="button" className="btn btn-primary" disabled={saving || !form.customer.trim() || !form.project.trim()} onClick={() => void submitCreate()}>
              {saving ? t('Création…', 'Creating…') : t('Créer le dossier', 'Create the file')}
            </button>
          </>
        }
      >
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submitCreate();
          }}
        >
          <label>
            <span>{t('Client', 'Client')} *</span>
            <ClientPicker
              className="input"
              value={form.customer}
              editable
              autoFocus
              placeholder={t('Chercher un client (Imago ou Business Central)', 'Search a client (Imago or Business Central)')}
              ariaLabel={t('Client', 'Client')}
              selectedId={form.accountId}
              onText={(v) => setForm({ ...form, customer: v, accountId: undefined })}
              onPick={(c) => setForm((f) => ({ ...f, customer: c.name, accountId: c.id, contact: c.contacts[0]?.name ?? f.contact }))}
            />
          </label>
          <label>
            <span>{t('Description du projet', 'Project description')} *</span>
            <input className="input" value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })} />
          </label>
          <label>
            <span>{t('Contact', 'Contact')}</span>
            <input className="input" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
          </label>
          <label>
            <span>{t('Item', 'Item')}</span>
            <input className="input" list="pf-items" value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} />
            <datalist id="pf-items">
              {choices.items.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            <span>{t('Chargé de projet', 'Project manager')}</span>
            <select className="select" value={form.managerId} onChange={(e) => setForm({ ...form, managerId: e.target.value })}>
              <option value="">{t('Non assigné', 'Unassigned')}</option>
              {eligibleManagers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t('Représentant', 'Representative')}</span>
            <select className="select" value={form.representativeId} onChange={(e) => setForm({ ...form, representativeId: e.target.value })}>
              <option value="" />
              {active.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t('Livraison', 'Delivery')}</span>
            <input className="input" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </label>
          <label>
            <span>{t('Quantité', 'Quantity')}</span>
            <input className="input" type="number" min={0} inputMode="numeric" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          </label>
          <label className="pf-form-wide">
            <span>{t('Résumé du produit', 'Product summary')}</span>
            <textarea className="textarea" rows={3} value={form.specSummary} onChange={(e) => setForm({ ...form, specSummary: e.target.value })} />
          </label>
          <p className="faint small pf-form-wide">{t('Le numéro WO- est attribué à la création. Le docket s’ouvre ensuite pour le compléter.', 'The WO- number is assigned on creation. The docket then opens so you can complete it.')}</p>
        </form>
      </Modal>
    </Page>
  );
}
