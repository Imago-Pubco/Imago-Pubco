import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { AccountsList } from '../components/AccountsList';
import { MatchReview } from '../components/MatchReview';
import { BcCustomersList } from '../components/BcCustomersList';

/**
 * Ventes → Clients: the Business Central customers. Search by number or name, click a row for the card; on the card,
 * people with the bc.push right can edit the customer and push the change to BC after a before/after preview.
 * The prospects (accounts not in BC yet) and the review of records to tie to an account are the other two tabs.
 */
export function Customers() {
  const { t } = useI18n();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs = [
    { key: 'bc', label: 'Business Central' },
    { key: 'accounts', label: t('Prospects', 'Prospects') },
    ...(can('sales.accounts.match') ? [{ key: 'matches', label: t('Correspondances', 'Matches') }] : []),
  ];
  const tab = tabs.find((x) => x.key === params.get('tab'))?.key ?? 'bc';
  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Ventes', 'Sales')}
        title={t('Clients', 'Customers')}
        subtitle={tab === 'accounts' ? t('Entreprises qui ne sont pas encore dans Business Central', 'Companies that are not in Business Central yet') : tab === 'matches' ? t('Rattachez les anciens dossiers au compte de leur client', 'Tie older records to their customer’s account') : t('Clients de Business Central — ouvrez une fiche pour la consulter ou la modifier', 'Business Central customers — open a card to view or edit it')}
      />
      <div className="tabs" role="tablist" aria-label={t('Clients', 'Customers')} style={{ marginBottom: 16 }}>
        {tabs.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={`tab ${tab === x.key ? 'active' : ''}`} onClick={() => setParams(x.key === 'bc' ? {} : { tab: x.key }, { replace: true })}>{x.label}</button>
        ))}
      </div>
      {tab === 'accounts' ? <AccountsList /> : tab === 'matches' ? <MatchReview /> : <BcCustomersList autoFocus />}
    </Page>
  );
}
