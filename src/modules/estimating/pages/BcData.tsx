import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Database, Filter, RefreshCw, Search, X } from 'lucide-react';
import { API_MODE, api } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { ColumnMenu } from '@/components/ColumnMenu';
import { ColumnActions } from '@/components/ColumnActions';
import { Empty, PageHeader } from '@/components/ui';
import { SourceTag } from '../SourceTag';
import { BcPushButton } from '../BcPush';
import { BcRecordSheet } from './BcRecordSheet';
import { BcCustomerSheet } from './BcCustomerSheet';
import { BcVendorSheet } from './BcVendorSheet';

interface Row {
  id: string;
  no: string;
  name: string;
  party: string;
  date: string;
  status: string;
  total?: number;
  currency: string;
  unitCost?: number;
  unitPrice?: number;
  unit?: string;
  category?: string;
  inventory?: number;
  genProdPostingGroup?: string;
  availableInventory?: number;
  reorderPoint?: number;
  vendorNo?: string;
  vendorName?: string;
  purchaser?: string;
  location?: string;
  postingDate?: string;
  requestedDate?: string;
  amount?: number;
  dueDate?: string;
  remaining?: number;
}

const KINDS = [
  { key: 'items', fr: 'Articles', en: 'Items' },
  { key: 'customers', fr: 'Clients', en: 'Customers' },
  { key: 'vendors', fr: 'Fournisseurs', en: 'Vendors' },
  { key: 'salesQuotes', fr: 'Soumissions de vente', en: 'Sales quotes' },
  { key: 'salesOrders', fr: 'Commandes de vente', en: 'Sales orders' },
  { key: 'salesInvoices', fr: 'Factures de vente', en: 'Sales invoices' },
  { key: 'purchaseOrders', fr: 'Commandes d’achat', en: 'Purchase orders' },
  { key: 'purchaseInvoices', fr: 'Factures d’achat', en: 'Purchase invoices' },
] as const;
type Kind = (typeof KINDS)[number]['key'];

/** A column of the table; `get` gives the value the header filter lists (amounts and stock are grouped in ranges). */
interface Col {
  key: string;
  fr: string;
  en: string;
  num?: boolean;
  /** No header filter: the search box finds these. */
  plain?: boolean;
  get: (r: Row) => string;
  /** What the cell shows, when it is not `get`. */
  render?: (r: Row) => ReactNode;
  cls?: string;
  /** Fixed order of the values in the filter list. */
  order?: string[];
  desc?: boolean;
}
const NONE = '—';
const MONEY_ORDER = ['0 $', '< 1 $', '1 – 5 $', '5 – 25 $', '25 – 100 $', '100 $ +', NONE];
const money = (v?: number) => (v == null ? NONE : v <= 0 ? '0 $' : v < 1 ? '< 1 $' : v < 5 ? '1 – 5 $' : v < 25 ? '5 – 25 $' : v < 100 ? '25 – 100 $' : '100 $ +');
const TOTAL_ORDER = ['0 $', '< 1 000 $', '1 000 – 10 000 $', '10 000 – 50 000 $', '50 000 $ +', NONE];
const total = (v?: number) => (v == null ? NONE : v <= 0 ? '0 $' : v < 1000 ? '< 1 000 $' : v < 10000 ? '1 000 – 10 000 $' : v < 50000 ? '10 000 – 50 000 $' : '50 000 $ +');
const STOCK_ORDER = ['< 0', '0', '1 – 9', '10 – 99', '100 – 999', '1 000 +', NONE];
const stock = (v?: number) => (v == null ? NONE : v < 0 ? '< 0' : v === 0 ? '0' : v < 10 ? '1 – 9' : v < 100 ? '10 – 99' : v < 1000 ? '100 – 999' : '1 000 +');
const month = (d?: string) => (d ? d.slice(0, 7) : NONE);
/** The real value of a column, to sort on (the displayed value of an amount is a range, of a date a month). */
const RAW: Record<string, (r: Row) => number | string | undefined> = {
  unitCost: (r) => r.unitCost, unitPrice: (r) => r.unitPrice, inventory: (r) => r.inventory, available: (r) => r.availableInventory, reorder: (r) => r.reorderPoint,
  amount: (r) => r.amount, remaining: (r) => r.remaining, dueDate: (r) => r.dueDate, total: (r) => r.total, date: (r) => r.date, postingDate: (r) => r.postingDate, requestedDate: (r) => r.requestedDate,
};

