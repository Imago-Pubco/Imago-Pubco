import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { useCollection } from '@/data/db';
import { estClients } from '@/modules/estimating/stores';
import { EstStatusBadge } from '@/modules/estimating/ui';
import { WoStatusBadge } from '@/modules/workorders/ui';
import type { AccountOverview } from '../accounts';
import { accountOverview } from '../accountStore';
import { salesRequests } from '../stores';
import { QUOTE_STATUS } from '../types';
import { ActivityPanel } from './ActivityPanel';
import { SalesStageBadge } from './Circuit';

/** What Imago holds for an account. Read again when an account or a request changes. */
export function useAccountOverview(id: string | undefined) {
  const [data, setData] = useState<AccountOverview | undefined>();
  const [err, setErr] = useState('');
  const { rows: requests } = useCollection(salesRequests);
  const { rows: accounts } = useCollection(estClients);
  useEffect(() => {
    if (!id) return;
    let live = true;
    accountOverview(id).then(
      (d) => { if (live) { setData(d); setErr(''); } },
      (e) => live && setErr(e instanceof Error ? e.message : String(e)),
    );
    return () => { live = false; };
  }, [id, requests, accounts]);
  return { data: data && id ? data : undefined, err };
}

function List({ title, heads, rows, empty }: { title: string; heads: string[]; rows: { key: string; to: string; cells: ReactNode[] }[]; empty: string }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <section className="card card-pad cu-block">
      <h3>{title} ({rows.length})</h3>
      {!rows.length ? <p className="small muted" style={{ margin: 0 }}>{empty}</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr>{heads.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.key} className="clickable" tabIndex={0} onClick={() => nav(r.to)} onKeyDown={(e) => e.key === 'Enter' && nav(r.to)}>
                  {r.cells.map((c, i) => <td key={i}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 8 && !all && <button className="btn btn-ghost btn-sm" onClick={() => setAll(true)}>{t(`Tout afficher (${rows.length})`, `Show all (${rows.length})`)}</button>}
    </section>
  );
}

/** Requests, quotes, estimates and production files of an account: the Imago half of the customer's page. */
export function AccountPanels({ accountId }: { accountId: string }) {
  const { t, fmtMoney, fmtDate } = useI18n();
  const { data, err } = useAccountOverview(accountId);
  if (err) return <div className="card card-pad cu-block" role="alert">{t('Les dossiers Imago de ce client n’ont pas pu être lus.', 'This customer’s Imago records could not be read.')} <span className="faint small">{err}</span></div>;
  if (!data) return <p className="muted">{t('Lecture des dossiers Imago…', 'Reading Imago records…')}</p>;
  const no = t('No', 'No.');
  const project = t('Projet', 'Project');
  const status = t('Statut', 'Status');
  const money = (n: number, cur: string) => (cur === 'CAD' ? fmtMoney(n) : `${fmtMoney(n)} ${cur}`);
  return (
    <>
      {data.requests && (
        <List title={t('Demandes', 'Requests')} empty={t('Aucune demande liée à ce compte.', 'No request linked to this account.')} heads={[no, project, t('Étape', 'Stage'), t('Reçue le', 'Received')]}
          rows={data.requests.map((r) => ({ key: r.id, to: `/sales?r=${encodeURIComponent(r.id)}`, cells: [<span className="mono">{r.no}</span>, r.project || '—', <SalesStageBadge stage={r.stage} />, fmtDate(r.createdAt)] }))} />
      )}
      {data.quotes && (
        <List title={t('Soumissions', 'Quotes')} empty={t('Aucune soumission envoyée.', 'No quote sent.')} heads={[no, project, status, t('Total', 'Total'), t('Envoyée le', 'Sent')]}
          rows={data.quotes.map((q) => ({ key: q.id, to: `/sales?r=${encodeURIComponent(q.requestId)}`, cells: [<span className="mono">{q.no}</span>, q.project || '—', <span className={`badge ${QUOTE_STATUS[q.status]?.cls ?? ''}`}>{QUOTE_STATUS[q.status] ? t(QUOTE_STATUS[q.status].label) : q.status}</span>, money(q.total, q.currency), fmtDate(q.sentAt)] }))} />
      )}
      {data.estimates && (
        <List title={t('Estimations', 'Estimates')} empty={t('Aucune estimation.', 'No estimate.')} heads={[no, project, status, t('Créée le', 'Created')]}
          rows={data.estimates.map((e) => ({ key: e.id, to: `/estimating/${encodeURIComponent(e.id)}`, cells: [<span className="mono">{e.no}</span>, e.project || '—', <EstStatusBadge status={e.status} />, fmtDate(e.createdAt)] }))} />
      )}
      {data.workOrders && (
        <List title={t('Dossiers de production', 'Production files')} empty={t('Aucun dossier de production.', 'No production file.')} heads={[no, project, status, t('Total', 'Total'), t('Livraison', 'Delivery')]}
          rows={data.workOrders.map((w) => ({ key: w.id, to: `/workorders/dossier/${encodeURIComponent(w.id)}`, cells: [<span className="mono">{w.no}</span>, w.project || '—', <WoStatusBadge status={w.status} />, w.total ? fmtMoney(w.total) : '—', w.dueDate ? fmtDate(w.dueDate) : '—'] }))} />
      )}
      <ActivityPanel accountId={accountId} />
    </>
  );
}
