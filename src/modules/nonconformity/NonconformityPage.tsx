import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarClock, Camera, CircleDollarSign, ClipboardList, Download, Factory, Plus, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { Kpi, KpiGrid } from '@/components/Kpi';
import { Page } from '@/components/Page';
import { Empty, PageHeader, useToast } from '@/components/ui';
import { useCollection } from '@/data/db';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { audits } from '@/modules/compliance/stores';
import { downloadXlsx } from '@/modules/registre/xlsx';
import { todayIso } from '@/modules/workorders/types';
import { NO_FILTER, filterRows, findingRows, ncXlsx, reportRow, type NcFilter, type NcView } from './list';
import { STEPS, isLate, ncCheck } from './model';
import { NewModal, ReportModal } from './ReportForm';
import { nonconformities } from './stores';

const VIEWS: NcView[] = ['', 'draft', 'open', 'late', 'closed'];

export function NonconformityPage() {
  const { t, fmtMoney, fmtDate, fmtNum } = useI18n();
  const { can } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const nameOf = useUserName();
  const today = todayIso();
  const { rows: reports } = useCollection(nonconformities);
  const { rows: allAudits } = useCollection(audits);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<Omit<NcFilter, 'view'>>(NO_FILTER);
  // The view and the open report live in the address: tiles, notifications and other pages link to them.
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v === params.get('vue')) ?? '';
  const setParam = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const open = reports.find((n) => n.id === params.get('nc'));

  const rows = [...reports.map(reportRow), ...findingRows(allAudits, nameOf)];
  const shown = filterRows(rows, { ...filter, view }, today);
  const count = (v: NcView) => filterRows(rows, { ...NO_FILTER, view: v }, today).length;
  const owners = useMemo(() => [...new Set(rows.map((r) => r.owner).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [rows]);
  const steps = [...new Set([...STEPS, ...reports.map((n) => n.step)])];
  const byStep = reports.reduce<Record<string, number>>((m, n) => ({ ...m, [n.step]: (m[n.step] ?? 0) + 1 }), {});
  const top = Object.entries(byStep).sort((a, b) => b[1] - a[1])[0];
  const filtered = Object.values(filter).some(Boolean);
  const set = (p: Partial<NcFilter>) => setFilter((f) => ({ ...f, ...p }));
  const VIEW_LABEL: Record<NcView, string> = { '': t('Toutes', 'All'), draft: t('À compléter', 'To complete'), open: t('Ouvertes', 'Open'), late: t('En retard', 'Overdue'), closed: t('Fermées', 'Closed') };

  const exportExcel = () => {
    downloadXlsx(`non-conformites_${today}.xlsx`, ncXlsx(shown));
    toast(t(`${shown.length} ligne(s) exportée(s) vers Excel`, `${shown.length} line(s) exported to Excel`));
  };

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Développement — Qualité', 'Development — Quality')}
        title={t('Non-conformités', 'Nonconformities')}
        subtitle={t('Requise quand la gâche et les rejets dépassent l’extra prévu de plus de 5 %. La production les ouvre depuis ses dossiers ; celles des audits de conformité sont dans la même liste.', 'Required when scrap and rejects exceed the planned extra by more than 5%. Production raises them from its dockets; those of the compliance audits are in the same list.')}
        actions={
          <>
            <button className="btn" onClick={exportExcel} disabled={!shown.length}><Download size={16} /> Excel</button>
            {can('nc.edit') && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> {t('Nouvelle', 'New')}</button>}
          </>
        }
      />
      <KpiGrid>
        <Kpi to="?vue=draft" label={VIEW_LABEL.draft} value={count('draft')} icon={<ClipboardList size={17} />} tone={count('draft') ? 'err' : undefined} />
        <Kpi to="?vue=open" label={VIEW_LABEL.open} value={count('open')} icon={<ShieldAlert size={17} />} tone="warn" />
        <Kpi to="?vue=late" label={VIEW_LABEL.late} value={count('late')} icon={<CalendarClock size={17} />} tone={count('late') ? 'err' : undefined} />
        <Kpi label={t('Coût de la non-qualité', 'Cost of quality')} value={fmtMoney(reports.reduce((s, n) => s + n.cost, 0))} icon={<CircleDollarSign size={17} />} />
        <Kpi label={t('Étape la plus touchée', 'Most affected step')} value={top ? `${top[0]} (${top[1]})` : '—'} icon={<Factory size={17} />} />
      </KpiGrid>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="nc-filters">
          <div className="nc-views" role="group" aria-label={t('Statut', 'Status')}>
            {VIEWS.map((v) => <button key={v} type="button" className={`btn btn-sm ${view === v ? 'btn-primary' : ''}`} aria-pressed={view === v} onClick={() => setParam('vue', v)}>{VIEW_LABEL[v]} ({count(v)})</button>)}
          </div>
          <label className="nc-search"><Search size={15} aria-hidden="true" /><input className="input" value={filter.text} onChange={(e) => set({ text: e.target.value })} placeholder={t('No, commande, client, description, cause…', 'No., order, customer, description, cause…')} aria-label={t('Rechercher', 'Search')} /></label>
          <select className="select" value={filter.step} onChange={(e) => set({ step: e.target.value })} aria-label={t('Étape', 'Step')}><option value="">{t('Toutes les étapes', 'All steps')}</option>{steps.map((s) => <option key={s}>{s}</option>)}</select>
          <select className="select" value={filter.owner} onChange={(e) => set({ owner: e.target.value })} aria-label={t('Responsable', 'Responsible')}><option value="">{t('Tous les responsables', 'Everyone')}</option>{owners.map((o) => <option key={o}>{o}</option>)}</select>
          {allAudits.length > 0 && <select className="select" value={filter.source} onChange={(e) => set({ source: e.target.value as NcFilter['source'] })} aria-label="Source"><option value="">{t('Production et audits', 'Production and audits')}</option><option value="production">Production</option><option value="audit">{t('Audits de conformité', 'Compliance audits')}</option></select>}
          <label className="nc-date">{t('Du', 'From')} <input className="input" type="date" value={filter.from} onChange={(e) => set({ from: e.target.value })} /></label>
          <label className="nc-date">{t('au', 'to')} <input className="input" type="date" value={filter.to} onChange={(e) => set({ to: e.target.value })} /></label>
          {filtered && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilter(NO_FILTER)}><X size={14} /> {t('Effacer', 'Clear')}</button>}
        </div>
        {!shown.length ? (
          <Empty icon={<ShieldCheck size={32} />} title={rows.length ? t('Aucune non-conformité ne correspond', 'No matching nonconformity') : t('Aucune non-conformité', 'No nonconformity')} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>No</th><th>{t('Créée le', 'Created')}</th><th>{t('Commande', 'Order')}</th><th>{t('Étape', 'Step')}</th><th className="num">{t('Gâche / rejets', 'Scrap / rejects')}</th><th>{t('Ce qui s’est passé', 'What happened')}</th><th>{t('Responsable', 'Responsible')}</th><th>{t('Échéance', 'Due')}</th><th className="num">{t('Coût', 'Cost')}</th><th>{t('Statut', 'Status')}</th><th>{t('Fermée le', 'Closed')}</th></tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const n = r.nc;
                  const late = isLate(r, today);
                  return (
                    <tr key={r.id} className="clickable" onClick={() => (n ? setParam('nc', n.id) : nav('/rh/conformite/audits'))}>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>{n ? r.no || '—' : 'Audit'}</td>
                      <td><span style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.day)}</span>{n && <div className="small faint">{n.opened.by}</div>}</td>
                      <td><span className="mono">{r.jobNo || '—'}</span>{r.customer && <div className="small faint">{r.customer}</div>}</td>
                      <td>{r.step || '—'}{n?.opLabel && n.opLabel !== r.step && <div className="small faint">{n.opLabel}</div>}</td>
                      <td className="num">{n ? <>{fmtNum(n.scrap)} / {fmtNum(n.rejects)}<div className="small faint">{t(`${fmtNum(ncCheck(n).overPlan)} au-delà du prévu`, `${fmtNum(ncCheck(n).overPlan)} over plan`)}</div></> : '—'}</td>
                      <td className="small">
                        {r.description || <span className="faint">{t('À décrire', 'To describe')}</span>}
                        {!!n?.photos?.length && <div className="faint" style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Camera size={13} aria-hidden="true" /> {n.photos.length} photo{n.photos.length > 1 ? 's' : ''}</div>}
                      </td>
                      <td>{r.owner || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap', color: late ? 'var(--err)' : undefined }}>{r.dueDate ? fmtDate(r.dueDate) : '—'}{late && <div className="small">{t('En retard', 'Overdue')}</div>}</td>
                      <td className="num">{r.cost ? fmtMoney(r.cost) : '—'}</td>
                      <td>{r.status === 'draft' ? <span className="badge badge-err">{t('À compléter', 'To complete')}</span> : r.status === 'open' ? <span className="badge badge-warn">{t('Ouverte', 'Open')}</span> : <span className="badge badge-ok">{t('Fermée', 'Closed')}</span>}</td>
                      <td>{n?.closed ? <><span style={{ whiteSpace: 'nowrap' }}>{fmtDate(n.closed.at)}</span><div className="small faint">{n.closed.by}</div></> : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {adding && <NewModal all={reports} onClose={() => setAdding(false)} />}
      {open && <ReportModal key={open.id} nc={open} all={reports} onClose={() => setParam('nc', '')} />}
    </Page>
  );
}
