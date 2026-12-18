import { Route, Routes } from 'react-router-dom';
import { Landmark, LayoutDashboard } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { useI18n } from '@/i18n';
import type { ModuleDef } from '../types';

/**
 * Comptabilité (nouveau module, reconstruit à partir de zéro). L'ancien module est archivé: voir `../accounting`
 * (id `accounting`, section Archive du menu). Rien ici n'en dépend et rien n'en est repris.
 */

/** Tableau de bord: première page du module. Volontairement vide pour l'instant. */
function Dashboard() {
  const { t } = useI18n();
  return (
    <Page>
      <PageHeader eyebrow={t('Comptabilité', 'Accounting')} title={t('Tableau de bord', 'Dashboard')} />
    </Page>
  );
}

function ComptaRoutes() {
  return (
    <RequirePermission permission="compta.access">
      <Routes>
        <Route index element={<Dashboard />} />
      </Routes>
    </RequirePermission>
  );
}

export const comptaModule: ModuleDef = {
  id: 'compta',
  path: '/compta',
  name: { fr: 'Comptabilité', en: 'Accounting' },
  tagline: { fr: 'Nouveau module de comptabilité', en: 'New accounting module' },
  icon: Landmark,
  accent: '#0f766e',
  entryPermission: 'compta.access',
  permissions: [{ key: 'compta.access', label: { fr: 'Accéder au module Comptabilité', en: 'Access the Accounting module' } }],
  nav: [{ path: '', label: { fr: 'Tableau de bord', en: 'Dashboard' }, icon: LayoutDashboard }],
  flat: true, // the section is already called Comptabilité: one plain "Tableau de bord" row for now
  component: ComptaRoutes,
};
