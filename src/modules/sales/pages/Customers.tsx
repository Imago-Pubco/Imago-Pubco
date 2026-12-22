import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { useSearchParams } from 'react-router-dom';
import { AccountsList } from '../components/AccountsList';
import { BcCustomersList } from '../components/BcCustomersList';

/**
 * Ventes → Clients: the Business Central customers. Search by number or name, click a row for the card; on the card,
 * people with the bc.push right can edit the customer and push the change to BC after a before/after preview.
 * The prospects (accounts not in BC yet) are the other tab; the review of matches has its own page (Matching).
 */
export function Customers() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tabs = [
    { key: 'bc', label: 'Business Central' },
    { key: 'accounts', label: t('Prospects', 'Prospects') },
  ];
  const tab = tabs.find((x) => x.key === params.get('tab'))?.key ?? 'bc';
  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Ventes', 'Sales')}
        title={t('Clients', 'Customers')}
        subtitle={tab === 'accounts' ? t('Entreprises qui ne sont pas encore dans Business Central', 'Companies that are not in Business Central yet') : t('Clients de Business Central — ouvrez une fiche pour la consulter ou la modifier', 'Business Central customers — open a card to view or edit it')}
      />
      <div className="tabs" role="tablist" aria-label={t('Clients', 'Customers')} style={{ marginBottom: 16 }}>
        {tabs.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={`tab ${tab === x.key ? 'active' : ''}`} onClick={() => setParams(x.key === 'bc' ? {} : { tab: x.key }, { replace: true })}>{x.label}</button>
        ))}
      </div>
      {tab === 'accounts' ? <AccountsList /> : <BcCustomersList autoFocus />}
    </Page>
  );
}
