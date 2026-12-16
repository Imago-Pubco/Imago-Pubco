import { useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Pencil, Search } from 'lucide-react';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { estClients } from '../stores';
import type { EstClient, Estimate } from '../types';
import { ClientForm, blankClient } from './ClientForm';

/** What the client gives us. */
export const SUPPLIED_MATERIAL: { key: string; fr: string; en: string }[] = [
  { key: 'pdf-bleed', fr: 'Fichiers PDF (1/8 po de bleed)', en: 'PDF files (1/8 in bleed)' },
  { key: 'pdf-nobleed', fr: 'Fichiers PDF (sans bleed)', en: 'PDF files (no bleed)' },
  { key: 'native', fr: 'Fichiers natifs (AI / INDD)', en: 'Native files (AI / INDD)' },
  { key: 'sample', fr: 'Maquette ou échantillon fourni', en: 'Mock-up or sample supplied' },
  { key: 'studio', fr: 'À créer par le studio', en: 'To be created by the studio' },
];

/** ISO date-time -> value of a datetime-local input (local time, to the minute). */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * Head of the quote, laid out like the shop's quote screen: "Vendu à", "Facturé à" and the date / language / number card.
 * Typing in the client searches the saved clients; a name that is not saved can be used once as it is, or saved
 * (with address, contacts and an optional Dynamics 365 sync request). The project, description and notes are in the
 * Soumission block below.
 */
