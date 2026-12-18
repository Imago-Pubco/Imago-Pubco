import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, PackageCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { useI18n } from '@/i18n';
import { BcRecordSheet } from '../pages/BcRecordSheet';
import { Donut, colPath, daysBetween, monthKey, niceScale, parse } from '@/modules/sales/components/CustomerDashboard';

/** What the server sends for one vendor (server/bc.ts → getVendorCard). */
export interface VendorInvoiceLite {
  id?: string; number: string; vendorInvoiceNo: string; invoiceDate: string; dueDate: string;
  total: number; totalIncl: number; remaining: number; status: string; currency: string;
}
export interface VendorOrderLite {
  id?: string; number: string; vendorOrderNo: string; orderDate: string; expectedDate: string; status: string;
  fullyReceived: boolean; total: number; totalIncl: number; currency: string; purchaser: string;
}
export interface VendorCardData {
  vendor: Record<string, unknown> | null;
  paymentTerms?: { code: string; name: string };
  invoices: VendorInvoiceLite[];
  orders: VendorOrderLite[];
  capped: { invoices: boolean; orders: boolean };
  notes: string[];
}

const PERIODS = [6, 12, 24] as const;

/**
 * Vendor dashboard (Estimation → Business Central → Fournisseurs). READ ONLY: computed in the browser from the vendor's
 * latest purchase invoices and purchase orders. Same look as the customer dashboard (the .cd styles); charts are plain SVG.
 */
