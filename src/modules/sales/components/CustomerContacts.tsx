import { useMemo, useState } from 'react';
import { Download, ExternalLink, FileUp, Trash2, UserPlus } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { API_MODE, collection, useCollection } from '@/data/db';
import { hubspotContactsFor } from '../customers';
import { contactsCsv, guessDomain, onDomain, parseContacts } from '../contactImport';
import type { ContactCandidate, CustomerContact, Rec } from '../customerTypes';

/**
 * The customer card's Contacts: Business Central's contacts (read) plus the ones kept in Imago for this customer, imported
 * from HubSpot by e-mail domain (every address ending with "@mint.ca"), from an Outlook / Excel / vCard file, or pasted
 * from e-mails. Nothing is written to Business Central or HubSpot.
 */
const contactsCol = collection<CustomerContact>('sales.customerContacts');

interface Row { key: string; name: string; email: string; phone: string; jobTitle: string; company: string; source: string; hubspotUrl?: string; imagoId?: string }

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const fromBc = (r: Rec, i: number): Row => ({
  key: `bc-${String(r.id ?? r.No ?? i)}`,
  name: s(r.displayName) || s(r.Name),
  email: (s(r.email) || s(r.E_Mail)).toLowerCase(),
  phone: s(r.phoneNumber) || s(r.Phone_No) || s(r.mobilePhoneNumber),
  jobTitle: s(r.jobTitle) || s(r.Job_Title),
  company: s(r.companyName) || s(r.Company_Name),
  source: 'BC',
});

export function CustomerContacts({ no, customerName, std, bcContacts, bcReadable }: { no: string; customerName: string; std: Rec; bcContacts: Rec[]; bcReadable: boolean }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows: kept } = useCollection(contactsCol);
  const [importing, setImporting] = useState(false);
  const canAdd = can('sales.customers.contacts');

  const mine = useMemo(() => kept.filter((c) => c.customerNo === no), [kept, no]);
  const rows: Row[] = useMemo(() => {
    const bc = bcContacts.map(fromBc);
    const seen = new Set(bc.map((r) => r.email).filter(Boolean));
    const imago = mine.filter((c) => !seen.has(c.email)).map((c): Row => ({ key: c.id, name: c.name, email: c.email, phone: c.phone, jobTitle: c.jobTitle, company: c.company, source: c.source, hubspotUrl: c.hubspotUrl, imagoId: c.id }));
    return [...bc, ...imago].sort((a, b) => a.name.localeCompare(b.name));
  }, [bcContacts, mine]);

  const sourceLabel = (src: string) => (src === 'BC' ? 'Business Central' : src === 'hubspot' ? 'HubSpot' : src === 'file' ? t('Fichier / courriels', 'File / e-mails') : t('Manuel', 'Manual'));

  const exportCsv = () => {
    const blob = new Blob([contactsCsv(rows.map((r) => ({ ...r, source: sourceLabel(r.source) })))], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `contacts-${no}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const remove = async (id: string, name: string) => {
    if (!window.confirm(t(`Retirer ${name} des contacts de ce client dans Imago ?`, `Remove ${name} from this customer's contacts in Imago?`))) return;
    await contactsCol.remove(id);
    toast(t('Contact retiré', 'Contact removed'));
  };

  return (
    <section className="card card-pad cu-block">
      <h3>{t('Contacts', 'Contacts')} ({rows.length})</h3>
      <div className="cu-contacts-actions">
        {canAdd && API_MODE && (
          <button className="btn btn-primary btn-sm" onClick={() => setImporting(true)}>
            <UserPlus size={14} aria-hidden="true" /> {t('Importer des contacts', 'Import contacts')}
          </button>
        )}
        <button className="btn btn-sm" disabled={!rows.length} onClick={exportCsv}>
          <Download size={14} aria-hidden="true" /> {t('Exporter (Excel)', 'Export (Excel)')}
        </button>
      </div>
      {!bcReadable && <p className="small muted" style={{ marginTop: 0 }}>{t('Les contacts de Business Central ne sont pas accessibles : voir « Sections non accessibles » plus bas.', 'Business Central contacts are not accessible: see “Sections not accessible” below.')}</p>}
      {rows.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>—</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t('Nom', 'Name')}</th><th>{t('Courriel', 'E-mail')}</th><th>{t('Téléphone', 'Phone')}</th><th>{t('Fonction', 'Title')}</th><th>{t('Source', 'Source')}</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.name || '—'}</td>
                  <td>{r.email ? <a href={`mailto:${r.email}`}>{r.email}</a> : '—'}</td>
                  <td>{r.phone || '—'}</td>
                  <td>{r.jobTitle || '—'}</td>
                  <td><span className="badge cu-src">{sourceLabel(r.source)}</span></td>
                  <td className="num">
                    {r.hubspotUrl && <a className="btn btn-ghost btn-sm" href={r.hubspotUrl} target="_blank" rel="noreferrer" title={t('Ouvrir dans HubSpot', 'Open in HubSpot')}><ExternalLink size={14} /></a>}
                    {r.imagoId && canAdd && <button className="btn btn-ghost btn-sm" title={t('Retirer', 'Remove')} onClick={() => remove(r.imagoId!, r.name)}><Trash2 size={14} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {importing && (
        <ImportContacts
          no={no}
          customerName={customerName}
          domain={guessDomain(std.email, std.website)}
          known={new Set(rows.map((r) => r.email).filter(Boolean))}
          onClose={() => setImporting(false)}
        />
      )}
    </section>
  );
}

