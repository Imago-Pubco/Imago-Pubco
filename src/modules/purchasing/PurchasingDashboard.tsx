import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, PackageCheck, ShoppingCart, TrendingDown, TrendingUp } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { Donut, colPath, daysBetween, monthKey, niceScale, parse } from '@/modules/sales/components/CustomerDashboard';
import '@/modules/sales/sales.css';
import { usePurchaseRows } from './PurchaseTracker';
import { PRIORITIES, REQ_STATUS, linesTotal, projectOf, purchaseOrders, requisitions, type ReqStatus } from './store';

const PERIODS = [1, 6, 12, 24] as const;
const dayKey = (d: Date) => `${monthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;
/** Colours of the stages of a project line (the same on every chart of this page). */
const STAGE_CLS = { todo: 'k-todo', requested: 'k-req', ordered: 'k-ord', received: 'k-rec' } as const;
const REQ_CLS: Record<ReqStatus, string> = { draft: 'p-draft', submitted: 'p-sub', approved: 'p-appr', rejected: 'p-rej', ordered: 'p-ordd' };

/**
 * The purchasing manager's dashboard: what waits for a decision, what is committed and what is late, where the money goes,
 * and how the purchasing of the projects stands. Computed in the browser from the requisitions, the purchase orders and the
 * purchasing form of the production files (the same numbers as the "Suivi des achats"). Charts are plain SVG.
 */
export function PurchasingDashboard() {
  const { t, lang, fmtMoney, fmtNum } = useI18n();
  const locale = lang === 'fr' ? 'fr-CA' : 'en-CA';
  const userName = useUserName();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(12);
  const [hover, setHover] = useState<number | null>(null);
  const { rows: reqs } = useCollection(requisitions);
  const { rows: pos } = useCollection(purchaseOrders);
  const { all, wos } = usePurchaseRows();
  const compact = (v: number) => v.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 });

  const d = useMemo(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const iso = today.toISOString().slice(0, 10);
    const livePos = pos.filter((p) => p.status !== 'cancelled');

    const daily = period === 1;
    const keyOf = daily ? dayKey : monthKey;
    const months: { key: string; date: Date; total: number; count: number }[] = [];
    if (daily) {
      for (let k = 29; k >= 0; k--) {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - k, 12);
        months.push({ key: dayKey(date), date, total: 0, count: 0 });
      }
    } else {
      for (let k = period - 1; k >= 0; k--) {
        const date = new Date(today.getFullYear(), today.getMonth() - k, 1);
        months.push({ key: monthKey(date), date, total: 0, count: 0 });
      }
    }
    const idx = new Map(months.map((m, i) => [m.key, i]));
    const prevStart = daily ? new Date(today.getFullYear(), today.getMonth(), today.getDate() - 59, 12) : new Date(today.getFullYear(), today.getMonth() - period * 2 + 1, 1);
    const prevEnd = months[0].date;
    let prev = 0;
    const bySupplier = new Map<string, number>();
    for (const p of livePos) {
      const at = parse(p.orderedAt);
      const v = linesTotal(p.lines);
      const i = idx.get(keyOf(at));
      if (i !== undefined) {
        months[i].total += v;
        months[i].count += 1;
        bySupplier.set(p.supplier || '—', (bySupplier.get(p.supplier || '—') ?? 0) + v);
      } else if (at >= prevStart && at < prevEnd) prev += v;
    }
    const committed = months.reduce((s, m) => s + m.total, 0);
    const orders = months.reduce((s, m) => s + m.count, 0);
    const suppliers = [...bySupplier.entries()].sort((a, b) => b[1] - a[1]);

    const open = pos.filter((p) => p.status === 'open').sort((a, b) => (a.expectedAt || '9999') < (b.expectedAt || '9999') ? -1 : 1);
    const openValue = open.reduce((s, p) => s + linesTotal(p.lines), 0);
    const late = open.filter((p) => p.expectedAt && p.expectedAt.slice(0, 10) < iso);
    const lateValue = late.reduce((s, p) => s + linesTotal(p.lines), 0);

    const toApprove = reqs.filter((r) => r.status === 'submitted').sort((a, b) => (a.neededBy || '9999') < (b.neededBy || '9999') ? -1 : 1);
    const approveValue = toApprove.reduce((s, r) => s + linesTotal(r.lines), 0);
    const oldest = toApprove.reduce((m, r) => Math.max(m, daysBetween(parse(r.updatedAt || r.createdAt), today)), 0);
    const urgent = toApprove.filter((r) => r.priority === 'urgent').length;
    const toOrder = reqs.filter((r) => r.status === 'approved');
    const toOrderValue = toOrder.reduce((s, r) => s + linesTotal(r.lines), 0);
    const reqSplit = REQ_STATUS.map((s) => ({ ...s, n: reqs.filter((r) => r.status === s.key).length }));

    // Price variance: what the orders cost against what their requisitions estimated.
    let est = 0;
    let real = 0;
    for (const p of livePos) {
      const r = p.requisitionId ? reqs.find((x) => x.id === p.requisitionId) : undefined;
      if (r && parse(p.orderedAt) >= months[0].date) {
        est += linesTotal(r.lines);
        real += linesTotal(p.lines);
      }
    }

    // The purchasing of the projects (lines of the production files).
    const stages = { todo: 0, requested: 0, ordered: 0, received: 0 };
    const projects = new Map<string, { wo: (typeof wos)[number]; todo: number; requested: number; ordered: number; received: number; budget: number }>();
    for (const r of all) {
      stages[r.stage] += 1;
      const p = projects.get(r.wo.id) ?? { wo: r.wo, todo: 0, requested: 0, ordered: 0, received: 0, budget: 0 };
      p[r.stage] += 1;
      p.budget += r.budget;
      projects.set(r.wo.id, p);
    }
    const plist = [...projects.values()].sort((a, b) => b.todo - a.todo || a.wo.dueDate.localeCompare(b.wo.dueDate));
    return { daily, today, iso, months, committed, orders, prev, suppliers, open, openValue, late, lateValue, toApprove, approveValue, oldest, urgent, toOrder, toOrderValue, reqSplit, est, real, stages, plist };
  }, [pos, reqs, all, wos, period]);

  const avg = d.committed / d.months.length;
  const peak = d.months.reduce((p, m, i) => (m.total > d.months[p].total ? i : p), 0);
  const delta = d.prev > 0 ? ((d.committed - d.prev) / d.prev) * 100 : null;
  const variance = d.est > 0 ? ((d.real - d.est) / d.est) * 100 : null;
  const lines = d.stages.todo + d.stages.requested + d.stages.ordered + d.stages.received;
  const nextPo = d.open.find((p) => p.expectedAt && p.expectedAt.slice(0, 10) >= d.iso);
  const supTotal = d.suppliers.reduce((s, x) => s + x[1], 0);

  const W = 640, H = 236, X0 = 52, X1 = 628, Y0 = 14, Y1 = 196;
  const scale = niceScale(Math.max(...d.months.map((m) => m.total), avg));
  const step = (X1 - X0) / d.months.length;
  const bw = Math.min(40, step * 0.62);
  const yOf = (v: number) => Y1 - (v / scale.top) * (Y1 - Y0);
  const monthLabel = (m: Date, i: number) => {
    if (d.daily) return String(m.getDate());
    const name = m.toLocaleDateString(locale, { month: 'short' }).replace('.', '');
    return i === 0 || m.getMonth() === 0 ? `${name} ’${String(m.getFullYear()).slice(2)}` : name;
  };
  const every = Math.ceil(d.months.length / 12);
  const hv = hover !== null ? d.months[hover] : null;
  const pl = period === 1 ? t('1 mois', '1 month') : t(`${period} mois`, `${period} months`);
  const when = (m: Date) => m.toLocaleDateString(locale, d.daily ? { day: 'numeric', month: 'long' } : { month: 'long', year: 'numeric' });
  const tipLeft = hover !== null ? ((X0 + step * (hover + 0.5)) / W) * 100 : 0;
  const daysTo = (iso: string) => daysBetween(d.today, parse(iso));

  return (
    <section className="cd pd" aria-label={t('Tableau de bord des achats', 'Purchasing dashboard')}>
      <div className="cd-filters" role="group" aria-label={t('Période', 'Period')}>
        <span className="small muted">{t('Période', 'Period')}</span>
        <div className="cd-seg">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={p === period ? 'on' : ''} aria-pressed={p === period} onClick={() => { setPeriod(p); setHover(null); }}>
              {p === 1 ? t('1 mois', '1 month') : t(`${p} mois`, `${p} months`)}
            </button>
          ))}
        </div>
        <span className="small faint">{t('Les montants engagés suivent la période; le reste est à ce jour.', 'Committed amounts follow the period; the rest is as of today.')}</span>
      </div>

      <div className="cd-kpis">
        <Link to="/purchasing/orders" className="cd-kpi cd-kpi-hero pd-link">
          <span className="cd-kpi-l">{`${t('Engagé', 'Committed')} · ${pl}`}</span>
          <strong>{fmtMoney(d.committed)}</strong>
          <span className="cd-kpi-s">
            {delta === null ? `${d.orders} ${t(d.orders > 1 ? 'commandes' : 'commande', d.orders > 1 ? 'orders' : 'order')}` : (
              <span className={delta >= 0 ? 'cd-up' : 'cd-down'}>
                {delta >= 0 ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />}
                {delta >= 0 ? '+' : '−'}{fmtNum(Math.abs(delta), 0)} % {t('vs période précédente', 'vs previous period')}
              </span>
            )}
          </span>
        </Link>
        <Link to="/purchasing/requisitions?status=submitted" className={`cd-kpi pd-link${d.urgent ? ' cd-kpi-bad' : ''}`}>
          <span className="cd-kpi-l">{t('À approuver', 'To approve')}</span>
          <strong>{d.toApprove.length}</strong>
          <span className={d.urgent ? 'cd-kpi-s cd-down' : 'cd-kpi-s'}>
            {d.urgent > 0 && <AlertTriangle size={14} aria-hidden="true" />}
            {fmtMoney(d.approveValue)}{d.toApprove.length > 0 && ` · ${t(`la plus ancienne : ${d.oldest} j`, `oldest: ${d.oldest} d`)}`}
          </span>
        </Link>
        <Link to="/purchasing/orders" className="cd-kpi pd-link">
          <span className="cd-kpi-l">{t('Commandes ouvertes', 'Open orders')}</span>
          <strong>{d.open.length}</strong>
          <span className="cd-kpi-s">{fmtMoney(d.openValue)} · {d.toOrder.length} {t('à commander', 'to order')}</span>
        </Link>
        <Link to="/purchasing/orders" className={`cd-kpi pd-link${d.late.length ? ' cd-kpi-bad' : ''}`}>
          <span className="cd-kpi-l">{t('En retard de livraison', 'Late deliveries')}</span>
          <strong>{d.late.length}</strong>
          <span className={d.late.length ? 'cd-kpi-s cd-down' : 'cd-kpi-s cd-up'}>
            {d.late.length ? <AlertTriangle size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
            {d.late.length ? fmtMoney(d.lateValue) : t('Tout est dans les temps', 'Everything is on time')}
          </span>
        </Link>
      </div>

      <ul className="cd-insights" aria-label={t('Repères', 'Highlights')}>
        {d.stages.todo > 0 && (
          <li className="warn">
            <ShoppingCart size={15} aria-hidden="true" />
            <span><Link to="/purchasing/requisitions?vue=suivi"><strong>{d.stages.todo}</strong> {t(d.stages.todo > 1 ? 'lignes de projets pas encore demandées' : 'ligne de projet pas encore demandée', d.stages.todo > 1 ? 'project lines not requested yet' : 'project line not requested yet')}</Link></span>
          </li>
        )}
        {d.toOrder.length > 0 && (
          <li>
            <PackageCheck size={15} aria-hidden="true" />
            <span><Link to="/purchasing/requisitions?status=approved"><strong>{d.toOrder.length}</strong> {t(d.toOrder.length > 1 ? 'réquisitions approuvées à commander' : 'réquisition approuvée à commander', d.toOrder.length > 1 ? 'approved requisitions to order' : 'approved requisition to order')}</Link> · {fmtMoney(d.toOrderValue)}</span>
          </li>
        )}
        {nextPo && (
          <li>
            <CalendarClock size={15} aria-hidden="true" />
            <span>{t('Prochaine livraison', 'Next delivery')} <strong>{nextPo.supplier || nextPo.no}</strong> · {nextPo.expectedAt.slice(0, 10)}</span>
          </li>
        )}
        {variance !== null && (
          <li className={variance > 5 ? 'warn' : ''}>
            {variance > 0 ? <TrendingUp size={15} aria-hidden="true" /> : <TrendingDown size={15} aria-hidden="true" />}
            <span>{t('Commandé vs estimé', 'Ordered vs estimated')} <strong>{variance > 0 ? '+' : '−'}{fmtNum(Math.abs(variance), 1)} %</strong> <span className="faint">({fmtMoney(d.real)} / {fmtMoney(d.est)})</span></span>
          </li>
        )}
        {d.urgent > 0 && (
          <li className="bad">
            <AlertTriangle size={15} aria-hidden="true" />
            <span><strong>{d.urgent}</strong> {t(d.urgent > 1 ? 'demandes urgentes en attente d’approbation' : 'demande urgente en attente d’approbation', d.urgent > 1 ? 'urgent requests waiting for approval' : 'urgent request waiting for approval')}</span>
          </li>
        )}
      </ul>

      <div className="cd-grid">
        <div className="cd-span-8 cd-stack">
        <div className="card card-pad cd-card">
          <div className="cd-head">
            <h3>{d.daily ? t('Commandes par jour · 30 derniers jours', 'Orders by day · last 30 days') : t('Commandes par mois', 'Orders by month')}</h3>
            <div className="cd-legend" aria-hidden="true">
              <span><i className="cd-sw" /> {t('Montant commandé', 'Amount ordered')}</span>
              <span><i className="cd-dash" /> {t('Moyenne', 'Average')} · {fmtMoney(avg)}</span>
            </div>
          </div>
          <div className="cd-plot" onMouseLeave={() => setHover(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t(d.daily ? `Commandes par jour des 30 derniers jours. Total ${fmtMoney(d.committed)}.` : `Commandes mensuelles des ${period} derniers mois. Total ${fmtMoney(d.committed)}.`, d.daily ? `Orders by day for the last 30 days. Total ${fmtMoney(d.committed)}.` : `Monthly orders for the last ${period} months. Total ${fmtMoney(d.committed)}.`)}>
              {scale.ticks.map((v) => (
                <g key={v}>
                  <line x1={X0} x2={X1} y1={yOf(v)} y2={yOf(v)} className={v === 0 ? 'cd-base' : 'cd-grid-l'} />
                  <text x={X0 - 8} y={yOf(v) + 4} textAnchor="end" className="cd-tick">{compact(v)}</text>
                </g>
              ))}
              {d.months.map((m, i) => {
                const x = X0 + step * i + (step - bw) / 2;
                const h = m.total > 0 ? Math.max(2, Y1 - yOf(m.total)) : 0;
                return (
                  <g key={m.key}>
                    {h > 0 && <path d={colPath(x, Y1 - h, bw, h)} className={`cd-bar${hover === i ? ' on' : ''}`} />}
                    {i % every === 0 && <text x={x + bw / 2} y={Y1 + 18} textAnchor="middle" className="cd-tick">{monthLabel(m.date, i)}</text>}
                    <rect x={X0 + step * i} y={Y0} width={step} height={Y1 - Y0 + 24} fill="transparent" tabIndex={0}
                      aria-label={`${when(m.date)} : ${fmtMoney(m.total)}`}
                      onMouseMove={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
                  </g>
                );
              })}
              {avg > 0 && <line x1={X0} x2={X1} y1={yOf(avg)} y2={yOf(avg)} className="cd-avg" />}
              {d.months[peak].total > 0 && <text x={X0 + step * peak + step / 2} y={yOf(d.months[peak].total) - 6} textAnchor="middle" className="cd-peak">{compact(d.months[peak].total)}</text>}
            </svg>
            {hv && (
              <div className="cd-tip" style={{ left: `${tipLeft}%` }} role="status">
                <span>{when(hv.date)}</span>
                <strong>{fmtMoney(hv.total)}</strong>
                <span>{hv.count} {t(hv.count > 1 ? 'commandes' : 'commande', hv.count > 1 ? 'orders' : 'order')}</span>
              </div>
            )}
          </div>
          <details className="cd-table">
            <summary>{t('Voir les données en tableau', 'View the data as a table')}</summary>
            <table className="table">
              <thead><tr><th>{d.daily ? t('Jour', 'Day') : t('Mois', 'Month')}</th><th className="num">{t('Commandes', 'Orders')}</th><th className="num">{t('Montant', 'Amount')}</th></tr></thead>
              <tbody>
                {d.months.map((m) => <tr key={m.key}><td>{when(m.date)}</td><td className="num">{m.count}</td><td className="num">{fmtMoney(m.total)}</td></tr>)}
              </tbody>
            </table>
          </details>
        </div>
        <div className="card card-pad cd-card">
          <h3>{`${t('Dépenses par fournisseur', 'Spend by supplier')} · ${pl}`}</h3>
          {d.suppliers.length === 0 ? <p className="small muted" style={{ margin: 0 }}>—</p> : (
            <ul className="cd-hbars">
              {d.suppliers.slice(0, 7).map(([name, v]) => (
                <li key={name} title={`${name} : ${fmtMoney(v)}`}>
                  <span className="cd-hl">{name}</span>
                  <span className="cd-track"><span style={{ width: `${(v / d.suppliers[0][1]) * 100}%`, minWidth: 3 }} /></span>
                  <span className="cd-hv">{fmtMoney(v)} <span className="faint">· {fmtNum((v / supTotal) * 100, 0)} %</span></span>
                </li>
              ))}
            </ul>
          )}
          {d.suppliers.length > 7 && <p className="small faint" style={{ margin: '10px 0 0' }}>{t(`+ ${d.suppliers.length - 7} autres fournisseurs`, `+ ${d.suppliers.length - 7} more suppliers`)}</p>}
        </div>

        </div>

        <div className="cd-span-4 cd-stack">
          <div className="card card-pad cd-card">
            <h3>{t('Réquisitions par état', 'Requisitions by status')}</h3>
            {reqs.length === 0 ? <p className="small muted" style={{ margin: 0 }}>—</p> : (
              <div className="cd-donut-wrap">
                <Donut total={reqs.length} label={t('réquisitions · répartition par état', 'requisitions · split by status')} parts={d.reqSplit.map((s) => ({ id: s.key, value: s.n, cls: REQ_CLS[s.key], name: t(s.label) }))} />
                <ul className="cd-donut-l">
                  {d.reqSplit.map((s) => <li key={s.key}><i className={`cd-dot ${REQ_CLS[s.key]}`} aria-hidden="true" /><span>{t(s.label)}</span><strong>{s.n}</strong></li>)}
                </ul>
              </div>
            )}
          </div>
          <div className="card card-pad cd-card">
            <h3>{t('Achats des projets', 'Project purchasing')}</h3>
            {lines === 0 ? <p className="small muted" style={{ margin: 0 }}>{t('Aucune ligne à acheter dans les dossiers.', 'No line to buy in the files.')}</p> : (
              <>
                <div className="pd-stack" role="img" aria-label={t(`${lines} lignes : ${d.stages.todo} à demander, ${d.stages.requested} demandées, ${d.stages.ordered} commandées, ${d.stages.received} reçues`, `${lines} lines: ${d.stages.todo} to request, ${d.stages.requested} requested, ${d.stages.ordered} ordered, ${d.stages.received} received`)}>
                  {(['todo', 'requested', 'ordered', 'received'] as const).map((k) => d.stages[k] > 0 && <span key={k} className={STAGE_CLS[k]} style={{ flexGrow: d.stages[k] }} title={`${d.stages[k]}`} />)}
                </div>
                <ul className="pd-keys">
                  {([['todo', 'À demander', 'To request'], ['requested', 'Demandé', 'Requested'], ['ordered', 'Commandé', 'Ordered'], ['received', 'Reçu', 'Received']] as const).map(([k, fr, en]) => (
                    <li key={k}><i className={`cd-dot ${STAGE_CLS[k]}`} aria-hidden="true" /><span>{t(fr, en)}</span><strong>{d.stages[k]}</strong></li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>

        <div className="card card-pad cd-card cd-span-7">
          <div className="cd-head"><h3>{t('Réquisitions à approuver', 'Requisitions to approve')}</h3><Link className="small" to="/purchasing/requisitions?status=submitted">{t('Voir tout', 'See all')}</Link></div>
          {d.toApprove.length === 0 ? (
            <p className="small cd-up" style={{ margin: 0 }}><CheckCircle2 size={14} aria-hidden="true" /> {t('Rien à approuver.', 'Nothing to approve.')}</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>No</th><th>{t('Titre', 'Title')}</th><th>{t('Requis le', 'Needed by')}</th><th>{t('Priorité', 'Priority')}</th><th className="num">{t('Estimé', 'Estimate')}</th></tr></thead>
                <tbody>
                  {d.toApprove.slice(0, 6).map((r) => (
                    <tr key={r.id}>
                      <td className="mono"><Link to={`/purchasing/requisitions?open=${r.id}`}>{r.no}</Link></td>
                      <td>{r.title}<small className="pd-sub">{r.requesterId ? userName(r.requesterId) : ''}{projectOf(r) ? ` · ${projectOf(r)}` : ''}</small></td>
                      <td className="muted">{r.neededBy ? r.neededBy.slice(0, 10) : '—'}</td>
                      <td>{r.priority === 'urgent' ? <span className="badge badge-err"><AlertTriangle size={12} aria-hidden="true" /> {t(PRIORITIES.find((x) => x.key === r.priority)!.label)}</span> : <span className="badge">{t(PRIORITIES.find((x) => x.key === r.priority)!.label)}</span>}</td>
                      <td className="num">{fmtMoney(linesTotal(r.lines))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card card-pad cd-card cd-span-5">
          <h3>{t('Livraisons attendues', 'Expected deliveries')}</h3>
          {d.open.length === 0 ? (
            <p className="small cd-up" style={{ margin: 0 }}><CheckCircle2 size={14} aria-hidden="true" /> {t('Aucune commande en attente.', 'No order waiting.')}</p>
          ) : (
            <ul className="cd-due">
              {d.open.slice(0, 6).map((p) => {
                const days = p.expectedAt ? daysTo(p.expectedAt) : 0;
                const max = Math.max(...d.open.slice(0, 6).map((x) => linesTotal(x.lines)), 1);
                return (
                  <li key={p.id} className={days < 0 ? 'late' : ''}>
                    <span className="mono"><Link to="/purchasing/orders">{p.no}</Link></span>
                    <span className="cd-due-when">
                      {days < 0 ? <><AlertTriangle size={13} aria-hidden="true" /> {-days} {t('j de retard', 'd late')}</> : days === 0 ? t('Aujourd’hui', 'Today') : t(`Dans ${days} j`, `In ${days} d`)}
                      <span className="faint"> · {p.supplier || '—'}</span>
                    </span>
                    <span className="cd-track"><span className={days < 0 ? 'a-b61' : ''} style={{ width: `${(linesTotal(p.lines) / max) * 100}%`, minWidth: 3 }} /></span>
                    <span className="cd-hv">{fmtMoney(linesTotal(p.lines))}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card card-pad cd-card cd-span-12">
          <div className="cd-head"><h3>{t('Projets à acheter', 'Projects to buy for')}</h3><Link className="small" to="/purchasing/requisitions?vue=suivi">{t('Suivi des achats', 'Purchase follow-up')}</Link></div>
          {d.plist.length === 0 ? <p className="small muted" style={{ margin: 0 }}>—</p> : (
            <ul className="pd-projects">
              {d.plist.slice(0, 6).map((p) => {
                const n = p.todo + p.requested + p.ordered + p.received;
                return (
                  <li key={p.wo.id}>
                    <span className="pd-pname"><b className="mono">{p.wo.no}</b><small>{p.wo.project}</small></span>
                    <span className="pd-stack pd-stack-s" role="img" aria-label={`${p.todo} / ${p.requested} / ${p.ordered} / ${p.received}`}>
                      {(['todo', 'requested', 'ordered', 'received'] as const).map((k) => p[k] > 0 && <span key={k} className={STAGE_CLS[k]} style={{ flexGrow: p[k] }} title={`${k}: ${p[k]}`} />)}
                    </span>
                    <span className={p.todo ? 'pd-todo' : 'faint'}>{p.todo ? t(`${p.todo} à demander`, `${p.todo} to request`) : t('Tout demandé', 'All requested')}</span>
                    <span className="faint small">{n} {t('lignes', 'lines')}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      <p className="small faint" style={{ margin: 0 }}><Clock size={12} aria-hidden="true" /> {t('Ces chiffres viennent des réquisitions, des commandes d’achat et des formulaires d’achats des dossiers de production.', 'These figures come from the requisitions, the purchase orders and the purchasing forms of the production files.')}</p>
    </section>
  );
}
