import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Search, Settings2 } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/db';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Kpi, KpiGrid } from '@/components/Kpi';
import { Modal, PageHeader, useToast } from '@/components/ui';
import { ClientPicker } from '@/modules/estimating/components/ClientPicker';
import { COMMERCIAL_LABEL, COMMERCIAL_STAGES, OPEN_STAGES, OPPORTUNITY_TYPES, totalsOf, TYPE_LABEL, type CommercialStage, type OpportunityType } from '../opportunities';
import { createOpportunity, saveCrmSettings, setFirstStages, useOpportunities, type PipelineView } from '../opportunityStore';
import { OpportunityBoard } from '../components/OpportunityBoard';
import { OpportunityPanel } from '../components/OpportunityPanel';
import { PipelineReport } from '../components/PipelineReport';
import { parseAmount } from '../components/OpportunityBits';
import { salesRequests } from '../stores';

/** Ventes → Pipeline: the opportunities by commercial stage, and the report. The work itself is followed in Suivi. */
export function Pipeline() {
  const { t, lang, fmtNum } = useI18n();
  const { can, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const { view, err, reload } = useOpportunities();
  const { rows: requests } = useCollection(salesRequests);
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [type, setType] = useState('');
  const [usd, setUsd] = useState(false);
  const [dialog, setDialog] = useState<'' | 'new' | 'settings' | 'first'>('');
  const tab = params.get('vue') === 'rapport' && can('sales.amounts.view') ? 'report' : 'board';
  const openId = params.get('o') ?? '';
  const go = (next: Record<string, string>) => setParams({ ...(tab === 'report' ? { vue: 'rapport' } : {}), ...next }, { replace: true });

  const rate = view?.settings.rates[0];
  const inUsd = usd && !!rate;
  const show = (cad: number) => { const n = inUsd ? cad / rate.value : cad; return new Intl.NumberFormat(lang === 'en' ? 'en-CA' : 'fr-CA', { style: 'currency', currency: inUsd ? 'USD' : 'CAD', maximumFractionDigits: 0 }).format(n); };
  const s = q.trim().toLowerCase();
  const all = view?.rows ?? [];
  const unsorted = all.filter((r) => !r.commercialStage);
  const rows = all.filter((r) => r.commercialStage && (!mine || r.ownerId === user?.id) && (!type || (r.type ?? 'none') === type) && (!s || [r.no, r.customer, r.project].some((v) => (v ?? '').toLowerCase().includes(s))));
  const total = totalsOf(rows);
  const opened = all.find((r) => r.id === openId);

  return (
    <Page wide>
      <PageHeader eyebrow={t('Ventes', 'Sales')} title="Pipeline" subtitle={t('Où en est chaque vente, indépendamment du travail d’estimation et de production', 'Where each sale stands, independently of the estimating and production work')}
        actions={<>
          {can('sales.opportunities.settings') && <button className="btn" onClick={() => setDialog('settings')}><Settings2 size={16} aria-hidden="true" /> {t('Taux et probabilités', 'Rates and probabilities')}</button>}
          {can('sales.opportunities.edit') && <button className="btn btn-primary" onClick={() => setDialog('new')}><Plus size={16} aria-hidden="true" /> {t('Nouvelle opportunité', 'New opportunity')}</button>}
        </>} />
      {err && <div className="card card-pad" role="alert">{err}</div>}
      {!view ? !err && <p className="muted">{t('Lecture des opportunités…', 'Reading the opportunities…')}</p> : (
        <>
          {unsorted.length > 0 && (
            <div className="op-suggest" role="status">
              <span>{t(`${unsorted.length} demande(s) existante(s) n’ont pas encore d’étape commerciale. Elles ne sont pas comptées ci-dessous.`, `${unsorted.length} existing request(s) have no commercial stage yet. They are not counted below.`)}</span>
              {can('sales.opportunities.settings') && <button className="btn btn-sm" onClick={() => setDialog('first')}>{t('Voir la proposition', 'See the proposal')}</button>}
            </div>
          )}
          {view.sight.amounts && (
            <KpiGrid>
              <Kpi label={t('Pipeline ouvert', 'Open pipeline')} value={show(total.lines.pipeline)} />
              <Kpi label={t('Revenu pondéré', 'Weighted revenue')} value={show(total.weighted)} tone="accent" />
              {view.sight.costs && <Kpi label={t('Profit brut pondéré', 'Weighted gross profit')} value={show(total.weightedProfit)} hint={total.noCost ? t(`${total.noCost} sans coût connu`, `${total.noCost} without a known cost`) : undefined} />}
              <Kpi label={t('Accepté et commandé', 'Accepted and ordered')} value={show(total.lines.accepted + total.lines.ordered)} />
              <Kpi label={t('Facturé', 'Invoiced')} value={show(total.lines.invoiced)} tone="ok" />
            </KpiGrid>
          )}
          {view.sight.amounts && !view.sight.all && <p className="small muted">{t('Les montants affichés sont ceux de vos opportunités.', 'The amounts shown are those of your opportunities.')}</p>}
          {view.bc === 'reading' && <p className="small muted" role="status">{t('Lecture des commandes de Business Central…', 'Reading the Business Central orders…')}</p>}
          {view.bc === 'error' && <p className="small op-late" role="status">{t('Business Central ne répond pas : les commandes liées sont comptées à leur montant confirmé, sans les factures.', 'Business Central does not answer: linked orders are counted at their confirmed amount, without invoices.')}</p>}

          {can('sales.amounts.view') && (
            <div className="tabs" role="tablist" aria-label="Pipeline">
              <button type="button" role="tab" aria-selected={tab === 'board'} className={`tab ${tab === 'board' ? 'active' : ''}`} onClick={() => setParams({}, { replace: true })}>{t('Tableau', 'Board')}</button>
              <button type="button" role="tab" aria-selected={tab === 'report'} className={`tab ${tab === 'report' ? 'active' : ''}`} onClick={() => setParams({ vue: 'rapport' }, { replace: true })}>{t('Rapport', 'Report')}</button>
            </div>
          )}
          <div className="sl-toolbar" style={{ marginTop: 14 }}>
            <div className="sl-search"><Search size={16} aria-hidden="true" /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('No, client, projet…', 'No., customer, project…')} aria-label={t('Filtrer', 'Filter')} /></div>
            <button type="button" className="sl-chip-filter" aria-pressed={mine} onClick={() => setMine(!mine)}>{t('Mes opportunités', 'My opportunities')}</button>
            <select className="select" style={{ width: 'auto' }} value={type} onChange={(e) => setType(e.target.value)} aria-label={t('Type d’opportunité', 'Opportunity type')}>
              <option value="">{t('Tous les types', 'All types')}</option>
              {OPPORTUNITY_TYPES.map((x) => <option key={x} value={x}>{t(TYPE_LABEL[x])}</option>)}
              <option value="none">{t('Non classées', 'Not classified')}</option>
            </select>
            <span className="spacer" />
            {view.sight.amounts && <>
              <span className="small muted">{rate ? t(`1 USD = ${fmtNum(rate.value, 4)} CAD (${rate.date})`, `1 USD = ${fmtNum(rate.value, 4)} CAD (${rate.date})`) : t('Aucun taux USD inscrit', 'No USD rate entered')}</span>
              <button type="button" className="sl-chip-filter" aria-pressed={!inUsd} onClick={() => setUsd(false)}>CAD</button>
              <button type="button" className="sl-chip-filter" aria-pressed={inUsd} disabled={!rate} onClick={() => setUsd(true)}>USD</button>
            </>}
          </div>
          {tab === 'board' ? <OpportunityBoard rows={rows} show={show} reload={reload} onOpen={(id) => go({ o: id })} /> : <PipelineReport rows={rows} view={view} show={show} currency={inUsd ? 'USD' : 'CAD'} />}

          <Modal open={!!opened} large onClose={() => go({})} title={opened ? `${opened.no} · ${opened.customer || t('Client à identifier', 'Customer to identify')}` : ''} footer={opened && <Link className="btn" to={`/sales?r=${encodeURIComponent(opened.id)}`}>{t('Ouvrir la demande', 'Open the request')}</Link>}>
            {opened && <><p className="muted" style={{ marginTop: 0 }}>{opened.project}</p><OpportunityPanel key={opened.id} row={opened} view={view} reload={reload} history={requests.find((r) => r.id === opened.id)?.commercialHistory} /></>}
          </Modal>
          {dialog === 'new' && <NewOpportunityDialog onClose={() => setDialog('')} onMade={(id) => { setDialog(''); reload(); go({ o: id }); }} />}
          {dialog === 'settings' && <SettingsDialog view={view} onClose={() => setDialog('')} onSaved={reload} />}
          {dialog === 'first' && <FirstStageDialog rows={unsorted} onClose={() => setDialog('')} onSaved={reload} />}
        </>
      )}
    </Page>
  );
}

