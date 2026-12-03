import type { CSSProperties, ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { uid } from '@/data/db';
import { useI18n } from '@/i18n';
import type { EstClient, EstContact } from '../types';

export function blankClient(name = ''): EstClient {
  return { id: uid('cli_'), name, contacts: [], syncDynamics: 'none', createdAt: new Date().toISOString() };
}

export function Field({ label, span, children, style }: { label: string; span?: 2 | 3; children: ReactNode; style?: CSSProperties }) {
  return (
    <label className={`field ${span === 2 ? 'span-2' : ''}`} style={{ ...(span === 3 ? { gridColumn: '1 / -1' } : {}), ...style }}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Everything about a client except the name is optional: address, business number, contacts. */
export function ClientForm({ value, onChange, showSync = true }: { value: EstClient; onChange: (c: EstClient) => void; showSync?: boolean }) {
  const { t } = useI18n();
  const set = (patch: Partial<EstClient>) => onChange({ ...value, ...patch });
  const setContact = (id: string, patch: Partial<EstContact>) => set({ contacts: value.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="form-grid">
        <Field label={t('Nom du client', 'Client name')} span={2}>
          <input className="input" value={value.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
        </Field>
        <Field label={t('No d’entreprise (optionnel)', 'Business no. (optional)')}>
          <input className="input" value={value.businessNo ?? ''} onChange={(e) => set({ businessNo: e.target.value })} />
        </Field>
        <Field label={t('Adresse (optionnel)', 'Address (optional)')} span={3}>
          <input className="input" value={value.street ?? ''} onChange={(e) => set({ street: e.target.value })} placeholder={t('Numéro et rue', 'Street')} />
        </Field>
        <Field label={t('Ville', 'City')}>
          <input className="input" value={value.city ?? ''} onChange={(e) => set({ city: e.target.value })} />
        </Field>
        <Field label={t('Province / État', 'Province / State')}>
          <input className="input" value={value.province ?? ''} onChange={(e) => set({ province: e.target.value })} />
        </Field>
        <Field label={t('Code postal', 'Postal code')}>
          <input className="input" value={value.postalCode ?? ''} onChange={(e) => set({ postalCode: e.target.value })} />
        </Field>
        <Field label={t('Pays', 'Country')}>
          <input className="input" value={value.country ?? ''} onChange={(e) => set({ country: e.target.value })} />
        </Field>
      </div>

      <div>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <span className="label">{t('Contacts (optionnel)', 'Contacts (optional)')}</span>
          <button type="button" className="btn btn-sm" onClick={() => set({ contacts: [...value.contacts, { id: uid('ct_'), name: '' }] })}>
            <Plus size={14} /> {t('Contact', 'Contact')}
          </button>
        </div>
        {value.contacts.length === 0 && <p className="faint small" style={{ margin: 0 }}>{t('Aucun contact.', 'No contact.')}</p>}
        {value.contacts.map((c) => (
          <div key={c.id} className="client-contact-row">
            <input className="input" placeholder={t('Nom', 'Name')} value={c.name} onChange={(e) => setContact(c.id, { name: e.target.value })} />
            <input className="input" type="email" placeholder={t('Courriel', 'E-mail')} value={c.email ?? ''} onChange={(e) => setContact(c.id, { email: e.target.value })} />
            <input className="input" placeholder={t('Téléphone', 'Phone')} value={c.phone ?? ''} onChange={(e) => setContact(c.id, { phone: e.target.value })} />
            <input className="input" placeholder={t('Titre', 'Role')} value={c.role ?? ''} onChange={(e) => setContact(c.id, { role: e.target.value })} />
            <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('Retirer', 'Remove')} onClick={() => set({ contacts: value.contacts.filter((x) => x.id !== c.id) })}>
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>

      {showSync && (
        <label className="check">
          <input type="checkbox" checked={value.syncDynamics !== 'none'} disabled={value.syncDynamics === 'synced'} onChange={(e) => set({ syncDynamics: e.target.checked ? 'pending' : 'none' })} />
          <span>
            {t('Créer aussi ce client dans Dynamics 365 (O365)', 'Also create this client in Dynamics 365 (O365)')}
            {value.syncDynamics === 'pending' && <span className="faint small"> — {t('en attente de synchronisation', 'waiting to sync')}</span>}
            {value.syncDynamics === 'synced' && <span className="faint small"> — {t('synchronisé', 'synced')} {value.dynamicsNo}</span>}
          </span>
        </label>
      )}
    </div>
  );
}
