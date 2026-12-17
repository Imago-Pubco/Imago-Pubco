import { useEffect, useMemo, useState } from 'react';
import { Database, RefreshCw, Search } from 'lucide-react';
import { API_MODE, api } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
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

/** Everything Imago can read from Business Central, in one place. Strictly read-only. */
export function BcData() {
  const { t, fmtMoney, fmtDate } = useI18n();
  const [kind, setKind] = useState<Kind>('items');
  const [q, setQ] = useState('');
  const [state, setState] = useState<{ rows: Row[]; at: string; environment: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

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

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = state?.rows ?? [];
    return (s ? list.filter((r) => [r.no, r.name, r.party, r.category ?? '', r.status].some((v) => v.toLowerCase().includes(s))) : list).slice(0, 500);
  }, [state, q]);

  const isItems = kind === 'items';
  const isCard = kind === 'customers' || kind === 'vendors';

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
                <button key={k.key} className={`tab ${kind === k.key ? 'active' : ''}`} onClick={() => setKind(k.key)}>{t(k.fr, k.en)}</button>
              ))}
            </div>
            <div className="search" style={{ marginLeft: 'auto' }}>
              <Search size={14} />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Rechercher…', 'Search…')} />
            </div>
          </div>
          {error && <p style={{ margin: '0 16px 12px', color: 'var(--err, #c0392b)' }}>{error}</p>}
          {loading && <p className="muted" style={{ margin: '0 16px 12px' }}>{t('Chargement depuis Business Central…', 'Loading from Business Central…')}</p>}
          {state && (
            <>
              <p className="faint small" style={{ margin: '0 16px 8px' }}>
                <SourceTag kind="bc" at={state.at} /> {state.environment} · {state.rows.length} {t('lignes', 'rows')}{rows.length < state.rows.length ? ` · ${t('affichage', 'showing')} ${rows.length}` : ''} · {state.at.slice(0, 16).replace('T', ' ')}
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{isItems ? t('N° article', 'Item no.') : t('Numéro', 'Number')}</th>
                      <th>{isItems || isCard ? t('Nom', 'Name') : t('Référence', 'Reference')}</th>
                      {isItems ? (
                        <>
                          <th>{t('Catégorie', 'Category')}</th>
                          <th>{t('Unité', 'Unit')}</th>
                          <th className="num">{t('Coût unitaire', 'Unit cost')}</th>
                          <th className="num">{t('Prix', 'Price')}</th>
                          <th className="num">{t('Stock', 'Stock')}</th>
                        </>
                      ) : (
                        <>
                          <th>{isCard ? 'E-mail' : kind.startsWith('purchase') ? t('Fournisseur', 'Vendor') : t('Client', 'Customer')}</th>
                          {!isCard && <th>Date</th>}
                          {!isCard && <th className="num">Total</th>}
                        </>
                      )}
                      <th>{t('Statut', 'Status')}</th>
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
            </>
          )}
        </div>
      )}
    </Page>
  );
}
