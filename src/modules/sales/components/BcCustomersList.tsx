import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Empty } from '@/components/ui';
import { BC_LIVE_ENV, IS_DEMO, listCustomers, prefetchCustomer } from '../customers';
import type { CustomerRow } from '../customerTypes';
import { RepFilter, useRepNames } from './SalesReps';

/**
 * The Business Central customers, to look at only: search by number or name, click a row for the card.
 * Shared by Ventes → Clients and Base de données → Clients.
 */
export function BcCustomersList({ autoFocus = false }: { autoFocus?: boolean }) {
  const { t, fmtMoney } = useI18n();
  const nav = useNavigate();
  // A pointer resting on a row (150 ms) starts reading that customer, so the card is ready when clicked.
  const hoverTimer = useRef<number | undefined>(undefined);
  const hoverRow = (no: string) => {
    window.clearTimeout(hoverTimer.current);
    if (no) hoverTimer.current = window.setTimeout(() => prefetchCustomer(no), 150);
  };
  const [q, setQ] = useState('');
  const [rep, setRep] = useState(() => sessionStorage.getItem('imago:customers:rep') ?? '');
  const repName = useRepNames();
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const seq = useRef(0);

  const load = async (query: string, skip: number, repCode = rep) => {
    const my = ++seq.current;
    setLoading(true);
    setErr('');
    try {
      const r = await listCustomers(query, skip, repCode);
      if (my !== seq.current) return; // a newer search replaced this one
      setRows((prev) => (skip ? [...prev, ...r.rows] : r.rows));
      setHasMore(r.hasMore);
    } catch (e) {
      if (my !== seq.current) return;
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  };

  // Wait for a pause in typing before asking Business Central.
  useEffect(() => {
    const id = setTimeout(() => void load(q, 0, rep), q ? 350 : 0);
    return () => clearTimeout(id);
  }, [q, rep]);
  const pickRep = (code: string) => { setRep(code); sessionStorage.setItem('imago:customers:rep', code); };

  // The extra columns of the BC list exist only when the list service is published (otherwise the standard API gives fewer).
  const full = rows.some((r) => r.locationCode !== undefined || r.contact !== undefined);
  const money = (v?: number | null) => (v == null ? '—' : fmtMoney(v));
  const blockedLabel = (b: string) => (b === 'Ship' ? t('Livraison bloquée', 'Shipping blocked') : b === 'Invoice' ? t('Facturation bloquée', 'Invoicing blocked') : t('Bloqué', 'Blocked'));

  return (
    <>
      <div className="sl-toolbar">
        {IS_DEMO ? (
          <span className="small muted" role="status">{t('Données de démonstration : Business Central n’est pas branché dans cette version.', 'Demo data: Business Central is not connected in this version.')}</span>
        ) : BC_LIVE_ENV ? (
          <span className="badge badge-ok" role="status">{t('Business Central en direct', 'Live Business Central')} · {BC_LIVE_ENV}</span>
        ) : null}
        <span className="spacer" />
        <RepFilter value={rep} onChange={pickRep} />
        <div className="sl-search">
          <Search size={16} aria-hidden="true" />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Numéro ou nom du client…', 'Customer number or name…')} aria-label={t('Rechercher un client', 'Search a customer')} autoFocus={autoFocus} />
        </div>
      </div>

      <div className="card">
        {err ? (
          <div className="card-pad" role="alert">
            <strong>{t('Impossible de lire les clients dans Business Central.', 'Could not read the customers from Business Central.')}</strong>
            <p className="small muted" style={{ margin: '6px 0 0' }}>{err}</p>
          </div>
        ) : rows.length ? (
          <div className="table-wrap">
            <table className="table sl-table">
              <thead>
                <tr>
                  <th>{t('No', 'No.')}</th>
                  <th>{t('Nom', 'Name')}</th>
                  {full && <th>{t('Centre de responsabilité', 'Responsibility centre')}</th>}
                  {full && <th>{t('Emplacement', 'Location')}</th>}
                  <th>{t('Représentant', 'Representative')}</th>
                  <th>{t('Téléphone', 'Phone')}</th>
                  {full ? <th>{t('Contact', 'Contact')}</th> : <th>{t('Courriel', 'Email')}</th>}
                  <th className="num">{t('Solde', 'Balance')}</th>
                  {full && <th className="num">{t('Solde échu', 'Overdue balance')}</th>}
                  {full && <th className="num">{t('Ventes', 'Sales')}</th>}
                  {full && <th className="num">{t('Paiements', 'Payments')}</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="clickable" onPointerEnter={() => hoverRow(r.number)} onPointerLeave={() => hoverRow('')} onClick={() => nav(`/sales/customers/${encodeURIComponent(r.number)}`)}>
                    <td className="mono">{r.number}</td>
                    <td>
                      {r.name}
                      {r.blocked && <span className="badge badge-warn" style={{ marginLeft: 8 }}>{blockedLabel(r.blocked)}</span>}
                    </td>
                    {full && <td>{r.responsibilityCenter || '—'}</td>}
                    {full && <td>{r.locationCode || '—'}</td>}
                    <td title={r.salesperson}>{r.salesperson ? <button type="button" className="linklike" onClick={(e) => { e.stopPropagation(); pickRep(r.salesperson); }} title={t('Filtrer sur ce représentant', 'Filter on this representative')}>{repName(r.salesperson)}</button> : <span className="faint">—</span>}</td>
                    <td>{r.phone || '—'}</td>
                    {full ? <td>{r.contact || '—'}</td> : <td>{r.email || '—'}</td>}
                    <td className="num">{money(r.balanceDue)}</td>
                    {full && <td className="num">{money(r.overdue)}</td>}
                    {full && <td className="num">{money(r.sales)}</td>}
                    {full && <td className="num">{money(r.payments)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : loading ? (
          <div className="card-pad muted">{t('Chargement…', 'Loading…')}</div>
        ) : (
          <Empty icon={<Users size={28} />} title={t('Aucun client trouvé', 'No customer found')}>
            {rep ? t('Aucun client pour ce représentant avec cette recherche.', 'No customer for this representative with this search.') : q ? t('Essayez un autre numéro ou une autre partie du nom.', 'Try another number or part of the name.') : t('Business Central ne retourne aucun client.', 'Business Central returns no customers.')}
          </Empty>
        )}
        {hasMore && !err && (
          <div className="card-pad" style={{ textAlign: 'center' }}>
            <button className="btn" disabled={loading} onClick={() => void load(q, rows.length, rep)}>
              {loading ? t('Chargement…', 'Loading…') : t('Afficher plus', 'Show more')}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