function ImportContacts({ no, customerName, domain: initialDomain, known, onClose }: { no: string; customerName: string; domain: string; known: Set<string>; onClose: () => void }) {
  const { t } = useI18n();
  const { can, user } = useAuth();
  const toast = useToast();
  const hasHubspot = can('sales.leads');
  const [tab, setTab] = useState<'hubspot' | 'file'>(hasHubspot ? 'hubspot' : 'file');
  const [domain, setDomain] = useState(initialDomain);
  const [cands, setCands] = useState<ContactCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const show = (list: ContactCandidate[]) => {
    const kept = list.filter((c) => onDomain(c.email, domain));
    setCands(kept);
    setPicked(new Set(kept.filter((c) => !known.has(c.email)).map((c) => c.email)));
    const off = list.length - kept.length;
    if (off > 0) setNote(t(`${off} adresse(s) hors du domaine ${domain} ignorée(s).`, `${off} address(es) outside ${domain} left out.`));
  };

  const searchHubspot = async () => {
    setBusy(true); setNote(''); setCands(null);
    try {
      const r = await hubspotContactsFor(no, domain, domain ? '' : customerName);
      if (!r.imported) { setNote(t('Aucun contact HubSpot dans Imago : lancez d’abord Ventes → Leads → « Importer de HubSpot ».', 'No HubSpot contacts in Imago yet: first run Sales → Leads → “Import from HubSpot”.')); return; }
      show(r.rows.map((l) => ({ name: l.name, email: (l.email || '').toLowerCase(), phone: l.phone || l.mobile, jobTitle: l.jobTitle, company: l.company, source: 'hubspot', hubspotUrl: l.hubspotUrl || undefined })).filter((c) => c.email));
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const readText = (value: string) => { setNote(''); show(parseContacts(value)); };
  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5_000_000) { setNote(t('Fichier trop gros (5 Mo maximum).', 'File too big (5 MB max).')); return; }
    readText(await f.text());
  };

  const add = async () => {
    setBusy(true);
    const at = new Date().toISOString();
    const chosen = (cands ?? []).filter((c) => picked.has(c.email) && !known.has(c.email));
    try {
      for (const c of chosen) await contactsCol.insert({ ...c, customerNo: no, importedAt: at, importedBy: user?.id ?? '' });
      toast(t(`${chosen.length} contact(s) ajouté(s) à ${customerName}`, `${chosen.length} contact(s) added to ${customerName}`));
      onClose();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (email: string) => setPicked((p) => { const n = new Set(p); if (n.has(email)) n.delete(email); else n.add(email); return n; });
  const fresh = (cands ?? []).filter((c) => !known.has(c.email));

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`${t('Importer des contacts', 'Import contacts')} · ${customerName}`}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={busy || !picked.size} onClick={add}>
            <UserPlus size={14} aria-hidden="true" /> {t(`Ajouter ${picked.size} contact(s)`, `Add ${picked.size} contact(s)`)}
          </button>
        </>
      }
    >
      <div className="row" style={{ gap: 12, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
        <label className="field" style={{ minWidth: 240 }}>
          <span>{t('Domaine des courriels du client', 'Customer e-mail domain')}</span>
          <input className="input" placeholder="mint.ca" value={domain} onChange={(e) => setDomain(e.target.value.trim().replace(/^@/, ''))} />
        </label>
        <div className="cd-seg" role="tablist">
          {hasHubspot && <button type="button" role="tab" className={tab === 'hubspot' ? 'on' : ''} aria-selected={tab === 'hubspot'} onClick={() => { setTab('hubspot'); setCands(null); setPicked(new Set()); setNote(''); }}>HubSpot</button>}
          <button type="button" role="tab" className={tab === 'file' ? 'on' : ''} aria-selected={tab === 'file'} onClick={() => { setTab('file'); setCands(null); setPicked(new Set()); setNote(''); }}>{t('Courriels ou fichier', 'E-mails or file')}</button>
        </div>
      </div>

      {tab === 'hubspot' ? (
        <div className="row" style={{ gap: 12, alignItems: 'center', marginBottom: 12 }}>
          <button className="btn" disabled={busy} onClick={searchHubspot}>{busy ? '…' : t('Chercher dans HubSpot', 'Search HubSpot')}</button>
          <span className="small muted">
            {domain
              ? t(`Tous les contacts HubSpot dont le courriel finit par @${domain} (ou un sous-domaine).`, `Every HubSpot contact whose e-mail ends with @${domain} (or a sub-domain).`)
              : t(`Sans domaine : les contacts HubSpot dont l’entreprise contient « ${customerName} ».`, `Without a domain: HubSpot contacts whose company contains “${customerName}”.`)}
          </span>
        </div>
      ) : (
        <div style={{ marginBottom: 12 }}>
          <p className="small muted" style={{ marginTop: 0 }}>
            {t(
              'Collez des adresses copiées de vos courriels (champs À / Cc d’Outlook, signatures…), ou choisissez un fichier : export CSV des contacts Outlook, fichier Excel enregistré en CSV, ou cartes de visite .vcf. Le fichier reste dans votre navigateur.',
              'Paste addresses copied from your e-mails (Outlook To / Cc fields, signatures…), or pick a file: Outlook contacts CSV export, Excel file saved as CSV, or .vcf cards. The file stays in your browser.',
            )}
          </p>
          <textarea className="textarea" rows={4} placeholder={'Marie Roy <marie.roy@mint.ca>; jean.tremblay@mint.ca'} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button className="btn" disabled={!text.trim()} onClick={() => readText(text)}>{t('Lire les adresses', 'Read the addresses')}</button>
            <label className="btn">
              <FileUp size={14} aria-hidden="true" /> {t('Choisir un fichier (.csv, .vcf)', 'Pick a file (.csv, .vcf)')}
              <input type="file" accept=".csv,.vcf,.txt,text/csv,text/vcard" hidden onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </div>
        </div>
      )}

      {note && <p className="small cu-warn" role="status">{note}</p>}
      {cands && cands.length === 0 && <p className="small muted">{t('Aucun contact trouvé.', 'No contacts found.')}</p>}
      {cands && cands.length > 0 && (
        <>
          <p className="small muted">
            {t(`${cands.length} trouvé(s), ${fresh.length} nouveau(x).`, `${cands.length} found, ${fresh.length} new.`)}{' '}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set(picked.size === fresh.length ? [] : fresh.map((c) => c.email)))}>
              {picked.size === fresh.length ? t('Tout décocher', 'Untick all') : t('Tout cocher', 'Tick all')}
            </button>
          </p>
          <div className="table-wrap" style={{ maxHeight: 360, overflow: 'auto' }}>
            <table className="table">
              <thead><tr><th /><th>{t('Nom', 'Name')}</th><th>{t('Courriel', 'E-mail')}</th><th>{t('Téléphone', 'Phone')}</th><th>{t('Fonction', 'Title')}</th><th>{t('Entreprise', 'Company')}</th></tr></thead>
              <tbody>
                {cands.map((c) => {
                  const dup = known.has(c.email);
                  return (
                    <tr key={c.email} className={dup ? 'muted' : ''}>
                      <td><input type="checkbox" disabled={dup} checked={!dup && picked.has(c.email)} onChange={() => toggle(c.email)} aria-label={c.name} /></td>
                      <td>{c.name}{dup && <span className="badge" style={{ marginLeft: 6 }}>{t('déjà là', 'already there')}</span>}</td>
                      <td>{c.email}</td>
                      <td>{c.phone || '—'}</td>
                      <td>{c.jobTitle || '—'}</td>
                      <td>{c.company || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}