function NewOpportunityDialog({ onClose, onMade }: { onClose: () => void; onMade: (id: string) => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const [customer, setCustomer] = useState('');
  const [accountId, setAccountId] = useState('');
  const [f, setF] = useState({ project: '', contact: '', email: '', description: '' });
  const [type, setType] = useState<OpportunityType | ''>('');
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const r = await createOpportunity({ ...f, customer, accountId: accountId || undefined, type: type as OpportunityType }, user?.id);
      toast(t(`${r.no} créée`, `${r.no} created`));
      onMade(r.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
      setBusy(false);
    }
  };
  const text = (k: keyof typeof f, label: string) => <label className="field"><span>{label}</span><input className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  return (
    <Modal open large onClose={onClose} title={t('Nouvelle opportunité', 'New opportunity')} footer={<><button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={busy || !customer.trim() || !f.project.trim() || !type} onClick={() => void make()}>{t('Créer', 'Create')}</button></>}>
      <p className="small muted" style={{ marginTop: 0 }}>{t('Aucune estimation n’est créée : vous la commencerez quand la vente le demandera.', 'No estimate is created: you will start it when the sale calls for it.')}</p>
      <div className="op-form">
        <div className="field op-wide"><span>{t('Client ou prospect', 'Customer or prospect')}</span><ClientPicker className="input" value={customer} selectedId={accountId || undefined} editable autoFocus placeholder={t('Chercher ou inscrire un nom', 'Search or type a name')} ariaLabel={t('Client ou prospect', 'Customer or prospect')} onText={(v) => { setCustomer(v); setAccountId(''); }} onPick={(c) => { setCustomer(c.name); setAccountId(c.id); }} /></div>
        {text('project', t('Projet', 'Project'))}
        <label className="field"><span>{t('Type d’opportunité', 'Opportunity type')}</span><select className="select" value={type} onChange={(e) => setType(e.target.value as OpportunityType)}><option value="" disabled>{t('À choisir…', 'To choose…')}</option>{OPPORTUNITY_TYPES.map((x) => <option key={x} value={x}>{t(TYPE_LABEL[x])}</option>)}</select></label>
        {text('contact', t('Contact', 'Contact'))}
        {text('email', t('Courriel', 'E-mail'))}
        <label className="field op-wide"><span>{t('Description', 'Description')}</span><textarea className="textarea" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      </div>
    </Modal>
  );
}