interface Fmt {
  money: (n: number) => string;
  date: (d: string) => string;
}

function columnsOf(kind: Kind, f: Fmt): Col[] {
  const status: Col = { key: 'status', fr: 'Statut', en: 'Status', cls: 'muted', get: (r) => r.status || NONE };
  const no: Col = { key: 'no', fr: kind === 'items' ? 'N° article' : 'Numéro', en: kind === 'items' ? 'Item no.' : 'Number', plain: true, cls: 'mono', get: (r) => r.no };
  const qty = (v?: number) => (v == null ? '' : String(v));
  if (kind === 'items') {
    return [
      no,
      { key: 'name', fr: 'Nom', en: 'Name', plain: true, get: (r) => r.name },
      { key: 'category', fr: 'Catégorie', en: 'Category', cls: 'muted', get: (r) => r.category || NONE },
      { key: 'unit', fr: 'Unité', en: 'Unit', cls: 'muted', get: (r) => r.unit || NONE },
      { key: 'unitCost', fr: 'Coût unitaire', en: 'Unit cost', num: true, get: (r) => money(r.unitCost), render: (r) => (r.unitCost != null ? f.money(r.unitCost) : ''), order: MONEY_ORDER },
      { key: 'unitPrice', fr: 'Prix', en: 'Price', num: true, get: (r) => money(r.unitPrice), render: (r) => (r.unitPrice != null ? f.money(r.unitPrice) : ''), order: MONEY_ORDER },
      { key: 'inventory', fr: 'Inventaire', en: 'Inventory', num: true, get: (r) => stock(r.inventory), render: (r) => qty(r.inventory), order: STOCK_ORDER },
      { key: 'available', fr: 'Inventaire disponible', en: 'Available inventory', num: true, get: (r) => stock(r.availableInventory), render: (r) => qty(r.availableInventory), order: STOCK_ORDER },
      { key: 'reorder', fr: 'Point de commande', en: 'Reorder point', num: true, get: (r) => stock(r.reorderPoint), render: (r) => qty(r.reorderPoint), order: STOCK_ORDER },
      { key: 'vendor', fr: 'Fournisseur', en: 'Supplier', get: (r) => r.vendorName || r.vendorNo || NONE, render: (r) => (r.vendorNo ? <><span className="mono">{r.vendorNo}</span>{r.vendorName ? ` · ${r.vendorName}` : ''}</> : '') },
      { key: 'genProd', fr: 'Groupe compta. produit', en: 'Gen. prod. posting group', cls: 'muted', get: (r) => r.genProdPostingGroup || NONE },
      status,
    ];
  }
  if (kind === 'customers' || kind === 'vendors') {
    return [
      no,
      { key: 'name', fr: 'Nom', en: 'Name', plain: true, get: (r) => r.name },
      { key: 'party', fr: 'E-mail', en: 'E-mail', plain: true, get: (r) => r.party },
      status,
    ];
  }
  const dateCol = (key: string, fr: string, en: string, pick: (r: Row) => string | undefined): Col => ({ key, fr, en, cls: 'muted', desc: true, get: (r) => month(pick(r)), render: (r) => (pick(r) ? f.date(pick(r)!) : '') });
  if (kind === 'purchaseOrders') {
    // The columns of the Purchase Orders list in Business Central, in its order.
    return [
      { ...no, fr: 'N°', en: 'No.' },
      { key: 'vendorNo', fr: 'N° fournisseur', en: 'Buy-from Vendor No.', cls: 'mono', get: (r) => r.vendorNo || NONE },
      { key: 'party', fr: 'Nom du fournisseur', en: 'Buy-from Vendor Name', get: (r) => r.party || NONE },
      { key: 'purchaser', fr: 'Code acheteur', en: 'Purchaser Code', get: (r) => r.purchaser || NONE },
      { key: 'amount', fr: 'Montant', en: 'Amount', num: true, get: (r) => total(r.amount), render: (r) => (r.amount != null ? f.money(r.amount) : ''), order: TOTAL_ORDER },
      { key: 'total', fr: 'Montant taxes incl.', en: 'Amount Including Tax', num: true, get: (r) => total(r.total), render: (r) => (r.total != null ? f.money(r.total) : ''), order: TOTAL_ORDER },
      { key: 'location', fr: 'Code emplacement', en: 'Location Code', get: (r) => r.location || NONE },
      dateCol('date', 'Date du document', 'Document Date', (r) => r.date),
      dateCol('postingDate', 'Date de comptabilisation', 'Posting Date', (r) => r.postingDate),
      status,
      dateCol('requestedDate', 'Date de réception demandée', 'Requested Receipt Date', (r) => r.requestedDate),
    ];
  }
  if (kind === 'purchaseInvoices') {
    // The columns of the Purchase Invoices list in Business Central, in its order.
    return [
      { ...no, fr: 'N°', en: 'No.' },
      { key: 'name', fr: 'N° facture fournisseur', en: 'Vendor Invoice No.', plain: true, get: (r) => r.name },
      { key: 'vendorNo', fr: 'N° fournisseur', en: 'Vendor No.', cls: 'mono', get: (r) => r.vendorNo || NONE },
      { key: 'party', fr: 'Fournisseur', en: 'Vendor', get: (r) => r.party || NONE },
      { key: 'currency', fr: 'Devise', en: 'Currency Code', get: (r) => r.currency || NONE },
      { key: 'amount', fr: 'Montant', en: 'Amount', num: true, get: (r) => total(r.amount), render: (r) => (r.amount != null ? f.money(r.amount) : ''), order: TOTAL_ORDER },
      { key: 'total', fr: 'Montant taxes incl.', en: 'Amount Including Tax', num: true, get: (r) => total(r.total), render: (r) => (r.total != null ? f.money(r.total) : ''), order: TOTAL_ORDER },
      dateCol('date', 'Date de facture', 'Invoice Date', (r) => r.date),
      { key: 'dueDate', fr: 'Échéance', en: 'Due Date', cls: 'muted', desc: true, get: (r) => month(r.dueDate), render: (r) => (r.dueDate ? f.date(r.dueDate) : '') },
      { key: 'remaining', fr: 'Solde', en: 'Remaining Amount', num: true, get: (r) => total(r.remaining), render: (r) => (r.remaining != null ? f.money(r.remaining) : ''), order: TOTAL_ORDER },
      status,
    ];
  }
  return [
    no,
    { key: 'name', fr: 'Référence', en: 'Reference', plain: true, get: (r) => r.name },
    kind.startsWith('purchase') ? { key: 'party', fr: 'Fournisseur', en: 'Vendor', get: (r) => r.party || NONE } : { key: 'party', fr: 'Client', en: 'Customer', get: (r) => r.party || NONE },
    dateCol('date', 'Date (mois)', 'Date (month)', (r) => r.date),
    { key: 'total', fr: 'Total', en: 'Total', num: true, get: (r) => total(r.total), render: (r) => (r.total != null ? `${f.money(r.total)} ${r.currency}` : ''), order: TOTAL_ORDER },
    status,
  ];
}

