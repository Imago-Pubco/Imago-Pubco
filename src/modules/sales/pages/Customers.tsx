import { Lock } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { BcCustomersList } from '../components/BcCustomersList';

/** Ventes → Clients: the Business Central customers, to look at only. Search by number or name, click a row for the card. */
export function Customers() {
  const { t } = useI18n();
  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Ventes', 'Sales')}
        title={t('Clients', 'Customers')}
        subtitle={t('Clients de Business Central — consultation seulement', 'Business Central customers — view only')}
        actions={
          <span className="badge" title={t('Imago ne peut rien modifier dans Business Central', 'Imago cannot change anything in Business Central')}>
            <Lock size={12} aria-hidden="true" /> {t('Lecture seule', 'Read only')}
          </span>
        }
      />
      <BcCustomersList autoFocus />
    </Page>
  );
}
