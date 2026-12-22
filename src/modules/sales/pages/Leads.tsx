import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CloudDownload, ExternalLink, Lock, Search, UserPlus } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader, useToast } from '@/components/ui';
import { LEADS_DEMO, importLeads, leadsStatus, listLeads } from '../leads';
import type { Lead, LeadsStatus } from '../leadTypes';

/** HubSpot lifecycle stages, in the order of the funnel. */
const STAGES: Record<string, { fr: string; en: string }> = {
  subscriber: { fr: 'Abonné', en: 'Subscriber' },
  lead: { fr: 'Lead', en: 'Lead' },
  marketingqualifiedlead: { fr: 'Lead qualifié marketing', en: 'Marketing qualified' },
  salesqualifiedlead: { fr: 'Lead qualifié ventes', en: 'Sales qualified' },
  opportunity: { fr: 'Opportunité', en: 'Opportunity' },
  customer: { fr: 'Client', en: 'Customer' },
  evangelist: { fr: 'Ambassadeur', en: 'Evangelist' },
  other: { fr: 'Autre', en: 'Other' },
};
const STATUSES: Record<string, { fr: string; en: string }> = {
  NEW: { fr: 'Nouveau', en: 'New' },
  OPEN: { fr: 'Ouvert', en: 'Open' },
  IN_PROGRESS: { fr: 'En cours', en: 'In progress' },
  OPEN_DEAL: { fr: 'Affaire ouverte', en: 'Open deal' },
  UNQUALIFIED: { fr: 'Non qualifié', en: 'Unqualified' },
  ATTEMPTED_TO_CONTACT: { fr: 'Tentative de contact', en: 'Attempted to contact' },
  CONNECTED: { fr: 'Contacté', en: 'Connected' },
  BAD_TIMING: { fr: 'Mauvais moment', en: 'Bad timing' },
};

