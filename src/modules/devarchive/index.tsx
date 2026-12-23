import { Archive } from 'lucide-react';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { useI18n } from '@/i18n';
import type { ModuleDef } from '../types';

/** Where the development pages and tools that are no longer in use are kept, out of the Développement section. */
function DevArchivePage() {
  const { t } = useI18n();
  return (
    <Page>
      <PageHeader
        eyebrow={t('Archive', 'Archive')}
        title={t('Archive développement', 'Development archive')}
        subtitle={t('Les pages et outils de développement qu’on n’utilise plus, gardés ici pour référence.', 'Development pages and tools that are no longer used, kept here for reference.')}
      />
      <div className="card">
        <Empty icon={<Archive size={36} />} title={t('Rien d’archivé pour l’instant', 'Nothing archived yet')} />
      </div>
    </Page>
  );
}

export const devArchiveModule: ModuleDef = {
  id: 'devarchive',
  path: '/archive-dev',
  name: { fr: 'Archive développement', en: 'Development archive' },
  tagline: { fr: 'Pages et outils de développement archivés', en: 'Archived development pages and tools' },
  icon: Archive,
  accent: '#7a8394',
  entryPermission: 'devarchive.access',
  permissions: [{ key: 'devarchive.access', label: { fr: 'Archive développement', en: 'Development archive' } }],
  nav: [],
  component: DevArchivePage,
};
