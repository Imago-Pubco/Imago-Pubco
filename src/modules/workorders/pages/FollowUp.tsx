import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Filter, FolderOpen, LayoutGrid, List, Pencil, Table2, RefreshCw, Search, X } from 'lucide-react';
import { useCollection } from '@/data/db';
import { ensureEstimatingSeeded, estClients, estimates, materials } from '@/modules/estimating/stores';
import { useEstSettings } from '@/modules/estimating/ui';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { ColumnMenu } from '@/components/ColumnMenu';
import { Empty, PageHeader, useToast } from '@/components/ui';
import { useUsers, WoStatusBadge } from '../ui';
import { workOrders } from '../stores';
import { WO_STATUS_LABEL, isOverdue, isOpen, type WorkOrder, type WorkOrderStatus } from '../types';
import { StepsPopover } from '../StepsPopover';
import { ProgressBar } from '../FileProgress';
import { estimateFile, hhmm, itemOfOrder, progressOf, stepsOf, type EstimateFile } from '../fromEstimate';
import { MATRIX_COLUMNS, matrixOf, phaseOf } from '../stepMatrix';
import { fileCustomer, fileNo, fileTitle } from './ProductionFiles';

const PAGE_SIZE = 25;
const VIEW_KEY = 'imago:fu:view';

type ColKey = 'no' | 'customer' | 'title' | 'manager' | 'due' | 'step' | 'progress';
const COLS: { key: ColKey; fr: string; en: string }[] = [
  { key: 'no', fr: 'Dossier', en: 'File' },
  { key: 'customer', fr: 'Client', en: 'Client' },
  { key: 'title', fr: 'Titre', en: 'Title' },
  { key: 'manager', fr: 'Chargé de projet', en: 'Project manager' },
  { key: 'due', fr: 'Date de livraison', en: 'Delivery date' },
  { key: 'step', fr: 'Étape en cours', en: 'Current step' },
  { key: 'progress', fr: 'Progression', en: 'Progress' },
];
const PROGRESS_ORDER = ['0 %', '1–49 %', '50–99 %', '100 %', '—'];

/** What the tracking list shows by default: the files still in the shop. */
const OPEN_STATUSES: WorkOrderStatus[] = ['new', 'planned', 'in_progress', 'hold'];
const ALL_STATUSES: WorkOrderStatus[] = ['new', 'planned', 'in_progress', 'hold', 'done', 'shipped', 'cancelled'];

interface Filters {
  statuses: WorkOrderStatus[];
  customer: string;
  manager: string;
  dueFrom: string;
  dueTo: string;
  lateOnly: boolean;
}
const DEFAULT_FILTERS: Filters = { statuses: OPEN_STATUSES, customer: '', manager: '', dueFrom: '', dueTo: '', lateOnly: false };

/**
 * Tracking list ("Liste de suivi"): one line per production file, grouped by delivery day — file, client, title, project
 * manager, delivery date (red when late) and the step in progress. The pencil goes to the linked production file.
 */
