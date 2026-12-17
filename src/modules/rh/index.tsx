import { Navigate, Route, Routes } from 'react-router-dom';
import { LayoutDashboard, UsersRound } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import type { ModuleDef } from '../types';
import { COMPLIANCE_SEGMENT, ComplianceRoutes, complianceNav, compliancePermissions, complianceWidgets } from '../compliance';
import { HrDashboard } from './pages/HrDashboard';
import { Employees } from './pages/Employees';

/** Module landing: opens the first section the user can see. */
function RhHome() {
  const { t } = useI18n();
  const { can } = useAuth();
  if (can('rh.employees')) return <Navigate to="tableau-de-bord" replace />;
  if (can('compliance.access')) return <Navigate to={COMPLIANCE_SEGMENT} replace />;
  return (
    <Page>
      <PageHeader title={t('Ressources humaines', 'Human resources')} />
      <div className="card">
        <Empty icon={<UsersRound size={36} />} title={t('Aucune section disponible', 'No section available')}>
          {t('Demandez l’accès à une section à un administrateur.', 'Ask an administrator for access to a section.')}
        </Empty>
      </div>
    </Page>
  );
}

/** Without the right, the page says so instead of showing an empty dashboard. */
function NeedsRight({ children }: { children: React.ReactNode }) {
  const { can } = useAuth();
  return can('rh.employees') ? <>{children}</> : <Navigate to="/rh" replace />;
}

function RhRoutes() {
  return (
    <Routes>
      <Route index element={<RhHome />} />
      <Route path="tableau-de-bord" element={<NeedsRight><HrDashboard /></NeedsRight>} />
      <Route path="employes" element={<NeedsRight><Employees /></NeedsRight>} />
      <Route path={`${COMPLIANCE_SEGMENT}/*`} element={<ComplianceRoutes />} />
    </Routes>
  );
}

export const rhModule: ModuleDef = {
  id: 'rh',
  path: '/rh',
  name: { fr: 'RH', en: 'HR' },
  tagline: { fr: 'Ressources humaines et conformité', en: 'Human resources and compliance' },
  icon: UsersRound,
  accent: '#d6336c',
  entryPermission: 'rh.access',
  permissions: [
    { key: 'rh.access', label: { fr: 'Accéder au module', en: 'Access module' } },
    {
      key: 'rh.employees',
      label: { fr: 'Employés : consulter les fiches et le tableau de bord RH', en: 'Employees: view the records and the HR dashboard' },
      description: { fr: 'Donne accès aux données personnelles et aux salaires.', en: 'Gives access to personal data and salaries.' },
    },
    { key: 'rh.employees.edit', label: { fr: 'Employés : ajouter, modifier, importer, supprimer', en: 'Employees: add, edit, import, delete' } },
    ...compliancePermissions,
  ],
  nav: [
    { path: 'tableau-de-bord', label: { fr: 'Tableau de bord RH', en: 'HR dashboard' }, icon: LayoutDashboard, permission: 'rh.employees' },
    { path: 'employes', label: { fr: 'Employés', en: 'Employees' }, icon: UsersRound, permission: 'rh.employees' },
    complianceNav,
  ],
  component: RhRoutes,
  widgets: complianceWidgets,
};
