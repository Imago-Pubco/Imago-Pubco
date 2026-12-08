import { Navigate, Route, Routes } from 'react-router-dom';
import { Clock, Code2, FlaskConical } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import type { ModuleDef } from '../types';
import { FollowUp } from './punch/FollowUp';
import { Calculator } from './Calculator';

function DevRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="punch-card" replace />} />
      <Route
        path="punch-card"
        element={
          <RequirePermission permission="dev.punchcard">
            <FollowUp />
          </RequirePermission>
        }
      />
      <Route path="test" element={<RedTestPage />} />
    </Routes>
  );
}

/** Test page: solid red background, used to check navigation and layout in the Development module. */
function RedTestPage() {
  return (
    <div style={{ minHeight: '70vh', background: '#d9202a', color: '#fff', borderRadius: 12, display: 'grid', placeItems: 'center', alignContent: 'center', gap: 16 }}>
      <h1 style={{ fontSize: 48, margin: 0 }}>Test</h1>
      <Calculator />
    </div>
  );
}

export const devModule: ModuleDef = {
  id: 'dev',
  path: '/dev',
  name: { fr: 'Développement', en: 'Development' },
  tagline: { fr: 'Nouveaux outils en cours de développement', en: 'New tools under development' },
  icon: Code2,
  accent: '#7c3aed',
  entryPermission: 'dev.access',
  permissions: [
    { key: 'dev.access', label: { fr: 'Accéder au module', en: 'Access module' } },
    { key: 'dev.punchcard', label: { fr: 'Punch card', en: 'Punch card' } },
  ],
  nav: [
    { path: 'punch-card', label: { fr: 'Punch card', en: 'Punch card' }, icon: Clock, permission: 'dev.punchcard' },
    { path: 'test', label: { fr: 'Test', en: 'Test' }, icon: FlaskConical },
  ],
  component: DevRoutes,
};
