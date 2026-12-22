import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, Clock, Gauge, Hammer, PackageCheck, Search, ShoppingCart, Timer } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { Donut, colPath, niceScale } from '@/modules/sales/components/CustomerDashboard';
import '@/modules/sales/sales.css';
import { ensureEstimatingSeeded, estClients, estimates, materials } from '@/modules/estimating/stores';
import { useEstSettings } from '@/modules/estimating/ui';
import { usePurchaseRows } from '@/modules/purchasing/PurchaseTracker';
import { Avatar, DueDate, WoStatusBadge, useUsers } from '../ui';
import { workOrders } from '../stores';
import { ProgressBar } from '../FileProgress';
import { estimateFile, hhmm, type EstimateFile } from '../fromEstimate';
import { buildOverview, type BuyStage, type OpenFile } from '../overview';
import { WO_STATUSES, WO_STATUS_LABEL, isOpen, isOverdue, todayIso, type WorkOrder, type WorkOrderStatus } from '../types';

type Filter = WorkOrderStatus | 'all' | 'open' | 'late';
const FILTERS: Filter[] = ['open', 'late', 'all', ...WO_STATUSES];
const isFilter = (v: string | null): v is Filter => !!v && (FILTERS as string[]).includes(v);
const matchesFilter = (wo: WorkOrder, f: Filter) => (f === 'all' ? true : f === 'open' ? isOpen(wo) : f === 'late' ? isOverdue(wo) : wo.status === f);

const STAGE_CLS: Record<BuyStage, string> = { todo: 'k-todo', requested: 'k-req', ordered: 'k-ord', received: 'k-rec' };
const STAGE_LABEL: Record<BuyStage, [string, string]> = { todo: ['À demander', 'To request'], requested: ['Demandé', 'Requested'], ordered: ['Commandé', 'Ordered'], received: ['Reçu', 'Received'] };

/**
 * Production overview ("Aperçu"): what the production director needs at a glance — what is late and what is due, the load left in the
 * shop, what the shop floor flags, what is missing from purchasing — then every production file in one table.
 * Computed in the browser from the work orders, their estimates and the purchase lines (the same numbers as the other screens).
 */
