import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { VendorDashboard, type VendorCardData } from '../components/VendorDashboard';
import '@/modules/sales/sales.css';

const str = (v: unknown) => (v === undefined || v === null || v === '' ? '' : String(v));

/** A Business Central vendor, as a dashboard: purchases by month, what we owe, open orders and late deliveries. Read only. */
export function BcVendorSheet({ no, name, onClose }: { no: string; name: string; onClose: () => void }) {
  const { t, fmtMoney } = useI18n();
  const [data, setData] = useState<VendorCardData | null | undefined>(undefined);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    setData(undefined);
    setErr('');
    api<VendorCardData>(`/bc/vendors/${encodeURIComponent(no)}`)
      .then((r) => live && setData(r))
      .catch((e: Error) => live && (/not found/i.test(e.message) ? setData(null) : setErr(e.message)));
    return () => { live = false; };
  }, [no]);

  const v = data?.vendor ?? {};
  const blocked = str(v.blocked);
  const facts: [string, string][] = data
    ? ([
        [t('Courriel', 'Email'), str(v.email)],
        [t('Téléphone', 'Phone'), str(v.phoneNumber)],
        [t('Ville', 'City'), [str(v.city), str(v.state)].filter(Boolean).join(', ')],
        [t('Conditions de paiement', 'Payment terms'), data.paymentTerms ? data.paymentTerms.name || data.paymentTerms.code : ''],
        [t('Devise', 'Currency'), str(v.currencyCode) || 'CAD'],
        [t('N° de taxe', 'Tax no.'), str(v.taxRegistrationNumber)],
        [t('Solde BC', 'BC balance'), typeof v.balance === 'number' ? fmtMoney(v.balance) : ''],
      ] as [string, string][]).filter(([, x]) => x)
    : [];

  return (
    <Modal open onClose={onClose} wide title={`${no} — ${name}`} footer={<button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>}>
      <p className="small muted" style={{ marginTop: 0 }}>
        <Lock size={12} aria-hidden="true" /> {t('Lecture seule : tout vient de Business Central, rien n’y est écrit.', 'Read-only: everything comes from Business Central, nothing is written to it.')}
        {blocked && <span className="badge badge-warn" style={{ marginLeft: 8 }}>{t('Bloqué', 'Blocked')} : {blocked}</span>}
      </p>
      {err && <div className="card card-pad" role="alert">{err}</div>}
      {data === undefined && !err && <p className="muted">{t('Chargement…', 'Loading…')}</p>}
      {data === null && <p className="muted">{t('Fournisseur introuvable.', 'Vendor not found.')}</p>}
      {data && (
        <>
          {facts.length > 0 && <dl className="bc-facts">{facts.map(([k, x]) => <div key={k} className="bc-fact"><dt>{k}</dt><dd>{x}</dd></div>)}</dl>}
          <VendorDashboard data={data} />
        </>
      )}
    </Modal>
  );
}
