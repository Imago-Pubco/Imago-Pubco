import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, SlidersHorizontal, Calculator, Trash2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Can, Empty, PageHeader, useToast } from '@/components/ui';
import { Stages } from '@/components/Stages';
import { estimates } from '../stores';
import { AutoBadge, EST_STAGES, EstStatusBadge, estStageIndex, estStageKey, type EstStageKey } from '../ui';
import { lostLabel } from '../lost';
import { useEstimateValue } from './Overview';
import type { Estimate, EstimateStatus } from '../types';
import { SourceTag } from '../SourceTag';

type Filter = EstStageKey | 'all';
const FILTERS: Filter[] = ['all', ...EST_STAGES.map((s) => s.key)];
/** Links and bookmarks from before the 6 stages. */
const OLD_FILTER: Record<string, Filter> = { open: 'processing', review: 'processing', costing: 'processing', approved: 'processing' };

const matches = (s: EstimateStatus, f: Filter) => f === 'all' || estStageKey(s) === f;
/** Estimates waiting for the estimating manager come first. */
const RANK: Record<EstimateStatus, number> = { review: 0, revision: 1, costing: 2, draft: 3, approved: 4, sent: 5, won: 6, lost: 7 };

export function EstimateList() {
  const { t, fmtDate, fmtMoney, fmtNum } = useI18n();
  const nav = useNavigate();
  const userName = useUserName();
  const value = useEstimateValue();
  const [params, setParams] = useSearchParams();
  const rawParam = params.get('status');
  const raw = (rawParam && OLD_FILTER[rawParam]) || (rawParam as Filter | null);
  const filter: Filter = raw && FILTERS.includes(raw) ? raw : 'all';
  const [q, setQ] = useState('');
  const [col, setCol] = useState({ no: '', customer: '', owner: '', rep: '', from: '', to: '' });
  const setC = (patch: Partial<typeof col>) => setCol((c) => ({ ...c, ...patch }));
  const colActive = Object.values(col).some(Boolean);
  /** Filters that are set: the date range counts as one. */
  const colCount = [col.no, col.customer, col.owner, col.rep, col.from || col.to].filter(Boolean).length;
  const [showFilters, setShowFilters] = useState(false);
  const { rows } = useCollection(estimates);
  const { user } = useAuth();
  const toast = useToast();

  /** Day (YYYY-MM-DD) an estimate was created: the request date when there is one. */
  const createdDay = (r: Estimate) => (r.requestedAt ?? r.createdAt).slice(0, 10);
  const owners = useMemo(() => [...new Set(rows.map((r) => r.ownerId).filter(Boolean))].map((id) => ({ id, name: userName(id) })).sort((a, b) => a.name.localeCompare(b.name)), [rows, userName]);
  const reps = useMemo(() => [...new Set(rows.map((r) => r.representativeId).filter((x): x is string => !!x))].map((id) => ({ id, name: userName(id) })).sort((a, b) => a.name.localeCompare(b.name)), [rows, userName]);
  const customers = useMemo(() => [...new Set(rows.map((r) => r.customer).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [rows]);

  /** Everything but the stage tab: the search box and the column filters. */
  const byColumns = useMemo(() => {
    const s = q.toLowerCase();
    const no = col.no.trim().toLowerCase();
    const cu = col.customer.trim().toLowerCase();
    return rows
      .filter((r) => !s || [r.no, r.customer, r.project, r.contact, userName(r.ownerId), r.representativeId ? userName(r.representativeId) : ''].some((v) => (v ?? '').toLowerCase().includes(s)))
      .filter((r) => !no || r.no.toLowerCase().includes(no))
      .filter((r) => !cu || r.customer.toLowerCase().includes(cu))
      .filter((r) => !col.owner || r.ownerId === col.owner)
      .filter((r) => !col.rep || (col.rep === '-' ? !r.representativeId : r.representativeId === col.rep))
      .filter((r) => !col.from || createdDay(r) >= col.from)
      .filter((r) => !col.to || createdDay(r) <= col.to);
  }, [rows, q, col, userName]);

  const filtered = useMemo(
    () => byColumns.filter((r) => matches(r.status, filter)).sort((a, b) => RANK[a.status] - RANK[b.status] || b.updatedAt.localeCompare(a.updatedAt)),
    [byColumns, filter],
  );

  const remove = async (e: Estimate) => {
    if (!window.confirm(t(`Supprimer l’estimation « ${e.project || e.no} » ? Cette action est irréversible.`, `Delete the estimate "${e.project || e.no}"? This cannot be undone.`) + (e.requestId ? t('\n\nElle est liée à une demande de vente.', '\n\nIt is linked to a sales request.') : ''))) return;
    try {
      await estimates.remove(e.id);
      if (user) await logAudit(user.id, 'estimating.delete', `${e.no} ${e.customer}`);
      toast(t('Estimation supprimée', 'Estimate deleted'));
    } catch {
      toast(t('Suppression impossible.', 'Could not delete.'), 'err');
    }
  };

  const label = (f: Filter) => (f === 'all' ? t('Toutes', 'All') : t(EST_STAGES.find((s) => s.key === f)!.label));

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Estimation', 'Estimating')}
        title={t('Estimations', 'Estimates')}
        actions={
          <Can permission="estimating.edit">
            <Link to="/estimating/new" className="btn btn-primary">
              <Plus size={16} /> {t('Nouvelle estimation', 'New estimate')}
            </Link>
          </Can>
        }
      />
      <div className="row row-wrap" style={{ marginBottom: 16 }}>
        <div className="tabs est-filter-tabs" role="tablist" style={{ marginBottom: 0, borderBottom: 'none' }}>
          {FILTERS.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              className={`tab ${filter === f ? 'active' : ''} ${f === 'processing' && rows.some((r) => r.status === 'review') ? 'tab-attention' : ''}`}
              onClick={() => setParams(f === 'all' ? {} : { status: f })}
            >
              {label(f)}
              <span className="faint small" style={{ marginLeft: 6 }}>
                {byColumns.filter((r) => matches(r.status, f)).length}
              </span>
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button
          type="button"
          className={`btn est-filter-btn ${showFilters || colCount ? 'on' : ''}`}
          aria-expanded={showFilters}
          aria-controls="est-filters"
          onClick={() => setShowFilters((v) => !v)}
        >
          <SlidersHorizontal size={16} /> {t('Filtres', 'Filters')}
          {colCount > 0 && <span className="est-filter-badge">{colCount}</span>}
        </button>
        <div style={{ position: 'relative', width: 280 }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 34 }} placeholder={t('No, client, projet…', 'No., customer, project…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {(showFilters || colCount > 0) && (
      <div id="est-filters" className="est-filters" role="search" aria-label={t('Filtres', 'Filters')}>
        <label className="est-filter">
          <span>{t('No', 'No.')}</span>
          <input className="input" value={col.no} onChange={(e) => setC({ no: e.target.value })} placeholder="S26-…" />
        </label>
        <label className="est-filter">
          <span>{t('Client', 'Customer')}</span>
          <input className="input" list="est-customers" value={col.customer} onChange={(e) => setC({ customer: e.target.value })} placeholder={t('Tous', 'All')} />
          <datalist id="est-customers">
            {customers.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="est-filter">
          <span>{t('Estimateur', 'Estimator')}</span>
          <select className="select" value={col.owner} onChange={(e) => setC({ owner: e.target.value })}>
            <option value="">{t('Tous', 'All')}</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </label>
        <label className="est-filter">
          <span>{t('Représentant', 'Representative')}</span>
          <select className="select" value={col.rep} onChange={(e) => setC({ rep: e.target.value })}>
            <option value="">{t('Tous', 'All')}</option>
            <option value="-">{t('Aucun', 'None')}</option>
            {reps.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </label>
        <label className="est-filter">
          <span>{t('Création — du', 'Created — from')}</span>
          <input className="input" type="date" value={col.from} max={col.to || undefined} onChange={(e) => setC({ from: e.target.value })} />
        </label>
        <label className="est-filter">
          <span>{t('au', 'to')}</span>
          <input className="input" type="date" value={col.to} min={col.from || undefined} onChange={(e) => setC({ to: e.target.value })} />
        </label>
        {colActive && (
          <button type="button" className="btn btn-ghost btn-sm est-filter-reset" onClick={() => setCol({ no: '', customer: '', owner: '', rep: '', from: '', to: '' })}>
            {t('Réinitialiser', 'Reset')}
          </button>
        )}
        <span className="faint small est-filter-count">{t(`${filtered.length} résultat(s)`, `${filtered.length} result(s)`)}</span>
        <SourceTag kind="portal" />
      </div>
      )}
      <div className="card">
        {filtered.length ? (
          <div className="table-wrap">
            <table className="table est-list">
              <thead>
                <tr>
                  <th>{t('Métamorphose', 'Metamorphosis')}</th>
                  <th>No</th>
                  <th>{t('Client', 'Customer')}</th>
                  <th>{t('Description', 'Description')}</th>
                  <th>{t('Quantités', 'Quantities')}</th>
                  <th>{t('Estimateur', 'Estimator')}</th>
                  <th>{t('Représentant', 'Representative')}</th>
                  <th>{t('Création', 'Created')}</th>
                  <th>{t('Échéance', 'Due')}</th>
                  <th>{t('Statut', 'Status')}</th>
                  <th className="num">{t('Valeur', 'Value')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((e) => (
                  <tr key={e.id} className="clickable" onClick={() => nav(`/estimating/${e.id}`)}>
                    <td>
                      <Stages stages={EST_STAGES} current={estStageIndex(e.status)} complete={e.status === 'won'} compact />
                    </td>
                    <td className="mono">
                      {e.no}
                      <AutoBadge show={e.autoGenerated} />
                    </td>
                    <td>{e.customer}</td>
                    <td>{e.project}</td>
                    <td className="small">{e.quantities.map((n) => fmtNum(n)).join(' · ')}</td>
                    <td className="muted small">{userName(e.ownerId)}</td>
                    <td className="muted small">{e.representativeId ? userName(e.representativeId) : '—'}</td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(e.requestedAt ?? e.createdAt)}</td>
                    <td className="muted">{fmtDate(e.dueDate)}</td>
                    <td>
                      <EstStatusBadge status={e.status} />
                      {e.status === 'lost' && e.lost && (
                        <div className="faint small" style={{ marginTop: 4 }}>
                          {e.lost.reasons.map((k) => t(lostLabel(k))).join(' · ')}
                          {e.lost.competitor ? ` (${e.lost.competitor})` : ''}
                        </div>
                      )}
                    </td>
                    <td className="num">{fmtMoney(value(e))}</td>
                    <td onClick={(ev) => ev.stopPropagation()}>
                      <Can permission="estimating.edit">
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={t('Supprimer', 'Delete')} title={t('Supprimer', 'Delete')} onClick={() => remove(e)}>
                          <Trash2 size={15} />
                        </button>
                      </Can>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={<Calculator size={36} />} title={t('Aucune estimation', 'No estimates')} />
        )}
      </div>
    </Page>
  );
}
