import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, FileText, Filter, FilterX, PackageOpen, RefreshCw, Search, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { CustomerDocs, type DocTarget } from '../components/CustomerDocs';
import { getHistory, getOverview } from '../orders';
import type { OrdersHistory, OrdersOverview, OrderState, OverviewOrder } from '../orderTypes';

/**
 * Ventes → Commandes: the Business Central sales orders (READ ONLY). Tiles with the totals (in progress, shipped not
 * invoiced, shipped and invoiced this month) that open those orders; views; the invoices linked to each order; sorting by
 * column; right-click on a value to keep or leave out the orders that have it. Everything works on one read of BC.
 * Period: the open orders (default), or every order of the last 1 to 5 years — the open ones placed in the period plus
 * the ones already fully invoiced, rebuilt from their invoices.
 */

/** 0 = the open orders; 1 to 5 = years. */
type Period = 0 | 1 | 2 | 3 | 4 | 5;
const PERIODS: Period[] = [0, 1, 2, 3, 4, 5];
/** The date shown and sorted: the order date, or for an order BC no longer has, the date of its first invoice. */
const dateOf = (o: OverviewOrder) => o.orderDate || o.invoices.map((i) => i.date).filter(Boolean).sort()[0] || '';

type View = 'all' | 'inProgress' | 'toInvoice' | 'invoicedMonth';
type SortKey = 'number' | 'orderDate' | 'customerName' | 'salesperson' | 'state' | 'total';
type FieldKey = 'customerName' | 'salesperson' | 'state' | 'orderDate' | 'requestedDeliveryDate' | 'externalDocumentNumber';
interface Rule { field: FieldKey; value: string; exclude: boolean }

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const today = () => new Date().toISOString().slice(0, 10);
/** In progress: something is still to ship (an order can also have shipped quantities waiting for their invoice). */
const inProgress = (o: OverviewOrder) => o.state !== 'invoiced' && !o.fullyShipped;
/** Shipped and not (all) invoiced. */
const toInvoice = (o: OverviewOrder) => o.state !== 'invoiced' && (o.state === 'toInvoice' || o.shippedNotInvoiced > 0.005);
const isLate = (o: OverviewOrder) => inProgress(o) && !!o.requestedDeliveryDate && o.requestedDeliveryDate < today();
const STATE_RANK: Record<OrderState, number> = { open: 0, partial: 1, toInvoice: 2, invoiced: 3 };

