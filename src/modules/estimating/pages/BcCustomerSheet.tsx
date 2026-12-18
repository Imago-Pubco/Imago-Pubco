import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Lock } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { CustomerDashboard } from '@/modules/sales/components/CustomerDashboard';
import { getCustomer } from '@/modules/sales/customers';
import type { CustomerCard } from '@/modules/sales/customerTypes';
import '@/modules/sales/sales.css';

const str = (v: unknown) => (v === undefined || v === null || v === '' ? '' : String(v));

/** A Business Central customer, as a dashboard: sales by month, credit, receivables aging, next due dates. Read only. */
export function BcCustomerSheet({ no, name, onClose }: { no: string; name: string; onClose: () => void }) {
  const { t } = useI18n();
  const [card, setCard] = useState<CustomerCard | null | undefined>(undefined);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    setCard(undefined);
    setErr('');
    getCustomer(no).then((c) => live && setCard(c), (e) => live && setErr(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [no]);

  const std = card?.standard.data ?? {};
  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  const blocked = str(std.blocked);
  const facts: [string, string][] = card
    ? ([
        [t('Courriel', 'Email'), str(std.email)],
        [t('Téléphone', 'Phone'), str(std.phoneNumber)],
        [t('Ville', 'City'), [str(std.city), str(std.state)].filter(Boolean).join(', ')],
        [t('Conditions de paiement', 'Payment terms'), str(card.paymentTerms.data?.displayName ?? card.paymentTerms.data?.code)],
        [t('Devise', 'Currency'), str(card.currency.data?.code) || 'CAD'],
      ] as [string, string][]).filter(([, v]) => v)
    : [];

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={`${no} — ${name}`}
      headerActions={<Link to={`/sales/customers/${encodeURIComponent(no)}`} className="btn btn-sm btn-ghost"><ExternalLink size={14} aria-hidden="true" /> {t('Fiche complète', 'Full card')}</Link>}
      footer={<button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>}
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        <Lock size={12} aria-hidden="true" /> {t('Lecture seule : tout vient de Business Central, rien n’y est écrit.', 'Read-only: everything comes from Business Central, nothing is written to it.')}
        {blocked && <span className="badge badge-warn" style={{ marginLeft: 8 }}>{t('Bloqué', 'Blocked')} : {blocked}</span>}
      </p>
      {err && <div className="card card-pad" role="alert">{err}</div>}
      {card === undefined && !err && <p className="muted">{t('Chargement…', 'Loading…')}</p>}
      {card === null && <p className="muted">{t('Client introuvable.', 'Customer not found.')}</p>}
      {card && (
        <>
          {facts.length > 0 && (
            <dl className="bc-facts">
              {facts.map(([k, v]) => <div key={k} className="bc-fact"><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          )}
          <CustomerDashboard
            no={no}
            card={card}
            creditLimit={num(std.creditLimit) ?? num(card.financial.data?.creditLimit)}
            balance={num(std.balanceDue) ?? num(card.financial.data?.balance)}
          />
        </>
      )}
    </Modal>
  );
}