export function Overview() {
  const { t, fmtNum } = useI18n();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const param = params.get('status');
  const filter: Filter = isFilter(param) ? param : 'open';
  const [q, setQ] = useState('');
  const [manager, setManager] = useState('');
  const [hover, setHover] = useState<number | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const flagRef = useRef<HTMLDivElement>(null);
  const { rows, loading } = useCollection(workOrders);
  const { byId } = useUsers();
  const { rows: ests } = useCollection(estimates);
  const { rows: mats } = useCollection(materials);
  const { rows: clients } = useCollection(estClients);
  const settings = useEstSettings();
  const { all: buyRows } = usePurchaseRows();
  useEffect(() => {
    void ensureEstimatingSeeded();
  }, []);

  const managers = useMemo(() => {
    const ids = [...new Set(rows.map((r) => r.managerId).filter(Boolean))];
    return ids.map((id) => ({ id, name: byId.get(id)?.displayName ?? id })).sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, byId]);

  const scoped = useMemo(() => rows.filter((wo) => wo.status !== 'cancelled' && (!manager || (manager === '-' ? !wo.managerId : wo.managerId === manager))), [rows, manager]);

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

  const today = todayIso();
  const ov = useMemo(() => buildOverview(scoped, fileOf, buyRows, today), [scoped, fileOf, buyRows, today]);
  const openBy = useMemo(() => new Map(ov.open.map((f) => [f.wo.id, f])), [ov.open]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return scoped
      .filter((wo) => matchesFilter(wo, filter))
      .filter((wo) => !s || [wo.no, wo.customer, wo.project, wo.contact].some((v) => (v ?? '').toLowerCase().includes(s)))
      .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.no.localeCompare(b.no));
  }, [scoped, filter, q]);

  const filterLabel = (f: Filter) => (f === 'all' ? t('Tous', 'All') : f === 'open' ? t('Ouverts', 'Open') : f === 'late' ? t('En retard', 'Late') : t(WO_STATUS_LABEL[f]));
  const setFilter = (f: Filter) => setParams(f === 'open' ? {} : { status: f }, { replace: true });
  const goTable = (f: Filter) => {
    setFilter(f);
    window.setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };

  const daysLabel = (f: OpenFile) =>
    f.days === undefined ? '' : f.days < 0 ? t(`${-f.days} j de retard`, `${-f.days} d late`) : f.days === 0 ? t('Aujourd’hui', 'Today') : t(`Dans ${f.days} j`, `In ${f.days} d`);

  // Chart: files by delivery window.
  const W = 640, H = 220, X0 = 40, X1 = 628, Y0 = 14, Y1 = 180;
  const maxN = Math.max(...ov.buckets.map((b) => b.files.length), 1);
  const scale = niceScale(maxN);
  const step = (X1 - X0) / ov.buckets.length;
  const bw = Math.min(54, step * 0.6);
  const yOf = (v: number) => Y1 - (v / scale.top) * (Y1 - Y0);
  const hv = hover !== null ? ov.buckets[hover] : null;
  const tipLeft = hover !== null ? ((X0 + step * (hover + 0.5)) / W) * 100 : 0;

  const statusParts = WO_STATUSES.map((s) => ({ key: s, n: ov.byStatus[s] })).filter((x) => x.n > 0 || isOpen({ status: x.key }));
  const totalFiles = scoped.length;
  const loadMax = ov.load[0]?.hours ?? 1;
  const loadTotal = ov.load.reduce((s, x) => s + x.hours, 0) || 1;
  const hoursPct = ov.hours.total > 0 ? Math.round((ov.hours.done / ov.hours.total) * 100) : 0;
  const wasteDelta = ov.waste.planned > 0 ? ((ov.waste.real - ov.waste.planned) / ov.waste.planned) * 100 : null;
  const nextDue = ov.open.find((f) => f.days !== undefined && f.days >= 0);

  const onAlert = (to: string) => {
    if (to === '#dossiers-late') goTable('late');
    else if (to === '#dossiers') goTable('open');
    else if (to === '#alertes-atelier') flagRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Production', 'Production')}
        title={t('Aperçu', 'Overview')}
        subtitle={t('Où en est la production : retards, livraisons, charge de l’atelier, alertes et achats manquants.', 'Where production stands: delays, deliveries, shop load, alerts and missing purchases.')}
        actions={
          <label className="row small" style={{ gap: 8 }}>
            <span className="muted">{t('Chargé de projet', 'Project manager')}</span>
            <select className="input" style={{ width: 200 }} value={manager} onChange={(e) => setManager(e.target.value)} aria-label={t('Chargé de projet', 'Project manager')}>
              <option value="">{t('Tous', 'All')}</option>
              {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              <option value="-">{t('Sans chargé de projet', 'Unassigned')}</option>
            </select>
          </label>
        }
      />

      <section className="cd pd ov" aria-label={t('Aperçu de la production', 'Production overview')}>
        <div className="cd-kpis">
          <button type="button" className="cd-kpi cd-kpi-hero ov-kpi" onClick={() => goTable('open')}>
            <span className="cd-kpi-l">{t('Dossiers ouverts', 'Open files')}</span>
            <strong>{ov.open.length}</strong>
            <span className="cd-kpi-s">
              <ClipboardList size={14} aria-hidden="true" />
              {t(`${ov.byStatus.in_progress} en production · ${fmtNum(ov.qtyOpen)} unités`, `${ov.byStatus.in_progress} in production · ${fmtNum(ov.qtyOpen)} units`)}
            </span>
          </button>
          <button type="button" className={`cd-kpi ov-kpi${ov.late.length ? ' cd-kpi-bad' : ''}`} onClick={() => goTable('late')}>
            <span className="cd-kpi-l">{t('En retard', 'Late')}</span>
            <strong>{ov.late.length}</strong>
            <span className={ov.late.length ? 'cd-kpi-s cd-down' : 'cd-kpi-s cd-up'}>
              {ov.late.length ? <AlertTriangle size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
              {ov.late.length ? t(`le pire : ${-(Math.min(...ov.late.map((f) => f.days ?? 0)))} j`, `worst: ${-(Math.min(...ov.late.map((f) => f.days ?? 0)))} d`) : t('Tout est dans les temps', 'Everything is on time')}
            </span>
          </button>
          <button type="button" className="cd-kpi ov-kpi" onClick={() => goTable('open')}>
            <span className="cd-kpi-l">{t('À livrer sous 7 jours', 'Due within 7 days')}</span>
            <strong>{ov.dueSoon.length}</strong>
            <span className="cd-kpi-s"><CalendarClock size={14} aria-hidden="true" />{nextDue ? `${nextDue.wo.no} · ${daysLabel(nextDue)}` : t('Aucune livraison prévue', 'No delivery planned')}</span>
          </button>
          <div className="cd-kpi">
            <span className="cd-kpi-l">{t('Heures restantes', 'Hours left')}</span>
            <strong>{hhmm(ov.hours.left)}</strong>
            <span className="cd-kpi-s"><Timer size={14} aria-hidden="true" />{t(`${hhmm(ov.hours.done)} faites sur ${hhmm(ov.hours.total)} · ${hoursPct} %`, `${hhmm(ov.hours.done)} done of ${hhmm(ov.hours.total)} · ${hoursPct} %`)}</span>
          </div>
          <button type="button" className={`cd-kpi ov-kpi${ov.flagged.length ? ' cd-kpi-bad' : ''}`} onClick={() => flagRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            <span className="cd-kpi-l">{t('Alertes d’atelier', 'Shop-floor alerts')}</span>
            <strong>{ov.flagged.length}</strong>
            <span className={ov.flagged.length ? 'cd-kpi-s cd-down' : 'cd-kpi-s cd-up'}>
              {ov.flagged.length ? <AlertTriangle size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
              {wasteDelta === null ? t('Perte et temps dans le prévu', 'Waste and time within plan') : t(`perte réalisée ${wasteDelta > 0 ? '+' : '−'}${fmtNum(Math.abs(wasteDelta), 0)} % du prévu`, `actual waste ${wasteDelta > 0 ? '+' : '−'}${fmtNum(Math.abs(wasteDelta), 0)} % of plan`)}
            </span>
          </button>
          <Link to="/purchasing/requisitions?vue=suivi" className={`cd-kpi ov-kpi${ov.buy.todo ? ' cd-kpi-warn' : ''}`}>
            <span className="cd-kpi-l">{t('Achats à régler', 'Purchasing to settle')}</span>
            <strong>{ov.buy.todo + ov.buy.requested + ov.buy.ordered}</strong>
            <span className="cd-kpi-s"><ShoppingCart size={14} aria-hidden="true" />{t(`${ov.buy.todo} à demander · ${ov.buy.requested + ov.buy.ordered} à recevoir`, `${ov.buy.todo} to request · ${ov.buy.requested + ov.buy.ordered} to receive`)}</span>
          </Link>
        </div>

        <ul className="cd-insights" aria-label={t('Points d’attention', 'Points of attention')}>
          {ov.alerts.length === 0 && (
            <li><CheckCircle2 size={15} aria-hidden="true" /><span>{t('Rien à signaler : aucun retard, aucune alerte, aucun achat manquant.', 'Nothing to report: no delay, no alert, no missing purchase.')}</span></li>
          )}
          {ov.alerts.map((a, i) => (
            <li key={i} className={a.tone === 'bad' ? 'bad' : a.tone === 'warn' ? 'warn' : ''}>
              {a.tone === 'info' ? <Clock size={15} aria-hidden="true" /> : <AlertTriangle size={15} aria-hidden="true" />}
              <span>
                {a.to.startsWith('/') ? <Link to={a.to}>{t(a.fr, a.en)}</Link> : <button type="button" className="ov-link" onClick={() => onAlert(a.to)}>{t(a.fr, a.en)}</button>}
              </span>
            </li>
          ))}
        </ul>

        <div className="cd-grid">
          <div className="cd-span-8 cd-stack">
            <div className="card card-pad cd-card">
              <div className="cd-head">
                <h3>{t('Livraisons à venir', 'Upcoming deliveries')}</h3>
                <div className="cd-legend" aria-hidden="true">
                  <span><i className="cd-sw" /> {t('Dossiers ouverts', 'Open files')}</span>
                  <span><i className="cd-sw ov-sw-late" /> {t('En retard', 'Late')}</span>
                </div>
              </div>
              <div className="cd-plot" onMouseLeave={() => setHover(null)}>
                <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t(`Dossiers ouverts par fenêtre de livraison. ${ov.late.length} en retard, ${ov.dueSoon.length} sous 7 jours.`, `Open files by delivery window. ${ov.late.length} late, ${ov.dueSoon.length} within 7 days.`)}>
                  {scale.ticks.filter((v) => Number.isInteger(v)).map((v) => (
                    <g key={v}>
                      <line x1={X0} x2={X1} y1={yOf(v)} y2={yOf(v)} className={v === 0 ? 'cd-base' : 'cd-grid-l'} />
                      <text x={X0 - 8} y={yOf(v) + 4} textAnchor="end" className="cd-tick">{v}</text>
                    </g>
                  ))}
                  {ov.buckets.map((b, i) => {
                    const x = X0 + step * i + (step - bw) / 2;
                    const h = b.files.length > 0 ? Math.max(3, Y1 - yOf(b.files.length)) : 0;
                    return (
                      <g key={b.key}>
                        {h > 0 && <path d={colPath(x, Y1 - h, bw, h)} className={`cd-bar${b.late ? ' ov-late' : ''}${hover === i ? ' on' : ''}`} />}
                        {b.files.length > 0 && <text x={x + bw / 2} y={Y1 - h - 6} textAnchor="middle" className="cd-peak">{b.files.length}</text>}
                        <text x={x + bw / 2} y={Y1 + 18} textAnchor="middle" className={`cd-tick${b.late && b.files.length ? ' ov-tick-late' : ''}`}>{t(b.fr, b.en)}</text>
                        <rect x={X0 + step * i} y={Y0} width={step} height={Y1 - Y0 + 28} fill="transparent" tabIndex={0}
                          aria-label={`${t(b.fr, b.en)} : ${b.files.length}`}
                          onMouseMove={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
                      </g>
                    );
                  })}
                </svg>
                {hv && (
                  <div className="cd-tip" style={{ left: `${tipLeft}%` }} role="status">
                    <span>{t(hv.fr, hv.en)}</span>
                    <strong>{hv.files.length} {t(hv.files.length > 1 ? 'dossiers' : 'dossier', hv.files.length > 1 ? 'files' : 'file')}</strong>
                    <span>{fmtNum(hv.qty)} {t('unités', 'units')}</span>
                    {hv.files.slice(0, 5).map((f) => <span key={f.wo.id} className="mono">{f.wo.no}</span>)}
                    {hv.files.length > 5 && <span className="faint">+ {hv.files.length - 5}</span>}
                  </div>
                )}
              </div>
              <p className="small faint" style={{ margin: '6px 0 0' }}>{t('Chaque colonne regroupe les dossiers selon les jours qui restent avant la date de livraison.', 'Each column groups the files by the days left before their delivery date.')}</p>
            </div>

            <div className="card card-pad cd-card">
              <div className="cd-head"><h3>{t('Charge restante par opération', 'Remaining load by operation')}</h3><span className="small faint">{t('Heures planifiées non faites, dossiers ouverts', 'Planned hours not done yet, open files')}</span></div>
              {ov.load.length === 0 ? <p className="small muted" style={{ margin: 0 }}>{t('Aucune heure planifiée à faire.', 'No planned hour left to do.')}</p> : (
                <ul className="cd-hbars">
                  {ov.load.slice(0, 8).map((x) => (
                    <li key={x.name} title={`${x.name} : ${hhmm(x.hours)}`}>
                      <span className="cd-hl">{x.name}</span>
                      <span className="cd-track"><span style={{ width: `${(x.hours / loadMax) * 100}%`, minWidth: 3 }} /></span>
                      <span className="cd-hv">{hhmm(x.hours)} <span className="faint">· {fmtNum((x.hours / loadTotal) * 100, 0)} %</span></span>
                    </li>
                  ))}
                </ul>
              )}
              {ov.load.length > 8 && <p className="small faint" style={{ margin: '10px 0 0' }}>{t(`+ ${ov.load.length - 8} autres opérations`, `+ ${ov.load.length - 8} more operations`)}</p>}
            </div>
          </div>

          <div className="cd-span-4 cd-stack">
            <div className="card card-pad cd-card">
              <h3>{t('Dossiers par statut', 'Files by status')}</h3>
              {totalFiles === 0 ? <p className="small muted" style={{ margin: 0 }}>—</p> : (
                <div className="cd-donut-wrap">
                  <Donut total={totalFiles} label={t('dossiers · répartition par statut', 'files · split by status')} parts={statusParts.map((s) => ({ id: s.key, value: s.n, cls: `ws-${s.key}`, name: `${t(WO_STATUS_LABEL[s.key])} : ${s.n}` }))} />
                  <ul className="cd-donut-l">
                    {statusParts.map((s) => (
                      <li key={s.key}><i className={`cd-dot ws-${s.key}`} aria-hidden="true" /><span>{t(WO_STATUS_LABEL[s.key])}</span><button type="button" className="ov-num" onClick={() => goTable(s.key)}>{s.n}</button></li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="card card-pad cd-card">
              <div className="cd-head"><h3>{t('Achats des dossiers ouverts', 'Purchasing of open files')}</h3><Link className="small" to="/purchasing/requisitions?vue=suivi">{t('Suivi des achats', 'Purchase follow-up')}</Link></div>
              {ov.buy.total === 0 ? <p className="small muted" style={{ margin: 0 }}>{t('Aucune ligne à acheter dans les dossiers.', 'No line to buy in the files.')}</p> : (
                <>
                  <div className="pd-stack" role="img" aria-label={(['todo', 'requested', 'ordered', 'received'] as const).map((k) => `${t(...STAGE_LABEL[k])} ${ov.buy[k]}`).join(', ')}>
                    {(['todo', 'requested', 'ordered', 'received'] as const).map((k) => ov.buy[k] > 0 && <span key={k} className={STAGE_CLS[k]} style={{ flexGrow: ov.buy[k] }} title={`${t(...STAGE_LABEL[k])} : ${ov.buy[k]}`} />)}
                  </div>
                  <ul className="pd-keys">
                    {(['todo', 'requested', 'ordered', 'received'] as const).map((k) => (
                      <li key={k}><i className={`cd-dot ${STAGE_CLS[k]}`} aria-hidden="true" /><span>{t(...STAGE_LABEL[k])}</span><strong>{ov.buy[k]}</strong></li>
                    ))}
                  </ul>
                  {ov.missing.length > 0 && (
                    <p className="small ov-miss"><PackageCheck size={14} aria-hidden="true" /> {t(`Pas tout reçu : ${ov.missing.map((x) => x.file.wo.no).join(', ')}`, `Not all received: ${ov.missing.map((x) => x.file.wo.no).join(', ')}`)}</p>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="card card-pad cd-card cd-span-12" ref={flagRef} id="alertes-atelier">
            <div className="cd-head"><h3>{t('Alertes d’atelier', 'Shop-floor alerts')}</h3>
              <span className="small faint">{ov.waste.ops > 0 ? t(`Perte réalisée ${fmtNum(ov.waste.real)} sur ${fmtNum(ov.waste.planned)} prévue (${ov.waste.ops} opération${ov.waste.ops > 1 ? 's' : ''} saisie${ov.waste.ops > 1 ? 's' : ''})`, `Actual waste ${fmtNum(ov.waste.real)} of ${fmtNum(ov.waste.planned)} planned (${ov.waste.ops} operation${ov.waste.ops > 1 ? 's' : ''} recorded)`) : t('Aucune perte réalisée saisie pour l’instant.', 'No actual waste recorded yet.')}</span>
            </div>
            {ov.flagged.length === 0 ? (
              <p className="small cd-up" style={{ margin: 0 }}><CheckCircle2 size={14} aria-hidden="true" /> {t('Aucune opération ne dépasse la perte ni le temps prévus.', 'No operation is over its planned waste or time.')}</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>{t('Dossier', 'File')}</th><th>{t('Opération', 'Operation')}</th><th className="num">{t('Perte réalisée / prévue', 'Actual / planned waste')}</th><th className="num">{t('Temps réalisé / prévu', 'Time spent / planned')}</th></tr></thead>
                  <tbody>
                    {ov.flagged.slice(0, 10).map((f) => (
                      <tr key={`${f.wo.id}:${f.key}`} className="clickable" onClick={() => nav(`/workorders/dossier/${f.wo.id}`)}>
                        <td className="mono"><Link to={`/workorders/dossier/${f.wo.id}`}>{f.wo.no}</Link><small className="pd-sub">{f.wo.customer}</small></td>
                        <td>{f.label}<small className="pd-sub">{f.group !== 'Globale' ? f.group : t('Item', 'Item')}</small></td>
                        <td className="num">{f.wasteOver ? <b className="ov-bad">{fmtNum(f.wasteOver.real)} / {fmtNum(f.wasteOver.planned)}</b> : <span className="faint">—</span>}</td>
                        <td className="num">{f.timeOver ? <b className="ov-bad">{hhmm(f.timeOver.spent)} / {hhmm(f.timeOver.planned)}</b> : <span className="faint">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card cd-card cd-span-12 ov-files" ref={tableRef} id="dossiers">
            <div className="card-pad ov-files-head">
              <h3>{t('Dossiers de production', 'Production files')}</h3>
              <div className="tabs wo-tabs" role="tablist" aria-label={t('Filtrer par statut', 'Filter by status')} style={{ marginBottom: 0, borderBottom: 'none' }}>
                {FILTERS.map((f) => (
                  <button key={f} role="tab" aria-selected={filter === f} className={`tab ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                    {filterLabel(f)}
                    <span className="faint small" style={{ marginLeft: 6 }}>{scoped.filter((wo) => matchesFilter(wo, f)).length}</span>
                  </button>
                ))}
              </div>
              <span className="spacer" />
              <div style={{ position: 'relative', width: 260, maxWidth: '100%' }}>
                <Search size={16} aria-hidden style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
                <input className="input" style={{ paddingLeft: 34 }} type="search" aria-label={t('Rechercher', 'Search')} placeholder={t('No, client, projet…', 'No., customer, project…')} value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            </div>
            {list.length ? (
              <div className="table-wrap">
                <table className="table ov-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('Dossier', 'File')}</th>
                      <th scope="col" className="num">{t('Qté', 'Qty')}</th>
                      <th scope="col">{t('Livraison', 'Delivery')}</th>
                      <th scope="col">{t('Étape en cours', 'Current step')}</th>
                      <th scope="col">{t('Progression', 'Progress')}</th>
                      <th scope="col" className="num">{t('Reste', 'Left')}</th>
                      <th scope="col">{t('Achats', 'Purchasing')}</th>
                      <th scope="col">{t('Alertes', 'Alerts')}</th>
                      <th scope="col">{t('Chargé', 'Manager')}</th>
                      <th scope="col">{t('Statut', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((wo) => {
                      const f = openBy.get(wo.id);
                      const manager = wo.managerId ? byId.get(wo.managerId) : undefined;
                      return (
                        <tr key={wo.id} className="clickable" onClick={() => nav(`/workorders/dossier/${wo.id}`)}>
                          <td className="ov-file">
                            <Link to={`/workorders/dossier/${wo.id}`} onClick={(e) => e.stopPropagation()} className="mono" style={{ color: 'inherit' }}>{wo.no}</Link>
                            <b>{wo.customer}</b>
                            <span className="faint small">{wo.project}</span>
                          </td>
                          <td className="num">{fmtNum(wo.quantity)}</td>
                          <td className="ov-nw"><DueDate wo={wo} />{f && f.days !== undefined && <div className={`small ${f.late ? 'ov-bad' : 'faint'}`}>{daysLabel(f)}</div>}</td>
                          <td className="ov-step">{f?.step || <span className="faint">—</span>}</td>
                          <td style={{ minWidth: 104 }}>{f ? <ProgressBar pct={f.pct} late={f.late} /> : <span className="faint">—</span>}</td>
                          <td className="num">{f && f.totalH > 0 ? hhmm(f.leftH) : <span className="faint">—</span>}</td>
                          <td style={{ minWidth: 96 }}>
                            {f && f.buyTotal > 0 ? (
                              <div title={(['todo', 'requested', 'ordered', 'received'] as const).map((k) => `${t(...STAGE_LABEL[k])} ${f.buy[k]}`).join(' · ')}>
                                <span className="pd-stack pd-stack-s">{(['todo', 'requested', 'ordered', 'received'] as const).map((k) => f.buy[k] > 0 && <span key={k} className={STAGE_CLS[k]} style={{ flexGrow: f.buy[k] }} />)}</span>
                                <span className={`small ${f.buy.todo ? 'pd-todo' : 'faint'}`}>{f.buy.received}/{f.buyTotal} {t('reçus', 'received')}</span>
                              </div>
                            ) : <span className="faint">—</span>}
                          </td>
                          <td>
                            {f && f.flags.length > 0 ? <span className="badge badge-err" title={f.flags.map((x) => x.label).join(', ')}><AlertTriangle size={12} aria-hidden="true" /> {f.flags.length}</span> : <span className="faint">—</span>}
                          </td>
                          <td title={manager?.displayName ?? t('Non assigné', 'Unassigned')}><Avatar user={manager} size={24} /></td>
                          <td><WoStatusBadge status={wo.status} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty icon={<Hammer size={36} />} title={loading ? t('Chargement…', 'Loading…') : t('Aucun dossier', 'No file')} />
            )}
          </div>
        </div>
        <p className="small faint" style={{ margin: 0 }}><Gauge size={12} aria-hidden="true" /> {t('Ces chiffres viennent des dossiers de production, de leurs estimations (temps et pertes prévus), de la fiche d’opération (perte et temps réalisés) et du suivi des achats.', 'These figures come from the production files, their estimates (planned time and waste), the operation job card (actual waste and time) and the purchase follow-up.')}</p>
      </section>
    </Page>
  );
}
