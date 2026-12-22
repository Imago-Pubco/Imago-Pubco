import { useRef, useState } from 'react';
import { BookmarkPlus, Pencil, RefreshCw, Search } from 'lucide-react';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { resolveAccount } from '@/modules/sales/accounts';
import { estClients } from '../stores';
import type { EstClient, Estimate } from '../types';
import { ClientForm, blankClient } from './ClientForm';
import { ClientPicker } from './ClientPicker';
import { importBcClient } from '../bcClients';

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
  const { rows: allClients } = useCollection(estClients);
  const clients = allClients.filter((c) => !c.archived);
  const { rows: allUsers } = useCollection(users);
  const [draft, setDraft] = useState<EstClient | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const q = est.customer.trim().toLowerCase();
  // A client merged into another since: the one kept.
  const saved = resolveAccount(new Map(allClients.map((c) => [c.id, c])), est.clientId);
  const exact = clients.some((c) => c.name.toLowerCase() === q);
  const isNewName = !!q && !exact && !saved;

  const pick = (c: EstClient) => {
    const first = c.contacts[0];
    onChange({ customer: c.name, clientId: c.id, contact: first?.name ?? '', email: first?.email ?? c.email ?? '' });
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

  const billed = est.billToClientId ? clients.find((c) => c.id === est.billToClientId) : undefined;
  const billedAddress = billed ? [billed.street, [billed.city, billed.province, billed.postalCode].filter(Boolean).join(' '), billed.country].filter(Boolean) : [];
  /** Reads the BC card again: address, contacts and terms follow Business Central. */
  const refreshFromBc = async () => {
    if (!saved?.dynamicsNo || refreshing) return;
    setRefreshing(true);
    try {
      const c = await importBcClient({ number: saved.dynamicsNo, name: saved.name }, clients);
      const keep = c.contacts.find((x) => x.name === est.contact);
      onChange({ customer: c.name, ...(keep ? {} : { contact: c.contacts[0]?.name ?? est.contact, email: c.contacts[0]?.email ?? est.email }) });
      toast(t('Fiche mise à jour depuis Business Central', 'Card refreshed from Business Central'));
    } catch {
      toast(t('Business Central ne répond pas.', 'Business Central is not answering.'), 'err');
    } finally {
      setRefreshing(false);
    }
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
                <button type="button" className="qh-icon" aria-label={t('Chercher un client', 'Search a client')} title={t('Chercher un client', 'Search a client')} onClick={() => { nameRef.current?.focus(); }}>
                  <Search size={17} />
                </button>
              </span>
            </div>
            <ClientPicker
              inputRef={nameRef}
              value={est.customer}
              selectedId={est.clientId}
              editable={editable}
              placeholder={t('Tapez pour chercher ou entrer un nouveau client', 'Type to search or enter a new client')}
              ariaLabel={t('Client', 'Client')}
              onText={(v) => onChange({ customer: v, clientId: undefined })}
              onPick={pick}
              footer={(close) =>
                isNewName ? (
                  <div className="client-new">
                    <div className="small">
                      {t('« ', '“')}{est.customer.trim()}{t(' » n’est pas dans la liste.', '” is not in the list.')}
                    </div>
                    <div className="row row-wrap" style={{ gap: 8, marginTop: 6 }}>
                      <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={close}>
                        {t('Utiliser une seule fois', 'Use once')}
                      </button>
                      <button type="button" className="btn btn-sm btn-primary" onMouseDown={(e) => e.preventDefault()} onClick={() => { setDraft(blankClient(est.customer.trim())); close(); }}>
                        <BookmarkPlus size={14} /> {t('Enregistrer ce client…', 'Save this client…')}
                      </button>
                    </div>
                  </div>
                ) : null
              }
            />
            <div className="qh-address">
              {address.length ? address.map((l, i) => <div key={i}>{l}</div>) : <span className="faint">{t('Adresse non enregistrée', 'No address saved')}</span>}
            </div>
            {saved?.dynamicsNo && (
              <div className="qh-bc" title={t('Copie de la fiche Business Central', 'Copy of the Business Central card')}>
                <span className="qh-bc-tag">BC</span>
                {[saved.paymentTerms, saved.currency, saved.salesperson && `${t('Représentant', 'Rep')} ${saved.salesperson}`, saved.phone].filter(Boolean).map((x) => (
                  <span key={x} className="qh-bc-chip">{x}</span>
                ))}
                {editable && (
                  <button type="button" className="qh-icon" disabled={refreshing} aria-label={t('Actualiser depuis Business Central', 'Refresh from Business Central')} title={t('Actualiser depuis Business Central', 'Refresh from Business Central')} onClick={() => void refreshFromBc()}>
                    <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
                  </button>
                )}
              </div>
            )}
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
                <ClientPicker
                  value={est.billToCustomer ?? ''}
                  selectedId={est.billToClientId}
                  editable={editable}
                  placeholder={t('Chercher le client à facturer', 'Search the client to bill')}
                  ariaLabel={t('Facturé à', 'Billed to')}
                  onText={(v) => onChange({ billToCustomer: v, billToClientId: undefined })}
                  onPick={(c) => onChange({ billToCustomer: c.name, billToClientId: c.id, billToContact: c.contacts[0]?.name ?? '' })}
                />
                <div className="qh-address">{billedAddress.map((l, i) => <div key={i}>{l}</div>)}</div>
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
