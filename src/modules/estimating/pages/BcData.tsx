import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Database, Filter, RefreshCw, Search, X } from 'lucide-react';
import { API_MODE, api } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { ColumnMenu } from '@/components/ColumnMenu';
import { Empty, PageHeader } from '@/components/ui';
import { SourceTag } from '../SourceTag';
import { BcPushButton } from '../BcPush';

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
  /** Fixed order of the values in the filter list. */
  order?: string[];
  desc?: boolean;
}
const NONE = '—';
const MONEY_ORDER = ['0 $', '< 1 $', '1 – 5 $', '5 – 25 $', '25 – 100 $', '100 $ +', NONE];
const money = (v?: number) => (v == null ? NONE : v <= 0 ? '0 $' : v < 1 ? '< 1 $' : v < 5 ? '1 – 5 $' : v < 25 ? '5 – 25 $' : v < 100 ? '25 – 100 $' : '100 $ +');
const TOTAL_ORDER = ['0 $', '< 1 000 $', '1 000 – 10 000 $', '10 000 – 50 000 $', '50 000 $ +', NONE];
const total = (v?: number) => (v == null ? NONE : v <= 0 ? '0 $' : v < 1000 ? '< 1 000 $' : v < 10000 ? '1 000 – 10 000 $' : v < 50000 ? '10 000 – 50 000 $' : '50 000 $ +');
const STOCK_ORDER = ['0', '1 – 9', '10 – 99', '100 – 999', '1 000 +', NONE];
const stock = (v?: number) => (v == null ? NONE : v <= 0 ? '0' : v < 10 ? '1 – 9' : v < 100 ? '10 – 99' : v < 1000 ? '100 – 999' : '1 000 +');

function columnsOf(kind: Kind): Col[] {
  const status: Col = { key: 'status', fr: 'Statut', en: 'Status', get: (r) => r.status || NONE };
  if (kind === 'items') {
    return [
      { key: 'no', fr: 'N° article', en: 'Item no.', plain: true, get: (r) => r.no },
      { key: 'name', fr: 'Nom', en: 'Name', plain: true, get: (r) => r.name },
      { key: 'category', fr: 'Catégorie', en: 'Category', get: (r) => r.category || NONE },
      { key: 'unit', fr: 'Unité', en: 'Unit', get: (r) => r.unit || NONE },
      { key: 'unitCost', fr: 'Coût unitaire', en: 'Unit cost', num: true, get: (r) => money(r.unitCost), order: MONEY_ORDER },
      { key: 'unitPrice', fr: 'Prix', en: 'Price', num: true, get: (r) => money(r.unitPrice), order: MONEY_ORDER },
      { key: 'inventory', fr: 'Stock', en: 'Stock', num: true, get: (r) => stock(r.inventory), order: STOCK_ORDER },
      status,
    ];
  }
  if (kind === 'customers' || kind === 'vendors') {
    return [
      { key: 'no', fr: 'Numéro', en: 'Number', plain: true, get: (r) => r.no },
      { key: 'name', fr: 'Nom', en: 'Name', plain: true, get: (r) => r.name },
      { key: 'party', fr: 'E-mail', en: 'E-mail', plain: true, get: (r) => r.party },
      status,
    ];
  }
  return [
    { key: 'no', fr: 'Numéro', en: 'Number', plain: true, get: (r) => r.no },
    { key: 'name', fr: 'Référence', en: 'Reference', plain: true, get: (r) => r.name },
    kind.startsWith('purchase') ? { key: 'party', fr: 'Fournisseur', en: 'Vendor', get: (r) => r.party || NONE } : { key: 'party', fr: 'Client', en: 'Customer', get: (r) => r.party || NONE },
    { key: 'date', fr: 'Date (mois)', en: 'Date (month)', get: (r) => (r.date ? r.date.slice(0, 7) : NONE), desc: true },
    { key: 'total', fr: 'Total', en: 'Total', num: true, get: (r) => total(r.total), order: TOTAL_ORDER },
    status,
  ];
}