function SettingsDialog({ view, onClose, onSaved }: { view: PipelineView; onClose: () => void; onSaved: () => void }) {
  const { t, fmtNum, fmtDate } = useI18n();
  const { user } = useAuth();
  const userName = useUserName();
  const toast = useToast();
  const [value, setValue] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [p, setP] = useState(Object.fromEntries(OPEN_STAGES.map((s) => [s, String(view.settings.probabilities[s])])) as Record<(typeof OPEN_STAGES)[number], string>);
  const [busy, setBusy] = useState(false);
  const rate = parseAmount(value);
  const chances = OPEN_STAGES.map((s) => parseAmount(p[s]));
  const ok = (rate === null || (rate >= 0.5 && rate <= 3 && !!date)) && chances.every((n) => n !== null && n >= 0 && n <= 100);
  const save = async () => {
    setBusy(true);
    try {
      await saveCrmSettings({ ...(rate !== null ? { rate: { value: rate, date } } : {}), probabilities: Object.fromEntries(OPEN_STAGES.map((s, i) => [s, chances[i]])) as PipelineView['settings']['probabilities'] }, user?.id);
      toast(t('Réglages enregistrés', 'Settings saved'));
      onSaved();
      onClose();
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'err'); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={t('Taux et probabilités', 'Rates and probabilities')} footer={<><button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={busy || !ok} onClick={() => void save()}>{t('Enregistrer', 'Save')}</button></>}>
      <h4 className="op-h">{t('Nouveau taux de change', 'New exchange rate')}</h4>
      <div className="op-form">
        <label className="field"><span>{t('1 USD en CAD', '1 USD in CAD')}</span><input className="input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <label className="field"><span>{t('Date du taux', 'Date of the rate')}</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      <p className="small muted">{t('Le taux d’une vente est gardé le jour où elle est gagnée ; les ventes ouvertes suivent le dernier taux.', 'A sale keeps the rate of the day it is won; open sales follow the latest rate.')}</p>
      {view.settings.rates.length > 0 && <ul className="small">{view.settings.rates.slice(0, 5).map((r) => <li key={r.at}>{r.date} : {fmtNum(r.value, 4)} ({userName(r.by)}, {fmtDate(r.at)})</li>)}</ul>}
      <h4 className="op-h">{t('Probabilité de gagner, par étape (%)', 'Chance of winning, by stage (%)')}</h4>
      <div className="op-form">{OPEN_STAGES.map((s) => <label key={s} className="field"><span>{t(COMMERCIAL_LABEL[s])}</span><input className="input" inputMode="decimal" value={p[s]} onChange={(e) => setP({ ...p, [s]: e.target.value })} /></label>)}</div>
    </Modal>
  );
}

