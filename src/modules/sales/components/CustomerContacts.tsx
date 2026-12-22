import { useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent } from 'react';
import { Camera, Download, ExternalLink, FileUp, Link2 as Linkedin, Mail, Pencil, Phone, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { API_MODE, collection, useCollection } from '@/data/db';
import { hubspotContactsFor } from '../customers';
import { contactsCsv, guessDomain, onDomain, parseContacts } from '../contactImport';
import {
  findDupes, initials, linkedinSearch, mergeFields, normalize, PHONE_KINDS, photoFromBlob, toFields, type ContactFields, type Dupe,
} from '../contactCard';
import type { ContactCandidate, CustomerContact, PhoneKind, Rec } from '../customerTypes';

/**
 * The customer card's Contacts: Business Central's contacts (read) plus the cards kept in Imago for this customer — added by
 * hand, imported from HubSpot by e-mail domain, from an Outlook / Excel / vCard file, or pasted from e-mails. A card holds
 * what a phone's address book does (several numbers, a personal address, department, photo, LinkedIn, notes). Editing a
 * Business Central contact keeps the extra details in Imago; nothing is written to Business Central or HubSpot.
 */
const contactsCol = collection<CustomerContact>('sales.customerContacts');

interface Row {
  key: string;
  fields: ContactFields;
  source: string;
  hubspotUrl?: string;
  /** The Imago card (absent for a Business Central contact nobody completed). */
  imago?: CustomerContact;
  bc?: boolean;
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const fromBc = (r: Rec, i: number): { key: string; fields: ContactFields } => {
  const phones = [
    ...(s(r.phoneNumber) || s(r.Phone_No) ? [{ kind: 'work' as PhoneKind, number: s(r.phoneNumber) || s(r.Phone_No) }] : []),
    ...(s(r.mobilePhoneNumber) || s(r.Mobile_Phone_No) ? [{ kind: 'mobile' as PhoneKind, number: s(r.mobilePhoneNumber) || s(r.Mobile_Phone_No) }] : []),
  ];
  return {
    key: `bc-${String(r.id ?? r.No ?? i)}`,
    fields: toFields({
      name: s(r.displayName) || s(r.Name), email: (s(r.email) || s(r.E_Mail)).toLowerCase(), phone: phones[0]?.number ?? '', phones,
      jobTitle: s(r.jobTitle) || s(r.Job_Title), company: s(r.companyName) || s(r.Company_Name),
    }),
  };
};

/** What ties a contact to its customer: the permanent account, and the BC number when there is one. */
const ownerOf = (no: string, accountId?: string) => ({ ...(no ? { customerNo: no } : {}), ...(accountId ? { accountId } : {}) });

/** `no` is '' for a prospect, which has only its account. `baseLabel`: where `bcContacts` come from, when not Business Central. */
export function CustomerContacts({ no, accountId, customerName, std, bcContacts, bcReadable, baseLabel = 'Business Central' }: { no: string; accountId?: string; customerName: string; std: Rec; bcContacts: Rec[]; bcReadable: boolean; baseLabel?: string }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { rows: kept } = useCollection(contactsCol);
  const [importing, setImporting] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const canAdd = can('sales.customers.contacts');

  const mine = useMemo(() => kept.filter((c) => (!!no && c.customerNo === no) || (!!accountId && c.accountId === accountId)), [kept, no, accountId]);
  /** BC contacts, each completed by its Imago card (same BC key or e-mail), then the Imago-only cards. */
  const rows: Row[] = useMemo(() => {
    const used = new Set<string>();
    const bc = bcContacts.map(fromBc).map((b): Row => {
      const card = mine.find((c) => !used.has(c.id) && (c.bcKey === b.key || (b.fields.email && c.email === b.fields.email)));
      if (card) used.add(card.id);
      return card ? { key: b.key, fields: mergeFields(b.fields, toFields(card), 'overwrite'), source: 'BC', imago: card, bc: true, hubspotUrl: card.hubspotUrl } : { key: b.key, fields: b.fields, source: 'BC', bc: true };
    });
    const imago = mine.filter((c) => !used.has(c.id)).map((c): Row => ({ key: c.id, fields: toFields(c), source: c.source, hubspotUrl: c.hubspotUrl, imago: c }));
    return [...bc, ...imago].sort((a, b) => a.fields.name.localeCompare(b.fields.name));
  }, [bcContacts, mine]);
  const current = viewing ? rows.find((r) => r.key === viewing) ?? null : null;

  const sourceLabel = (r: Pick<Row, 'source' | 'imago' | 'bc'>) =>
    r.bc ? (r.imago ? `${baseLabel} + Imago` : baseLabel) : r.source === 'hubspot' ? 'HubSpot' : r.source === 'file' ? t('Fichier / courriels', 'File / e-mails') : t('Manuel', 'Manual');

  const exportCsv = () => {
    const blob = new Blob([contactsCsv(rows.map((r) => ({ ...r.fields, source: sourceLabel(r) })))], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `contacts-${no || customerName.replace(/[^\p{L}\p{N}]+/gu, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const remove = async (r: Row) => {
    if (!r.imago) return;
    const msg = r.bc
      ? t(`Effacer les détails ajoutés dans Imago pour ${r.fields.name} ? Le contact reste (${baseLabel}).`, `Clear the details added in Imago for ${r.fields.name}? The contact stays (${baseLabel}).`)
      : t(`Retirer ${r.fields.name} des contacts de ce client dans Imago ?`, `Remove ${r.fields.name} from this customer's contacts in Imago?`);
    if (!window.confirm(msg)) return;
    await contactsCol.remove(r.imago.id);
    setViewing(null);
    toast(t('Contact retiré', 'Contact removed'));
  };

  return (
    <section className="card card-pad cu-block">
      <h3>{t('Contacts', 'Contacts')} ({rows.length})</h3>
      <div className="cu-contacts-actions">
        {canAdd && API_MODE && (
          <>
            <button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}><Plus size={14} aria-hidden="true" /> {t('Nouveau contact', 'New contact')}</button>
            <button className="btn btn-sm" onClick={() => setImporting(true)}><UserPlus size={14} aria-hidden="true" /> {t('Importer des contacts', 'Import contacts')}</button>
          </>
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
                <tr key={r.key} className="clickable" onClick={() => setViewing(r.key)}>
                  <td>
                    <span className="ct-name"><Avatar f={r.fields} size={28} />{r.fields.name || '—'}</span>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>{r.fields.email ? <a href={`mailto:${r.fields.email}`}>{r.fields.email}</a> : '—'}</td>
                  <td className="nowrap">{r.fields.phone || r.fields.phones[0]?.number || '—'}{r.fields.phones.length > 1 && <span className="faint"> +{r.fields.phones.length - 1}</span>}</td>
                  <td>{[r.fields.jobTitle, r.fields.department].filter(Boolean).join(' · ') || '—'}</td>
                  <td><span className="badge cu-src">{sourceLabel(r)}</span></td>
                  <td className="num nowrap" onClick={(e) => e.stopPropagation()}>
                    {r.hubspotUrl && <a className="btn btn-ghost btn-sm" href={r.hubspotUrl} target="_blank" rel="noreferrer" title={t('Ouvrir dans HubSpot', 'Open in HubSpot')}><ExternalLink size={14} /></a>}
                    {canAdd && API_MODE && <button className="btn btn-ghost btn-sm" title={t('Modifier le contact', 'Edit contact')} aria-label={t('Modifier le contact', 'Edit contact')} onClick={() => setEditing(r)}><Pencil size={14} /></button>}
                    {r.imago && canAdd && <button className="btn btn-ghost btn-sm" title={r.bc ? t('Effacer les détails Imago', 'Clear Imago details') : t('Retirer', 'Remove')} aria-label={t('Retirer', 'Remove')} onClick={() => remove(r)}><Trash2 size={14} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {current && !editing && (
        <ContactView row={current} sourceLabel={sourceLabel(current)} canEdit={canAdd && API_MODE} onEdit={() => setEditing(current)} onRemove={current.imago && canAdd ? () => remove(current) : undefined} onClose={() => setViewing(null)} />
      )}
      {editing && (
        <ContactEditor
          no={no}
          accountId={accountId}
          customerName={customerName}
          row={editing === 'new' ? null : editing}
          rows={rows}
          onClose={() => setEditing(null)}
          onSaved={(key) => { setEditing(null); if (key) setViewing(key); }}
        />
      )}
      {importing && (
        <ImportContacts no={no} accountId={accountId} customerName={customerName} domain={guessDomain(std.email, std.website)} rows={rows} onClose={() => setImporting(false)} />
      )}
    </section>
  );
}

function Avatar({ f, size }: { f: ContactFields; size: number }) {
  return f.photo
    ? <img className="ct-avatar" src={f.photo} alt="" width={size} height={size} />
    : <span className="ct-avatar ct-initials" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">{initials(f.name)}</span>;
}

const PHONE_LABEL: Record<PhoneKind, { fr: string; en: string }> = { work: { fr: 'Bureau', en: 'Office' }, mobile: { fr: 'Cellulaire', en: 'Mobile' }, home: { fr: 'Domicile', en: 'Home' }, other: { fr: 'Autre', en: 'Other' } };

/* ---------------- card (read) ---------------- */

function ContactView({ row, sourceLabel, canEdit, onEdit, onRemove, onClose }: { row: Row; sourceLabel: string; canEdit: boolean; onEdit: () => void; onRemove?: () => void; onClose: () => void }) {
  const { t, lang, fmtDate } = useI18n();
  const f = row.fields;
  const a = f.homeAddress;
  const address = [a.line1, a.line2, [a.city, a.province, a.postalCode].filter(Boolean).join(' '), a.country].filter(Boolean);
  return (
    <Modal open onClose={onClose} title={f.name || t('Contact', 'Contact')}
      footer={
        <>
          {onRemove && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={onRemove}><Trash2 size={14} aria-hidden="true" /> {row.bc ? t('Effacer les détails Imago', 'Clear Imago details') : t('Retirer', 'Remove')}</button>}
          <button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>
          {canEdit && <button className="btn btn-primary" onClick={onEdit}><Pencil size={14} aria-hidden="true" /> {t('Modifier le contact', 'Edit contact')}</button>}
        </>
      }>
      <div className="ct-head">
        <Avatar f={f} size={88} />
        <div>
          <div className="ct-title">{f.name || '—'}</div>
          <div className="muted">{[f.jobTitle, f.department].filter(Boolean).join(' · ')}</div>
          <div className="muted">{f.company}</div>
          <div className="ct-quick">
            {f.phones[0] && <a className="btn btn-sm" href={`tel:${f.phones[0].number.replace(/[^\d+]/g, '')}`}><Phone size={14} aria-hidden="true" /> {t('Appeler', 'Call')}</a>}
            {f.email && <a className="btn btn-sm" href={`mailto:${f.email}`}><Mail size={14} aria-hidden="true" /> {t('Écrire', 'E-mail')}</a>}
            {f.linkedinUrl && <a className="btn btn-sm" href={f.linkedinUrl} target="_blank" rel="noreferrer"><Linkedin size={14} aria-hidden="true" /> LinkedIn</a>}
          </div>
        </div>
      </div>
      <dl className="ct-dl">
        {f.phones.map((p, i) => (
          <div key={i}><dt>{PHONE_LABEL[p.kind][lang]}</dt><dd><a href={`tel:${p.number.replace(/[^\d+]/g, '')}`}>{p.number}</a></dd></div>
        ))}
        {f.email && <div><dt>{t('Courriel', 'E-mail')}</dt><dd><a href={`mailto:${f.email}`}>{f.email}</a></dd></div>}
        {f.otherEmails.map((e) => <div key={e}><dt>{t('Autre courriel', 'Other e-mail')}</dt><dd><a href={`mailto:${e}`}>{e}</a></dd></div>)}
        {address.length > 0 && <div><dt>{t('Adresse personnelle', 'Home address')}</dt><dd>{address.map((l, i) => <div key={i}>{l}</div>)}</dd></div>}
        {f.birthday && <div><dt>{t('Anniversaire', 'Birthday')}</dt><dd>{fmtDate(f.birthday)}</dd></div>}
        <div><dt>{t('Source', 'Source')}</dt><dd>{sourceLabel}{row.imago?.updatedAt && <span className="faint"> · {t('modifié le', 'edited')} {fmtDate(row.imago.updatedAt)}</span>}</dd></div>
      </dl>
      {f.notes && <><h4 className="ct-sec">{t('Notes', 'Notes')}</h4><p className="ct-notes">{f.notes}</p></>}
    </Modal>
  );
}

/* ---------------- editor ---------------- */

type Choice = 'overwrite' | 'complete' | 'both';

function ContactEditor({ no, accountId, customerName, row, rows, onClose, onSaved }: { no: string; accountId?: string; customerName: string; row: Row | null; rows: Row[]; onClose: () => void; onSaved: (key?: string) => void }) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const [f, setF] = useState<ContactFields>(() => row ? row.fields : toFields({ company: customerName, phones: [{ kind: 'work', number: '' }, { kind: 'mobile', number: '' }] }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [dupes, setDupes] = useState<Dupe<Row>[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof ContactFields>(k: K, v: ContactFields[K]) => setF((x) => ({ ...x, [k]: v }));
  const setAddr = (k: keyof ContactFields['homeAddress'], v: string) => setF((x) => ({ ...x, homeAddress: { ...x.homeAddress, [k]: v } }));

  const setPhoto = async (blob: Blob | null | undefined) => {
    if (!blob) return;
    try { set('photo', await photoFromBlob(blob)); setErr(''); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const onPaste = (e: ReactClipboardEvent) => {
    const item = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); void setPhoto(item.getAsFile()); }
  };

  /** Writes the card: an Imago card is updated, a BC contact gets its Imago card, a new one is added. */
  const write = async (target: Row | null, fields: ContactFields): Promise<string | undefined> => {
    const at = new Date().toISOString();
    const body = { ...fields, updatedAt: at, updatedBy: user?.id ?? '' };
    if (target?.imago) { await contactsCol.update(target.imago.id, body); return target.key; }
    if (target?.bc) { await contactsCol.insert({ ...body, ...ownerOf(no, accountId), source: 'manual', bcKey: target.key, importedAt: at, importedBy: user?.id ?? '' }); return target.key; }
    const c = await contactsCol.insert({ ...body, ...ownerOf(no, accountId), source: 'manual', importedAt: at, importedBy: user?.id ?? '' });
    return c.id;
  };

  const save = async (choice?: Choice) => {
    const clean = normalize(f);
    if (!clean.name) { setErr(t('Indiquez au moins un prénom ou un nom.', 'Enter at least a first or last name.')); return; }
    if (clean.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) { setErr(t('Courriel invalide.', 'Invalid e-mail.')); return; }
    if (clean.linkedinUrl && !/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(clean.linkedinUrl)) { setErr(t('Le lien LinkedIn doit commencer par https://www.linkedin.com/', 'The LinkedIn link must start with https://www.linkedin.com/')); return; }
    const found = choice ? dupes ?? [] : findDupes(clean, rows, row?.key);
    if (found.length && !choice) { setDupes(found); return; }
    setBusy(true);
    setErr('');
    try {
      let key: string | undefined;
      if (choice === 'overwrite' || choice === 'complete') {
        // One card for the person: this one merged into the duplicate; the card being edited goes away if it was a separate Imago card.
        const target = found[0].other;
        key = await write(target, mergeFields(target.fields, clean, choice));
        if (row?.imago && row.imago.id !== target.imago?.id) await contactsCol.remove(row.imago.id);
        toast(choice === 'overwrite' ? t(`Fiche de ${target.fields.name} remplacée`, `${target.fields.name}'s card replaced`) : t(`Fiche de ${target.fields.name} complétée`, `${target.fields.name}'s card completed`));
      } else {
        key = await write(row, clean);
        toast(t('Contact enregistré', 'Contact saved'));
      }
      onSaved(key);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setDupes(null);
    } finally {
      setBusy(false);
    }
  };

  const why = (d: Dupe<Row>) => d.why.map((w) => (w === 'email' ? t('même courriel', 'same e-mail') : w === 'phone' ? t('même téléphone', 'same phone') : t('même nom', 'same name'))).join(', ');
  const input = (k: 'firstName' | 'lastName' | 'jobTitle' | 'department' | 'company' | 'email', label: string, type = 'text') => (
    <label className="field"><span>{label}</span><input className="input" type={type} value={f[k]} onChange={(e) => set(k, e.target.value)} /></label>
  );

  return (
    <Modal open onClose={onClose} large title={row ? `${t('Modifier', 'Edit')} · ${row.fields.name}` : `${t('Nouveau contact', 'New contact')} · ${customerName}`}
      footer={
        <>
          {err && <span className="small" role="alert" style={{ color: 'var(--danger)', marginRight: 'auto' }}>{err}</span>}
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => save()}>{t('Enregistrer', 'Save')}</button>
        </>
      }>
      <div onPaste={onPaste}>
        {row?.bc && <p className="small muted" style={{ marginTop: 0 }}>{t('Contact de Business Central : vos ajouts sont gardés dans Imago. Business Central n’est pas modifié.', 'Business Central contact: your additions are kept in Imago. Business Central is not changed.')}</p>}
        <div className="ct-photo-row">
          <button type="button" className="ct-photo" onClick={() => fileRef.current?.click()} title={t('Choisir une photo', 'Choose a photo')}>
            <Avatar f={normalize(f)} size={96} />
            <span className="ct-photo-cam"><Camera size={16} aria-hidden="true" /></span>
          </button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { void setPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="small muted">
            <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
              <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()}><Camera size={14} aria-hidden="true" /> {t('Choisir une photo', 'Choose a photo')}</button>
              <a className="btn btn-sm" href={linkedinSearch(normalize(f))} target="_blank" rel="noreferrer"><Linkedin size={14} aria-hidden="true" /> {t('Chercher sur LinkedIn', 'Find on LinkedIn')}</a>
              {f.photo && <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('photo', '')}><X size={14} aria-hidden="true" /> {t('Retirer la photo', 'Remove photo')}</button>}
            </div>
            {t('Photo LinkedIn : sur son profil, clic droit sur la photo → « Copier l’image », puis Ctrl+V ici. LinkedIn ne permet pas à Imago de la récupérer lui-même.', 'LinkedIn photo: on the profile, right-click the photo → “Copy image”, then Ctrl+V here. LinkedIn does not let Imago fetch it itself.')}
          </div>
        </div>

        <div className="form-grid">
          {input('firstName', t('Prénom', 'First name'))}
          {input('lastName', t('Nom', 'Last name'))}
          {input('company', t('Entreprise', 'Company'))}
          {input('jobTitle', t('Fonction', 'Job title'))}
          {input('department', t('Département', 'Department'))}
          <label className="field"><span>{t('Anniversaire', 'Birthday')}</span><input className="input" type="date" value={f.birthday} onChange={(e) => set('birthday', e.target.value)} /></label>
        </div>

        <h4 className="ct-sec">{t('Téléphones', 'Phones')}</h4>
        {f.phones.map((p, i) => (
          <div key={i} className="ct-line">
            <select className="select" value={p.kind} aria-label={t('Type de numéro', 'Number type')} onChange={(e) => set('phones', f.phones.map((x, j) => (j === i ? { ...x, kind: e.target.value as PhoneKind } : x)))}>
              {PHONE_KINDS.map((k) => <option key={k} value={k}>{PHONE_LABEL[k][lang]}</option>)}
            </select>
            <input className="input" type="tel" value={p.number} placeholder="514 555-0100" aria-label={PHONE_LABEL[p.kind][lang]} onChange={(e) => set('phones', f.phones.map((x, j) => (j === i ? { ...x, number: e.target.value } : x)))} />
            <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer ce numéro', 'Remove this number')} onClick={() => set('phones', f.phones.filter((_, j) => j !== i))}><X size={14} /></button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('phones', [...f.phones, { kind: (['work', 'mobile', 'home'] as PhoneKind[]).find((k) => !f.phones.some((p) => p.kind === k)) ?? 'other', number: '' }])}>
          <Plus size={14} aria-hidden="true" /> {t('Ajouter un téléphone', 'Add a phone')}
        </button>

        <h4 className="ct-sec">{t('Courriels', 'E-mails')}</h4>
        <div className="form-grid">
          {input('email', t('Courriel principal', 'Main e-mail'), 'email')}
          <label className="field"><span>{t('Autres courriels (séparés par des virgules)', 'Other e-mails (comma separated)')}</span>
            <input className="input" value={f.otherEmails.join(', ')} onChange={(e) => set('otherEmails', e.target.value.split(/[,;\s]+/))} />
          </label>
          <label className="field"><span>LinkedIn</span><input className="input" placeholder="https://www.linkedin.com/in/…" value={f.linkedinUrl} onChange={(e) => set('linkedinUrl', e.target.value)} /></label>
        </div>

        <h4 className="ct-sec">{t('Adresse personnelle (autre que celle de l’entreprise)', 'Home address (other than the company’s)')}</h4>
        <div className="form-grid">
          <label className="field span-2"><span>{t('Adresse', 'Address')}</span><input className="input" value={f.homeAddress.line1} onChange={(e) => setAddr('line1', e.target.value)} /></label>
          <label className="field"><span>{t('Appartement, bureau…', 'Apt, suite…')}</span><input className="input" value={f.homeAddress.line2} onChange={(e) => setAddr('line2', e.target.value)} /></label>
          <label className="field"><span>{t('Ville', 'City')}</span><input className="input" value={f.homeAddress.city} onChange={(e) => setAddr('city', e.target.value)} /></label>
          <label className="field"><span>{t('Province', 'Province')}</span><input className="input" value={f.homeAddress.province} onChange={(e) => setAddr('province', e.target.value)} /></label>
          <label className="field"><span>{t('Code postal', 'Postal code')}</span><input className="input" value={f.homeAddress.postalCode} onChange={(e) => setAddr('postalCode', e.target.value)} /></label>
          <label className="field"><span>{t('Pays', 'Country')}</span><input className="input" value={f.homeAddress.country} onChange={(e) => setAddr('country', e.target.value)} /></label>
        </div>

        <label className="field" style={{ marginTop: 14 }}>
          <span>{t('Notes', 'Notes')}</span>
          <textarea className="textarea" rows={4} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </label>
      </div>

      {dupes && (
        <Modal open onClose={() => setDupes(null)} title={t('Doublon possible', 'Possible duplicate')}
          footer={
            <>
              <button className="btn" onClick={() => setDupes(null)}>{t('Revenir', 'Back')}</button>
              <button className="btn" disabled={busy} onClick={() => save('both')}>{t('Garder les deux', 'Keep both')}</button>
              <button className="btn" disabled={busy} onClick={() => save('complete')}>{t('Compléter la fiche existante', 'Complete the existing card')}</button>
              <button className="btn btn-primary" disabled={busy} onClick={() => save('overwrite')}>{t('Écraser la fiche existante', 'Overwrite the existing card')}</button>
            </>
          }>
          <p style={{ marginTop: 0 }}>{t('Ce contact ressemble à :', 'This contact looks like:')}</p>
          <ul className="ct-dupes">
            {dupes.map((d) => (
              <li key={d.other.key}>
                <Avatar f={d.other.fields} size={36} />
                <div><strong>{d.other.fields.name}</strong> <span className="muted">({why(d)})</span>
                  <div className="small muted">{[d.other.fields.email, d.other.fields.phones.map((p) => p.number).join(', '), d.other.fields.jobTitle].filter(Boolean).join(' · ')}</div>
                </div>
              </li>
            ))}
          </ul>
          <ul className="small muted" style={{ paddingLeft: 18 }}>
            <li><strong>{t('Écraser', 'Overwrite')}</strong> : {t('ce que vous venez de saisir remplace les valeurs de la fiche existante (un champ laissé vide garde l’ancienne valeur).', 'what you just entered replaces the existing card’s values (a field left empty keeps the old value).')}</li>
            <li><strong>{t('Compléter', 'Complete')}</strong> : {t('la fiche existante garde ses valeurs ; seuls ses champs vides sont remplis.', 'the existing card keeps its values; only its empty fields are filled.')}</li>
            <li>{t('Dans les deux cas, les téléphones et courriels sont combinés, les notes mises bout à bout, et il ne reste qu’une fiche.', 'Either way, phones and e-mails are combined, notes are put together, and one card remains.')}</li>
          </ul>
          {dupes.length > 1 && <p className="small muted">{t(`La fusion se fait avec ${dupes[0].other.fields.name}.`, `The merge is done with ${dupes[0].other.fields.name}.`)}</p>}
        </Modal>
      )}
    </Modal>
  );
}

/* ---------------- import ---------------- */

type DupeMode = 'skip' | 'complete' | 'overwrite';

function ImportContacts({ no, accountId, customerName, domain: initialDomain, rows, onClose }: { no: string; accountId?: string; customerName: string; domain: string; rows: Row[]; onClose: () => void }) {
  const { t } = useI18n();
  const { can, user } = useAuth();
  const toast = useToast();
  const hasHubspot = can('sales.leads');
  const [tab, setTab] = useState<'hubspot' | 'file'>(hasHubspot ? 'hubspot' : 'file');
  const [domain, setDomain] = useState(initialDomain);
  const [cands, setCands] = useState<ContactCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<DupeMode>('complete');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const dupeOf = (c: ContactCandidate) => findDupes(toFields(c), rows)[0];

  const show = (list: ContactCandidate[]) => {
    const kept = list.filter((c) => onDomain(c.email, domain));
    setCands(kept);
    setPicked(new Set(kept.map((c) => c.email)));
    const off = list.length - kept.length;
    if (off > 0) setNote(t(`${off} adresse(s) hors du domaine ${domain} ignorée(s).`, `${off} address(es) outside ${domain} left out.`));
  };

  const searchHubspot = async () => {
    setBusy(true); setNote(''); setCands(null);
    try {
      const r = await hubspotContactsFor(no || '-', domain, domain ? '' : customerName);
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
    let added = 0, merged = 0, skipped = 0;
    try {
      for (const c of (cands ?? []).filter((x) => picked.has(x.email))) {
        const d = dupeOf(c);
        const fields = toFields(c);
        if (!d) { await contactsCol.insert({ ...c, ...fields, ...ownerOf(no, accountId), importedAt: at, importedBy: user?.id ?? '' }); added++; continue; }
        if (mode === 'skip') { skipped++; continue; }
        const target = d.other;
        const next = { ...mergeFields(target.fields, fields, mode), updatedAt: at, updatedBy: user?.id ?? '', ...(c.hubspotUrl ? { hubspotUrl: c.hubspotUrl } : {}) };
        if (target.imago) await contactsCol.update(target.imago.id, next);
        else await contactsCol.insert({ ...next, ...ownerOf(no, accountId), source: c.source, bcKey: target.key, importedAt: at, importedBy: user?.id ?? '' });
        merged++;
      }
      toast(t(`${added} ajouté(s), ${merged} ${mode === 'overwrite' ? 'écrasé(s)' : 'complété(s)'}, ${skipped} doublon(s) ignoré(s)`, `${added} added, ${merged} ${mode === 'overwrite' ? 'overwritten' : 'completed'}, ${skipped} duplicate(s) skipped`));
      onClose();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (email: string) => setPicked((p) => { const n = new Set(p); if (n.has(email)) n.delete(email); else n.add(email); return n; });
  const dupCount = (cands ?? []).filter((c) => dupeOf(c)).length;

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
            <UserPlus size={14} aria-hidden="true" /> {t(`Importer ${picked.size} contact(s)`, `Import ${picked.size} contact(s)`)}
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
              'Collez des adresses copiées de vos courriels (champs À / Cc d’Outlook, signatures…), ou choisissez un fichier : export CSV des contacts Outlook, fichier Excel enregistré en CSV, ou cartes de visite .vcf (iPhone, Outlook). Le fichier reste dans votre navigateur.',
              'Paste addresses copied from your e-mails (Outlook To / Cc fields, signatures…), or pick a file: Outlook contacts CSV export, Excel file saved as CSV, or .vcf cards (iPhone, Outlook). The file stays in your browser.',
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
          <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <span className="small muted">{t(`${cands.length} trouvé(s), dont ${dupCount} doublon(s).`, `${cands.length} found, ${dupCount} duplicate(s).`)}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set(picked.size === cands.length ? [] : cands.map((c) => c.email)))}>
              {picked.size === cands.length ? t('Tout décocher', 'Untick all') : t('Tout cocher', 'Tick all')}
            </button>
            {dupCount > 0 && (
              <label className="row small" style={{ gap: 6 }}>
                {t('Pour les doublons :', 'For duplicates:')}
                <select className="select" style={{ width: 'auto' }} value={mode} onChange={(e) => setMode(e.target.value as DupeMode)}>
                  <option value="complete">{t('compléter la fiche existante', 'complete the existing card')}</option>
                  <option value="overwrite">{t('écraser la fiche existante', 'overwrite the existing card')}</option>
                  <option value="skip">{t('ne pas importer', 'do not import')}</option>
                </select>
              </label>
            )}
          </div>
          <div className="table-wrap" style={{ maxHeight: 360, overflow: 'auto' }}>
            <table className="table">
              <thead><tr><th /><th>{t('Nom', 'Name')}</th><th>{t('Courriel', 'E-mail')}</th><th>{t('Téléphone', 'Phone')}</th><th>{t('Fonction', 'Title')}</th><th>{t('Entreprise', 'Company')}</th></tr></thead>
              <tbody>
                {cands.map((c) => {
                  const d = dupeOf(c);
                  return (
                    <tr key={c.email}>
                      <td><input type="checkbox" checked={picked.has(c.email)} onChange={() => toggle(c.email)} aria-label={c.name} /></td>
                      <td>{c.name}{d && <span className="badge badge-warn" style={{ marginLeft: 6 }} title={d.other.fields.name}>{t('doublon', 'duplicate')} · {d.other.fields.name}</span>}</td>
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
