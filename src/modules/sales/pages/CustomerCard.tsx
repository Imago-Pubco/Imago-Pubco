import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { estClients } from '@/modules/estimating/stores';
import type { Account } from '../accounts';
import { accountByNumber } from '../accountStore';
import { AccountPanels } from '../components/AccountPanels';
import { CustomerDashboard } from '../components/CustomerDashboard';
import { CustomerEditButton } from '../components/CustomerEditor';
import { CustomerContacts } from '../components/CustomerContacts';
import { IS_DEMO, probeCustomers, useCustomerCard } from '../customers';
import { blockedValue, type ProbeResult, type Rec, type Section, type SectionState } from '../customerTypes';

/** "creditLimit" / "Credit_Limit_LCY" → "Credit limit LCY": BC field names, made readable. */
const humanize = (k: string) => {
  const s = k.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const HIDDEN = /^@odata|^id$|etag|systemId|^picture/i;
const MONEY = /amount|balance|limit|total|sales|cost|price|credit/i;
const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');

function Cell({ k, v }: { k: string; v: unknown }) {
  const { t, fmtMoney, fmtDate } = useI18n();
  // BC writes characters of option values as _xHHHH_ (a space is _x0020_, "not blocked" is a single space or _blank_).
  if (typeof v === 'string') v = v.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/^_blank_$/, '').trim();
  if (v === null || v === undefined || v === '') return <span className="faint">—</span>;
  if (typeof v === 'boolean') return <>{v ? t('Oui', 'Yes') : t('Non', 'No')}</>;
  if (typeof v === 'number') return <>{MONEY.test(k) ? fmtMoney(v) : String(v)}</>;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return <>{fmtDate(v)}</>;
  if (typeof v === 'object') return <>{JSON.stringify(v)}</>;
  return <>{String(v)}</>;
}

/** Every field BC returned, label and value, as is (nothing dropped except technical ids). */
function KeyValues({ data, skip = [] }: { data: Rec; skip?: string[] }) {
  const skipped = new Set(skip.map(norm));
  const entries = Object.entries(data).filter(([k]) => !HIDDEN.test(k) && !skipped.has(norm(k)));
  return (
    <dl className="cu-kv">
      {entries.map(([k, v]) => (
        <div key={k}>
          <dt>{humanize(k)}</dt>
          <dd><Cell k={k} v={v} /></dd>
        </div>
      ))}
    </dl>
  );
}

