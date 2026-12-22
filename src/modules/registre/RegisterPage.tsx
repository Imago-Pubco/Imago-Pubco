import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { AlertTriangle, CalendarClock, ClipboardCheck, ClipboardList, ExternalLink, FileSpreadsheet, History, Inbox, PackageCheck, Plus, RefreshCw, Search, Settings, Trash2, Truck, Upload, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { API_MODE, useCollection } from '@/data/db';
import { useUserName } from '@/data/hooks';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Can, Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { Kpi, KpiGrid } from '@/components/Kpi';
import { rebillAmount } from './billing';
import { BILLING, EntryEditor, type Draft } from './EntryEditor';
import { GuidedEntry } from './GuidedEntry';
import { NO_FILTER, customerList, exportName, matchesFilter, registerXlsx, totals, type RegisterFilter } from './registerExport';
import { downloadXlsx } from './xlsx';
import { saveRegisterSettings, syncMailbox, uploadScan, useIntakeSetup, useRegisterSettings } from './intakeClient';
import { shipmentRegister } from './stores';
import { SHIPMENT_STATUS } from './status';
import type { BillingMode, RegisterSettings, ShipmentEntry, ShipmentStatus } from './types';
import { trackingUrl } from './tracking';
import { TRACK_STATE, canTrack, currentTracking, needsAttention, refreshAllTracking, refreshTracking, useTrackingSetup } from './trackingClient';

export { SHIPMENT_STATUS };
const STATUSES = Object.keys(SHIPMENT_STATUS) as ShipmentStatus[];

/** Lines read from a scan that nobody has confirmed yet: they are not part of the register until then. */
export const isPending = (e: ShipmentEntry) => e.review?.state === 'to_review';

/** Today's date in local time (toISOString would give tomorrow's date in the evening, being UTC). */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** "3 boîtes + 1 palette". */
function PackagesText({ entry }: { entry: ShipmentEntry }) {
  const { t } = useI18n();
  const parts = [
    entry.packages > 0 && (entry.packageType === 'skid' ? t(`${entry.packages} pal.`, `${entry.packages} skid`) : entry.packageType === 'envelope' ? t(`${entry.packages} env.`, `${entry.packages} env.`) : t(`${entry.packages} boîte${entry.packages > 1 ? 's' : ''}`, `${entry.packages} box${entry.packages > 1 ? 'es' : ''}`)),
    (entry.skids ?? 0) > 0 && t(`${entry.skids} pal.`, `${entry.skids} skid`),
  ].filter(Boolean);
  return <>{parts.length ? parts.join(' + ') : '—'}</>;
}
export function RegisterKpis() {
  const { t } = useI18n();
  const { rows: all } = useCollection(shipmentRegister);
  const rows = all.filter((r) => !isPending(r));
  const pending = all.length - rows.length;
  const d = today();
  return (
    <KpiGrid>
      {pending > 0 && <Kpi to="/registre-expeditions?tab=pending" label={t('À valider', 'To confirm')} value={pending} icon={<ClipboardCheck size={17} />} tone="warn" />}
      <Kpi to="/registre-expeditions?tab=planned" label={t('Prévues', 'Planned')} value={rows.filter((r) => r.status === 'planned').length} icon={<CalendarClock size={17} />} tone="accent" />
      <Kpi label={t('Expédiées aujourd’hui', 'Shipped today')} value={rows.filter((r) => r.status !== 'planned' && r.status !== 'cancelled' && r.shipDate === d).length} icon={<Truck size={17} />} />
      <Kpi to="/registre-expeditions?tab=shipped" label={t('En route', 'In transit')} value={rows.filter((r) => r.status === 'shipped').length} icon={<Truck size={17} />} />
      <Kpi label={t('Livrées ce mois', 'Delivered this month')} value={rows.filter((r) => r.status === 'delivered' && (currentTracking(r)?.deliveredAt ?? r.shipDate).startsWith(d.slice(0, 7))).length} icon={<PackageCheck size={17} />} tone="ok" />
      <Kpi to="/registre-expeditions?tab=attention" label={t('À surveiller', 'Needs attention')} value={rows.filter(needsAttention).length} icon={<AlertTriangle size={17} />} tone="warn" />
    </KpiGrid>
  );
}

/** The carrier's last answer for a line: status, where and when, plus a refresh button for carriers Imago reads. */
function TrackingCell({ entry, carriers }: { entry: ShipmentEntry; carriers: string[] }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const tr = currentTracking(entry);
  const refresh = async (ev: MouseEvent) => {
    ev.stopPropagation();
    setBusy(true);
    try {
      await refreshTracking(entry);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  const live = canTrack(entry, carriers);
  const button = live && (
    <button className="btn btn-ghost btn-icon btn-sm" onClick={refresh} disabled={busy} title={t('Actualiser le suivi', 'Refresh tracking')} aria-label={t('Actualiser le suivi', 'Refresh tracking')}>
      <RefreshCw size={14} className={busy ? 'spin' : undefined} />
    </button>
  );
  if (!tr) return <div className="row" style={{ gap: 6 }}><span className="faint small">{live ? t('Pas encore vérifié', 'Not checked yet') : '—'}</span>{button}</div>;
  const [label, cls] = TRACK_STATE[tr.state];
  return (
    <div style={{ minWidth: 170 }}>
      <div className="row" style={{ gap: 6 }}>
        <span className={`badge ${cls}`}>{t(label)}</span>
        {button}
      </div>
      {(tr.simulated || !API_MODE) && (
        <div className="small" style={{ color: 'var(--warn, #b45309)', fontWeight: 600 }} title={t('En développement, aucun transporteur n’est interrogé : ce statut est inventé pour essayer l’écran.', 'In development no carrier is asked: this status is made up to try the screen.')}>
          {t('Simulé — pas le vrai suivi', 'Simulated — not the real tracking')}
        </div>
      )}
      <div className="small" style={{ marginTop: 2 }}>{tr.label}</div>
      <div className="faint small">
        {[tr.location, tr.eventAt && fmtDate(tr.eventAt, tr.eventAt.length > 10)].filter(Boolean).join(' · ')}
        {tr.eta && tr.state !== 'delivered' && <> · {t('Prévu', 'ETA')} {fmtDate(tr.eta)}</>}
      </div>
      {tr.error && <div className="small" style={{ color: 'var(--err)' }}>{tr.error}</div>}
    </div>
  );
}

/** The tracking number as a link to the carrier's tracking page (when the carrier has one). */
function TrackingLink({ entry }: { entry: ShipmentEntry }) {
  const { t } = useI18n();
  const url = trackingUrl(entry.carrier, entry.trackingNo);
  if (!entry.trackingNo) return <>—</>;
  if (!url) return <>{entry.trackingNo}</>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title={t(`Suivre sur le site de ${entry.carrier}`, `Track on the ${entry.carrier} site`)}>
      {entry.trackingNo} <ExternalLink size={11} aria-hidden="true" />
    </a>
  );
}

/** Freight: who pays, and what is rebilled. */
function BillingCell({ entry, markupPct }: { entry: ShipmentEntry; markupPct: number }) {
  const { t, fmtMoney } = useI18n();
  if (!entry.billing) return <span className="faint">—</span>;
  const [fr, en, cls] = BILLING[entry.billing];
  const amount = rebillAmount(entry.billing, entry.freightCost, markupPct);
  return (
    <div>
      <span className={`badge ${cls}`}>{t(fr, en)}</span>
      {entry.billing === 'rebill' && (
        <div className="small" style={{ marginTop: 2, whiteSpace: 'nowrap' }}>
          {amount ? fmtMoney(amount) : <span style={{ color: 'var(--err)' }}>{t('coût manquant', 'cost missing')}</span>}
          {amount > 0 && <span className="faint"> ({fmtMoney(entry.freightCost ?? 0)} + {markupPct} %)</span>}
        </div>
      )}
      {entry.billing === 'client_account' && entry.clientAccount && <div className="faint small">{entry.clientAccount}</div>}
    </div>
  );
}

/** Markup and default billing per customer. */
function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const current = useRegisterSettings();
  const [s, setS] = useState<RegisterSettings>(current);
  const setRule = (i: number, patch: Partial<RegisterSettings['billingRules'][number]>) => setS({ ...s, billingRules: s.billingRules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const save = async () => {
    try {
      await saveRegisterSettings({ ...s, billingRules: s.billingRules.filter((r) => r.match.trim()) });
      toast(t('Paramètres enregistrés', 'Settings saved'));
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      large
      title={t('Paramètres du registre', 'Register settings')}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" onClick={save}>{t('Enregistrer', 'Save')}</button>
        </>
      }
    >
      <label className="field" style={{ maxWidth: 260 }}>
        <span>{t('Majoration sur le transport refacturé (%)', 'Markup on rebilled freight (%)')}</span>
        <input className="input" type="number" min={0} step="1" value={s.markupPct} onChange={(e) => setS({ ...s, markupPct: Math.max(0, Number(e.target.value) || 0) })} />
      </label>
      <p className="small muted" style={{ margin: '16px 0 8px' }}>
        {t(
          'Facturation par défaut selon le client. La première règle dont le texte se trouve dans le nom ou le numéro du client s’applique. Sans règle : « refacturé » si un coût est écrit sur le bordereau.',
          'Default billing by customer. The first rule whose text is found in the customer’s name or number applies. Without a rule: “rebilled” when a cost is written on the slip.',
        )}
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>{t('Le client contient', 'Customer contains')}</th>
            <th>{t('Facturation', 'Billing')}</th>
            <th>{t('Compte', 'Account')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {s.billingRules.map((r, i) => (
            <tr key={i}>
              <td><input className="input" value={r.match} onChange={(e) => setRule(i, { match: e.target.value })} /></td>
              <td>
                <select className="input" value={r.mode} onChange={(e) => setRule(i, { mode: e.target.value as BillingMode })}>
                  {(Object.keys(BILLING) as BillingMode[]).map((m) => <option key={m} value={m}>{t(BILLING[m][0], BILLING[m][1])}</option>)}
                </select>
              </td>
              <td><input className="input" disabled={r.mode !== 'client_account'} value={r.account ?? ''} onChange={(e) => setRule(i, { account: e.target.value })} /></td>
              <td>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setS({ ...s, billingRules: s.billingRules.filter((_, j) => j !== i) })} aria-label={t('Retirer', 'Remove')}><Trash2 size={14} /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setS({ ...s, billingRules: [...s.billingRules, { match: '', mode: 'client_account' }] })}>
        <Plus size={14} /> {t('Ajouter une règle', 'Add a rule')}
      </button>
    </Modal>
  );
}


const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Quick periods: [label fr, label en, from, to]. */
function periods(): [string, string, string, string][] {
  const n = new Date();
  const y = n.getFullYear();
  const m = n.getMonth();
  return [
    ['Ce mois', 'This month', ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0))],
    ['Mois dernier', 'Last month', ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))],
    ['Trimestre', 'Quarter', ymd(new Date(y, m - (m % 3), 1)), ymd(new Date(y, m - (m % 3) + 3, 0))],
    ['Cette année', 'This year', `${y}-01-01`, `${y}-12-31`],
    ['Année dernière', 'Last year', `${y - 1}-01-01`, `${y - 1}-12-31`],
  ];
}

/** Period, customer, carrier and billing filters, with the totals of what is shown and the Excel export. */
function FilterBar({ f, onChange, all, shown, markupPct, onExport }: { f: RegisterFilter; onChange: (f: RegisterFilter) => void; all: ShipmentEntry[]; shown: ShipmentEntry[]; markupPct: number; onExport: () => void }) {
  const { t, fmtMoney } = useI18n();
  const customers = useMemo(() => customerList(all), [all]);
  const carriers = useMemo(() => [...new Set(all.map((e) => e.carrier).filter(Boolean))].sort(), [all]);
  const sum = totals(shown, markupPct);
  const active = f.from || f.to || f.customer || f.carrier || f.billing;
  const set = (p: Partial<RegisterFilter>) => onChange({ ...f, ...p });
  return (
    <div className="card card-pad" style={{ marginBottom: 12, display: 'grid', gap: 10 }}>
      <div className="row row-wrap" style={{ gap: 10, alignItems: 'end' }}>
        <label className="field" style={{ margin: 0 }}>
          <span>{t('Du', 'From')}</span>
          <input className="input" type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="field" style={{ margin: 0 }}>
          <span>{t('Au', 'To')}</span>
          <input className="input" type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        </label>
        <label className="field" style={{ margin: 0, minWidth: 220, flex: '1 1 220px' }}>
          <span>{t('Client', 'Customer')}</span>
          <input className="input" list="registre-customers" placeholder={t('Tous les clients', 'All customers')} value={f.customer} onChange={(e) => set({ customer: e.target.value })} />
          <datalist id="registre-customers">{customers.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="field" style={{ margin: 0 }}>
          <span>{t('Transporteur', 'Carrier')}</span>
          <select className="input" value={f.carrier} onChange={(e) => set({ carrier: e.target.value })}>
            <option value="">{t('Tous', 'All')}</option>
            {carriers.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="field" style={{ margin: 0 }}>
          <span>{t('Facturation', 'Billing')}</span>
          <select className="input" value={f.billing} onChange={(e) => set({ billing: e.target.value as BillingMode | '' })}>
            <option value="">{t('Toutes', 'All')}</option>
            {(Object.keys(BILLING) as BillingMode[]).map((b) => <option key={b} value={b}>{t(BILLING[b][0], BILLING[b][1])}</option>)}
          </select>
        </label>
        {active && <button className="btn btn-ghost" onClick={() => onChange(NO_FILTER)}><X size={14} /> {t('Effacer', 'Clear')}</button>}
      </div>
      <div className="row row-wrap" style={{ gap: 6 }}>
        {periods().map(([fr, en, from, to]) => (
          <button key={fr} className={`btn btn-sm ${f.from === from && f.to === to ? 'btn-primary' : ''}`} onClick={() => set(f.from === from && f.to === to ? { from: '', to: '' } : { from, to })}>{t(fr, en)}</button>
        ))}
        <span className="spacer" />
        <span className="small muted" style={{ whiteSpace: 'nowrap' }}>
          <strong>{sum.count}</strong> {t('expédition(s)', 'shipment(s)')} · {sum.boxes} {t('boîte(s)', 'box(es)')} · {sum.skids} {t('palette(s)', 'skid(s)')}
          {sum.rebilled > 0 && <> · {t('refacturé', 'rebilled')} <strong>{fmtMoney(sum.rebilled)}</strong> <span className="faint">({t('coût', 'cost')} {fmtMoney(sum.freightCost)})</span></>}
        </span>
        <button className="btn btn-sm" onClick={onExport} disabled={!shown.length} title={t('Exporter les lignes affichées vers Excel', 'Export the lines shown to Excel')}>
          <FileSpreadsheet size={15} /> {t('Exporter Excel', 'Export to Excel')}
        </button>
      </div>
    </div>
  );
}

type Tab = ShipmentStatus | 'all' | 'attention' | 'pending';

export function RegisterPage() {
  const { t, fmtDate } = useI18n();
  const { user, can } = useAuth();
  const toast = useToast();
  const userName = useUserName();
  const settings = useRegisterSettings();
  const { rows } = useCollection(shipmentRegister);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<RegisterFilter>(NO_FILTER);
  // The history tools (period, customer, totals, Excel) stay hidden until asked for; closing them clears the filters.
  const [history, setHistory] = useState(false);
  const toggleHistory = () => {
    if (history) setFilter(NO_FILTER);
    setHistory(!history);
  };
  // The tab lives in the address (?tab=pending), so the KPI tiles and the dashboard widget can open one.
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? null;
  const setTab = (s: Tab) => setParams((p) => { p.set('tab', s); return p; }, { replace: true });
  const [edit, setEdit] = useState<Draft | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [guided, setGuided] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const canEdit = can('registre.edit');
  const setup = useTrackingSetup();
  const intake = useIntakeSetup();
  const carriers = setup?.carriers ?? [];
  const live = carriers.length > 0;

  const pendingCount = rows.filter(isPending).length;
  // Open on "À valider" while slips wait for someone, otherwise on everything.
  const current: Tab = tab ?? (pendingCount && canEdit ? 'pending' : 'all');

  const syncAll = async () => {
    setSyncing(true);
    try {
      const n = await refreshAllTracking(rows.filter((r) => !isPending(r)));
      toast(n ? t(`${n} envoi(s) vérifié(s) chez les transporteurs`, `${n} shipment(s) checked with the carriers`) : t('Rien à vérifier : tout est livré ou sans numéro de suivi', 'Nothing to check: all delivered or no tracking number'));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setSyncing(false);
    }
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length || !user) return;
    setReading(true);
    let total = 0;
    try {
      for (const f of Array.from(files)) total += await uploadScan(f, user.id);
      toast(total ? (API_MODE ? t(`${total} bordereau(x) lu(s) — à valider`, `${total} slip(s) read — to confirm`) : t(`${total} bordereau(x) ajouté(s) — à valider. Le texte imprimé est lu; l’écriture à la main (transporteur, suivi, boîtes, coût) est à compléter en développement.`, `${total} slip(s) added — to confirm. The printed text is read; handwriting (carrier, tracking, boxes, cost) is to fill in, in development.`)) : t('Aucun bordereau trouvé dans ce fichier', 'No slip found in this file'), total ? 'ok' : 'err');
      if (total) setTab('pending');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const readMailbox = async () => {
    setReading(true);
    try {
      const n = await syncMailbox();
      toast(n ? t(`${n} bordereau(x) reçu(s) par courriel — à valider`, `${n} slip(s) received by e-mail — to confirm`) : t('Aucun nouveau bordereau dans la boîte', 'No new slip in the mailbox'));
      if (n) setTab('pending');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setReading(false);
    }
  };

  const filtered = useMemo(() => {
    const s = q.toLowerCase();
    return rows
      .filter((r) => (current === 'pending' ? isPending(r) : !isPending(r)))
      .filter((r) => current === 'all' || current === 'pending' || (current === 'attention' ? needsAttention(r) : r.status === current))
      .filter((r) => current === 'pending' || !history || matchesFilter(r, filter))
      .filter((r) => !s || [r.no, r.customer, r.destination, r.jobNo, r.customerPo, r.trackingNo, r.carrier, ...(r.bcShipments ?? []).map((b) => b.no)].some((v) => v.toLowerCase().includes(s)))
      .sort((a, b) => (current === 'pending' ? a.no.localeCompare(b.no) : b.shipDate.localeCompare(a.shipDate) || b.no.localeCompare(a.no)));
  }, [rows, q, current, filter, history]);

  const exportExcel = () => {
    downloadXlsx(exportName(filter), registerXlsx(filtered, settings.markupPct));
    toast(t(`${filtered.length} ligne(s) exportée(s) vers Excel`, `${filtered.length} line(s) exported to Excel`));
  };

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Développement', 'Development')}
        title={t('Registre des expéditions', 'Shipment register')}
        subtitle={t('Tout ce qui sort de l’usine : client, transporteur, suivi, frais et contrôle qualité (F-5.10 D.1).', 'Everything that leaves the plant: customer, carrier, tracking, freight and quality check (F-5.10 D.1).')}
        actions={
          <Can permission="registre.edit">
            <input ref={fileInput} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => onFiles(e.target.files)} />
            {intake?.ai && (
              <button className="btn" onClick={() => fileInput.current?.click()} disabled={reading} title={t('PDF numérisés ou photos des bordereaux L annotés', 'Scanned PDFs or photos of the annotated L slips')}>
                <Upload size={16} className={reading ? 'spin' : undefined} /> {reading ? t('Lecture…', 'Reading…') : t('Importer des bordereaux', 'Import slips')}
              </button>
            )}
            {intake?.mailbox && (
              <button className="btn" onClick={readMailbox} disabled={reading} title={intake.mailbox}>
                <Inbox size={16} /> {t('Lire', 'Read')} {intake.mailbox.split('@')[0]}@
              </button>
            )}
            {live && (
              <button className="btn" onClick={syncAll} disabled={syncing} title={t(`Vérifier maintenant chez ${carriers.join(', ')}${setup?.syncTimes?.length ? ` (automatique à ${setup.syncTimes.join(' et ')})` : ''}`, `Check now with ${carriers.join(', ')}${setup?.syncTimes?.length ? ` (automatic at ${setup.syncTimes.join(' and ')})` : ''}`)}>
                <RefreshCw size={16} className={syncing ? 'spin' : undefined} /> {t('Actualiser le suivi', 'Refresh tracking')}
              </button>
            )}
            <button className="btn btn-ghost btn-icon" onClick={() => setShowSettings(true)} title={t('Paramètres : majoration et facturation par client', 'Settings: markup and billing per customer')} aria-label={t('Paramètres', 'Settings')}>
              <Settings size={16} />
            </button>
            <button className="btn btn-primary" onClick={() => setGuided(true)} title={t('Saisie guidée, pour un envoi sans bordereau L', 'Guided entry, for a shipment without an L slip')}>
              <Plus size={16} /> {t('Nouvelle expédition', 'New shipment')}
            </button>
          </Can>
        }
      />
      {(setup?.demo || intake?.demo) && (
        <p className="small muted" role="status" style={{ margin: '0 0 12px' }}>
          {t(
            'Version de développement : Business Central, la lecture des bordereaux et le suivi (UPS, FedEx, FedEx Freight, Canpar) sont simulés (L28237 est un vrai bordereau). Avec le serveur Imago, ils sont réels.',
            'Development version: Business Central, slip reading and tracking (UPS, FedEx, FedEx Freight, Canpar) are simulated (L28237 is a real slip). With the Imago server they are real.',
          )}
        </p>
      )}
      {intake && !intake.demo && intake.mailbox && (
        <p className="small muted" style={{ margin: '0 0 12px' }}>
          {t(`Numérisez les bordereaux L annotés vers ${intake.mailbox} : ils arrivent ici, dans « À valider ».`, `Scan the annotated L slips to ${intake.mailbox}: they arrive here, in “To confirm”.`)}
        </p>
      )}
      <RegisterKpis />
      <div className="row row-wrap" style={{ marginBottom: 16 }}>
        <div className="tabs" style={{ marginBottom: 0, borderBottom: 'none' }}>
          {[...((canEdit || pendingCount ? ['pending'] : []) as Tab[]), 'all' as Tab, ...STATUSES, 'attention' as Tab].map((s) => (
            <button key={s} className={`tab ${current === s ? 'active' : ''}`} onClick={() => setTab(s)}>
              {s === 'pending' ? (
                <>
                  {t('À valider', 'To confirm')} {pendingCount > 0 && <span className="badge badge-warn" style={{ marginLeft: 4 }}>{pendingCount}</span>}
                </>
              ) : s === 'all' ? t('Toutes', 'All') : s === 'attention' ? t('À surveiller', 'Needs attention') : t(SHIPMENT_STATUS[s][0])}
            </button>
          ))}
        </div>
        <span className="spacer" />
        {current !== 'pending' && (
          <button className={`btn ${history ? 'btn-primary' : 'btn-ghost'}`} onClick={toggleHistory} aria-expanded={history} title={t('Historique : filtrer par période, client ou transporteur, totaux et export Excel', 'History: filter by period, customer or carrier, totals and Excel export')}>
            <History size={16} /> {t('Historique', 'History')}
          </button>
        )}
        <div style={{ position: 'relative', width: 300 }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 34 }} placeholder={t('No L, client, commande, PO, suivi…', 'L no., customer, order, PO, tracking…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {current !== 'pending' && history && <FilterBar f={filter} onChange={setFilter} all={rows.filter((r) => !isPending(r))} shown={filtered} markupPct={settings.markupPct} onExport={exportExcel} />}
      <div className="card">
        {filtered.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>{t('Date d’expédition', 'Shipped date')}</th>
                  <th>{t('Client', 'Customer')}</th>
                  <th>{t('Envoi / commande', 'Shipment / order')}</th>
                  <th>{t('Transporteur', 'Carrier')}</th>
                  {current === 'pending' ? <th>{t('À vérifier', 'To check')}</th> : <th>{t('Suivi', 'Tracking')}</th>}
                  <th className="num">{t('Colis', 'Pkgs')}</th>
                  <th>{t('Frais', 'Freight')}</th>
                  <th>{t('Statut', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const flags = (r.review?.flags ?? []).filter((f) => !f.startsWith('uncertain:'));
                  const unsure = (r.review?.flags ?? []).length - flags.length;
                  return (
                    <tr key={r.id} className={canEdit ? 'clickable' : undefined} onClick={() => canEdit && setEdit({ ...r })}>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>{r.no}</td>
                      <td className="small" style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.shipDate)}</td>
                      <td>
                        {r.customer || <span className="faint">—</span>}
                        <div className="faint small">{[r.destination, r.description].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="mono small">
                        {(r.bcShipments ?? []).map((b) => b.no).join(', ') || <span className="faint">—</span>}
                        <div className="faint">{r.jobNo}{r.customerPo && ` · PO ${r.customerPo}`}</div>
                      </td>
                      <td>
                        {r.carrier || <span className="faint">—</span>}
                        {r.service && <span className="faint small"> {r.service}</span>}
                        <div className="small mono">
                          <TrackingLink entry={r} />
                        </div>
                      </td>
                      <td>
                        {current === 'pending' ? (
                          flags.length || unsure ? (
                            <span className="badge badge-warn"><AlertTriangle size={11} /> {flags.length + (unsure ? 1 : 0)}</span>
                          ) : (
                            <span className="badge badge-ok">{t('Rien à signaler', 'All clear')}</span>
                          )
                        ) : (
                          <TrackingCell entry={r} carriers={carriers} />
                        )}
                      </td>
                      <td className="num" style={{ whiteSpace: 'nowrap' }}>
                        <PackagesText entry={r} />
                        {r.weightKg > 0 && <div className="faint small">{r.weightKg} kg</div>}
                      </td>
                      <td>
                        <BillingCell entry={r} markupPct={settings.markupPct} />
                      </td>
                      <td>
                        <span className={`badge ${SHIPMENT_STATUS[r.status][1]}`}>{t(SHIPMENT_STATUS[r.status][0])}</span>
                        <div className="faint small">{r.scan ? (r.scan.source === 'email' ? t('Courriel', 'E-mail') : t('Numérisé', 'Scanned')) : userName(r.createdBy)}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : current === 'pending' ? (
          <Empty icon={<ClipboardCheck size={36} />} title={t('Aucun bordereau à valider', 'No slip to confirm')}>
            {intake?.ai && <p className="small muted">{t('Importez les bordereaux L annotés (PDF ou photos), ou numérisez-les vers la boîte d’expédition.', 'Import the annotated L slips (PDF or photos), or scan them to the shipping mailbox.')}</p>}
          </Empty>
        ) : (
          <Empty icon={<ClipboardList size={36} />} title={rows.length ? t('Aucun résultat', 'No results') : t('Aucune expédition au registre', 'No shipments in the register')} />
        )}
      </div>

      {edit && <EntryEditor key={edit.id ?? 'new'} draft={edit} onClose={() => setEdit(null)} />}
      {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} />}
      {guided && <GuidedEntry onClose={() => setGuided(false)} />}
    </Page>
  );
}
