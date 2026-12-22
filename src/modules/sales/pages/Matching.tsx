import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { MatchReview } from '../components/MatchReview';

/** Ventes → Correspondances: a page of its own, so the people who confirm matches need no other right in Sales. */
export function Matching() {
  const { t } = useI18n();
  return (
    <Page wide>
      <PageHeader eyebrow={t('Ventes', 'Sales')} title={t('Correspondances', 'Matches')} subtitle={t('Rattachez les anciens dossiers au compte de leur client', 'Tie older records to their customer’s account')} />
      <MatchReview />
    </Page>
  );
}