/** A list of records as a table: the columns are the fields BC returned. */
function RecTable({ rows }: { rows: Rec[] }) {
  if (!rows.length) return <p className="small muted" style={{ margin: 0 }}>—</p>;
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !HIDDEN.test(k));
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr>{cols.map((c) => <th key={c}>{humanize(c)}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{cols.map((c) => <td key={c}><Cell k={c} v={r[c]} /></td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card card-pad cu-block">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const STATE_LABEL: Record<SectionState, { fr: string; en: string }> = {
  ok: { fr: 'Accessible', en: 'Accessible' },
  forbidden: { fr: 'Accès refusé (droits de la connexion)', en: 'Access denied (connection rights)' },
  notFound: { fr: 'Introuvable dans cette version de l’API', en: 'Not found in this API version' },
  notConfigured: { fr: 'Non configuré (service web non publié)', en: 'Not configured (web service not published)' },
  error: { fr: 'Erreur', en: 'Error' },
  loading: { fr: 'Chargement…', en: 'Loading…' },
};

export function CustomerCard() {
  const { no = '' } = useParams();
  const { t } = useI18n();
  const { can } = useAuth();
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeErr, setProbeErr] = useState('');
  const [reload, setReload] = useState(0);
  const { card, err } = useCustomerCard(no, reload);

  // The customer's permanent account (created the first time its page opens), which holds everything Imago knows.
  // When BC does not answer, an account already saved still opens its records.
  const [account, setAccount] = useState<Account>();
  useEffect(() => {
    let live = true;
    setAccount(undefined);
    accountByNumber(no)
      .catch(async () => (await estClients.list()).find((a) => !a.archived && a.dynamicsNo === no))
      .then((a) => live && setAccount(a), () => undefined);
    return () => { live = false; };
  }, [no]);
  const records = account && <AccountPanels accountId={account.id} />;
  const title = account ? `${no} — ${account.name}` : no;

  const back = (
    <Link to="/sales/customers" className="btn btn-ghost btn-sm">
      <ArrowLeft size={14} /> {t('Clients', 'Customers')}
    </Link>
  );

  if (err) return <Page wide><PageHeader eyebrow={t('Clients', 'Customers')} title={title} actions={back} /><div className="card card-pad cu-block" role="alert">{t('Business Central ne répond pas :', 'Business Central does not answer:')} {err}</div>{records}</Page>;
  if (card === undefined) return <Page><PageHeader eyebrow={t('Clients', 'Customers')} title={title} actions={back} /><p className="muted">{t('Chargement…', 'Loading…')}</p></Page>;
  if (card === null) return <Page wide><PageHeader eyebrow={t('Clients', 'Customers')} title={title} actions={back} /><Empty icon={<AlertTriangle size={28} />} title={t('Client introuvable dans Business Central', 'Customer not found in Business Central')} />{records}</Page>;

  const std = card.standard.data ?? {};
  const name = String(std.displayName ?? no);
  const stdKeys = Object.keys(std);
  const sections: [string, Section<unknown>][] = [
    [t('Fiche client (API standard)', 'Customer card (standard API)'), card.standard],
    [t('Devise', 'Currency'), card.currency],
    [t('Conditions de paiement', 'Payment terms'), card.paymentTerms],
    [t('Mode de paiement', 'Payment method'), card.paymentMethod],
    [t('Mode d’expédition', 'Shipment method'), card.shipmentMethod],
    [t('Données financières', 'Financial data'), card.financial],
    [t('Contacts (API)', 'Contacts (API)'), card.contacts],
    [t('Historique des ventes', 'Sales history'), card.history],
    [t('Factures (tableau de bord)', 'Invoices (dashboard)'), card.invoices],
    [t('Fiche client — champs personnalisés (service web)', 'Customer card — custom fields (web service)'), card.card],
    [t('Adresses de livraison (service web)', 'Ship-to addresses (web service)'), card.shipTo],
    [t('Contacts (service web)', 'Contacts (web service)'), card.contactsOData],
  ];
  const unreadable = sections.filter(([, s]) => s.state !== 'ok' && s.state !== 'loading');
  const blocked = blockedValue(std.blocked);
  const contacts = [...(card.contacts.data ?? []), ...(card.contactsOData.data ?? [])];

  return (
    <Page wide>
      <PageHeader
        eyebrow={`${t('Clients', 'Customers')} · ${card.environment}`}
        title={`${no} — ${name}`}
        subtitle={t('Fiche Business Central', 'Business Central card')}
        actions={
          <>
            {blocked && <span className="badge badge-warn">{blocked === 'Ship' ? t('Livraison bloquée', 'Shipping blocked') : blocked === 'Invoice' ? t('Facturation bloquée', 'Invoicing blocked') : t('Bloqué', 'Blocked')}</span>}
            {card.standard.state === 'ok' && <CustomerEditButton no={no} data={std} onSaved={() => setReload((n) => n + 1)} />}
            {back}
          </>
        }
      />
      {IS_DEMO && <p className="small muted" role="status">{t('Données de démonstration.', 'Demo data.')}</p>}

      <CustomerDashboard
        no={no}
        card={card}
        creditLimit={typeof std.creditLimit === 'number' ? std.creditLimit : typeof card.financial.data?.creditLimit === 'number' ? card.financial.data.creditLimit : null}
        balance={typeof std.balanceDue === 'number' ? std.balanceDue : typeof card.financial.data?.balance === 'number' ? card.financial.data.balance : null}
      />

      {records}

      <div className="cu-grid">
        {card.standard.state === 'ok' && <Block title={t('Général', 'General')}><KeyValues data={std} skip={['balanceDue', 'creditLimit', 'currencyId', 'paymentTermsId', 'paymentMethodId', 'shipmentMethodId', 'taxAreaId']} /></Block>}
        <Block title={t('Conditions', 'Terms')}>
          {card.currency.data && <><h4>{t('Devise', 'Currency')}</h4><KeyValues data={card.currency.data} /></>}
          {card.paymentTerms.data && <><h4>{t('Conditions de paiement', 'Payment terms')}</h4><KeyValues data={card.paymentTerms.data} /></>}
          {card.paymentMethod.data && <><h4>{t('Mode de paiement', 'Payment method')}</h4><KeyValues data={card.paymentMethod.data} /></>}
          {card.shipmentMethod.data && <><h4>{t('Mode d’expédition', 'Shipment method')}</h4><KeyValues data={card.shipmentMethod.data} /></>}
          {!card.currency.data && !card.paymentTerms.data && !card.paymentMethod.data && !card.shipmentMethod.data && <p className="small muted" style={{ margin: 0 }}>—</p>}
        </Block>
        <Block title={t('Finances', 'Finance')}>
          <KeyValues data={{ creditLimit: std.creditLimit, balanceDue: std.balanceDue, ...(card.financial.data ?? {}) }} />
        </Block>
      </div>

      <CustomerContacts no={no} accountId={account?.id} customerName={name} std={std} bcContacts={contacts} bcReadable={card.contacts.state === 'ok' || card.contactsOData.state === 'ok'} />

      <Block title={`${t('Adresses de livraison', 'Ship-to addresses')}${card.shipTo.data ? ` (${card.shipTo.data.length})` : ''}`}>
        {card.shipTo.state === 'ok' ? <RecTable rows={card.shipTo.data ?? []} /> : <p className="small muted" style={{ margin: 0 }}>{t('Non accessible : voir « Sections non accessibles » ci-dessous.', 'Not accessible: see “Sections not accessible” below.')}</p>}
      </Block>

      <Block title={t('Champs de la fiche client (dont les champs personnalisés Pubco)', 'Customer card fields (including Pubco custom fields)')}>
        {card.card.data ? (
          <>
            <p className="small muted" style={{ marginTop: 0 }}>{t('Tous les champs de la page Fiche client. Ceux qui ne figurent pas dans l’API standard sont les champs ajoutés par extension.', 'Every field of the Customer Card page. Fields that are not in the standard API are the ones added by extensions.')}</p>
            <KeyValues data={card.card.data} skip={stdKeys} />
          </>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>{t('Non accessible : voir « Sections non accessibles » ci-dessous.', 'Not accessible: see “Sections not accessible” below.')}</p>
        )}
      </Block>

      {unreadable.length > 0 && (
        <Block title={t('Sections non accessibles avec la connexion actuelle', 'Sections not accessible with the current connection')}>
          <p className="small muted" style={{ marginTop: 0 }}>{t('À transmettre à l’administrateur de Business Central pour décider comment les rendre consultables en lecture seule.', 'To pass to the Business Central administrator to decide how to make them readable (read only).')}</p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t('Section', 'Section')}</th><th>{t('État', 'State')}</th><th>HTTP</th><th>{t('Message de Business Central', 'Message from Business Central')}</th></tr></thead>
              <tbody>
                {unreadable.map(([label, s]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td>{t(STATE_LABEL[s.state])}</td>
                    <td className="mono">{s.http ?? '—'}</td>
                    <td className="small">{s.message ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>
      )}

      {can('sales.settings') && (
        <Block title={t('Diagnostic de la connexion', 'Connection diagnostic')}>
          <p className="small muted" style={{ marginTop: 0 }}>{t('Teste chaque section sur un client réel et dit ce que la connexion peut lire.', 'Tries each section on a real customer and says what the connection can read.')}</p>
          <button className="btn" disabled={probing} onClick={() => { setProbing(true); setProbeErr(''); probeCustomers().then(setProbe, (e) => setProbeErr(e instanceof Error ? e.message : String(e))).finally(() => setProbing(false)); }}>
            {probing ? t('Test en cours…', 'Testing…') : t('Lancer le diagnostic', 'Run the diagnostic')}
          </button>
          {probeErr && <p className="small cu-warn" role="alert">{probeErr}</p>}
          {probe && (
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <p className="small muted">{probe.environment}{probe.customer ? ` · ${probe.customer}` : ''}</p>
              <table className="table">
                <thead><tr><th>{t('Section', 'Section')}</th><th>{t('État', 'State')}</th><th>{t('Champs', 'Fields')}</th><th>HTTP</th><th>{t('Message', 'Message')}</th></tr></thead>
                <tbody>
                  {probe.lines.map((l) => (
                    <tr key={l.section}>
                      <td>{l.section}</td>
                      <td>{t(STATE_LABEL[l.state])}</td>
                      <td className="num">{l.fields ?? '—'}</td>
                      <td className="mono">{l.http ?? '—'}</td>
                      <td className="small">{l.message ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Block>
      )}
    </Page>
  );
}
