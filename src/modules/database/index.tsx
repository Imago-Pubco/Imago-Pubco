import { Route, Routes } from 'react-router-dom';
import { Database } from 'lucide-react';
import type { ModuleDef } from '../types';
import { DatabasePage } from './DatabasePage';

function DatabaseRoutes() {
  return (
    <Routes>
      <Route index element={<DatabasePage />} />
    </Routes>
  );
}

/** Temporary section: consult and manage the lists used by the estimating tool (clients, project types, items, materials). */
export const databaseModule: ModuleDef = {
  id: 'database',
  path: '/database',
  name: { fr: 'Base de données', en: 'Database' },
  tagline: { fr: 'Clients, types de projets, items et matériaux', en: 'Clients, project types, items and materials' },
  icon: Database,
  accent: '#0ea5e9',
  entryPermission: 'estimating.access',
  permissions: [],
  nav: [{ path: '', label: { fr: 'Listes', en: 'Lists' }, icon: Database }],
  component: DatabaseRoutes,
};