/** Ventes → Leads: every HubSpot contact, copied into Imago with its company, owner and lead details. */
export function Leads() {
  const { t, lang, fmtDate } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  // A link (e.g. from the assistant) can open the page already filtered: /sales/leads?q=…
  const [params] = useSearchParams();
  const [q, setQ] = useState(() => params.get('q') ?? '');
  const [rows, setRows] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState<LeadsStatus | null>(null);
  const [importing, setImporting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const seq = useRef(0);

  const load = async (query: string, skip: number) => {
    const my = ++seq.current;
    setLoading(true);
    setErr('');
    try {
      const r = await listLeads(query, skip);
      if (my !== seq.current) return;
      setRows((prev) => (skip ? [...prev, ...r.rows] : r.rows));
      setTotal(r.total);
      setHasMore(r.hasMore);
    } catch (e) {
      if (my !== seq.current) return;
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  };
  const refreshStatus = () =>
    leadsStatus()
      .then(setStatus)
      .catch(() => setStatus(null));

  useEffect(() => {
    void refreshStatus();
  }, []);
  useEffect(() => {
    const id = setTimeout(() => void load(q, 0), q ? 250 : 0);
    return () => clearTimeout(id);
  }, [q]);

  const runImport = async () => {
    setImporting(true);
    try {
      const r = await importLeads();
      toast(t(`${r.count} contacts importés de HubSpot (${r.seconds} s).`, `${r.count} contacts imported from HubSpot (${r.seconds} s).`));
      if (r.ownersNote) toast(t('Les propriétaires n’ont pas pu être lus (portée crm.objects.owners.read manquante).', 'Owner names could not be read (missing crm.objects.owners.read scope).'), 'err');
      await Promise.all([refreshStatus(), load(q, 0)]);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setImporting(false);
    }
  };

  const label = (map: Record<string, { fr: string; en: string }>, key: string) => (key ? (map[key]?.[lang] ?? key) : '—');
  const canImport = !LEADS_DEMO && status?.enabled && can('sales.leads.import');

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Ventes', 'Sales')}
        title={t('Leads', 'Leads')}
        subtitle={t('Tous les contacts HubSpot, avec leur entreprise, propriétaire et statut', 'All HubSpot contacts, with their company, owner and status')}
        actions={
          <>
            <span className="badge" title={t('Imago lit HubSpot sans jamais rien y modifier', 'Imago reads HubSpot and never changes anything there')}>
              <Lock size={12} aria-hidden="true" /> {t('HubSpot en lecture seule', 'HubSpot read only')}
            </span>
            {can('sales.leads.import') && (
              <button className="btn btn-primary" onClick={() => void runImport()} disabled={!canImport || importing}>
                <CloudDownload size={16} aria-hidden="true" /> {importing ? t('Importation…', 'Importing…') : t('Importer de HubSpot', 'Import from HubSpot')}
              </button>
            )}
          </>
        }
      />

      <div className="sl-toolbar">
        {LEADS_DEMO ? (
          <span className="small muted" role="status">{t('Données de démonstration : HubSpot n’est pas branché dans cette version.', 'Demo data: HubSpot is not connected in this version.')}</span>
        ) : status && !status.enabled ? (
          <span className="badge badge-warn" role="status">{t('HubSpot n’est pas configuré. Un administrateur peut ajouter la clé dans Administration › Système.', 'HubSpot is not configured. An administrator can add the key in Administration › System.')}</span>
        ) : status?.lastImport ? (
          <span className="small muted" role="status">
            {t('Dernière importation', 'Last import')} : {fmtDate(status.lastImport.at, true)} · {status.lastImport.count} {t('contacts', 'contacts')}
            {status.syncHours ? ` · ${t(`synchronisé automatiquement toutes les ${status.syncHours} h`, `synced automatically every ${status.syncHours} h`)}` : ''}
          </span>
        ) : null}
        <span className="spacer" />
        <span className="small muted">{total} {t('leads', 'leads')}</span>
        <div className="sl-search">
          <Search size={16} aria-hidden="true" />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Nom, courriel, entreprise, ville…', 'Name, email, company, city…')} aria-label={t('Rechercher un lead', 'Search a lead')} autoFocus />
        </div>
      </div>

      <div className="card">
        {err ? (
          <div className="card-pad" role="alert">
            <strong>{t('Impossible de lire les leads.', 'Could not read the leads.')}</strong>
            <p className="small muted" style={{ margin: '6px 0 0' }}>{err}</p>
          </div>
        ) : rows.length ? (
          <div className="table-wrap">
            <table className="table sl-table">
              <thead>
                <tr>
                  <th>{t('Nom', 'Name')}</th>
                  <th>{t('Entreprise', 'Company')}</th>
                  <th>{t('Courriel', 'Email')}</th>
                  <th>{t('Téléphone', 'Phone')}</th>
                  <th>{t('Ville', 'City')}</th>
                  <th>{t('Étape', 'Stage')}</th>
                  <th>{t('Statut', 'Status')}</th>
                  <th>{t('Propriétaire', 'Owner')}</th>
                  <th>{t('Modifié', 'Updated')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <LeadRow key={l.id} lead={l} open={open === l.id} onToggle={() => setOpen((o) => (o === l.id ? null : l.id))} stage={label(STAGES, l.lifecycleStage)} status={label(STATUSES, l.leadStatus)} />
                ))}
              </tbody>
            </table>
          </div>
        ) : loading ? (
          <div className="card-pad muted">{t('Chargement…', 'Loading…')}</div>
        ) : (
          <Empty icon={<UserPlus size={28} />} title={q ? t('Aucun lead trouvé', 'No lead found') : t('Aucun lead pour l’instant', 'No leads yet')}>
            {q ? t('Essayez une autre recherche.', 'Try another search.') : t('Cliquez sur « Importer de HubSpot » pour copier vos contacts.', 'Click “Import from HubSpot” to copy your contacts.')}
          </Empty>
        )}
        {hasMore && !err && (
          <div className="card-pad" style={{ textAlign: 'center' }}>
            <button className="btn" disabled={loading} onClick={() => void load(q, rows.length)}>
              {loading ? t('Chargement…', 'Loading…') : t('Afficher plus', 'Show more')}
            </button>
          </div>
        )}
      </div>
    </Page>
  );

  function LeadRow({ lead: l, open, onToggle, stage, status }: { lead: Lead; open: boolean; onToggle: () => void; stage: string; status: string }) {
    const field = (k: string, v: string | number | null | undefined) => (
      <div>
        <div className="small muted">{k}</div>
        <div>{v === null || v === undefined || v === '' ? '—' : v}</div>
      </div>
    );
    return (
      <>
        <tr className="clickable" onClick={onToggle} aria-expanded={open}>
          <td>
            <strong>{l.name}</strong>
            {l.jobTitle && <div className="small muted">{l.jobTitle}</div>}
          </td>
          <td>{l.company || '—'}</td>
          <td>{l.email ? <a href={`mailto:${l.email}`} onClick={(e) => e.stopPropagation()}>{l.email}</a> : '—'}</td>
          <td>{l.phone || l.mobile || '—'}</td>
          <td>{l.city || '—'}</td>
          <td>{stage}</td>
          <td>{status}</td>
          <td>{l.owner || '—'}</td>
          <td className="small">{l.updatedAt ? fmtDate(l.updatedAt) : '—'}</td>
        </tr>
        {open && (
          <tr>
            <td colSpan={9} style={{ background: 'var(--bg-sunken, transparent)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12, padding: '8px 4px' }}>
                {field(t('Prénom', 'First name'), l.firstName)}
                {field(t('Nom', 'Last name'), l.lastName)}
                {field(t('Cellulaire', 'Mobile'), l.mobile)}
                {field(t('Site web', 'Website'), l.website || l.companyDomain)}
                {field(t('Industrie', 'Industry'), l.industry)}
                {field(t('Adresse', 'Address'), [l.address, l.city, l.province, l.postalCode, l.country].filter(Boolean).join(', '))}
                {field(t('Source', 'Source'), l.source)}
                {field(t('Affaires associées', 'Associated deals'), l.deals)}
                {field(t('Dernier contact', 'Last contacted'), l.lastContacted ? fmtDate(l.lastContacted, true) : '')}
                {field(t('Créé', 'Created'), l.createdAt ? fmtDate(l.createdAt) : '')}
              </div>
              {l.hubspotUrl && (
                <a className="btn btn-sm" href={l.hubspotUrl} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} aria-hidden="true" /> {t('Ouvrir dans HubSpot', 'Open in HubSpot')}
                </a>
              )}
            </td>
          </tr>
        )}
      </>
    );
  }
}
