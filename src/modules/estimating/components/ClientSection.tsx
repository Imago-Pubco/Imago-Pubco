import { useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, User as UserIcon } from 'lucide-react';
import { FoldButton, useFold } from './bits';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { estClients } from '../stores';
import type { EstClient, Estimate } from '../types';
import { ClientForm, Field, blankClient } from './ClientForm';

/** What the client gives us. */
export const SUPPLIED_MATERIAL: { key: string; fr: string; en: string }[] = [
  { key: 'pdf-bleed', fr: 'Fichiers PDF (1/8 po de bleed)', en: 'PDF files (1/8 in bleed)' },
  { key: 'pdf-nobleed', fr: 'Fichiers PDF (sans bleed)', en: 'PDF files (no bleed)' },
  { key: 'native', fr: 'Fichiers natifs (AI / INDD)', en: 'Native files (AI / INDD)' },
  { key: 'sample', fr: 'Maquette ou échantillon fourni', en: 'Mock-up or sample supplied' },
  { key: 'studio', fr: 'À créer par le studio', en: 'To be created by the studio' },
];

/** ISO date-time -> value of a datetime-local input (local time, to the minute). */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * Client block of an estimate. Typing searches the saved clients; a name that is not saved can be used once as it is,
 * or saved (with address, contacts and an optional Dynamics 365 sync request).
 */
export function ClientSection({ est, onChange, editable }: { est: Estimate; onChange: (patch: Partial<Estimate>) => void; editable: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const { rows: clients } = useCollection(estClients);
  const { rows: allUsers } = useCollection(users);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<EstClient | null>(null);
  const blurTimer = useRef<number | undefined>(undefined);
  /** The block can be folded; the choice is remembered on this computer. */
  const [collapsed, toggle] = useFold('client');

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
    await estClients.insert(c);
    pick(c);
    setDraft(null);
    toast(c.syncDynamics === 'pending' ? t('Client enregistré — synchronisation Dynamics 365 demandée', 'Client saved — Dynamics 365 sync requested') : t('Client enregistré', 'Client saved'));
  };

  const contactOptions = saved?.contacts ?? [];

  return (
    <section id="client" className="card est-section">
      <div className="card-head">
        <h3 className="row" style={{ gap: 8 }}>
          <FoldButton collapsed={collapsed} onClick={toggle} controls="client-body" label={t('Client et projet', 'Client & project')} />
          <span className="est-section-icon"><UserIcon size={16} /></span>
          {t('Client et projet', 'Client & project')}
          {collapsed && (est.customer.trim() || est.project.trim()) && (
            <span className="faint small" style={{ fontWeight: 400 }}>{[est.customer.trim(), est.project.trim()].filter(Boolean).join(' — ')}</span>
          )}
        </h3>
        {saved ? (
          <span className="badge badge-ok"><Check size={12} /> {t('Client enregistré', 'Saved client')}</span>
        ) : est.customer.trim() ? (
          <span className="badge">{t('Client ponctuel', 'One-time client')}</span>
        ) : null}
      </div>
      <div className="card-pad" id="client-body" style={collapsed ? { display: 'none' } : undefined}>
        <fieldset disabled={!editable} className="est-fieldset">
          <div className="form-grid">
            <div className="field span-2 client-combo" style={{ position: 'relative' }}>
              <span>{t('Client', 'Client')}</span>
              <input
                className="input"
                value={est.customer}
                placeholder={t('Tapez pour chercher ou entrer un nouveau client', 'Type to search or enter a new client')}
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
                      <span className="faint small">{[c.city, c.province].filter(Boolean).join(', ') || t('Aucune adresse', 'No address')}</span>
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
            {contactOptions.length > 0 ? (
              <Field label={t('Contact', 'Contact')}>
                <select
                  className="select"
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
              </Field>
            ) : (
              <Field label={t('Contact', 'Contact')}>
                <input className="input" value={est.contact} onChange={(e) => onChange({ contact: e.target.value })} />
              </Field>
            )}
            <Field label={t('Courriel', 'E-mail')}>
              <input className="input" type="email" value={est.email} onChange={(e) => onChange({ email: e.target.value })} />
            </Field>
            <Field label={t('Nom du projet', 'Project name')} span={2}>
              <input className="input" value={est.project} onChange={(e) => onChange({ project: e.target.value })} placeholder={t('Ex. : Coffret cadeau des fêtes', 'E.g. Holiday gift box')} />
            </Field>
            <Field label={t('Estimateur', 'Estimator')}>
              <select className="select" value={est.ownerId} onChange={(e) => onChange({ ownerId: e.target.value })}>
                {allUsers.filter((u) => u.active).map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            </Field>
            <Field label={t('Représentant', 'Representative')}>
              <select className="select" value={est.representativeId ?? ''} onChange={(e) => onChange({ representativeId: e.target.value || undefined })}>
                <option value="">—</option>
                {allUsers.filter((u) => u.active).map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            </Field>
            <Field label={t('Date et heure de la demande', 'Request date and time')}>
              <input className="input" type="datetime-local" value={toLocalInput(est.requestedAt ?? est.createdAt)} onChange={(e) => onChange({ requestedAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />
            </Field>
            <Field label={t('Date requise', 'Due date')}>
              <input className="input" type="date" value={est.dueDate} onChange={(e) => onChange({ dueDate: e.target.value })} />
            </Field>
            <Field label={t('Langue de la soumission', 'Quote language')}>
              <select className="select" value={est.language ?? 'fr'} onChange={(e) => onChange({ language: e.target.value as 'fr' | 'en' })}>
                <option value="fr">Français</option>
                <option value="en">English</option>
              </select>
            </Field>
            <Field label={t('Matériel fourni', 'Material supplied')}>
              <select className="select" value={est.suppliedMaterial ?? ''} onChange={(e) => onChange({ suppliedMaterial: e.target.value || undefined })}>
                <option value="">—</option>
                {SUPPLIED_MATERIAL.map((m) => <option key={m.key} value={m.key}>{t(m.fr, m.en)}</option>)}
              </select>
            </Field>
            <Field label={t('Description du projet', 'Project description')} span={3}>
              <textarea className="input" rows={3} value={est.projectDescription ?? ''} onChange={(e) => onChange({ projectDescription: e.target.value })} placeholder={t('Ce que le client veut : produit, usage, contraintes, échéance…', 'What the client wants: product, use, constraints, deadline…')} />
            </Field>
            <Field label={t('Notes', 'Notes')} span={3}>
              <textarea className="input" rows={3} value={est.quoteNotes ?? ''} onChange={(e) => onChange({ quoteNotes: e.target.value })} placeholder={t('Notes pour la soumission', 'Notes for the quote')} />
            </Field>
          </div>
          {saved && (saved.street || saved.city) && (
            <p className="faint small" style={{ margin: '12px 0 0' }}>
              {[saved.street, saved.city, saved.province, saved.postalCode, saved.country].filter(Boolean).join(', ')}
            </p>
          )}
        </fieldset>
      </div>

      <Modal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={t('Enregistrer le client', 'Save client')}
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
