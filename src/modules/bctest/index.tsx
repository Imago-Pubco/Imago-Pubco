import { useState } from 'react';
import { Database, Lock, PlugZap, Search } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { useI18n } from '@/i18n';
import type { ModuleDef } from '../types';
import { IS_DEMO, getCustomer, listCustomers, probeCustomers } from '../sales/customers';
import type { CustomerCard, CustomerRow, ProbeResult } from '../sales/customerTypes';

/** Test page: reads the Customer table from Dynamics 365 Business Central (read only) and shows what comes back, as is. */
function BcTest() {
  const { t, fmtMoney } = useI18n();
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [rows, setRows] = useState<CustomerRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [q, setQ] = useState('');
  const [card, setCard] = useState<CustomerCard | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };
  const readTable = (skip = 0) =>
    run('table', async () => {
      const r = await listCustomers(q, skip);
      setRows(skip ? [...(rows ?? []), ...r.rows] : r.rows);
      setMore(r.hasMore);
    });

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Développement', 'Development')}
        title={t('Test Dynamics 365 — table Clients', 'Dynamics 365 test — Customer table')}
        subtitle={t('Lit les clients de Business Central et montre ce qui revient, tel quel.', 'Reads the Business Central customers and shows what comes back, as is.')}
        actions={<span className="badge"><Lock size={12} aria-hidden="true" /> {t('Lecture seule', 'Read only')}</span>}
      />
      {IS_DEMO && (
        <p className="small cu-warn" role="status">
          {t(
            'Version de développement : Business Central n’est pas branché, les clients ci-dessous sont fictifs. Avec le serveur Imago configuré, cette page lit la vraie table.',
            'Development version: Business Central is not connected, the customers below are fictional. With the Imago server configured, this page reads the real table.',
          )}
        </p>
      )}
      {err && <div className="card card-pad" role="alert"><strong>{t('Échec', 'Failed')} :</strong> {err}</div>}

      <section className="card card-pad cu-block">
        <h3>1. {t('Connexion', 'Connection')}</h3>
        <button className="btn" disabled={!!busy} onClick={() => run('probe', async () => setProbe(await probeCustomers()))}>
          <PlugZap size={14} /> {busy === 'probe' ? t('Test en cours…', 'Testing…') : t('Tester la connexion', 'Test connection')}
        </button>
        {probe && (
          <div style={{ marginTop: 12 }}>
            <p className="small" style={{ margin: '0 0 8px' }}>
              {t('Environnement', 'Environment')} : <strong>{probe.environment}</strong>
              {probe.customer && <> · {t('client lu', 'customer read')} : <strong>{probe.customer}</strong></>}
              {' · '}{probe.dedicatedApp ? t('application dédiée', 'dedicated app') : t('application principale d’Imago', 'Imago main app')}
            </p>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t('Section', 'Section')}</th><th>{t('État', 'State')}</th><th>{t('Champs', 'Fields')}</th><th>HTTP</th><th>{t('Message', 'Message')}</th></tr></thead>
                <tbody>
                  {probe.lines.map((l) => (
                    <tr key={l.section}>
                      <td>{l.section}</td>
                      <td>{l.state}</td>
                      <td className="num">{l.fields ?? '—'}</td>
                      <td className="mono">{l.http ?? '—'}</td>
                      <td className="small">{l.message ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <section className="card card-pad cu-block">
        <h3>2. {t('Lire la table Clients', 'Read the Customer table')}</h3>
        <div className="row row-wrap" style={{ gap: 8 }}>
          <div className="sl-search">
            <Search size={16} aria-hidden="true" />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Numéro ou nom (facultatif)', 'Number or name (optional)')} aria-label={t('Filtre', 'Filter')} />
          </div>
          <button className="btn btn-primary" disabled={!!busy} onClick={() => void readTable()}>
            <Database size={14} /> {busy === 'table' ? t('Lecture…', 'Reading…') : t('Lire les clients', 'Read customers')}
          </button>
        </div>
        {rows && (
          <>
            <p className="small muted">{rows.length} {t('client(s) lu(s)', 'customer(s) read')}{more ? ' +' : ''} — {t('cliquez une ligne pour voir tout ce que Business Central retourne', 'click a row to see everything Business Central returns')}</p>
            <div className="table-wrap">
              <table className="table sl-table">
                <thead><tr><th>No</th><th>{t('Nom', 'Name')}</th><th>{t('Ville', 'City')}</th><th>{t('Téléphone', 'Phone')}</th><th>{t('Courriel', 'Email')}</th><th>{t('Devise', 'Currency')}</th><th className="num">{t('Solde', 'Balance')}</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="clickable" onClick={() => run('card', async () => setCard(await getCustomer(r.number)))}>
                      <td className="mono">{r.number}</td>
                      <td>{r.name}</td>
                      <td>{[r.city, r.province].filter(Boolean).join(', ') || '—'}</td>
                      <td>{r.phone || '—'}</td>
                      <td>{r.email || '—'}</td>
                      <td>{r.currency}</td>
                      <td className="num">{r.balanceDue == null ? '—' : fmtMoney(r.balanceDue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {more && <button className="btn" style={{ marginTop: 10 }} disabled={!!busy} onClick={() => void readTable(rows.length)}>{t('Afficher plus', 'Show more')}</button>}
          </>
        )}
      </section>

      {card && (
        <section className="card card-pad cu-block">
          <h3>3. {t('Réponse brute de Business Central', 'Raw Business Central response')} — {String(card.standard.data?.displayName ?? '')}</h3>
          <pre className="small mono" style={{ margin: 0, maxHeight: 520, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(card, null, 2)}</pre>
        </section>
      )}
    </Page>
  );
}

function BcTestPage() {
  return (
    <RequirePermission permission="dev.bctest">
      <BcTest />
    </RequirePermission>
  );
}

/** Test Dynamics: its own page in the sidebar's Development section. */
export const bcTestModule: ModuleDef = {
  id: 'bctest',
  path: '/bc-test',
  name: { fr: 'Test Dynamics', en: 'Dynamics test' },
  tagline: { fr: 'Lecture de la table Clients', en: 'Reads the Customer table' },
  icon: Database,
  accent: '#0e7490',
  entryPermission: 'dev.bctest',
  permissions: [{ key: 'dev.bctest', label: { fr: 'Test Dynamics (lecture des clients)', en: 'Dynamics test (read customers)' } }],
  nav: [],
  component: BcTestPage,
};
