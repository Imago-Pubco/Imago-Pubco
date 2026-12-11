import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, Calculator, Trash2 } from 'lucide-react';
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
import { PACKAGING_TYPES } from '../catalog';
import { lostLabel } from '../lost';
import { useEstimateValue } from './Overview';
import type { Estimate, EstimateStatus } from '../types';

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
  const { rows } = useCollection(estimates);
  const { user } = useAuth();
  const toast = useToast();

  const filtered = useMemo(() => {
    const s = q.toLowerCase();
    return rows
      .filter((r) => matches(r.status, filter))
      .filter((r) => !s || [r.no, r.customer, r.project, r.contact].some((v) => v.toLowerCase().includes(s)))
      .sort((a, b) => RANK[a.status] - RANK[b.status] || b.updatedAt.localeCompare(a.updatedAt));
  }, [rows, filter, q]);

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
    <Page>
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
                {rows.filter((r) => matches(r.status, f)).length}
              </span>
            </button>
          ))}
        </div>
        <span className="spacer" />
        <div style={{ position: 'relative', width: 280 }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 34 }} placeholder={t('No, client, projet…', 'No., customer, project…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="card">
        {filtered.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Métamorphose', 'Metamorphosis')}</th>
                  <th>No</th>
                  <th>{t('Client / projet', 'Customer / project')}</th>
                  <th>{t('Emballage', 'Packaging')}</th>
                  <th>{t('Quantités', 'Quantities')}</th>
                  <th>{t('Échéance', 'Due')}</th>
                  <th>{t('Responsable', 'Owner')}</th>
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
                    <td>
                      {e.customer}
                      <div className="faint small">{e.project}</div>
                    </td>
                    <td>
                      {t(PACKAGING_TYPES.find((p) => p.key === e.spec.type)!.label)}
                      <div className="faint small mono">
                        {e.spec.lengthMm}×{e.spec.widthMm}×{e.spec.heightMm} mm
                      </div>
                    </td>
                    <td className="small">{e.quantities.map((n) => fmtNum(n)).join(' · ')}</td>
                    <td className="muted">{fmtDate(e.dueDate)}</td>
                    <td className="muted small">{userName(e.ownerId)}</td>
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