function FirstStageDialog({ rows, onClose, onSaved }: { rows: PipelineView['rows']; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const [chosen, setChosen] = useState<Record<string, CommercialStage>>({});
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(100);
  const save = async () => {
    setBusy(true);
    try {
      const r = await setFirstStages(rows.map((x) => ({ id: x.id, stage: chosen[x.id] ?? x.proposedStage })), user?.id);
      toast(t(`${r.done} demande(s) classée(s)`, `${r.done} request(s) sorted`));
      onSaved();
      onClose();
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'err'); setBusy(false); }
  };
  return (
    <Modal open large onClose={onClose} title={t('Première étape commerciale des demandes existantes', 'First commercial stage of the existing requests')} footer={<><button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={busy} onClick={() => void save()}>{t(`Classer les ${rows.length}`, `Sort all ${rows.length}`)}</button></>}>
      <p className="small muted" style={{ marginTop: 0 }}>{t('Proposée d’après l’étape du travail et les offres. Rien ne change dans l’estimation ni la production.', 'Proposed from the stage of the work and the quotes. Nothing changes in estimating or production.')}</p>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>{t('Demande', 'Request')}</th><th>{t('Client', 'Customer')}</th><th>{t('Étape commerciale', 'Commercial stage')}</th></tr></thead>
        <tbody>{rows.slice(0, limit).map((r) => (
          <tr key={r.id}><td className="mono">{r.no}</td><td>{r.customer || '—'}<div className="small muted">{r.project}</div></td>
            <td><select className="select" value={chosen[r.id] ?? r.proposedStage} aria-label={t(`Étape de ${r.no}`, `Stage of ${r.no}`)} onChange={(e) => setChosen({ ...chosen, [r.id]: e.target.value as CommercialStage })}>{COMMERCIAL_STAGES.map((x) => <option key={x} value={x}>{t(COMMERCIAL_LABEL[x])}</option>)}</select></td></tr>
        ))}</tbody>
      </table></div>
      {rows.length > limit && <button className="btn btn-sm" onClick={() => setLimit(limit + 200)}>{t('Afficher plus', 'Show more')}</button>}
    </Modal>
  );
}
