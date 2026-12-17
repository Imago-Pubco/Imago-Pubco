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
      label: { fr: 'RH niveau 1 — Consulter les employés et le tableau de bord RH (salaires masqués)', en: 'HR level 1 — View employees and the HR dashboard (salaries hidden)' },
      description: { fr: 'Fiches, âges, ancienneté, départs. Les salaires restent ombragés : le serveur ne les envoie pas.', en: 'Records, ages, years of service, departures. Salaries stay shaded: the server does not send them.' },
    },
    {
      key: 'rh.employees.salary',
      label: { fr: 'RH niveau 2 — Voir les salaires (fiches, liste, tableau de bord)', en: 'HR level 2 — See salaries (records, list, dashboard)' },
      description: { fr: 'S’ajoute au niveau 1. Avec le niveau 3, permet aussi de saisir et modifier les salaires.', en: 'Adds to level 1. With level 3, also lets you enter and change salaries.' },
    },
    {
      key: 'rh.employees.edit',
      label: { fr: 'RH niveau 3 — Ajouter, modifier, importer et supprimer des employés', en: 'HR level 3 — Add, edit, import and delete employees' },
      description: { fr: 'Sans le niveau 2, la personne modifie les fiches sans voir ni changer les salaires.', en: 'Without level 2, the person edits records without seeing or changing salaries.' },
    },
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
