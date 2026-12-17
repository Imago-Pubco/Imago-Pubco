import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, TrendingDown, TrendingUp } from 'lucide-react';
import { useI18n } from '@/i18n';
import type { CustomerCard, DocType, InvoiceLite } from '../customerTypes';
import { CustomerDocs, invoiceRow, type DocTarget } from './CustomerDocs';

/**
 * Customer dashboard (Ventes → Clients → fiche). READ ONLY; every tile, bar and line opens the list behind it (CustomerDocs): everything is computed in the browser from the customer's
 * latest sales invoices (up to 500) and the numbers already on the card. Charts are plain SVG/HTML, no library.
 */

const DAY = 86_400_000;
const PERIODS = [6, 12, 24] as const;

/** Whole days between two yyyy-mm-dd dates (b - a). */
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
const parse = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00`);
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** A round axis: ~4 intervals with 1, 2, 2.5, 5 or 10 steps. */
function niceScale(max: number) {
  if (max <= 0) return { top: 1, ticks: [0, 1] };
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  const top = step * Math.ceil(max / step);
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return { top, ticks };
}

/** Columns with rounded data-ends, anchored to the baseline. */
const colPath = (x: number, y: number, w: number, h: number, r = 4) => {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
};

interface Props {
  /** Customer number, to load documents from BC. */
  no: string;
  card: CustomerCard;
  /** Credit limit and balance from the customer card, to draw the credit meter. */
  creditLimit: number | null;
  balance: number | null;
}

export function CustomerDashboard({ no, card, creditLimit, balance }: Props) {
  const { t, lang, fmtMoney, fmtNum } = useI18n();
  const locale = lang === 'fr' ? 'fr-CA' : 'en-CA';
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(12);
  const [hover, setHover] = useState<number | null>(null);
  const [target, setTarget] = useState<DocTarget | null>(null);
  const openList = (title: string, items: InvoiceLite[]) => setTarget({ kind: 'list', title, type: 'invoices', rows: items.map(invoiceRow) });

  const all: InvoiceLite[] = card.invoices.data ?? [];
  const cur = all[0]?.currency || String(card.currency.data?.code ?? '') || 'CAD';
  const money = (n: number) => fmtMoney(n, cur);
  const compact = (n: number) => n.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 });

  const d = useMemo(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    // Drafts and cancelled invoices are not sales.
    const live = all.filter((i) => i.status !== 'Draft' && i.status !== 'Canceled');

    // Month buckets, oldest to newest, ending on the current month; plus the same number of months before (for the delta).
    const months: { key: string; date: Date; total: number; count: number; items: InvoiceLite[] }[] = [];
    for (let k = period - 1; k >= 0; k--) {
      const date = new Date(today.getFullYear(), today.getMonth() - k, 1);
      months.push({ key: monthKey(date), date, total: 0, count: 0, items: [] });
    }
    const idx = new Map(months.map((m, i) => [m.key, i]));
    const prevStart = new Date(today.getFullYear(), today.getMonth() - period * 2 + 1, 1);
    const prevEnd = new Date(today.getFullYear(), today.getMonth() - period + 1, 1);
    let prev = 0;
    for (const i of live) {
      const dt = parse(i.invoiceDate);
      const at = idx.get(monthKey(dt));
      if (at !== undefined) {
        months[at].total += i.total;
        months[at].count += 1;
        months[at].items.push(i);
      } else if (dt >= prevStart && dt < prevEnd) prev += i.total;
    }
    const sales = months.reduce((s, m) => s + m.total, 0);
    const count = months.reduce((s, m) => s + m.count, 0);

    // Receivables: what is still to be paid, by days past due.
    const open = live.filter((i) => i.remaining > 0.005);
    const buckets = [
      { id: 'current', fr: 'À échoir', en: 'Not due yet', amount: 0, n: 0, items: [] as InvoiceLite[] },
      { id: 'b30', fr: '1 à 30 jours de retard', en: '1–30 days late', amount: 0, n: 0, items: [] as InvoiceLite[] },
      { id: 'b60', fr: '31 à 60 jours de retard', en: '31–60 days late', amount: 0, n: 0, items: [] as InvoiceLite[] },
      { id: 'b61', fr: '61 jours et plus', en: '61+ days late', amount: 0, n: 0, items: [] as InvoiceLite[] },
    ];
    for (const i of open) {
      const late = daysBetween(parse(i.dueDate), today);
      const b = late <= 0 ? buckets[0] : late <= 30 ? buckets[1] : late <= 60 ? buckets[2] : buckets[3];
      b.amount += i.remaining;
      b.n += 1;
      b.items.push(i);
    }
    const receivable = buckets.reduce((s, b) => s + b.amount, 0);
    const overdue = receivable - buckets[0].amount;
    const overdueN = open.length - buckets[0].n;

    const latest = [...live].sort((a, b) => (a.invoiceDate < b.invoiceDate ? 1 : -1)).slice(0, 8);
    const inPeriod = months.flatMap((m) => m.items).sort((a, b) => (a.invoiceDate < b.invoiceDate ? 1 : -1));
    const late = buckets.slice(1).flatMap((b) => b.items);
    return { today, months, sales, count, prev, buckets, receivable, overdue, overdueN, latest, inPeriod, open, late };
  }, [all, period]);

  const peak = d.months.reduce((p, m, i) => (m.total > d.months[p].total ? i : p), 0);
  const avg = d.sales / d.months.length;
  // The trend is only shown when the loaded invoices reach back to the start of the previous period: otherwise "+1 700 %" would only mean "no older data".
  const oldest = all.reduce((m, i) => (i.invoiceDate < m ? i.invoiceDate : m), '9999-12-31');
  const prevStartKey = monthKey(new Date(d.today.getFullYear(), d.today.getMonth() - period * 2 + 1, 1));
  const covered = all.length > 0 && all.length < 500 && oldest.slice(0, 7) <= prevStartKey;
  const delta = covered && d.prev > 0 ? ((d.sales - d.prev) / d.prev) * 100 : null;
  const invoicesOk = card.invoices.state === 'ok';
  const used = creditLimit && creditLimit > 0 && balance !== null ? balance / creditLimit : null;
  const hist = card.history.data;

  // --- sales chart geometry (SVG units; the SVG scales to its container) ---
  const W = 640, H = 236, X0 = 52, X1 = 628, Y0 = 14, Y1 = 196;
  const scale = niceScale(Math.max(...d.months.map((m) => m.total), avg));
  const step = (X1 - X0) / d.months.length;
  const bw = Math.min(40, step * 0.62);
  const yOf = (v: number) => Y1 - (v / scale.top) * (Y1 - Y0);
  const monthLabel = (m: Date, i: number) => {
    const name = m.toLocaleDateString(locale, { month: 'short' }).replace('.', '');
    return i === 0 || m.getMonth() === 0 ? `${name} ’${String(m.getFullYear()).slice(2)}` : name;
  };
  // Show roughly 12 labels at most.
  const every = Math.ceil(d.months.length / 12);
  const hv = hover !== null ? d.months[hover] : null;
  const tipLeft = hover !== null ? ((X0 + step * (hover + 0.5)) / W) * 100 : 0;

  return (
    <section className="cd" aria-label={t('Tableau de bord du client', 'Customer dashboard')}>
      <div className="cd-filters" role="group" aria-label={t('Période', 'Period')}>
        <span className="small muted">{t('Période', 'Period')}</span>
        <div className="cd-seg">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={p === period ? 'on' : ''} aria-pressed={p === period} onClick={() => { setPeriod(p); setHover(null); }}>
              {p} {t('mois', 'months')}
            </button>
          ))}
        </div>
        <span className="small faint">{t('Le solde et les retards sont calculés à ce jour.', 'Balance and late amounts are as of today.')}</span>
      </div>

      {!invoicesOk && (
        <p className="small cu-warn" role="alert">
          <AlertTriangle size={14} aria-hidden="true" />{' '}
          {t('Les factures ne sont pas accessibles avec la connexion actuelle : les graphiques de ventes sont vides.', 'Invoices are not accessible with the current connection: the sales charts are empty.')}
          {card.invoices.message ? ` (${card.invoices.http ?? ''} ${card.invoices.message})` : ''}
        </p>
      )}

      <div className="cd-kpis">
        <button type="button" className="cd-kpi cd-kpi-hero cd-click" onClick={() => openList(t(`Factures · ${period} mois`, `Invoices · ${period} months`), d.inPeriod)}>
          <span className="cd-kpi-l">{t(`Ventes · ${period} mois`, `Sales · ${period} months`)}</span>
          <strong>{money(d.sales)}</strong>
          <span className="cd-kpi-s">
            {delta === null ? (
              t('Avant taxes', 'Before tax')
            ) : (
              <span className={delta >= 0 ? 'cd-up' : 'cd-down'}>
                {delta >= 0 ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />}
                {delta >= 0 ? '+' : '−'}{fmtNum(Math.abs(delta), 0)} % {t('vs période précédente', 'vs previous period')}
              </span>
            )}
          </span>
        </button>
        <button type="button" className="cd-kpi cd-click" onClick={() => openList(t(`Factures · ${period} mois`, `Invoices · ${period} months`), d.inPeriod)}>
          <span className="cd-kpi-l">{t('Facture moyenne', 'Average invoice')}</span>
          <strong>{d.count ? money(d.sales / d.count) : '—'}</strong>
          <span className="cd-kpi-s">{d.count} {t(d.count > 1 ? 'factures' : 'facture', d.count > 1 ? 'invoices' : 'invoice')}</span>
        </button>
        <button type="button" className="cd-kpi cd-click" onClick={() => openList(t('Factures ouvertes (solde à recevoir)', 'Open invoices (receivable)'), d.open)}>
          <span className="cd-kpi-l">{t('Solde à recevoir', 'Receivable')}</span>
          <strong>{money(d.receivable)}</strong>
          <span className="cd-kpi-s">{t('Taxes incluses', 'Tax included')}</span>
        </button>
        <button type="button" className={`cd-kpi cd-click${d.overdue > 0 ? ' cd-kpi-bad' : ''}`} onClick={() => openList(t('Factures en retard', 'Late invoices'), d.late)}>
          <span className="cd-kpi-l">{t('En souffrance', 'Overdue')}</span>
          <strong>{money(d.overdue)}</strong>
          <span className={d.overdue > 0 ? 'cd-kpi-s cd-down' : 'cd-kpi-s cd-up'}>
            {d.overdue > 0 ? <AlertTriangle size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
            {d.overdue > 0 ? `${d.overdueN} ${t(d.overdueN > 1 ? 'factures en retard' : 'facture en retard', d.overdueN > 1 ? 'late invoices' : 'late invoice')}` : t('Aucun retard', 'Nothing late')}
          </span>
        </button>
      </div>

      <div className="cd-grid">
        <div className="card card-pad cd-card cd-span-8">
          <div className="cd-head">
            <h3>{t('Ventes par mois', 'Sales by month')}</h3>
            <div className="cd-legend" aria-hidden="true">
              <span><i className="cd-sw" /> {t('Ventes avant taxes', 'Sales before tax')}</span>
              <span><i className="cd-dash" /> {t('Moyenne', 'Average')} · {money(avg)}</span>
            </div>
          </div>
          <div className="cd-plot" onMouseLeave={() => setHover(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t(`Ventes mensuelles des ${period} derniers mois. Total ${money(d.sales)}. Le mois le plus fort est ${monthLabel(d.months[peak].date, peak)} avec ${money(d.months[peak].total)}.`, `Monthly sales over the last ${period} months. Total ${money(d.sales)}. The strongest month is ${monthLabel(d.months[peak].date, peak)} with ${money(d.months[peak].total)}.`)}>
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
                    <rect
                      x={X0 + step * i} y={Y0} width={step} height={Y1 - Y0 + 24} fill="transparent" tabIndex={0}
                      aria-label={`${m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })} : ${money(m.total)}`}
                      className="cd-hit"
                      onMouseMove={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                      onClick={() => openList(m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' }), m.items)}
                      onKeyDown={(e) => e.key === 'Enter' && openList(m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' }), m.items)}
                    />
                  </g>
                );
              })}
              {avg > 0 && <line x1={X0} x2={X1} y1={yOf(avg)} y2={yOf(avg)} className="cd-avg" />}
              {d.months[peak].total > 0 && (
                <text x={X0 + step * peak + step / 2} y={yOf(d.months[peak].total) - 6} textAnchor="middle" className="cd-peak">{compact(d.months[peak].total)}</text>
              )}
            </svg>
            {hv && (
              <div className="cd-tip" style={{ left: `${tipLeft}%` }} role="status">
                <span>{hv.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</span>
                <strong>{money(hv.total)}</strong>
                <span>{hv.count} {t(hv.count > 1 ? 'factures' : 'facture', hv.count > 1 ? 'invoices' : 'invoice')}{avg > 0 && hv.total > 0 ? ` · ${hv.total >= avg ? '+' : '−'}${fmtNum((Math.abs(hv.total - avg) / avg) * 100, 0)} % ${t('vs moyenne', 'vs average')}` : ''}</span>
              </div>
            )}
          </div>
          <details className="cd-table">
            <summary>{t('Voir les données en tableau', 'View the data as a table')}</summary>
            <table className="table">
              <thead><tr><th>{t('Mois', 'Month')}</th><th className="num">{t('Factures', 'Invoices')}</th><th className="num">{t('Ventes', 'Sales')}</th></tr></thead>
              <tbody>
                {d.months.map((m) => (
                  <tr key={m.key} className="cd-row-click" onClick={() => openList(m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' }), m.items)}><td>{m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</td><td className="num">{m.count}</td><td className="num">{money(m.total)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>

        <div className="cd-span-4 cd-stack">
          <div className="card card-pad cd-card">
            <h3>{t('Crédit utilisé', 'Credit used')}</h3>
            {used === null ? (
              <p className="small muted" style={{ margin: 0 }}>{t('Aucune limite de crédit au dossier.', 'No credit limit on file.')}</p>
            ) : (
              <>
                <div className="cd-meter" role="img" aria-label={`${fmtNum(used * 100, 0)} %`}>
                  <span className={used > 1 ? 'crit' : used >= 0.8 ? 'warn' : ''} style={{ width: `${Math.min(100, used * 100)}%` }} />
                </div>
                <div className="cd-meter-l">
                  <strong>{fmtNum(used * 100, 0)} %</strong>
                  <span className="small muted">{money(balance ?? 0)} {t('sur', 'of')} {money(creditLimit ?? 0)}</span>
                </div>
                {used >= 0.8 && (
                  <p className={`small ${used > 1 ? 'cd-down' : 'cd-warnt'}`} style={{ margin: '8px 0 0' }}>
                    <AlertTriangle size={14} aria-hidden="true" /> {used > 1 ? t('Limite de crédit dépassée.', 'Credit limit exceeded.') : t('Près de la limite de crédit.', 'Close to the credit limit.')}
                  </p>
                )}
              </>
            )}
          </div>
          <div className="card card-pad cd-card">
            <h3>{t('Activité', 'Activity')}</h3>
            {hist ? (
              <ul className="cd-hbars">
                {([['quotes', t('Soumissions', 'Quotes')], ['orders', t('Commandes', 'Orders')], ['invoices', t('Factures', 'Invoices')], ['creditMemos', t('Notes de crédit', 'Credit memos')], ['shipments', t('Expéditions', 'Shipments')]] as const).map(([k, label]) => {
                  const max = Math.max(1, ...Object.values(hist));
                  return (
                    <li key={k}>
                      <button type="button" className="cd-hbtn" title={`${label} : ${hist[k]}`} onClick={() => setTarget({ kind: 'list', title: label, type: k as DocType })}>
                        <span className="cd-hl">{label}</span>
                        <span className="cd-track"><span style={{ width: `${(hist[k] / max) * 100}%`, minWidth: hist[k] > 0 ? 3 : 0 }} /></span>
                        <span className="cd-hv">{hist[k] >= 500 ? '500+' : hist[k]}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="small muted" style={{ margin: 0 }}>—</p>
            )}
          </div>
        </div>

        <div className="card card-pad cd-card cd-span-5">
          <h3>{t('Âge des comptes à recevoir', 'Receivables aging')}</h3>
          {d.receivable <= 0 ? (
            <p className="small cd-up" style={{ margin: 0 }}><CheckCircle2 size={14} aria-hidden="true" /> {t('Aucun solde ouvert.', 'No open balance.')}</p>
          ) : (
            <ul className="cd-hbars cd-aging">
              {d.buckets.map((b) => (
                <li key={b.id}>
                  <button type="button" className="cd-hbtn" title={`${t(b.fr, b.en)} : ${money(b.amount)} · ${b.n} ${t('facture(s)', 'invoice(s)')}`} onClick={() => openList(`${t('Âge des comptes', 'Aging')} · ${t(b.fr, b.en)}`, b.items)}>
                    <span className="cd-hl">{t(b.fr, b.en)}</span>
                    <span className="cd-track"><span className={`a-${b.id}`} style={{ width: `${(b.amount / d.receivable) * 100}%`, minWidth: b.amount > 0 ? 3 : 0 }} /></span>
                    <span className="cd-hv">{money(b.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card card-pad cd-card cd-span-7">
          <div className="cd-head">
            <h3>{t('Dernières factures', 'Latest invoices')}</h3>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTarget({ kind: 'list', title: t('Toutes les factures', 'All invoices'), type: 'invoices' })}>{t('Toutes', 'All')}</button>
          </div>
          {d.latest.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>—</p>
          ) : (
            <div className="table-wrap">
              <table className="table cu-click">
                <thead><tr><th>{t('Facture', 'Invoice')}</th><th>{t('Date', 'Date')}</th><th>{t('Échéance', 'Due')}</th><th className="num">{t('Montant', 'Amount')}</th><th className="num">{t('Solde', 'Balance')}</th><th>{t('Statut', 'Status')}</th></tr></thead>
                <tbody>
                  {d.latest.map((i) => {
                    const late = i.remaining > 0.005 && daysBetween(parse(i.dueDate), d.today) > 0;
                    return (
                      <tr key={i.number} tabIndex={0} onClick={() => setTarget({ kind: 'doc', type: 'invoices', number: i.number })} onKeyDown={(e) => e.key === 'Enter' && setTarget({ kind: 'doc', type: 'invoices', number: i.number })}>
                        <td className="mono">{i.number}</td>
                        <td>{i.invoiceDate.slice(0, 10)}</td>
                        <td>{i.dueDate.slice(0, 10)}</td>
                        <td className="num">{money(i.totalIncl)}</td>
                        <td className="num">{i.remaining > 0.005 ? money(i.remaining) : '—'}</td>
                        <td>
                          {i.remaining <= 0.005 ? <span className="badge badge-ok"><CheckCircle2 size={12} aria-hidden="true" /> {t('Payée', 'Paid')}</span>
                            : late ? <span className="badge badge-err"><AlertTriangle size={12} aria-hidden="true" /> {t('En retard', 'Late')}</span>
                            : <span className="badge">{t('Ouverte', 'Open')}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {target && <CustomerDocs no={no} target={target} onClose={() => setTarget(null)} />}
    </section>
  );
}
