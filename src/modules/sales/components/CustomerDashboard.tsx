import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, Repeat, TrendingDown, TrendingUp } from 'lucide-react';
import { useI18n } from '@/i18n';
import { INVOICE_MAX, type CustomerCard, type DocType, type InvoiceLite } from '../customerTypes';
import { CustomerDocs, invoiceRow, type DocTarget } from './CustomerDocs';

/**
 * Customer dashboard (Ventes → Clients → fiche). READ ONLY; every tile, bar and line opens the list behind it (CustomerDocs): everything is computed in the browser from the customer's
 * sales invoices of the last five years and the numbers already on the card. Charts are plain SVG/HTML, no library.
 */

const DAY = 86_400_000;
/** Months; 60 = the last five years. */
const PERIODS = [6, 12, 24, 60] as const;

/** Whole days between two yyyy-mm-dd dates (b - a). */
export const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
export const parse = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00`);
export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** A round axis: ~4 intervals with 1, 2, 2.5, 5 or 10 steps. */
export function niceScale(max: number) {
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
export const colPath = (x: number, y: number, w: number, h: number, r = 4) => {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
};

/** Donut: arcs with a small gap, the total in the middle. Colours come from the .cd variables. */
export function Donut({ parts, total, label }: { parts: { id: string; value: number; cls: string; name: string }[]; total: number; label: string }) {
  const R = 52, C = 2 * Math.PI * R, GAP = 3;
  let acc = 0;
  return (
    <svg viewBox="0 0 140 140" className="cd-donut" role="img" aria-label={label}>
      <circle cx="70" cy="70" r={R} className="cd-donut-bg" />
      {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
        const len = (p.value / total) * C;
        const dash = Math.max(0, len - (parts.filter((x) => x.value > 0).length > 1 ? GAP : 0));
        const el = <circle key={p.id} cx="70" cy="70" r={R} className={`cd-donut-arc ${p.cls}`} strokeDasharray={`${dash} ${C - dash}`} strokeDashoffset={-acc} transform="rotate(-90 70 70)"><title>{p.name}</title></circle>;
        acc += len;
        return el;
      })}
      <text x="70" y="68" textAnchor="middle" className="cd-donut-n">{total}</text>
      <text x="70" y="86" textAnchor="middle" className="cd-tick">{label.split(' · ')[0]}</text>
    </svg>
  );
}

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
  const [view, setView] = useState<'compare' | 'timeline'>('compare');
  const plabel = (p: number) => (p === 60 ? t('5 ans', '5 years') : `${p} ${t('mois', 'months')}`);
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

    // Year comparison: 6 and 12 months compare this year with last year, 24 months three years, 5 years five.
    const thisYear = today.getFullYear();
    const nYears = period <= 12 ? 2 : period === 24 ? 3 : 5;
    const years = Array.from({ length: nYears }, (_, k) => thisYear - nYears + 1 + k);
    const cells: Record<number, { total: number; count: number; items: InvoiceLite[] }[]> = {};
    for (const y of years) cells[y] = Array.from({ length: 12 }, () => ({ total: 0, count: 0, items: [] as InvoiceLite[] }));
    for (const i of live) {
      const dt = parse(i.invoiceDate);
      const c = cells[dt.getFullYear()]?.[dt.getMonth()];
      if (c) { c.total += i.total; c.count += 1; c.items.push(i); }
    }
    const yearTotal = (y: number) => (cells[y] ?? []).reduce((sum, c) => sum + c.total, 0);

    // Invoices of the period by state (paid / open and not due / late), by tax-included amount.
    const split = { paid: { n: 0, amount: 0 }, open: { n: 0, amount: 0 }, late: { n: 0, amount: 0 } };
    for (const i of live) {
      if (parse(i.invoiceDate) < months[0].date) continue;
      const isOpen = i.remaining > 0.005;
      const k = !isOpen ? 'paid' : daysBetween(parse(i.dueDate), today) > 0 ? 'late' : 'open';
      split[k].n += 1;
      split[k].amount += i.totalIncl;
    }
    // What to collect next: open invoices by due date (late ones first).
    const upcoming = open.map((i) => ({ i, days: daysBetween(today, parse(i.dueDate)) })).sort((a, b) => a.days - b.days).slice(0, 6);
    // Rhythm of the account.
    const dates = live.map((i) => i.invoiceDate.slice(0, 10)).sort();
    const lastDate = dates.length ? dates[dates.length - 1] : null;
    const sinceLast = lastDate ? daysBetween(parse(lastDate), today) : null;
    const interval = dates.length > 1 ? daysBetween(parse(dates[0]), parse(lastDate as string)) / (dates.length - 1) : null;
    return { thisYear, years, cells, yearTotal, today, months, sales, count, prev, buckets, receivable, overdue, overdueN, latest, inPeriod, open, late, split, upcoming, lastDate, sinceLast, interval };
  }, [all, period]);

  const peak = d.months.reduce((p, m, i) => (m.total > d.months[p].total ? i : p), 0);
  const avg = d.sales / d.months.length;
  // The trend is only shown when the loaded invoices reach back to the start of the previous period: otherwise "+1 700 %" would only mean "no older data".
  const oldest = all.reduce((m, i) => (i.invoiceDate < m ? i.invoiceDate : m), '9999-12-31');
  const prevStartKey = monthKey(new Date(d.today.getFullYear(), d.today.getMonth() - period * 2 + 1, 1));
  const covered = all.length > 0 && all.length < INVOICE_MAX && oldest.slice(0, 7) <= prevStartKey;
  const delta = covered && d.prev > 0 ? ((d.sales - d.prev) / d.prev) * 100 : null;
  const salesLoading = card.invoices.state === 'loading';
  const invoicesOk = card.invoices.state === 'ok' || salesLoading;
  const used = creditLimit && creditLimit > 0 && balance !== null ? balance / creditLimit : null;
  const hist = card.history.data;

  // --- sales chart geometry (SVG units; the SVG scales to its container) ---
  const W = 640, H = 236, X0 = 52, X1 = 628, Y0 = 14, Y1 = 196;
  const yColor = (y: number) => `var(--cd-y${Math.min(5, Math.max(0, d.thisYear - y))})`;
  const monthName = (m: number, style: 'short' | 'long' = 'short') => new Date(2000, m, 1).toLocaleDateString(locale, { month: style }).replace('.', '');
  const ymLabel = (y: number, m: number) => new Date(y, m, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' });

  // Comparison: 12 month groups, one column per year side by side (oldest on the left), one colour per year.
  const cmpMax = Math.max(0, ...d.years.flatMap((y) => d.cells[y].map((c) => c.total)));
  const cmpScale = niceScale(cmpMax);
  const gStep = (X1 - X0) / 12;
  const gW = gStep * 0.84;
  const GAP = 2;
  const cbw = (gW - GAP * (d.years.length - 1)) / d.years.length;
  const cmpY = (v: number) => Y1 - (v / cmpScale.top) * (Y1 - Y0);
  const barX = (m: number, j: number) => X0 + gStep * m + (gStep - gW) / 2 + j * (cbw + GAP);

  // Timeline: one column per month, coloured by its year.
  const scale = niceScale(Math.max(...d.months.map((m) => m.total), avg));
  const step = (X1 - X0) / d.months.length;
  const bw = Math.min(40, Math.max(3, step * 0.62));
  const yOf = (v: number) => Y1 - (v / scale.top) * (Y1 - Y0);
  const monthLabel = (m: Date, i: number) => {
    if (d.months.length > 24) return m.getMonth() === 0 || i === 0 ? String(m.getFullYear()) : '';
    const name = m.toLocaleDateString(locale, { month: 'short' }).replace('.', '');
    return i === 0 || m.getMonth() === 0 ? `${name} ’${String(m.getFullYear()).slice(2)}` : name;
  };
  const every = d.months.length > 24 ? 1 : Math.ceil(d.months.length / 12);
  const tlYears = [...new Set(d.months.map((m) => m.date.getFullYear()))];

  const hv = view === 'timeline' && hover !== null ? d.months[hover] : null;
  const tipLeft = hover === null ? 0 : view === 'compare' ? ((X0 + gStep * (hover + 0.5)) / W) * 100 : ((X0 + step * (hover + 0.5)) / W) * 100;
  const pct = (a: number, b: number) => `${a >= b ? '+' : '−'}${fmtNum((Math.abs(a - b) / b) * 100, 0)} %`;
  const nInv = (n: number) => `${n} ${t(n > 1 ? 'factures' : 'facture', n > 1 ? 'invoices' : 'invoice')}`;

  return (
    <section className={`cd${salesLoading ? ' cd-loading' : ''}`} aria-label={t('Tableau de bord du client', 'Customer dashboard')} aria-busy={salesLoading}>
      <div className="cd-filters" role="group" aria-label={t('Période', 'Period')}>
        <span className="small muted">{t('Période', 'Period')}</span>
        <div className="cd-seg">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={p === period ? 'on' : ''} aria-pressed={p === period} onClick={() => { setPeriod(p); setHover(null); }}>
              {plabel(p)}
            </button>
          ))}
        </div>
        <span className="small faint">{t('Le solde et les retards sont calculés à ce jour.', 'Balance and late amounts are as of today.')}</span>
      </div>

      {salesLoading && <p className="small muted cd-loading-note" role="status">{t('Chargement des ventes depuis Business Central…', 'Loading sales from Business Central…')}</p>}

      {!invoicesOk && (
        <p className="small cu-warn" role="alert">
          <AlertTriangle size={14} aria-hidden="true" />{' '}
          {t('Les factures ne sont pas accessibles avec la connexion actuelle : les graphiques de ventes sont vides.', 'Invoices are not accessible with the current connection: the sales charts are empty.')}
          {card.invoices.message ? ` (${card.invoices.http ?? ''} ${card.invoices.message})` : ''}
        </p>
      )}

      <div className="cd-kpis">
        <button type="button" className="cd-kpi cd-kpi-hero cd-click" onClick={() => openList(`${t('Factures', 'Invoices')} · ${plabel(period)}`, d.inPeriod)}>
          <span className="cd-kpi-l">{t('Ventes', 'Sales')} · {plabel(period)}</span>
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
        <button type="button" className="cd-kpi cd-click" onClick={() => openList(`${t('Factures', 'Invoices')} · ${plabel(period)}`, d.inPeriod)}>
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

      {invoicesOk && d.lastDate && (
        <ul className="cd-insights" aria-label={t('Repères du compte', 'Account highlights')}>
          <li className={d.sinceLast !== null && d.sinceLast > Math.max(60, (d.interval ?? 0) * 2) ? 'warn' : ''}>
            <Clock size={15} aria-hidden="true" />
            <span>
              {t('Dernière facture', 'Last invoice')} <strong>{d.sinceLast === 0 ? t('aujourd’hui', 'today') : t(`il y a ${d.sinceLast} j`, `${d.sinceLast} d ago`)}</strong> <span className="faint">({d.lastDate})</span>
              {d.sinceLast !== null && d.sinceLast > Math.max(60, (d.interval ?? 0) * 2) && <> · {t('client à relancer ?', 'worth a follow-up?')}</>}
            </span>
          </li>
          {d.interval !== null && (
            <li>
              <Repeat size={15} aria-hidden="true" />
              <span>{t('Une facture tous les', 'One invoice every')} <strong>{fmtNum(d.interval, 0)} {t('jours', 'days')}</strong> {t('en moyenne', 'on average')}</span>
            </li>
          )}
          {d.upcoming[0] && (
            <li className={d.upcoming[0].days < 0 ? 'bad' : ''}>
              <CalendarClock size={15} aria-hidden="true" />
              <span>
                {d.upcoming[0].days < 0 ? t('Plus ancienne échéance dépassée', 'Oldest overdue') : t('Prochaine échéance', 'Next due')}{' '}
                <strong>{d.upcoming[0].i.dueDate.slice(0, 10)}</strong> · {money(d.upcoming[0].i.remaining)}
              </span>
            </li>
          )}
        </ul>
      )}

      <div className="cd-grid">
        <div className="card card-pad cd-card cd-span-8">
          <div className="cd-head">
            <h3>{t('Ventes par mois', 'Sales by month')}</h3>
            <div className="cd-seg cd-seg-sm" role="group" aria-label={t('Affichage', 'View')}>
              <button type="button" className={view === 'compare' ? 'on' : ''} aria-pressed={view === 'compare'} onClick={() => { setView('compare'); setHover(null); }}>{t('Comparer les années', 'Compare years')}</button>
              <button type="button" className={view === 'timeline' ? 'on' : ''} aria-pressed={view === 'timeline'} onClick={() => { setView('timeline'); setHover(null); }}>{t('Chronologique', 'Timeline')}</button>
            </div>
          </div>
          <div className="cd-legend cd-legend-years">
            {view === 'compare'
              ? d.years.map((y) => (
                <span key={y}><i className="cd-sw" style={{ background: yColor(y) }} /> {y}{y === d.thisYear ? ` (${t('à ce jour', 'to date')})` : ''} · {money(d.yearTotal(y))}</span>
              ))
              : (
                <>
                  {tlYears.map((y) => <span key={y}><i className="cd-sw" style={{ background: yColor(y) }} /> {y}</span>)}
                  <span><i className="cd-dash" /> {t('Moyenne', 'Average')} · {money(avg)}</span>
                </>
              )}
            <span className="faint">{t('Ventes avant taxes', 'Sales before tax')}</span>
          </div>
          <div className="cd-plot" onMouseLeave={() => setHover(null)}>
            {view === 'compare' ? (
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t(`Ventes de chaque mois, années ${d.years.join(', ')} côte à côte.`, `Sales of each month, years ${d.years.join(', ')} side by side.`)}>
                {cmpScale.ticks.map((v) => (
                  <g key={v}>
                    <line x1={X0} x2={X1} y1={cmpY(v)} y2={cmpY(v)} className={v === 0 ? 'cd-base' : 'cd-grid-l'} />
                    <text x={X0 - 8} y={cmpY(v) + 4} textAnchor="end" className="cd-tick">{compact(v)}</text>
                  </g>
                ))}
                {Array.from({ length: 12 }, (_, m) => (
                  <g key={m}>
                    {hover === m && <rect x={X0 + gStep * m} y={Y0} width={gStep} height={Y1 - Y0} className="cd-band" />}
                    {d.years.map((y, j) => {
                      const c = d.cells[y][m];
                      const h = c.total > 0 ? Math.max(2, Y1 - cmpY(c.total)) : 0;
                      return h > 0 ? <path key={y} d={colPath(barX(m, j), Y1 - h, cbw, h, 3)} style={{ fill: yColor(y) }} className="cd-ybar" /> : null;
                    })}
                    <text x={X0 + gStep * (m + 0.5)} y={Y1 + 18} textAnchor="middle" className="cd-tick">{monthName(m)}</text>
                    {d.years.map((y, j) => (
                      <rect
                        key={y} x={barX(m, j) - GAP / 2} y={Y0} width={cbw + GAP} height={Y1 - Y0 + 24} fill="transparent" tabIndex={0} className="cd-hit"
                        aria-label={`${ymLabel(y, m)} : ${money(d.cells[y][m].total)}`}
                        onMouseMove={() => setHover(m)} onFocus={() => setHover(m)} onBlur={() => setHover(null)}
                        onClick={() => openList(ymLabel(y, m), d.cells[y][m].items)}
                        onKeyDown={(e) => e.key === 'Enter' && openList(ymLabel(y, m), d.cells[y][m].items)}
                      />
                    ))}
                  </g>
                ))}
              </svg>
            ) : (
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t(`Ventes mensuelles des ${d.months.length} derniers mois. Total ${money(d.sales)}. Le mois le plus fort est ${ymLabel(d.months[peak].date.getFullYear(), d.months[peak].date.getMonth())} avec ${money(d.months[peak].total)}.`, `Monthly sales over the last ${d.months.length} months. Total ${money(d.sales)}. The strongest month is ${ymLabel(d.months[peak].date.getFullYear(), d.months[peak].date.getMonth())} with ${money(d.months[peak].total)}.`)}>
                {scale.ticks.map((v) => (
                  <g key={v}>
                    <line x1={X0} x2={X1} y1={yOf(v)} y2={yOf(v)} className={v === 0 ? 'cd-base' : 'cd-grid-l'} />
                    <text x={X0 - 8} y={yOf(v) + 4} textAnchor="end" className="cd-tick">{compact(v)}</text>
                  </g>
                ))}
                {d.months.map((m, i) => {
                  const x = X0 + step * i + (step - bw) / 2;
                  const h = m.total > 0 ? Math.max(2, Y1 - yOf(m.total)) : 0;
                  const lbl = i % every === 0 ? monthLabel(m.date, i) : '';
                  return (
                    <g key={m.key}>
                      {hover === i && <rect x={X0 + step * i} y={Y0} width={step} height={Y1 - Y0} className="cd-band" />}
                      {h > 0 && <path d={colPath(x, Y1 - h, bw, h)} style={{ fill: yColor(m.date.getFullYear()) }} className="cd-ybar" />}
                      {lbl && <text x={x + bw / 2} y={Y1 + 18} textAnchor={d.months.length > 24 ? 'start' : 'middle'} className="cd-tick">{lbl}</text>}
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
            )}
            {view === 'compare' && hover !== null && (
              <div className="cd-tip" style={{ left: `${Math.min(84, Math.max(16, tipLeft))}%` }} role="status">
                <span>{monthName(hover, 'long')}</span>
                {[...d.years].reverse().map((y) => {
                  const c = d.cells[y][hover];
                  const before = d.cells[y - 1]?.[hover]?.total ?? 0;
                  return (
                    <span key={y} className="cd-tip-row">
                      <i className="cd-sw" style={{ background: yColor(y) }} />
                      <span>{y}</span>
                      <strong>{money(c.total)}</strong>
                      <span className="faint">{c.count ? nInv(c.count) : ''}{d.cells[y - 1] && before > 0 && c.total > 0 ? ` · ${pct(c.total, before)}` : ''}</span>
                    </span>
                  );
                })}
              </div>
            )}
            {hv && (
              <div className="cd-tip" style={{ left: `${Math.min(88, Math.max(12, tipLeft))}%` }} role="status">
                <span>{hv.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</span>
                <strong>{money(hv.total)}</strong>
                <span>{nInv(hv.count)}{avg > 0 && hv.total > 0 ? ` · ${pct(hv.total, avg)} ${t('vs moyenne', 'vs average')}` : ''}</span>
              </div>
            )}
          </div>
          <details className="cd-table">
            <summary>{t('Voir les données en tableau', 'View the data as a table')}</summary>
            {view === 'compare' ? (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>{t('Mois', 'Month')}</th>{d.years.map((y) => <th key={y} className="num">{y}</th>)}</tr></thead>
                  <tbody>
                    {Array.from({ length: 12 }, (_, m) => (
                      <tr key={m}>
                        <td>{monthName(m, 'long')}</td>
                        {d.years.map((y) => (
                          <td key={y} className="num cd-row-click" onClick={() => openList(ymLabel(y, m), d.cells[y][m].items)}>{d.cells[y][m].total ? money(d.cells[y][m].total) : '—'}</td>
                        ))}
                      </tr>
                    ))}
                    <tr className="cd-total"><td>{t('Total', 'Total')}</td>{d.years.map((y) => <td key={y} className="num">{money(d.yearTotal(y))}</td>)}</tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <table className="table">
                <thead><tr><th>{t('Mois', 'Month')}</th><th className="num">{t('Factures', 'Invoices')}</th><th className="num">{t('Ventes', 'Sales')}</th></tr></thead>
                <tbody>
                  {d.months.map((m) => (
                    <tr key={m.key} className="cd-row-click" onClick={() => openList(m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' }), m.items)}><td>{m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</td><td className="num">{m.count}</td><td className="num">{money(m.total)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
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

        <div className="card card-pad cd-card cd-span-4">
          <h3>{t(`Factures · ${period} mois`, `Invoices · ${period} months`)}</h3>
          {d.split.paid.n + d.split.open.n + d.split.late.n === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>—</p>
          ) : (
            <div className="cd-donut-wrap">
              <Donut
                total={d.split.paid.n + d.split.open.n + d.split.late.n}
                label={t('factures · répartition par état', 'invoices · split by state')}
                parts={[
                  { id: 'paid', value: d.split.paid.n, cls: 'p-paid', name: t('Payées', 'Paid') },
                  { id: 'open', value: d.split.open.n, cls: 'p-open', name: t('Ouvertes', 'Open') },
                  { id: 'late', value: d.split.late.n, cls: 'p-late', name: t('En retard', 'Late') },
                ]}
              />
              <ul className="cd-donut-l">
                {([['paid', t('Payées', 'Paid')], ['open', t('Ouvertes, à échoir', 'Open, not due')], ['late', t('En retard', 'Late')]] as const).map(([k, label]) => (
                  <li key={k}>
                    <i className={`cd-dot p-${k}`} aria-hidden="true" />
                    <span>{label}</span>
                    <strong>{d.split[k].n}</strong>
                    <span className="small muted">{money(d.split[k].amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="card card-pad cd-card cd-span-8">
          <h3>{t('À encaisser : prochaines échéances', 'To collect: next due dates')}</h3>
          {d.upcoming.length === 0 ? (
            <p className="small cd-up" style={{ margin: 0 }}><CheckCircle2 size={14} aria-hidden="true" /> {t('Aucune facture ouverte.', 'No open invoice.')}</p>
          ) : (
            <ul className="cd-due">
              {d.upcoming.map(({ i, days }) => {
                const max = Math.max(...d.upcoming.map((u) => u.i.remaining), 1);
                return (
                  <li key={i.number} className={days < 0 ? 'late' : ''}>
                    <span className="mono">{i.number}</span>
                    <span className="cd-due-when">
                      {days < 0 ? <><AlertTriangle size={13} aria-hidden="true" /> {-days} {t('j de retard', 'd late')}</> : days === 0 ? t('Échéance aujourd’hui', 'Due today') : t(`Dans ${days} j`, `In ${days} d`)}
                      <span className="faint"> · {i.dueDate.slice(0, 10)}</span>
                    </span>
                    <span className="cd-track"><span className={days < 0 ? 'a-b61' : ''} style={{ width: `${(i.remaining / max) * 100}%`, minWidth: 3 }} /></span>
                    <span className="cd-hv">{money(i.remaining)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      {target && <CustomerDocs no={no} target={target} onClose={() => setTarget(null)} />}
    </section>
  );
}