export function FollowUp() {
  const { t, fmtNum } = useI18n();
  const toast = useToast();
  const { rows, loading, reload } = useCollection(workOrders);
  const { byId } = useUsers();
  // The estimates the shown files were built from: their operations give each file's planned time.
  const { rows: ests } = useCollection(estimates);
  const { rows: mats } = useCollection(materials);
  const { rows: clients } = useCollection(estClients);
  const settings = useEstSettings();
  useEffect(() => {
    void ensureEstimatingSeeded();
  }, []);
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filters>(DEFAULT_FILTERS);
  const [panel, setPanel] = useState(false);
  // Header filters: for a column, the values that stay (no entry = every value).
  const [colF, setColF] = useState<Partial<Record<ColKey, Set<string>>>>({});
  const [colMenu, setColMenu] = useState<{ col: ColKey; anchor: HTMLElement } | null>(null);
  const [page, setPage] = useState(1);
  // Table or one card per file; the choice is remembered on this computer.
  const [view, setViewState] = useState<'list' | 'cards' | 'matrix'>(() => {
    const v = localStorage.getItem(VIEW_KEY);
    return v === 'cards' || v === 'list' ? v : 'matrix';
  });
  const setView = (v: 'list' | 'cards' | 'matrix') => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  // The steps window of one file, open next to its pencil.
  const [steps, setSteps] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  const managerName = (wo: WorkOrder) => (wo.managerId ? (byId.get(wo.managerId)?.displayName ?? '') : '');
  /** The step in progress: the task being worked on, else the next one to do; with no task, the status of the file. */
  const stepOf = (wo: WorkOrder): string => {
    const doing = wo.tasks.find((x) => x.status === 'doing') ?? wo.tasks.find((x) => x.status === 'blocked') ?? wo.tasks.find((x) => x.status === 'todo');
    if (doing) return doing.title;
    if (wo.tasks.length && wo.tasks.every((x) => x.status === 'done')) return t('Terminé', 'Done');
    return t(WO_STATUS_LABEL[wo.status].fr, WO_STATUS_LABEL[wo.status].en);
  };

  // A click outside, or Escape, closes the filter panel.
  useEffect(() => {
    if (!panel) return;
    const away = (e: MouseEvent) => {
      const n = e.target as Node;
      if (panelRef.current?.contains(n) || btnRef.current?.contains(n)) return;
      setPanel(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setPanel(false);
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key);
    };
  }, [panel]);

  const choices = useMemo(
    () => ({
      customers: [...new Set(rows.map(fileCustomer).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
      managers: [...new Set(rows.map((r) => (r.managerId ? (byId.get(r.managerId)?.displayName ?? '') : '')).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    }),
    [rows, byId],
  );

  // Only the files of the page on screen are read (an estimate is read once, even for several files).
  const fileOf = useMemo(() => {
    const cache = new Map<string, EstimateFile | null>();
    return (wo: WorkOrder): EstimateFile | null => {
      if (!wo.estimateId) return null;
      if (!cache.has(wo.estimateId)) {
        const e = ests.find((x) => x.id === wo.estimateId);
        cache.set(wo.estimateId, e ? estimateFile(e, { materials: mats, settings, clients }) : null);
      }
      return cache.get(wo.estimateId) ?? null;
    };
  }, [ests, mats, settings, clients]);
  const progressFor = (wo: WorkOrder) => progressOf(stepsOf(wo, fileOf(wo)).steps);

  /** The columns of the table that can be filtered from their header. */
  const valueOf = (col: ColKey, wo: WorkOrder): string => {
    switch (col) {
      case 'no': return fileNo(wo);
      case 'customer': return fileCustomer(wo);
      case 'title': return fileTitle(wo);
      case 'manager': return managerName(wo) || '—';
      case 'due': return wo.dueDate || '—';
      case 'step': return stepOf(wo);
      case 'progress': {
        const p = wo.status === 'done' || wo.status === 'shipped' ? 100 : progressFor(wo).total ? progressFor(wo).pct : -1;
        return p < 0 ? '—' : p === 0 ? '0 %' : p < 50 ? '1–49 %' : p < 100 ? '50–99 %' : '100 %';
      }
    }
  };
  /** The files that pass the search and the Filtres panel (not the headers): what a header's list is built from. */
  const baseRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((wo) => {
      if (!f.statuses.includes(wo.status)) return false;
      if (f.customer && fileCustomer(wo) !== f.customer) return false;
      if (f.manager && managerName(wo) !== f.manager) return false;
      if (f.dueFrom && (!wo.dueDate || wo.dueDate < f.dueFrom)) return false;
      if (f.dueTo && (!wo.dueDate || wo.dueDate > f.dueTo)) return false;
      if (f.lateOnly && !isOverdue(wo)) return false;
      if (!s) return true;
      return [fileNo(wo), fileCustomer(wo), fileTitle(wo), managerName(wo), stepOf(wo)].some((x) => x.toLowerCase().includes(s));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, f, byId]);
  const passes = (wo: WorkOrder, except?: ColKey) => (Object.keys(colF) as ColKey[]).every((c) => c === except || !colF[c] || colF[c]!.has(valueOf(c, wo)));

  const shown = useMemo(
    () =>
      baseRows
        .filter((wo) => passes(wo))
        // Files without a delivery date go last; the tracking view groups the files by client first.
        .sort((a, b) => (view === 'matrix' ? fileCustomer(a).localeCompare(fileCustomer(b)) : 0) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || fileNo(a).localeCompare(fileNo(b))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseRows, colF, fileOf, view],
  );

  /** The tracking bars: where each kind of work stands for every shown file. */
  const mxCells = useMemo(() => {
    const m = new Map<string, ReturnType<typeof matrixOf>>();
    if (view !== 'matrix') return m;
    for (const wo of shown) {
      const file = fileOf(wo);
      m.set(wo.id, matrixOf(wo, stepsOf(wo, file).steps, file ? itemOfOrder(file, wo) : undefined));
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, shown, fileOf]);

  // The tracking view is grouped by client; a client's bars can be folded.
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const toggleFold = (c: string) => setFolded((x) => { const n = new Set(x); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  useEffect(() => setPage(1), [q, f, colF]);
  const slice = shown.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);
  // The page is grouped by delivery day; a day that continues on the next page starts again there.
  const clientGroups = useMemo(() => {
    const out: { client: string; items: WorkOrder[] }[] = [];
    for (const wo of slice) {
      const c = fileCustomer(wo) || '—';
      const last = out[out.length - 1];
      if (last && last.client === c) last.items.push(wo);
      else out.push({ client: c, items: [wo] });
    }
    return out;
  }, [slice]);
  const groups = useMemo(() => {
    const out: { day: string; items: WorkOrder[] }[] = [];
    for (const wo of slice) {
      const last = out[out.length - 1];
      if (last && last.day === wo.dueDate) last.items.push(wo);
      else out.push({ day: wo.dueDate, items: [wo] });
    }
    return out;
  }, [slice]);


  const colActive = Object.keys(colF).length > 0;
  const active = colActive || f.customer || f.manager || f.dueFrom || f.dueTo || f.lateOnly || f.statuses.length !== OPEN_STATUSES.length || f.statuses.some((s) => !OPEN_STATUSES.includes(s));
  const toggleStatus = (s: WorkOrderStatus) => setF((x) => ({ ...x, statuses: x.statuses.includes(s) ? x.statuses.filter((y) => y !== s) : [...x.statuses, s] }));
  const pageButtons = (() => {
    const from = Math.max(1, Math.min(cur - 1, pages - 2));
    return Array.from({ length: Math.min(3, pages) }, (_, i) => from + i);
  })();

  return (
    <Page wide>
      <PageHeader eyebrow={t('Production', 'Production')} title={t('Liste de suivi', 'Follow-up list')} />

      <div className="fu-bar">
        <div className="fu-left">
          <span className="pf-count">
            {t(`${fmtNum(shown.length)} ${shown.length > 1 ? 'fiches' : 'fiche'} sur ${fmtNum(rows.length)}`, `${fmtNum(shown.length)} ${shown.length > 1 ? 'files' : 'file'} of ${fmtNum(rows.length)}`)}
          </span>
          <div className="fu-search">
            <Search size={15} aria-hidden="true" />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Recherche…', 'Search…')} aria-label={t('Rechercher', 'Search')} />
            {q && (
              <button type="button" className="fu-clear" onClick={() => setQ('')} aria-label={t('Effacer la recherche', 'Clear the search')}>
                <X size={14} />
              </button>
            )}
          </div>
        </div>
        <div className="fu-actions">
          <div className="fu-views" role="group" aria-label={t('Affichage', 'View')}>
            <button type="button" className={view === 'matrix' ? 'is-on' : ''} aria-pressed={view === 'matrix'} title={t('Suivi des projets : une colonne par type de travail', 'Project tracking: one column per kind of work')} onClick={() => setView('matrix')}>
              <Table2 size={15} aria-hidden="true" /> {t('Suivi', 'Tracking')}
            </button>
            <button type="button" className={view === 'list' ? 'is-on' : ''} aria-pressed={view === 'list'} title={t('Vue liste', 'List view')} onClick={() => setView('list')}>
              <List size={15} aria-hidden="true" /> {t('Liste', 'List')}
            </button>
            <button type="button" className={view === 'cards' ? 'is-on' : ''} aria-pressed={view === 'cards'} title={t('Vue cartes', 'Cards view')} onClick={() => setView('cards')}>
              <LayoutGrid size={15} aria-hidden="true" /> {t('Cartes', 'Cards')}
            </button>
          </div>
          <div className="fu-filter-wrap">
            <button ref={btnRef} type="button" className={`btn ${active ? 'fu-on' : ''}`} aria-expanded={panel} onClick={() => setPanel((o) => !o)}>
              {t('Filtres', 'Filters')} <Filter size={15} aria-hidden="true" />
            </button>
            {panel && (
              <div ref={panelRef} className="fu-panel" role="dialog" aria-label={t('Filtres', 'Filters')}>
                <fieldset className="fu-set">
                  <legend>{t('Statut', 'Status')}</legend>
                  {ALL_STATUSES.map((s) => (
                    <label key={s} className="check">
                      <input type="checkbox" checked={f.statuses.includes(s)} onChange={() => toggleStatus(s)} /> {t(WO_STATUS_LABEL[s].fr, WO_STATUS_LABEL[s].en)}
                    </label>
                  ))}
                </fieldset>
                <label className="field">
                  <span>{t('Client', 'Client')}</span>
                  <select className="select" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })}>
                    <option value="">{t('Tous', 'All')}</option>
                    {choices.customers.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>{t('Chargé de projet', 'Project manager')}</span>
                  <select className="select" value={f.manager} onChange={(e) => setF({ ...f, manager: e.target.value })}>
                    <option value="">{t('Tous', 'All')}</option>
                    {choices.managers.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <div className="fu-dates">
                  <label className="field">
                    <span>{t('Livraison du', 'Delivery from')}</span>
                    <input className="input" type="date" value={f.dueFrom} onChange={(e) => setF({ ...f, dueFrom: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>{t('au', 'to')}</span>
                    <input className="input" type="date" value={f.dueTo} onChange={(e) => setF({ ...f, dueTo: e.target.value })} />
                  </label>
                </div>
                <label className="check">
                  <input type="checkbox" checked={f.lateOnly} onChange={(e) => setF({ ...f, lateOnly: e.target.checked })} /> {t('En retard seulement', 'Late only')}
                </label>
                <div className="fu-panel-foot">
                  <button type="button" className="btn btn-sm" onClick={() => { setF(DEFAULT_FILTERS); setColF({}); }}>{t('Réinitialiser', 'Reset')}</button>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => setPanel(false)}>{t('Fermer', 'Close')}</button>
                </div>
              </div>
            )}
          </div>
          <button type="button" className="btn btn-primary" onClick={() => { reload(); toast(t('Liste mise à jour', 'List refreshed')); }}>
            <RefreshCw size={15} aria-hidden="true" /> {t('Rafraîchir', 'Refresh')}
          </button>
        </div>
      </div>

      {loading ? (
        <p className="muted">{t('Chargement…', 'Loading…')}</p>
      ) : !rows.length ? (
        <Empty icon={<FolderOpen size={28} />} title={t('Aucun dossier de production', 'No production file')} />
      ) : (
        <>
          {view === 'matrix' ? (
            <div className="fu-mx-wrap">
              {!shown.length && (
                <p className="fu-none">
                  {t('Aucune fiche ne correspond.', 'No file matches.')}{' '}
                  <button type="button" className="fu-link" onClick={() => { setF(DEFAULT_FILTERS); setColF({}); setQ(''); }}>{t('Effacer la recherche et les filtres', 'Clear the search and the filters')}</button>
                </p>
              )}
              {clientGroups.map((g) => (
                <section key={g.client} className="fu-client">
                  <button type="button" className="fu-client-head" aria-expanded={!folded.has(g.client)} onClick={() => toggleFold(g.client)}>
                    {folded.has(g.client) ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                    <strong>{g.client}</strong>
                    <span className="fu-client-n">{t(`${g.items.length} projet${g.items.length > 1 ? 's' : ''}`, `${g.items.length} project${g.items.length > 1 ? 's' : ''}`)}</span>
                    {g.items.some((w) => isOverdue(w)) && <span className="fu-client-late">{t(`${g.items.filter((w) => isOverdue(w)).length} en retard`, `${g.items.filter((w) => isOverdue(w)).length} late`)}</span>}
                  </button>
                  {!folded.has(g.client) && g.items.map((wo) => {
                // One bar per project, with only the kinds of work this project has.
                const cells = mxCells.get(wo.id)!;
                const cols = MATRIX_COLUMNS.filter((c) => cells[c.key].state !== 'na');
                const ph = phaseOf(wo);
                const late = isOverdue(wo);
                const note = wo.notesLog?.length ? wo.notesLog[wo.notesLog.length - 1].text : wo.notes;
                return (
                  <table key={wo.id} className="fu-mx" style={{ minWidth: 830 + cols.length * 66 }}>
                    {/* The same widths in every bar, so the file, client, project and quantity line up from one project to the next. */}
                    <colgroup>
                      <col style={{ width: 110 }} /><col style={{ width: 240 }} /><col style={{ width: 84 }} />
                      {cols.map((c) => <col key={c.key} />)}
                      <col style={{ width: 104 }} /><col style={{ width: 112 }} /><col style={{ width: 220 }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="fu-mx-no">{t('Dossier', 'File')}</th>
                        <th className="fu-mx-proj">{t('Projet', 'Project')}</th>
                        <th>{t('Quantité', 'Quantity')}</th>
                        {cols.map((c) => <th key={c.key} className="fu-mx-step">{t(c.fr, c.en)}</th>)}
                        <th>{t('Livraison', 'Delivery')}</th>
                        <th>{t('État', 'Phase')}</th>
                        <th className="fu-mx-notes">{t('Notes', 'Notes')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="fu-mx-no"><Link className="fu-no" to={`/workorders/dossier/${wo.id}`}>{fileNo(wo)}</Link></td>
                        <td className="fu-mx-proj">{fileTitle(wo)}</td>
                        <td className="fu-mx-num">{wo.quantity ? fmtNum(wo.quantity) : '—'}</td>
                        {cols.map((c) => {
                          const cell = cells[c.key];
                          const label = { na: 'N/A', todo: t('À faire', 'To do'), doing: t('En cours', 'In progress'), done: t('Terminé', 'Done') }[cell.state];
                          return (
                            <td key={c.key} className={`fu-cell is-${cell.state}`}>
                              <button type="button" title={cell.items.join('\n')} aria-label={`${t(c.fr, c.en)} : ${label}`} onClick={(e) => { const a = e.currentTarget; setSteps(steps?.id === wo.id ? null : { id: wo.id, anchor: a }); }}>{label}</button>
                            </td>
                          );
                        })}
                        <td className={`fu-mx-num ${late ? 'fu-late' : ''}`}>{wo.dueDate || '—'}</td>
                        <td className={`fu-phase is-${ph.key}`}>{t(ph.fr, ph.en)}</td>
                        <td className="fu-mx-notes">{note}</td>
                      </tr>
                    </tbody>
                  </table>
                );
              })}
                </section>
              ))}
            </div>
          ) : view === 'cards' ? (
            <div className="fu-cards-wrap">
              {!shown.length && (
                <p className="fu-none">
                  {t('Aucune fiche ne correspond.', 'No file matches.')}{' '}
                  <button type="button" className="fu-link" onClick={() => { setF(DEFAULT_FILTERS); setColF({}); setQ(''); }}>{t('Effacer la recherche et les filtres', 'Clear the search and the filters')}</button>
                </p>
              )}
              {groups.map((g) => (
                <section key={g.day || 'none'} className="fu-cgroup">
                  <h3>{g.day || t('Sans date de livraison', 'No delivery date')}</h3>
                  <div className="fu-cards">
                    {g.items.map((wo) => {
                      const p = progressFor(wo);
                      const late = isOverdue(wo);
                      return (
                        <article key={wo.id} className={`fu-card ${late ? 'is-late' : ''}`}>
                          <header>
                            <Link className="fu-no" to={`/workorders/dossier/${wo.id}`}>{fileNo(wo)}</Link>
                            <WoStatusBadge status={wo.status} />
                          </header>
                          <h4>{fileTitle(wo) || '—'}</h4>
                          <p className="fu-ccust">{fileCustomer(wo) || '—'}</p>
                          <dl>
                            <div><dt>{t('Chargé de projet', 'Project manager')}</dt><dd>{managerName(wo) || <span className="faint">—</span>}</dd></div>
                            <div><dt>{t('Livraison', 'Delivery')}</dt><dd className={late ? 'fu-late' : ''}>{wo.dueDate || '—'}{late && <span className="sr-only"> {t('(en retard)', '(late)')}</span>}</dd></div>
                            <div><dt>{t('Étape en cours', 'Current step')}</dt><dd>{isOpen(wo) || wo.tasks.length ? stepOf(wo) : t(WO_STATUS_LABEL[wo.status].fr, WO_STATUS_LABEL[wo.status].en)}</dd></div>
                          </dl>
                          <footer>
                            <div className="fu-cprog">
                              {p.total ? <ProgressBar pct={wo.status === 'done' || wo.status === 'shipped' ? 100 : p.pct} late={late} label={p.byTime ? `${hhmm(p.doneH)} / ${hhmm(p.totalH)}` : `${p.done} / ${p.total}`} /> : <span className="faint">—</span>}
                            </div>
                            <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-haspopup="dialog" aria-expanded={steps?.id === wo.id} title={t('Voir les étapes du dossier', 'See the steps of the file')} aria-label={`${t('Voir les étapes du dossier', 'See the steps of the file')} ${fileNo(wo)}`} onClick={(e) => { const a = e.currentTarget; setSteps(steps?.id === wo.id ? null : { id: wo.id, anchor: a }); }}>
                              <Pencil size={16} />
                            </button>
                          </footer>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          ) : (
          <div className="pf-table-wrap">
            <table className="fu-table">
              <thead>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.key}>
                      <button type="button" className={`fu-th ${colF[c.key] ? 'is-on' : ''}`} aria-haspopup="dialog" aria-expanded={colMenu?.col === c.key} title={t('Filtrer cette colonne', 'Filter this column')} onClick={(e) => { const a = e.currentTarget; setColMenu(colMenu?.col === c.key ? null : { col: c.key, anchor: a }); }}>
                        {t(c.fr, c.en)}
                        {colF[c.key] ? <Filter size={12} aria-label={t('Filtre actif', 'Filter on')} /> : <ChevronDown size={13} aria-hidden="true" />}
                      </button>
                    </th>
                  ))}
                  <th aria-label={t('Étapes', 'Steps')} />
                </tr>
              </thead>
              <tbody>
                {!shown.length && (
                  <tr>
                    <td colSpan={8} className="fu-none">
                      {t('Aucune fiche ne correspond.', 'No file matches.')}{' '}
                      <button type="button" className="fu-link" onClick={() => { setF(DEFAULT_FILTERS); setColF({}); setQ(''); }}>{t('Effacer la recherche et les filtres', 'Clear the search and the filters')}</button>
                    </td>
                  </tr>
                )}
                {groups.map((g) => (
                  <Fragment key={g.day || 'none'}>
                    <tr className="fu-group"><td colSpan={8}>{g.day || t('Sans date de livraison', 'No delivery date')}</td></tr>
                    {g.items.map((wo) => (
                      <tr key={wo.id}>
                        <td><Link className="fu-no" to={`/workorders/dossier/${wo.id}`}>{fileNo(wo)}</Link></td>
                        <td>{fileCustomer(wo)}</td>
                        <td>{fileTitle(wo)}</td>
                        <td>{managerName(wo) || <span className="faint">—</span>}</td>
                        <td className={isOverdue(wo) ? 'fu-late' : ''}>
                          {wo.dueDate || '—'}
                          {isOverdue(wo) && <span className="sr-only"> {t('(en retard)', '(late)')}</span>}
                        </td>
                        <td>{isOpen(wo) || wo.tasks.length ? stepOf(wo) : t(WO_STATUS_LABEL[wo.status].fr, WO_STATUS_LABEL[wo.status].en)}</td>
                        <td className="fu-progcell">
                          {(() => {
                            const p = progressFor(wo);
                            return p.total ? <ProgressBar pct={wo.status === 'done' || wo.status === 'shipped' ? 100 : p.pct} late={isOverdue(wo)} label={p.byTime ? `${hhmm(p.doneH)} / ${hhmm(p.totalH)}` : `${p.done} / ${p.total}`} /> : <span className="faint">—</span>;
                          })()}
                        </td>
                        <td className="fu-edit">
                          <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-haspopup="dialog" aria-expanded={steps?.id === wo.id} title={t('Voir les étapes du dossier', 'See the steps of the file')} aria-label={`${t('Voir les étapes du dossier', 'See the steps of the file')} ${fileNo(wo)}`} onClick={(e) => { const a = e.currentTarget; setSteps(steps?.id === wo.id ? null : { id: wo.id, anchor: a }); }}>
                            <Pencil size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          )}

          {pages > 1 && (
            <nav className="fu-pager" aria-label={t('Pages', 'Pages')}>
              <button type="button" disabled={cur === 1} onClick={() => setPage(1)} aria-label={t('Première page', 'First page')}><ChevronsLeft size={16} /></button>
              <button type="button" disabled={cur === 1} onClick={() => setPage(cur - 1)} aria-label={t('Page précédente', 'Previous page')}><ChevronLeft size={16} /></button>
              {pageButtons.map((n) => (
                <button key={n} type="button" className={n === cur ? 'is-cur' : ''} aria-current={n === cur ? 'page' : undefined} onClick={() => setPage(n)}>{n}</button>
              ))}
              <button type="button" disabled={cur === pages} onClick={() => setPage(cur + 1)} aria-label={t('Page suivante', 'Next page')}><ChevronRight size={16} /></button>
              <button type="button" disabled={cur === pages} onClick={() => setPage(pages)} aria-label={t('Dernière page', 'Last page')}><ChevronsRight size={16} /></button>
            </nav>
          )}
        </>
      )}
      {colMenu && (() => {
        const col = colMenu.col;
        const counts = new Map<string, number>();
        for (const wo of baseRows) if (passes(wo, col)) counts.set(valueOf(col, wo), (counts.get(valueOf(col, wo)) ?? 0) + 1);
        const order = col === 'progress' ? PROGRESS_ORDER : undefined;
        const values = [...counts.keys()].sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : a === '—' ? 1 : b === '—' ? -1 : a.localeCompare(b, undefined, { numeric: true })));
        const cur = colF[col];
        return (
          <ColumnMenu
            anchor={colMenu.anchor}
            title={t(COLS.find((c) => c.key === col)!.fr, COLS.find((c) => c.key === col)!.en)}
            values={values}
            counts={counts}
            selected={cur}
            searchable={col !== 'progress'}
            onChange={(next) => setColF((m) => { const n = { ...m }; if (next && next.size < values.length) n[col] = next; else delete n[col]; return n; })}
            onClose={() => setColMenu(null)}
          />
        );
      })()}
      {steps && rows.find((r) => r.id === steps.id) && (
        <StepsPopover wo={rows.find((r) => r.id === steps.id)!} anchor={steps.anchor} fileNo={fileNo(rows.find((r) => r.id === steps.id)!)} onClose={() => setSteps(null)} />
      )}
    </Page>
  );
}