export function Orders() {
  const { t, fmtMoney } = useI18n();
  const nav = useNavigate();
  const [data, setData] = useState<OrdersOverview | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>('all');
  const [q, setQ] = useState('');
  const [rules, setRules] = useState<Rule[]>([]);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'orderDate', dir: -1 });
  const [limit, setLimit] = useState(200);
  const [menu, setMenu] = useState<{ x: number; y: number; field: FieldKey; value: string; label: string } | null>(null);
  const [doc, setDoc] = useState<DocTarget & { customer: string } | null>(null);
  const [period, setPeriod] = useState<Period>(() => (Number(sessionStorage.getItem('imago:orders:period')) || 0) as Period);
  const [hist, setHist] = useState<Partial<Record<Period, OrdersHistory>>>({});
  const [histErr, setHistErr] = useState('');
  const [histLoading, setHistLoading] = useState(false);

  const load = (fresh = false) => {
    setLoading(true);
    setErr('');
    getOverview(fresh).then(setData, (e: Error) => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => load(), []);
  const loadHistory = (p: Period, fresh = false) => {
    if (!p) return;
    setHistLoading(true);
    setHistErr('');
    getHistory(p, fresh).then((h) => setHist((x) => ({ ...x, [p]: h })), (e: Error) => setHistErr(e.message)).finally(() => setHistLoading(false));
  };
  useEffect(() => {
    sessionStorage.setItem('imago:orders:period', String(period));
    if (period && !hist[period]) loadHistory(period);
  }, [period]);
  const refresh = () => { load(true); if (period) { setHist({}); loadHistory(period, true); } };
  const pLabel = (p: Period) => (p === 0 ? t('Ouvertes', 'Open') : p === 1 ? t('1 an', '1 year') : t(`${p} ans`, `${p} years`));

  /** The orders of the period: open orders placed in it, plus the orders fully invoiced in it (BC no longer has them). */
  const scope = useMemo(() => {
    const h = period ? hist[period] : undefined;
    if (!data || !h) return null;
    const openIn = data.orders.filter((o) => !o.orderDate || o.orderDate >= h.since);
    const openNums = new Set(data.orders.map((o) => o.number));
    const closed = h.orders.filter((o) => !openNums.has(o.number));
    const invoicedOpen = openIn.filter((o) => o.invoices.some((i) => i.date >= h.since));
    return { since: h.since, truncated: h.truncated, openIn, closed, all: [...openIn, ...closed], invoiced: [...closed, ...invoicedOpen], invoicedAmount: closed.reduce((s, o) => s + o.total, 0) + invoicedOpen.reduce((s, o) => s + o.invoices.filter((i) => i.date >= h.since).reduce((a, i) => a + i.total, 0), 0) };
  }, [data, hist, period]);
  const waitingHistory = period > 0 && !scope;
  useEffect(() => setLimit(200), [view, q, rules, sort, period]);

  const stateLabel = (o: OverviewOrder) =>
    o.state === 'invoiced' ? t('Facturée', 'Invoiced')
      : o.state === 'toInvoice' ? t('Livrée non facturée', 'Shipped, not invoiced')
      : isLate(o) ? t('En retard', 'Late')
      : o.state === 'partial' ? t('Livrée en partie', 'Partly shipped')
      : t('À livrer', 'To ship');
  const fieldValue = (o: OverviewOrder, f: FieldKey) => (f === 'state' ? stateLabel(o) : f === 'orderDate' ? dateOf(o) || '—' : o[f] || '—');
  const FIELD_LABEL: Record<FieldKey, string> = {
    customerName: t('Client', 'Customer'), salesperson: t('Représentant', 'Salesperson'), state: t('Livraison', 'Shipping'),
    orderDate: t('Date', 'Date'), requestedDeliveryDate: t('Livraison demandée', 'Requested delivery'), externalDocumentNumber: t('Bon de commande client', 'Customer PO'),
  };

  // The tiles: counts and totals before tax.
  const tiles = useMemo(() => {
    const orders = scope ? scope.openIn : data?.orders ?? [];
    const prog = orders.filter(inProgress);
    const toInv = orders.filter(toInvoice);
    const month = scope ? scope.invoiced : data?.invoicedThisMonth ?? [];
    const all = scope ? scope.all : orders;
    return {
      inProgress: { n: prog.length, amount: prog.reduce((s, o) => s + o.total, 0) },
      toInvoice: { n: toInv.length, amount: toInv.reduce((s, o) => s + o.shippedNotInvoiced, 0) },
      invoicedMonth: { n: month.length, amount: scope ? scope.invoicedAmount : month.reduce((s, o) => s + o.total, 0) },
      all: { n: all.length, amount: all.reduce((s, o) => s + o.total, 0) },
    };
  }, [data, scope]);

  const rows = useMemo(() => {
    const open = scope ? scope.openIn : data?.orders ?? [];
    const base = !data || waitingHistory ? [] : view === 'invoicedMonth' ? (scope ? scope.invoiced : data.invoicedThisMonth)
      : view === 'inProgress' ? open.filter(inProgress)
      : view === 'toInvoice' ? open.filter(toInvoice)
      : scope ? scope.all : data.orders;
    const words = norm(q).split(/\s+/).filter(Boolean);
    const out = base.filter((o) => {
      if (words.length) {
        const hay = norm([o.number, o.customerName, o.customerNumber, o.externalDocumentNumber, o.salesperson, ...o.invoices.map((i) => i.number)].join(' '));
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return rules.every((r) => (fieldValue(o, r.field) === r.value) !== r.exclude);
    });
    // Shipping sorts late orders first, then to ship, partly shipped, shipped not invoiced, invoiced; then by requested date.
    const rank = (o: OverviewOrder) => (isLate(o) ? -1 : STATE_RANK[o.state]);
    const cmp = (a: OverviewOrder, b: OverviewOrder) => {
      if (sort.key === 'total') return a.total - b.total;
      if (sort.key === 'state') return rank(a) - rank(b) || (a.requestedDeliveryDate || '9999').localeCompare(b.requestedDeliveryDate || '9999');
      if (sort.key === 'orderDate') return dateOf(a).localeCompare(dateOf(b));
      return (a[sort.key] || '').localeCompare(b[sort.key] || '', undefined, { numeric: true, sensitivity: 'base' });
    };
    return [...out].sort((a, b) => cmp(a, b) * sort.dir || b.number.localeCompare(a.number, undefined, { numeric: true }));
  }, [data, scope, waitingHistory, view, q, rules, sort, t]);

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'orderDate' || key === 'total' ? -1 : 1 }));
  const th = (key: SortKey, label: string, num = false) => (
    <th className={num ? 'num' : ''} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="sl-sort" onClick={() => toggleSort(key)}>
        {label} {sort.key === key ? (sort.dir === 1 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />) : null}
      </button>
    </th>
  );

  /** Right-click on a value: keep only, or leave out, the orders that have it. */
  const ctx = (field: FieldKey, o: OverviewOrder) => (e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, field, value: fieldValue(o, field), label: FIELD_LABEL[field] });
  };
  const addRule = (exclude: boolean) => {
    if (!menu) return;
    setRules((rs) => [...rs.filter((r) => !(r.field === menu.field && r.value === menu.value)), { field: menu.field, value: menu.value, exclude }]);
    setMenu(null);
  };

  const showInvoiceCol = view !== 'inProgress';
  const showToInvoiceCol = view === 'toInvoice' || view === 'all';

  const tile = (v: View, label: string, n: number, amount: number, sub: string, tone = '') => (
    <button type="button" className={`cd-kpi cd-click ${tone} ${view === v ? 'or-on' : ''}`} aria-pressed={view === v} onClick={() => setView(v)}>
      <span className="cd-kpi-l">{label}</span>
      <strong>{fmtMoney(amount)}</strong>
      <span className="cd-kpi-s">{n} {t(n > 1 ? 'commandes' : 'commande', n > 1 ? 'orders' : 'order')} · {sub}</span>
    </button>
  );

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Ventes', 'Sales')}
        title={t('Commandes', 'Orders')}
        subtitle={t('Commandes client de Business Central, avec leurs lignes, livraisons et factures', 'Business Central sales orders, with their lines, shipments and invoices')}
        actions={
          <button className="btn btn-sm" disabled={loading || histLoading} onClick={refresh} title={t('Relire Business Central', 'Read Business Central again')}>
            <RefreshCw size={14} aria-hidden="true" className={loading || histLoading ? 'spin' : ''} /> {t('Actualiser', 'Refresh')}
          </button>
        }
      />

      <div className="cd-filters or-period" role="group" aria-label={t('Période', 'Period')}>
        <span className="small muted">{t('Période', 'Period')}</span>
        <div className="cd-seg">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={p === period ? 'on' : ''} aria-pressed={p === period} onClick={() => setPeriod(p)}>{pLabel(p)}</button>
          ))}
        </div>
        <span className="small faint">
          {period === 0 ? t('Les commandes encore ouvertes dans Business Central.', 'The orders still open in Business Central.')
            : scope ? t(`Depuis le ${scope.since} : commandes ouvertes passées dans la période et commandes facturées au complet (refaites à partir de leurs factures).`, `Since ${scope.since}: open orders placed in the period and fully invoiced orders (rebuilt from their invoices).`)
            : histErr ? '' : t('Lecture des factures dans Business Central…', 'Reading the invoices from Business Central…')}
        </span>
      </div>
      {histErr && period > 0 && <p className="small cu-warn" role="alert">{t('Historique non lu dans Business Central', 'History not read from Business Central')} : {histErr}</p>}

      {data && !waitingHistory && (
        <div className="cd-kpis or-kpis">
          {tile('inProgress', t('Commandes en cours', 'Orders in progress'), tiles.inProgress.n, tiles.inProgress.amount, t('valeur des commandes, avant taxes', 'order value, before tax'))}
          {tile('toInvoice', t('Livrées non facturées', 'Shipped, not invoiced'), tiles.toInvoice.n, tiles.toInvoice.amount, t('montant livré à facturer', 'shipped amount to invoice'), tiles.toInvoice.n ? 'cd-kpi-bad' : '')}
          {period
            ? tile('invoicedMonth', `${t('Facturées', 'Invoiced')} · ${pLabel(period).toLowerCase()}`, tiles.invoicedMonth.n, tiles.invoicedMonth.amount, t('factures de la période, avant taxes', 'invoices of the period, before tax'))
            : tile('invoicedMonth', t('Livrées et facturées ce mois-ci', 'Shipped and invoiced this month'), tiles.invoicedMonth.n, tiles.invoicedMonth.amount, t('factures du mois, avant taxes', 'this month’s invoices, before tax'))}
          {tile('all', period ? `${t('Toutes les commandes', 'All orders')} · ${pLabel(period).toLowerCase()}` : t('Toutes les commandes ouvertes', 'All open orders'), tiles.all.n, tiles.all.amount, t('avant taxes', 'before tax'))}
        </div>
      )}

      <div className="sl-toolbar">
        <div className="cd-seg" role="group" aria-label={t('Vue', 'View')}>
          {([['all', t('Toutes', 'All')], ['inProgress', t('En cours', 'In progress')], ['toInvoice', t('Livrées non facturées', 'Shipped, not invoiced')], ['invoicedMonth', period ? t('Facturées', 'Invoiced') : t('Facturées ce mois-ci', 'Invoiced this month')]] as const).map(([v, label]) => (
            <button key={v} type="button" className={view === v ? 'on' : ''} aria-pressed={view === v} onClick={() => setView(v)}>{label}</button>
          ))}
        </div>
        <span className="spacer" />
        <span className="small muted">{rows.length} {t('commande(s)', 'order(s)')}</span>
        <div className="sl-search">
          <Search size={16} aria-hidden="true" />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('No de commande, client, bon de commande, facture…', 'Order no., customer, PO, invoice…')} aria-label={t('Rechercher une commande', 'Search an order')} autoFocus />
        </div>
      </div>

      {data && data.warnings.length > 0 && <p className="small cu-warn" role="status">{t('Non lu dans Business Central', 'Not read from Business Central')} : {data.warnings.join(' · ')}</p>}

      {rules.length > 0 && (
        <div className="or-rules">
          {rules.map((r, i) => (
            <span key={i} className={`badge or-rule ${r.exclude ? 'or-rule-out' : ''}`}>
              {FIELD_LABEL[r.field]} {r.exclude ? '≠' : '='} {r.value}
              <button type="button" aria-label={t('Retirer ce filtre', 'Remove this filter')} onClick={() => setRules((rs) => rs.filter((_, k) => k !== i))}><X size={12} /></button>
            </span>
          ))}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRules([])}><FilterX size={14} aria-hidden="true" /> {t('Retirer les filtres', 'Clear filters')}</button>
        </div>
      )}

      <div className="card">
        {err ? (
          <div className="card-pad" role="alert">
            <strong>{t('Impossible de lire les commandes dans Business Central.', 'Could not read the orders from Business Central.')}</strong>
            <p className="small muted" style={{ margin: '6px 0 0' }}>{err}</p>
          </div>
        ) : !data || (waitingHistory && !histErr) ? (
          <div className="card-pad muted">{period ? t(`Chargement des commandes · ${pLabel(period).toLowerCase()}… (la première lecture peut prendre un moment)`, `Loading the orders · ${pLabel(period).toLowerCase()}… (the first read can take a moment)`) : t('Chargement des commandes…', 'Loading the orders…')}</div>
        ) : rows.length ? (
          <>
            <p className="small muted or-hint">{t('Astuce : clic droit sur une valeur (client, représentant, livraison, date…) pour filtrer sur elle.', 'Tip: right-click a value (customer, salesperson, shipping, date…) to filter on it.')}{data.truncated ? ` ${t('Liste limitée aux 5 000 premières commandes.', 'List limited to the first 5,000 orders.')}` : ''}{scope?.truncated ? ` ${t('Historique limité aux 25 000 dernières factures.', 'History limited to the latest 25,000 invoices.')}` : ''}</p>
            <div className="table-wrap">
              <table className="table sl-table">
                <thead>
                  <tr>
                    {th('number', t('Commande', 'Order'))}
                    {th('orderDate', t('Date', 'Date'))}
                    {th('customerName', t('Client', 'Customer'))}
                    <th>{t('Bon de commande client', 'Customer PO')}</th>
                    <th>{t('Livraison demandée', 'Requested delivery')}</th>
                    {th('salesperson', t('Représentant', 'Salesperson'))}
                    {th('total', t('Montant (avant taxes)', 'Amount (before tax)'), true)}
                    {showToInvoiceCol && <th className="num">{t('Livré non facturé', 'Shipped, not invoiced')}</th>}
                    {th('state', t('Livraison', 'Shipping'))}
                    {showInvoiceCol && <th>{t('Factures', 'Invoices')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((o) => {
                    // A fully invoiced order no longer exists in BC: only its invoices can be opened.
                    const clickable = o.state !== 'invoiced' || data.orders.some((x) => x.number === o.number);
                    return (
                      <tr key={`${o.state}-${o.number}`} className={clickable ? 'clickable' : ''} onClick={clickable ? () => nav(`/sales/orders/${encodeURIComponent(o.number)}`) : undefined}>
                        <td className="mono">{o.number}</td>
                        <td className="nowrap" onContextMenu={ctx('orderDate', o)}>{o.orderDate || (dateOf(o) ? <span className="muted" title={t('Date de la première facture : la commande n’existe plus dans Business Central.', 'Date of the first invoice: the order no longer exists in Business Central.')}>{dateOf(o)}*</span> : '—')}</td>
                        <td onContextMenu={ctx('customerName', o)}>
                          <Link to={`/sales/customers/${encodeURIComponent(o.customerNumber)}`} onClick={(e) => e.stopPropagation()}>{o.customerName}</Link>
                          <div className="small muted mono">{o.customerNumber}</div>
                        </td>
                        <td onContextMenu={ctx('externalDocumentNumber', o)}>{o.externalDocumentNumber || '—'}</td>
                        <td className="nowrap" onContextMenu={ctx('requestedDeliveryDate', o)}>{o.requestedDeliveryDate || '—'}</td>
                        <td onContextMenu={ctx('salesperson', o)}>{o.salesperson || '—'}</td>
                        <td className="num">{fmtMoney(o.total, o.currency)}</td>
                        {showToInvoiceCol && <td className="num">{o.shippedNotInvoiced > 0.005 ? fmtMoney(o.shippedNotInvoiced, o.currency) : '—'}</td>}
                        <td onContextMenu={ctx('state', o)}>
                          <span className={`badge ${o.state === 'invoiced' ? 'badge-ok' : o.state === 'toInvoice' ? 'badge-warn' : isLate(o) ? 'badge-err' : ''}`}>{stateLabel(o)}</span>
                        </td>
                        {showInvoiceCol && (
                          <td>
                            {o.invoices.length ? (
                              <div className="or-invs">
                                {o.invoices.map((i) => (
                                  <button key={i.number} type="button" className="or-inv" title={`${i.date} · ${fmtMoney(i.totalIncl, o.currency)}${i.remaining > 0.005 ? ` · ${t('solde', 'balance')} ${fmtMoney(i.remaining, o.currency)}` : ''}`}
                                    onClick={(e) => { e.stopPropagation(); setDoc({ kind: 'doc', type: 'invoices', number: i.number, customer: o.customerNumber }); }}>
                                    <FileText size={12} aria-hidden="true" /> {i.number}
                                  </button>
                                ))}
                              </div>
                            ) : <span className="faint">—</span>}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.length > limit && (
              <div className="card-pad" style={{ textAlign: 'center' }}>
                <button className="btn" onClick={() => setLimit((n) => n + 200)}>{t(`Afficher plus (${rows.length - limit} de plus)`, `Show more (${rows.length - limit} more)`)}</button>
              </div>
            )}
          </>
        ) : (
          <Empty icon={<PackageOpen size={28} />} title={t('Aucune commande', 'No orders')}>
            {q || rules.length ? t('Aucune commande ne correspond à la recherche ou aux filtres.', 'No order matches the search or the filters.') : t('Aucune commande dans cette vue.', 'No orders in this view.')}
          </Empty>
        )}
      </div>

      {menu && <ValueMenu menu={menu} onKeep={() => addRule(false)} onExclude={() => addRule(true)} onClose={() => setMenu(null)} />}
      {doc && <CustomerDocs no={doc.customer} target={doc} onClose={() => setDoc(null)} />}
    </Page>
  );
}

/** The right-click menu: keep only this value, or leave it out. */
function ValueMenu({ menu, onKeep, onExclude, onClose }: { menu: { x: number; y: number; value: string; label: string }; onKeep: () => void; onExclude: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    window.addEventListener('scroll', onClose, true);
    ref.current?.querySelector('button')?.focus();
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', key); window.removeEventListener('scroll', onClose, true); };
  }, [onClose]);
  const left = Math.min(menu.x, window.innerWidth - 280);
  const top = Math.min(menu.y, window.innerHeight - 110);
  return createPortal(
    <div ref={ref} className="or-menu" role="menu" style={{ left, top }}>
      <div className="or-menu-h small muted">{menu.label} : <strong>{menu.value}</strong></div>
      <button type="button" role="menuitem" onClick={onKeep}><Filter size={14} aria-hidden="true" /> {t('Filtrer sur cette valeur', 'Filter to this value')}</button>
      <button type="button" role="menuitem" onClick={onExclude}><FilterX size={14} aria-hidden="true" /> {t('Exclure cette valeur', 'Exclude this value')}</button>
    </div>,
    document.body,
  );
}