export function VendorDashboard({ data }: { data: VendorCardData }) {
  const { t, lang, fmtMoney, fmtNum } = useI18n();
  const locale = lang === 'fr' ? 'fr-CA' : 'en-CA';
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(12);
  const [hover, setHover] = useState<number | null>(null);
  /** The invoice or order opened to see its lines (BC id; read only). */
  const [open, setOpen] = useState<{ kind: 'purchaseInvoices' | 'purchaseOrders'; id: string; title: string; facts: { label: string; value: string }[] } | null>(null);

  const cur = data.invoices[0]?.currency || data.orders[0]?.currency || String(data.vendor?.currencyCode ?? '') || 'CAD';
  const money = (v: number) => fmtMoney(v, cur);
  const compact = (v: number) => v.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 });

  const d = useMemo(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const live = data.invoices.filter((i) => i.status !== 'Draft' && i.status !== 'Canceled');

    const months: { key: string; date: Date; total: number; count: number }[] = [];
    for (let k = period - 1; k >= 0; k--) {
      const date = new Date(today.getFullYear(), today.getMonth() - k, 1);
      months.push({ key: monthKey(date), date, total: 0, count: 0 });
    }
    const idx = new Map(months.map((m, i) => [m.key, i]));
    const prevStart = new Date(today.getFullYear(), today.getMonth() - period * 2 + 1, 1);
    const prevEnd = new Date(today.getFullYear(), today.getMonth() - period + 1, 1);
    let prev = 0;
    for (const i of live) {
      const dt = parse(i.invoiceDate);
      const at = idx.get(monthKey(dt));
      if (at !== undefined) { months[at].total += i.total; months[at].count += 1; }
      else if (dt >= prevStart && dt < prevEnd) prev += i.total;
    }
    const sales = months.reduce((s, m) => s + m.total, 0);
    const count = months.reduce((s, m) => s + m.count, 0);

    // Payables: what we still owe, by days past due.
    const open = live.filter((i) => i.remaining > 0.005);
    const buckets = [
      { id: 'current', fr: 'À échoir', en: 'Not due yet', amount: 0 },
      { id: 'b30', fr: '1 à 30 jours de retard', en: '1–30 days late', amount: 0 },
      { id: 'b60', fr: '31 à 60 jours de retard', en: '31–60 days late', amount: 0 },
      { id: 'b61', fr: '61 jours et plus', en: '61+ days late', amount: 0 },
    ];
    for (const i of open) {
      const late = daysBetween(parse(i.dueDate), today);
      buckets[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : 3].amount += i.remaining;
    }
    const payable = buckets.reduce((s, b) => s + b.amount, 0);
    const overdue = payable - buckets[0].amount;
    const overdueN = open.filter((i) => daysBetween(parse(i.dueDate), today) > 0).length;
    const upcoming = open.map((i) => ({ i, days: daysBetween(today, parse(i.dueDate)) })).sort((a, b) => a.days - b.days).slice(0, 6);

    // Orders: open = not closed and not fully received; late = expected date passed.
    const isOpen = (o: VendorOrderLite) => o.status !== 'Closed' && !o.fullyReceived;
    const isLate = (o: VendorOrderLite) => isOpen(o) && !!o.expectedDate && daysBetween(parse(o.expectedDate), today) > 0;
    const openOrders = data.orders.filter(isOpen).sort((a, b) => (a.expectedDate || '9999') < (b.expectedDate || '9999') ? -1 : 1);
    const lateOrders = openOrders.filter(isLate);
    const openAmount = openOrders.reduce((s, o) => s + o.total, 0);
    const nextReceipt = openOrders.map((o) => o.expectedDate).filter((x) => x && daysBetween(parse(x), today) <= 0).sort()[0];
    const split = { done: 0, open: 0, late: 0 };
    for (const o of data.orders) {
      if (o.orderDate && parse(o.orderDate) < months[0].date) continue;
      split[isLate(o) ? 'late' : isOpen(o) ? 'open' : 'done'] += 1;
    }

    const dates = live.map((i) => i.invoiceDate).filter(Boolean).sort();
    const lastDate = dates.length ? dates[dates.length - 1] : null;
    const sinceLast = lastDate ? daysBetween(parse(lastDate), today) : null;
    const latest = [...live].sort((a, b) => (a.invoiceDate < b.invoiceDate ? 1 : -1)).slice(0, 8);
    return { today, months, sales, count, prev, buckets, payable, overdue, overdueN, upcoming, openOrders, lateOrders, openAmount, nextReceipt, split, lastDate, sinceLast, latest, live };
  }, [data, period]);

  const peak = d.months.reduce((p, m, i) => (m.total > d.months[p].total ? i : p), 0);
  const avg = d.sales / d.months.length;
  const oldest = d.live.reduce((m, i) => (i.invoiceDate && i.invoiceDate < m ? i.invoiceDate : m), '9999-12-31');
  const prevStartKey = monthKey(new Date(d.today.getFullYear(), d.today.getMonth() - period * 2 + 1, 1));
  const covered = d.live.length > 0 && !data.capped.invoices && oldest.slice(0, 7) <= prevStartKey;
  const delta = covered && d.prev > 0 ? ((d.sales - d.prev) / d.prev) * 100 : null;

  const W = 640, H = 236, X0 = 52, X1 = 628, Y0 = 14, Y1 = 196;
  const scale = niceScale(Math.max(...d.months.map((m) => m.total), avg));
  const step = (X1 - X0) / d.months.length;
  const bw = Math.min(40, step * 0.62);
  const yOf = (v: number) => Y1 - (v / scale.top) * (Y1 - Y0);
  const monthLabel = (m: Date, i: number) => {
    const name = m.toLocaleDateString(locale, { month: 'short' }).replace('.', '');
    return i === 0 || m.getMonth() === 0 ? `${name} ’${String(m.getFullYear()).slice(2)}` : name;
  };
  const every = Math.ceil(d.months.length / 12);
  const hv = hover !== null ? d.months[hover] : null;
  const tipLeft = hover !== null ? ((X0 + step * (hover + 0.5)) / W) * 100 : 0;
  const ordersN = d.split.done + d.split.open + d.split.late;
  const lateSince = d.sinceLast !== null && d.sinceLast > 120;

  return (
    <section className="cd" aria-label={t('Tableau de bord du fournisseur', 'Vendor dashboard')}>
      <div className="cd-filters" role="group" aria-label={t('Période', 'Period')}>
        <span className="small muted">{t('Période', 'Period')}</span>
        <div className="cd-seg">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={p === period ? 'on' : ''} aria-pressed={p === period} onClick={() => { setPeriod(p); setHover(null); }}>
              {p} {t('mois', 'months')}
            </button>
          ))}
        </div>
        <span className="small faint">{t('Ce que nous devons et les retards sont calculés à ce jour.', 'What we owe and late amounts are as of today.')}</span>
      </div>

      {data.capped.invoices && (
        <p className="small cu-warn" role="status"><AlertTriangle size={14} aria-hidden="true" /> {t('Plus de 500 factures : seules les 500 plus récentes sont lues.', 'More than 500 invoices: only the latest 500 are read.')}</p>
      )}
      {data.notes.map((n) => <p key={n} className="small cu-warn" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {n}</p>)}

      <div className="cd-kpis">
        <div className="cd-kpi cd-kpi-hero">
          <span className="cd-kpi-l">{t(`Achats · ${period} mois`, `Purchases · ${period} months`)}</span>
          <strong>{money(d.sales)}</strong>
          <span className="cd-kpi-s">
            {delta === null ? t('Avant taxes', 'Before tax') : (
              <span className={delta >= 0 ? 'cd-up' : 'cd-down'}>
                {delta >= 0 ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />}
                {delta >= 0 ? '+' : '−'}{fmtNum(Math.abs(delta), 0)} % {t('vs période précédente', 'vs previous period')}
              </span>
            )}
          </span>
        </div>
        <div className="cd-kpi">
          <span className="cd-kpi-l">{t('Facture moyenne', 'Average invoice')}</span>
          <strong>{d.count ? money(d.sales / d.count) : '—'}</strong>
          <span className="cd-kpi-s">{d.count} {t(d.count > 1 ? 'factures' : 'facture', d.count > 1 ? 'invoices' : 'invoice')}</span>
        </div>
        <div className="cd-kpi">
          <span className="cd-kpi-l">{t('Solde à payer', 'Payable')}</span>
          <strong>{money(d.payable)}</strong>
          <span className="cd-kpi-s">{t('Taxes incluses', 'Tax included')}</span>
        </div>
        <div className={`cd-kpi${d.overdue > 0 ? ' cd-kpi-bad' : ''}`}>
          <span className="cd-kpi-l">{t('En retard de paiement', 'Overdue to pay')}</span>
          <strong>{money(d.overdue)}</strong>
          <span className={d.overdue > 0 ? 'cd-kpi-s cd-down' : 'cd-kpi-s cd-up'}>
            {d.overdue > 0 ? <AlertTriangle size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
            {d.overdue > 0 ? `${d.overdueN} ${t(d.overdueN > 1 ? 'factures échues' : 'facture échue', d.overdueN > 1 ? 'overdue invoices' : 'overdue invoice')}` : t('Rien d’échu', 'Nothing overdue')}
          </span>
        </div>
      </div>

      <ul className="cd-insights" aria-label={t('Repères du fournisseur', 'Vendor highlights')}>
        {d.lastDate && (
          <li className={lateSince ? 'warn' : ''}>
            <Clock size={15} aria-hidden="true" />
            <span>{t('Dernière facture', 'Last invoice')} <strong>{d.sinceLast === 0 ? t('aujourd’hui', 'today') : t(`il y a ${d.sinceLast} j`, `${d.sinceLast} d ago`)}</strong> <span className="faint">({d.lastDate})</span></span>
          </li>
        )}
        <li>
          <PackageCheck size={15} aria-hidden="true" />
          <span><strong>{d.openOrders.length}</strong> {t(d.openOrders.length > 1 ? 'commandes ouvertes' : 'commande ouverte', d.openOrders.length > 1 ? 'open orders' : 'open order')} · {money(d.openAmount)}</span>
        </li>
        {d.nextReceipt && (
          <li>
            <CalendarClock size={15} aria-hidden="true" />
            <span>{t('Prochaine réception attendue', 'Next receipt expected')} <strong>{d.nextReceipt}</strong></span>
          </li>
        )}
        {d.lateOrders.length > 0 && (
          <li className="bad">
            <AlertTriangle size={15} aria-hidden="true" />
            <span><strong>{d.lateOrders.length}</strong> {t(d.lateOrders.length > 1 ? 'commandes en retard de livraison' : 'commande en retard de livraison', d.lateOrders.length > 1 ? 'orders late for delivery' : 'order late for delivery')}</span>
          </li>
        )}
      </ul>

      <div className="cd-grid">
        <div className="card card-pad cd-card cd-span-8">
          <div className="cd-head">
            <h3>{t('Achats par mois', 'Purchases by month')}</h3>
            <div className="cd-legend" aria-hidden="true">
              <span><i className="cd-sw" /> {t('Achats avant taxes', 'Purchases before tax')}</span>
              <span><i className="cd-dash" /> {t('Moyenne', 'Average')} · {money(avg)}</span>
            </div>
          </div>
          <div className="cd-plot" onMouseLeave={() => setHover(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t(`Achats mensuels des ${period} derniers mois. Total ${money(d.sales)}.`, `Monthly purchases for the last ${period} months. Total ${money(d.sales)}.`)}>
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
                      aria-label={`${m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })} : ${money(m.total)}`}
                      onMouseMove={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
                  </g>
                );
              })}
              {avg > 0 && <line x1={X0} x2={X1} y1={yOf(avg)} y2={yOf(avg)} className="cd-avg" />}
              {d.months[peak].total > 0 && <text x={X0 + step * peak + step / 2} y={yOf(d.months[peak].total) - 6} textAnchor="middle" className="cd-peak">{compact(d.months[peak].total)}</text>}
            </svg>
            {hv && (
              <div className="cd-tip" style={{ left: `${tipLeft}%` }} role="status">
                <span>{hv.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</span>
                <strong>{money(hv.total)}</strong>
                <span>{hv.count} {t(hv.count > 1 ? 'factures' : 'facture', hv.count > 1 ? 'invoices' : 'invoice')}</span>
              </div>
            )}
          </div>
          <details className="cd-table">
            <summary>{t('Voir les données en tableau', 'View the data as a table')}</summary>
            <table className="table">
              <thead><tr><th>{t('Mois', 'Month')}</th><th className="num">{t('Factures', 'Invoices')}</th><th className="num">{t('Achats', 'Purchases')}</th></tr></thead>
              <tbody>
                {d.months.map((m) => <tr key={m.key}><td>{m.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</td><td className="num">{m.count}</td><td className="num">{money(m.total)}</td></tr>)}
              </tbody>
            </table>
          </details>
        </div>

        <div className="cd-span-4 cd-stack">
          <div className="card card-pad cd-card">
            <h3>{t(`Commandes · ${period} mois`, `Orders · ${period} months`)}</h3>
            {ordersN === 0 ? <p className="small muted" style={{ margin: 0 }}>—</p> : (
              <div className="cd-donut-wrap">
                <Donut
                  total={ordersN}
                  label={t('commandes · répartition par état', 'orders · split by state')}
                  parts={[
                    { id: 'done', value: d.split.done, cls: 'p-paid', name: t('Reçues', 'Received') },
                    { id: 'open', value: d.split.open, cls: 'p-open', name: t('En cours', 'In progress') },
                    { id: 'late', value: d.split.late, cls: 'p-late', name: t('En retard', 'Late') },
                  ]}
                />
                <ul className="cd-donut-l">
                  {([['done', t('Reçues ou fermées', 'Received or closed'), 'paid'], ['open', t('En cours', 'In progress'), 'open'], ['late', t('En retard de livraison', 'Late for delivery'), 'late']] as const).map(([k, label, cls]) => (
                    <li key={k}><i className={`cd-dot p-${cls}`} aria-hidden="true" /><span>{label}</span><strong>{d.split[k]}</strong></li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="card card-pad cd-card">
            <h3>{t('Âge des comptes à payer', 'Payables aging')}</h3>
            {d.payable <= 0 ? (
              <p className="small cd-up" style={{ margin: 0 }}><CheckCircle2 size={14} aria-hidden="true" /> {t('Rien à payer.', 'Nothing to pay.')}</p>
            ) : (
              <ul className="cd-hbars cd-aging">
                {d.buckets.map((b) => (
                  <li key={b.id} title={`${t(b.fr, b.en)} : ${money(b.amount)}`}>
                    <span className="cd-hl">{t(b.fr, b.en)}</span>
                    <span className="cd-track"><span className={`a-${b.id}`} style={{ width: `${(b.amount / d.payable) * 100}%`, minWidth: b.amount > 0 ? 3 : 0 }} /></span>
                    <span className="cd-hv">{money(b.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="card card-pad cd-card cd-span-6">
          <h3>{t('À payer : prochaines échéances', 'To pay: next due dates')}</h3>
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
                      <span className="faint"> · {i.dueDate}</span>
                    </span>
                    <span className="cd-track"><span className={days < 0 ? 'a-b61' : ''} style={{ width: `${(i.remaining / max) * 100}%`, minWidth: 3 }} /></span>
                    <span className="cd-hv">{money(i.remaining)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card card-pad cd-card cd-span-6">
          <h3>{t('Commandes ouvertes', 'Open orders')}</h3>
          {d.openOrders.length === 0 ? (
            <p className="small cd-up" style={{ margin: 0 }}><CheckCircle2 size={14} aria-hidden="true" /> {t('Aucune commande en attente.', 'No order waiting.')}</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('Commande', 'Order')}</th><th>{t('Attendue', 'Expected')}</th><th className="num">{t('Montant', 'Amount')}</th><th>{t('Statut', 'Status')}</th></tr></thead>
                <tbody>
                  {d.openOrders.slice(0, 8).map((o) => {
                    const late = !!o.expectedDate && daysBetween(parse(o.expectedDate), d.today) > 0;
                    return (
                      <tr
                        key={o.number}
                        className={o.id ? 'row-open' : undefined}
                        tabIndex={o.id ? 0 : undefined}
                        title={o.id ? t('Ouvrir la commande', 'Open the order') : undefined}
                        onClick={() => o.id && setOpen({ kind: 'purchaseOrders', id: o.id, title: `${o.number}${o.vendorOrderNo ? ` — ${o.vendorOrderNo}` : ''}`, facts: [{ label: t('Date', 'Date'), value: o.orderDate }, { label: t('Livraison prévue', 'Expected'), value: o.expectedDate }, { label: t('Montant', 'Amount'), value: money(o.totalIncl) }, { label: t('Statut', 'Status'), value: o.status }] })}
                        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && o.id) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                      >
                        <td className="mono">{o.number}</td>
                        <td>{o.expectedDate || '—'}</td>
                        <td className="num">{money(o.total)}</td>
                        <td>{late ? <span className="badge badge-err"><AlertTriangle size={12} aria-hidden="true" /> {t('En retard', 'Late')}</span> : <span className="badge">{o.status === 'Released' ? t('Lancée', 'Released') : t('Ouverte', 'Open')}</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card card-pad cd-card cd-span-12">
          <h3>{t('Dernières factures', 'Latest invoices')}</h3>
          {d.latest.length === 0 ? <p className="small muted" style={{ margin: 0 }}>—</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('Facture', 'Invoice')}</th><th>{t('N° du fournisseur', 'Vendor invoice no.')}</th><th>{t('Date', 'Date')}</th><th>{t('Échéance', 'Due')}</th><th className="num">{t('Montant', 'Amount')}</th><th className="num">{t('Solde', 'Balance')}</th><th>{t('Statut', 'Status')}</th></tr></thead>
                <tbody>
                  {d.latest.map((i) => {
                    const late = i.remaining > 0.005 && daysBetween(parse(i.dueDate), d.today) > 0;
                    return (
                      <tr
                        key={i.number}
                        className={i.id ? 'row-open' : undefined}
                        tabIndex={i.id ? 0 : undefined}
                        title={i.id ? t('Ouvrir la facture', 'Open the invoice') : undefined}
                        onClick={() => i.id && setOpen({ kind: 'purchaseInvoices', id: i.id, title: `${i.number}${i.vendorInvoiceNo ? ` — ${i.vendorInvoiceNo}` : ''}`, facts: [{ label: t('Date', 'Date'), value: i.invoiceDate }, { label: t('Échéance', 'Due'), value: i.dueDate }, { label: t('Montant', 'Amount'), value: money(i.totalIncl) }, { label: t('Solde', 'Balance'), value: money(i.remaining) }] })}
                        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && i.id) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                      >
                        <td className="mono">{i.number}</td>
                        <td className="mono">{i.vendorInvoiceNo || '—'}</td>
                        <td>{i.invoiceDate}</td>
                        <td>{i.dueDate}</td>
                        <td className="num">{money(i.totalIncl)}</td>
                        <td className="num">{i.remaining > 0.005 ? money(i.remaining) : '—'}</td>
                        <td>
                          {i.remaining <= 0.005 ? <span className="badge badge-ok"><CheckCircle2 size={12} aria-hidden="true" /> {t('Payée', 'Paid')}</span>
                            : late ? <span className="badge badge-err"><AlertTriangle size={12} aria-hidden="true" /> {t('Échue', 'Overdue')}</span>
                            : <span className="badge">{t('À payer', 'To pay')}</span>}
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
      {open && <BcRecordSheet kind={open.kind} id={open.id} title={open.title} facts={open.facts} onClose={() => setOpen(null)} />}
    </section>
  );
}
