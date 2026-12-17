import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { BcCustomersList } from '../components/BcCustomersList';

/**
 * Ventes → Clients: the Business Central customers. Search by number or name, click a row for the card; on the card,
 * people with the bc.push right can edit the customer and push the change to BC after a before/after preview.
 */
export function Customers() {
  const { t } = useI18n();
  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Ventes', 'Sales')}
        title={t('Clients', 'Customers')}
        subtitle={t('Clients de Business Central — ouvrez une fiche pour la consulter ou la modifier', 'Business Central customers — open a card to view or edit it')}
      />
      <BcCustomersList autoFocus />
    </Page>
  );
}