/** Everything Imago can read from Business Central, in one place. Strictly read-only. */
export function BcData() {
  const { t, fmtMoney, fmtDate } = useI18n();
  const [kind, setKind] = useState<Kind>('items');
  const [q, setQ] = useState('');
  const [state, setState] = useState<{ rows: Row[]; at: string; environment: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  // Header filters: for a column, the values that stay (no entry = every value).
  const [colF, setColF] = useState<Record<string, Set<string>>>({});
  const [colMenu, setColMenu] = useState<{ col: string; anchor: HTMLElement } | null>(null);

  useEffect(() => {
    if (!API_MODE) return;
    let live = true;
    setLoading(true);
    setError('');
    setState(null);
    api<{ rows: Row[]; at: string; environment: string }>(`/bc/data/${kind}`)
      .then((r) => live && setState(r))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [kind, tick]);

  const isItems = kind === 'items';
  const isCard = kind === 'customers' || kind === 'vendors';
  const cols = useMemo(() => columnsOf(kind), [kind]);

  /** What the search box lets through; the header lists are built from it. */
  const searched = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = state?.rows ?? [];
    return s ? list.filter((r) => [r.no, r.name, r.party, r.category ?? '', r.status].some((v) => v.toLowerCase().includes(s))) : list;
  }, [state, q]);
  const passes = (r: Row, except?: string) => cols.every((c) => c.key === except || !colF[c.key] || colF[c.key].has(c.get(r)));
  const matched = useMemo(
    () => searched.filter((r) => passes(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searched, colF, cols],
  );
  const rows = useMemo(() => matched.slice(0, 500), [matched]);
  const colCount = Object.keys(colF).length;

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
                <button key={k.key} className={`tab ${kind === k.key ? 'active' : ''}`} onClick={() => { setKind(k.key); setColF({}); setColMenu(null); }}>{t(k.fr, k.en)}</button>
              ))}
            </div>
            {colCount > 0 && (
              <button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => { setColF({}); setColMenu(null); }}>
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
                <SourceTag kind="bc" at={state.at} /> {state.environment} · {state.rows.length} {t('lignes', 'rows')}{matched.length < state.rows.length ? ` · ${matched.length} ${t('correspondent', 'match')}` : ''}{rows.length < matched.length ? ` · ${t('affichage', 'showing')} ${rows.length}` : ''} · {state.at.slice(0, 16).replace('T', ' ')}
              </p>
              <div className="table-wrap">
                <table className="table cm-tbl">
                  <thead>
                    <tr>
                      {cols.map((c) => (
                        <th key={c.key} className={c.num ? 'num' : ''}>
                          {c.plain ? (
                            t(c.fr, c.en)
                          ) : (
                            <button type="button" className={`cm-th ${colF[c.key] ? 'is-on' : ''}`} aria-haspopup="dialog" aria-expanded={colMenu?.col === c.key} title={t('Filtrer cette colonne', 'Filter this column')} onClick={(e) => { const el = e.currentTarget; setColMenu(colMenu?.col === c.key ? null : { col: c.key, anchor: el }); }}>
                              {t(c.fr, c.en)}
                              {colF[c.key] ? <Filter size={12} aria-label={t('Filtre actif', 'Filter on')} /> : <ChevronDown size={13} aria-hidden="true" />}
                            </button>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td className="mono">{r.no}</td>
                        <td>{r.name}</td>
                        {isItems ? (
                          <>
                            <td className="muted">{r.category}</td>
                            <td className="muted">{r.unit}</td>
                            <td className="num">{r.unitCost != null ? fmtMoney(r.unitCost) : ''}</td>
                            <td className="num">{r.unitPrice != null ? fmtMoney(r.unitPrice) : ''}</td>
                            <td className="num">{r.inventory ?? ''}</td>
                          </>
                        ) : (
                          <>
                            <td>{r.party}</td>
                            {!isCard && <td className="muted">{r.date ? fmtDate(r.date) : ''}</td>}
                            {!isCard && <td className="num">{r.total != null ? `${fmtMoney(r.total)} ${r.currency}` : ''}</td>}
                          </>
                        )}
                        <td className="muted">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && <Empty icon={<Search size={36} />} title={t('Aucun résultat', 'No results')} />}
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
    </Page>
  );
}