/** Everything Imago can read from Business Central, in one place. Strictly read-only. */
export function BcData() {
  const { t, fmtMoney, fmtDate } = useI18n();
  const [kind, setKind] = useState<Kind>('items');
  const [q, setQ] = useState('');
  const [state, setState] = useState<{ rows: Row[]; notes?: string[]; at: string; environment: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  // Header filters: for a column, the values that stay (no entry = every value).
  const [colF, setColF] = useState<Record<string, Set<string>>>({});
  const [colMenu, setColMenu] = useState<{ col: string; anchor: HTMLElement } | null>(null);
  // The header menu (sort, text filter) and what it set.
  const [actMenu, setActMenu] = useState<{ col: string; anchor: HTMLElement } | null>(null);
  const [textF, setTextF] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ col: string; dir: 'asc' | 'desc' } | null>(null);
  const [open, setOpen] = useState<Row | null>(null);

  useEffect(() => {
    if (!API_MODE) return;
    let live = true;
    setLoading(true);
    setError('');
    setState(null);
    api<{ rows: Row[]; notes?: string[]; at: string; environment: string }>(`/bc/data/${kind}`)
      .then((r) => live && setState(r))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [kind, tick]);

  const cols = useMemo(() => columnsOf(kind, { money: fmtMoney, date: fmtDate }), [kind, fmtMoney, fmtDate]);

  /** What the search box lets through; the header lists are built from it. */
  const searched = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = state?.rows ?? [];
    return s ? list.filter((r) => [r.no, r.name, r.party, r.category ?? '', r.status, r.vendorNo ?? '', r.vendorName ?? '', r.purchaser ?? '', r.location ?? ''].some((v) => v.toLowerCase().includes(s))) : list;
  }, [state, q]);
  /** What a text filter looks in: the real value of an amount or a date, else the shown value. */
  const textOf = (c: Col, r: Row) => { const raw = RAW[c.key]?.(r); const v = raw !== undefined ? String(raw) : c.get(r); return c.key === 'vendor' ? `${r.vendorNo ?? ''} ${v}` : v === NONE ? '' : v; };
  const passes = (r: Row, except?: string) => cols.every((c) => (c.key === except || !colF[c.key] || colF[c.key].has(c.get(r))) && (!textF[c.key] || textOf(c, r).toLowerCase().includes(textF[c.key].toLowerCase())));
  const matched = useMemo(
    () => searched.filter((r) => passes(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searched, colF, textF, cols],
  );
  const sorted = useMemo(() => {
    const c = sort && cols.find((x) => x.key === sort.col);
    if (!sort || !c) return matched;
    const key = (r: Row): number | string | undefined => { const raw = RAW[c.key]?.(r); if (raw !== undefined) return raw; const v = c.get(r); return v === NONE ? undefined : v; };
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...matched].sort((a, b) => {
      const x = key(a), y = key(b);
      if (x === undefined || x === '') return y === undefined || y === '' ? 0 : 1; // empty values stay at the end
      if (y === undefined || y === '') return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
    });
  }, [matched, sort, cols]);
  const rows = useMemo(() => sorted.slice(0, 500), [sorted]);
  const colCount = Object.keys(colF).length + Object.keys(textF).length;

  /** The key figures shown on top of a record's sheet. */
  const factsOf = (r: Row): { label: string; value: ReactNode }[] => {
    const f = (label: string, value: ReactNode) => ({ label, value });
    const c = (key: string) => cols.find((x) => x.key === key);
    if (kind === 'items') {
      return [f(t('Catégorie', 'Category'), r.category), f(t('Unité', 'Unit'), r.unit), f(t('Inventaire', 'Inventory'), r.inventory), f(t('Disponible', 'Available'), r.availableInventory), f(t('Point de commande', 'Reorder point'), r.reorderPoint), f(t('Fournisseur', 'Supplier'), c('vendor')?.render?.(r)), f(t('Groupe compta. produit', 'Gen. prod. posting group'), r.genProdPostingGroup), f(t('Coût unitaire', 'Unit cost'), r.unitCost != null ? fmtMoney(r.unitCost) : ''), f(t('Prix', 'Price'), r.unitPrice != null ? fmtMoney(r.unitPrice) : ''), f(t('Statut', 'Status'), r.status)];
    }
    if (kind === 'purchaseOrders') {
      return [f(t('Fournisseur', 'Vendor'), `${r.vendorNo ?? ''} ${r.party}`.trim()), f(t('Acheteur', 'Purchaser'), r.purchaser), f(t('Emplacement', 'Location'), r.location), f(t('Date du document', 'Document date'), r.date ? fmtDate(r.date) : ''), f(t('Comptabilisation', 'Posting date'), r.postingDate ? fmtDate(r.postingDate) : ''), f(t('Réception demandée', 'Requested receipt'), r.requestedDate ? fmtDate(r.requestedDate) : ''), f(t('Montant', 'Amount'), r.amount != null ? fmtMoney(r.amount) : ''), f(t('Taxes incl.', 'Incl. tax'), r.total != null ? fmtMoney(r.total) : ''), f(t('Statut', 'Status'), r.status)];
    }
    return [f(t('Tiers', 'Party'), r.party), f(t('Date', 'Date'), r.date ? fmtDate(r.date) : ''), f(t('Total', 'Total'), r.total != null ? `${fmtMoney(r.total)} ${r.currency}` : ''), f(t('Statut', 'Status'), r.status)];
  };

  return (
    <Page>
      <PageHeader
        eyebrow={t('Estimation', 'Estimating')}
        title="Business Central"
        subtitle={t('Données lues dans Business Central. Lecture seule : rien n’est jamais écrit dans BC.', 'Data read from Business Central. Read-only: nothing is ever written to BC.')}
        actions={API_MODE && (
          <>
            <button className="btn" onClick={() => setTick((n) => n + 1)} disabled={loading}>
              <RefreshCw size={16} /> {loading ? t('Synchronisation…', 'Syncing…') : t('Synchroniser avec BC', 'Sync with BC')}
            </button>
            <BcPushButton kinds={['materials', 'products', 'customers']} />
          </>
        )}
      />
      {!API_MODE ? (
        <div className="card"><Empty icon={<Database size={36} />} title={t('Disponible avec le serveur Imago seulement', 'Available with the Imago server only')} /></div>
      ) : (
        <div className="card">
          <div className="row row-wrap" style={{ margin: '12px 16px', gap: 10 }}>
            <div className="tabs" style={{ marginBottom: 0, borderBottom: 'none' }}>
              {KINDS.map((k) => (
                <button key={k.key} className={`tab ${kind === k.key ? 'active' : ''}`} onClick={() => { setKind(k.key); setColF({}); setTextF({}); setSort(null); setColMenu(null); setActMenu(null); setOpen(null); }}>{t(k.fr, k.en)}</button>
              ))}
            </div>
            {colCount > 0 && (
              <button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => { setColF({}); setTextF({}); setColMenu(null); setActMenu(null); }}>
                <X size={14} /> {t('Effacer les filtres', 'Clear filters')} ({colCount})
              </button>
            )}
            <div className="search" style={{ marginLeft: colCount > 0 ? 0 : 'auto' }}>
              <Search size={14} />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Rechercher…', 'Search…')} />
            </div>
          </div>
          {error && <p style={{ margin: '0 16px 12px', color: 'var(--err, #c0392b)' }}>{error}</p>}
          {loading && <p className="muted" style={{ margin: '0 16px 12px' }}>{t('Chargement depuis Business Central…', 'Loading from Business Central…')}</p>}
          {state && (
            <>
              <p className="faint small" style={{ margin: '0 16px 8px' }}>
                <SourceTag kind="bc" at={state.at} /> {state.environment} · {state.rows.length} {t('lignes', 'rows')}{matched.length < state.rows.length ? ` · ${matched.length} ${t('correspondent', 'match')}` : ''}{rows.length < matched.length ? ` · ${t('affichage', 'showing')} ${rows.length}` : ''} · {state.at.slice(0, 16).replace('T', ' ')} · {t('cliquez une ligne pour voir son contenu', 'click a row to see what is inside')}
              </p>
              {(state.notes ?? []).map((n) => <p key={n} className="bc-note">{n}</p>)}
              <div className="table-wrap bc-scroll">
                <table className="table cm-tbl">
                  <thead>
                    <tr>
                      {cols.map((c) => (
                        <th key={c.key} className={c.num ? 'num' : ''}>
                          <button type="button" className={`cm-th ${colF[c.key] || textF[c.key] || sort?.col === c.key ? 'is-on' : ''}`} aria-haspopup="menu" aria-expanded={actMenu?.col === c.key} title={t('Trier et filtrer cette colonne', 'Sort and filter this column')} onClick={(e) => { const el = e.currentTarget; setColMenu(null); setActMenu(actMenu?.col === c.key ? null : { col: c.key, anchor: el }); }}>
                            {t(c.fr, c.en)}
                            {sort?.col === c.key ? (sort.dir === 'asc' ? <ArrowUp size={12} aria-label={t('Croissant', 'Ascending')} /> : <ArrowDown size={12} aria-label={t('Décroissant', 'Descending')} />) : colF[c.key] || textF[c.key] ? <Filter size={12} aria-label={t('Filtre actif', 'Filter on')} /> : <ChevronDown size={13} aria-hidden="true" />}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="bc-row" tabIndex={0} onClick={() => setOpen(r)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(r); } }} aria-label={`${r.no} ${r.name}`}>
                        {cols.map((c) => (
                          <td key={c.key} className={[c.num ? 'num' : '', c.cls ?? ''].join(' ').trim() || undefined}>{c.render ? c.render(r) : c.get(r) === NONE ? '' : c.get(r)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && <Empty icon={<Search size={36} />} title={t('Aucun résultat', 'No results')} />}
              {actMenu && (() => {
                const c = cols.find((x) => x.key === actMenu.col);
                if (!c) return null;
                return (
                  <ColumnActions
                    anchor={actMenu.anchor}
                    title={t(c.fr, c.en)}
                    sort={sort?.col === c.key ? sort.dir : null}
                    text={textF[c.key] ?? ''}
                    hasValues={!c.plain}
                    valuesOn={!!colF[c.key]}
                    onSort={(dir) => setSort(dir ? { col: c.key, dir } : null)}
                    onText={(v) => setTextF((m) => { const n = { ...m }; if (v) n[c.key] = v; else delete n[c.key]; return n; })}
                    onValues={() => { const anchor = actMenu.anchor; setActMenu(null); setColMenu({ col: c.key, anchor }); }}
                    onClear={() => { setColF((m) => { const n = { ...m }; delete n[c.key]; return n; }); setTextF((m) => { const n = { ...m }; delete n[c.key]; return n; }); }}
                    onClose={() => setActMenu(null)}
                  />
                );
              })()}
              {colMenu && (() => {
                const c = cols.find((x) => x.key === colMenu.col);
                if (!c) return null;
                const counts = new Map<string, number>();
                for (const r of searched) if (passes(r, c.key)) counts.set(c.get(r), (counts.get(c.get(r)) ?? 0) + 1);
                const values = [...counts.keys()].sort((x, y) => (c.order ? c.order.indexOf(x) - c.order.indexOf(y) : x === NONE ? 1 : y === NONE ? -1 : c.desc ? y.localeCompare(x) : x.localeCompare(y, undefined, { numeric: true })));
                return (
                  <ColumnMenu
                    anchor={colMenu.anchor}
                    title={t(c.fr, c.en)}
                    values={values}
                    counts={counts}
                    selected={colF[c.key]}
                    searchable={!c.order}
                    onChange={(next) => setColF((m) => { const n = { ...m }; if (next && next.size < values.length) n[c.key] = next; else delete n[c.key]; return n; })}
                    onClose={() => setColMenu(null)}
                  />
                );
              })()}
            </>
          )}
        </div>
      )}
      {open && kind === 'customers' && <BcCustomerSheet no={open.no} name={open.name || open.party || ''} onClose={() => setOpen(null)} />}
      {open && kind === 'vendors' && <BcVendorSheet no={open.no} name={open.name || open.party || ''} onClose={() => setOpen(null)} />}
      {open && kind !== 'customers' && kind !== 'vendors' && <BcRecordSheet kind={kind} id={open.id} title={`${open.no}${open.name ? ` — ${open.name}` : open.party ? ` — ${open.party}` : ''}`} facts={factsOf(open)} onClose={() => setOpen(null)} />}
    </Page>
  );
}
