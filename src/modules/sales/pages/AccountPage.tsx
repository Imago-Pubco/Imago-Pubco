import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Archive, ArchiveRestore, ArrowLeft, Pencil, Plus } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { ClientForm } from '@/modules/estimating/components/ClientForm';
import { estClients } from '@/modules/estimating/stores';
import type { EstClient } from '@/modules/estimating/types';
import { resolveAccount } from '../accounts';
import { archiveAccount } from '../accountStore';
import { AccountPanels } from '../components/AccountPanels';
import { CustomerContacts } from '../components/CustomerContacts';

/**
 * Ventes → Clients → a prospect: the same page as a customer, without Business Central. An account that has a BC number
 * opens the customer card; one merged into another opens the account kept.
 */
export function AccountPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const { rows, loading } = useCollection(estClients);
  const [edit, setEdit] = useState<EstClient | null>(null);
  const [busy, setBusy] = useState(false);
  const account = resolveAccount(new Map(rows.map((a) => [a.id, a])), id);
  const mayEdit = can('sales.edit');

  const back = <Link to="/sales/customers?tab=accounts" className="btn btn-ghost btn-sm"><ArrowLeft size={14} /> {t('Prospects', 'Prospects')}</Link>;
  if (!account) {
    return (
      <Page>
        <PageHeader eyebrow={t('Clients', 'Customers')} title={t('Compte', 'Account')} actions={back} />
        {loading ? <p className="muted">{t('Chargement…', 'Loading…')}</p> : <Empty icon={<AlertTriangle size={28} />} title={t('Compte introuvable', 'Account not found')} />}
      </Page>
    );
  }
  if (account.id !== id) return <Navigate to={`/sales/accounts/${encodeURIComponent(account.id)}`} replace />;
  if (account.dynamicsNo && can('sales.customers')) return <Navigate to={`/sales/customers/${encodeURIComponent(account.dynamicsNo)}`} replace />;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast(done);
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!edit?.name.trim()) return;
    if (await run(() => estClients.update(edit.id, { ...edit, name: edit.name.trim() }), t('Compte enregistré', 'Account saved'))) setEdit(null);
  };
  const facts: [string, string | undefined][] = [
    [t('Adresse', 'Address'), [account.street, account.city, account.province, account.postalCode, account.country].filter(Boolean).join(', ')],
    [t('No d’entreprise', 'Business no.'), account.businessNo],
    [t('Téléphone', 'Phone'), account.phone],
    [t('Courriel', 'E-mail'), account.email],
  ];

  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Clients', 'Customers')}
        title={account.name}
        subtitle={account.dynamicsNo ? `${t('Client', 'Customer')} ${account.dynamicsNo}` : t('Prospect : pas encore dans Business Central', 'Prospect: not in Business Central yet')}
        actions={
          <>
            {account.archived && <span className="badge badge-warn">{t('Archivé', 'Archived')}</span>}
            {mayEdit && !account.archived && <button className="btn btn-primary btn-sm" onClick={() => nav(`/sales/requests/new?account=${encodeURIComponent(account.id)}`)}><Plus size={14} aria-hidden="true" /> {t('Nouvelle demande', 'New request')}</button>}
            {mayEdit && !account.archived && !account.dynamicsNo && <button className="btn btn-sm" onClick={() => setEdit(account)}><Pencil size={14} aria-hidden="true" /> {t('Modifier', 'Edit')}</button>}
            {mayEdit && !account.dynamicsNo && (
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(() => archiveAccount(account.id, !account.archived), account.archived ? t('Compte rétabli', 'Account restored') : t('Compte archivé', 'Account archived'))}>
                {account.archived ? <ArchiveRestore size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />} {account.archived ? t('Rétablir', 'Restore') : t('Archiver', 'Archive')}
              </button>
            )}
            {back}
          </>
        }
      />
      {facts.some(([, v]) => v) && (
        <section className="card card-pad cu-block">
          <h3>{t('Général', 'General')}</h3>
          <dl className="cu-kv">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </section>
      )}
      <AccountPanels accountId={account.id} />
      {can('sales.customers') && (
        <CustomerContacts no="" accountId={account.id} customerName={account.name} std={{ email: account.email }} bcReadable baseLabel={t('Compte', 'Account')}
          bcContacts={account.contacts.map((c) => ({ id: c.id, displayName: c.name, email: c.email, phoneNumber: c.phone, jobTitle: c.role }))} />
      )}
      {edit && (
        <Modal open large onClose={() => setEdit(null)} title={edit.name || t('Compte', 'Account')}
          footer={<><button className="btn" onClick={() => setEdit(null)}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={busy || !edit.name.trim()} onClick={() => void save()}>{t('Enregistrer', 'Save')}</button></>}>
          <ClientForm value={edit} onChange={setEdit} showSync={false} />
        </Modal>
      )}
    </Page>
  );
}
