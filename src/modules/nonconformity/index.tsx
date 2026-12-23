import { ShieldAlert } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import type { ModuleDef } from '../types';
import { NonconformityPage } from './NonconformityPage';
import './nonconformity.css';

function NonconformityRoute() {
  return (
    <RequirePermission permission="nc.access">
      <NonconformityPage />
    </RequirePermission>
  );
}

/** Non-conformité: quality reports tied to an order (C number) and a step. Lives in the sidebar's Development section. */
export const nonconformityModule: ModuleDef = {
  id: 'nonconformity',
  path: '/non-conformites',
  name: { fr: 'Non-conformité', en: 'Nonconformity' },
  tagline: { fr: 'Rapports de qualité par commande', en: 'Quality reports per order' },
  icon: ShieldAlert,
  accent: '#b91c1c',
  entryPermission: 'nc.access',
  permissions: [
    { key: 'nc.access', label: { fr: 'Consulter les non-conformités', en: 'View nonconformities' } },
    { key: 'nc.edit', label: { fr: 'Ouvrir / compléter / fermer des non-conformités', en: 'Open / complete / close nonconformities' } },
    { key: 'nc.delete', label: { fr: 'Supprimer des non-conformités', en: 'Delete nonconformities' } },
  ],
  nav: [],
  component: NonconformityRoute,
};