export function ClientSection({ est, onChange, editable }: { est: Estimate; onChange: (patch: Partial<Estimate>) => void; editable: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const { rows: clients } = useCollection(estClients);
  const { rows: allUsers } = useCollection(users);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<EstClient | null>(null);
  const blurTimer = useRef<number | undefined>(undefined);
  const nameRef = useRef<HTMLInputElement>(null);

  const q = est.customer.trim().toLowerCase();
  const saved = est.clientId ? clients.find((c) => c.id === est.clientId) : undefined;
  const matches = useMemo(
    () => (q ? clients.filter((c) => c.name.toLowerCase().includes(q)) : clients).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8),
    [clients, q],
  );
  const exact = clients.some((c) => c.name.toLowerCase() === q);
  const isNewName = !!q && !exact && !saved;

  const pick = (c: EstClient) => {
    const first = c.contacts[0];
    onChange({ customer: c.name, clientId: c.id, contact: first?.name ?? '', email: first?.email ?? '' });
    setOpen(false);
  };

  const saveDraft = async () => {
    if (!draft || !draft.name.trim()) return;
    const c = { ...draft, name: draft.name.trim() };
    if (clients.some((x) => x.id === c.id)) {
      // Editing a saved client (address, contacts): keep the contact already chosen when it still exists.
      await estClients.update(c.id, c);
      const keep = c.contacts.find((x) => x.name === est.contact);
      onChange({ customer: c.name, clientId: c.id, ...(keep ? {} : { contact: c.contacts[0]?.name ?? '', email: c.contacts[0]?.email ?? est.email }) });
    } else {
      await estClients.insert(c);
      pick(c);
    }
    setDraft(null);
    toast(c.syncDynamics === 'pending' ? t('Client enregistré — synchronisation Dynamics 365 demandée', 'Client saved — Dynamics 365 sync requested') : t('Client enregistré', 'Client saved'));
  };

  const contactOptions = saved?.contacts ?? [];
  const billSame = est.billToSame !== false;
  const address = saved ? [saved.street, [saved.city, saved.province, saved.postalCode].filter(Boolean).join(' '), saved.country].filter(Boolean) : [];
  const activeUsers = allUsers.filter((u) => u.active);
  /** Customer number shown at the top right of the cards, like the shop's quote screen. */
  const codeOf = saved?.dynamicsNo || saved?.businessNo || '';
  const editClient = () => {
    if (saved) setDraft(structuredClone(saved));
    else if (est.customer.trim()) setDraft(blankClient(est.customer.trim()));
  };
  const canEditClient = editable && (!!saved || !!est.customer.trim());
  const editBtn = (
    <button type="button" className="qh-icon" disabled={!canEditClient} aria-label={t('Modifier le client et ses contacts', 'Edit the client and its contacts')} title={t('Modifier le client et ses contacts', 'Edit the client and its contacts')} onClick={editClient}>
      <Pencil size={16} />
    </button>
  );

  return (
    <section id="client" className="est-quote-head" aria-label={t('Client et projet', 'Client & project')}>
      <fieldset disabled={!editable} className="est-fieldset">
        <div className="qh-cards">
          {/* ---- Vendu à ---- */}
          <div className="qh-card">
            <div className="qh-top">
              <span className="qh-label">{t('Vendu à', 'Sold to')}</span>
              <span className="qh-code">
                {saved ? (
                  codeOf && <span className="qh-codeno" title={t('Numéro de client', 'Client number')}>{codeOf}</span>
                ) : est.customer.trim() ? (
                  <span className="badge">{t('Client ponctuel', 'One-time client')}</span>
                ) : null}
                <button type="button" className="qh-icon" aria-label={t('Chercher un client', 'Search a client')} title={t('Chercher un client', 'Search a client')} onClick={() => { nameRef.current?.focus(); setOpen(true); }}>
                  <Search size={17} />
                </button>
              </span>
            </div>
            <div className="client-combo" style={{ position: 'relative' }}>
              <input
                ref={nameRef}
                className="qh-input qh-name"
                value={est.customer}
                placeholder={t('Tapez pour chercher ou entrer un nouveau client', 'Type to search or enter a new client')}
                aria-label={t('Client', 'Client')}
                onChange={(e) => {
                  onChange({ customer: e.target.value, clientId: undefined });
                  setOpen(true);
                }}
                onFocus={() => {
                  window.clearTimeout(blurTimer.current);
                  setOpen(true);
                }}
                onBlur={() => {
                  blurTimer.current = window.setTimeout(() => setOpen(false), 150);
                }}
                autoComplete="off"
                role="combobox"
                aria-expanded={open}
                aria-autocomplete="list"
              />
              {open && editable && (matches.length > 0 || isNewName) && (
                <div className="client-menu" role="listbox">
                  {matches.map((c) => (
                    <button key={c.id} type="button" role="option" aria-selected={c.id === est.clientId} className="client-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
                      <strong>{c.name}</strong>
                      <span className="faint small">{[c.dynamicsNo, [c.city, c.province].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || t('Aucune adresse', 'No address')}</span>
                    </button>
                  ))}
                  {isNewName && (
                    <div className="client-new">
                      <div className="small">
                        {t('« ', '“')}{est.customer.trim()}{t(' » n’est pas dans la liste.', '” is not in the list.')}
                      </div>
                      <div className="row row-wrap" style={{ gap: 8, marginTop: 6 }}>
                        <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)}>
                          {t('Utiliser une seule fois', 'Use once')}
                        </button>
                        <button type="button" className="btn btn-sm btn-primary" onMouseDown={(e) => e.preventDefault()} onClick={() => { setDraft(blankClient(est.customer.trim())); setOpen(false); }}>
                          <BookmarkPlus size={14} /> {t('Enregistrer ce client…', 'Save this client…')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="qh-address">
              {address.length ? address.map((l, i) => <div key={i}>{l}</div>) : <span className="faint">{t('Adresse non enregistrée', 'No address saved')}</span>}
            </div>
            <div className="qh-label" style={{ marginTop: 10 }}>{t('Contact', 'Contact')}</div>
            <div className="qh-contact">
              {contactOptions.length > 0 ? (
                <select
                  className="qh-input"
                  value={contactOptions.find((c) => c.name === est.contact)?.id ?? ''}
                  onChange={(e) => {
                    const c = contactOptions.find((x) => x.id === e.target.value);
                    onChange({ contact: c?.name ?? '', email: c?.email ?? est.email });
                  }}
                >
                  <option value="">—</option>
                  {contactOptions.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              ) : (
                <input className="qh-input" value={est.contact} aria-label={t('Contact', 'Contact')} onChange={(e) => onChange({ contact: e.target.value })} />
              )}
              {editBtn}
            </div>
            <input className="qh-input" style={{ marginTop: 6 }} type="email" value={est.email} placeholder={t('Courriel', 'E-mail')} aria-label={t('Courriel', 'E-mail')} onChange={(e) => onChange({ email: e.target.value })} />
          </div>

          {/* ---- Facturé à ---- */}
          <div className="qh-card">
            <div className="qh-top">
              <span className="qh-label">{t('Facturé à', 'Billed to')}</span>
              <span className="qh-code">{billSame && codeOf && <span className="qh-codeno" title={t('Numéro de client', 'Client number')}>{codeOf}</span>}</span>
            </div>
            {billSame ? (
              <>
                <div className="qh-name qh-ro">{est.customer || '—'}</div>
                <div className="qh-address">{address.map((l, i) => <div key={i}>{l}</div>)}</div>
                <div className="qh-label" style={{ marginTop: 10 }}>{t('Contact', 'Contact')}</div>
                <div className="qh-contact">
                  <div className="qh-input qh-ro-box">{est.contact || '—'}</div>
                  {editBtn}
                </div>
              </>
            ) : (
              <>
                <input className="qh-input qh-name" value={est.billToCustomer ?? ''} placeholder={t('Nom du client à facturer', 'Client to bill')} aria-label={t('Facturé à', 'Billed to')} onChange={(e) => onChange({ billToCustomer: e.target.value })} />
                <div className="qh-address" />
                <div className="qh-label" style={{ marginTop: 10 }}>{t('Contact', 'Contact')}</div>
                <input className="qh-input" value={est.billToContact ?? ''} aria-label={t('Contact', 'Contact')} onChange={(e) => onChange({ billToContact: e.target.value })} />
              </>
            )}
            <label className="qh-same" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={billSame} onChange={(e) => onChange({ billToSame: e.target.checked })} /> {t('Même que Vendu à', 'Same as Sold to')}
            </label>
          </div>

          {/* ---- Date, langue, numéro, équipe ---- */}
          <div className="qh-card qh-meta">
            <div className="qh-meta-row">
              <label>
                <span className="qh-label">{t('Date', 'Date')}</span>
                <input className="qh-input" type="datetime-local" value={toLocalInput(est.requestedAt ?? est.createdAt)} onChange={(e) => onChange({ requestedAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />
              </label>
              <label>
                <span className="qh-label">{t('Langue', 'Language')}</span>
                <select className="qh-input" value={est.language ?? 'fr'} onChange={(e) => onChange({ language: e.target.value as 'fr' | 'en' })}>
                  <option value="fr">Français</option>
                  <option value="en">English</option>
                </select>
              </label>
              <div className="qh-projno">
                <span className="qh-label qh-red">{t('Projet #', 'Project #')}</span>
                <div className="qh-num">{est.no || '—'}</div>
              </div>
            </div>
            <label>
              <span className="qh-label">{t('Estimateur', 'Estimator')}</span>
              <select className="qh-input" value={est.ownerId} onChange={(e) => onChange({ ownerId: e.target.value })}>
                {activeUsers.map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="qh-label">{t('Représentant', 'Representative')}</span>
              <select className="qh-input" value={est.representativeId ?? ''} onChange={(e) => onChange({ representativeId: e.target.value || undefined })}>
                <option value="">—</option>
                {activeUsers.map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </fieldset>

      <Modal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={draft && clients.some((x) => x.id === draft.id) ? t('Modifier le client', 'Edit client') : t('Enregistrer le client', 'Save client')}
        large
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDraft(null)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={!draft?.name.trim()} onClick={saveDraft}>{t('Enregistrer le client', 'Save client')}</button>
          </>
        }
      >
        {draft && (
          <>
            <p className="small muted" style={{ marginTop: 0 }}>
              {t('Tout est optionnel sauf le nom. Vous pouvez aussi demander de créer ce client dans Dynamics 365.', 'Everything is optional except the name. You can also ask to create this client in Dynamics 365.')}
            </p>
            <ClientForm value={draft} onChange={setDraft} />
          </>
        )}
      </Modal>
    </section>
  );
}
