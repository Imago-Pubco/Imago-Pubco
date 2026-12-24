import { Route, Routes } from 'react-router-dom';
import { ClipboardList, Users, Wrench } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import type { ModuleDef } from '../types';
import { FloorHome } from './Home';
import { JobCardPage } from './JobCard';
import { TeamPage } from './Team';
import './prodfloor.css';

function FloorRoutes() {
  return (
    <RequirePermission permission="floor.access">
      <Routes>
        <Route index element={<FloorHome />} />
        <Route path="carte/:woId/:opKey" element={<JobCardPage />} />
        <Route path="equipe" element={<RequirePermission permission="floor.supervise"><TeamPage /></RequirePermission>} />
      </Routes>
    </RequirePermission>
  );
}

/** Prod Floor: the operator's job card on a tablet or phone. Its jobs are the production files of Projet, where it writes time, waste and finished operations. */
export const prodFloorModule: ModuleDef = {
  id: 'prodfloor',
  path: '/prod-floor',
  name: { fr: 'Prod Floor', en: 'Prod Floor' },
  tagline: { fr: 'Carte de production : temps, quantités et photos', en: 'Job card: time, quantities and photos' },
  icon: Wrench,
  accent: '#0f766e',
  entryPermission: 'floor.access',
  permissions: [
    { key: 'floor.access', label: { fr: 'Utiliser Prod Floor (opérateur)', en: 'Use Prod Floor (operator)' } },
    { key: 'floor.supervise', label: { fr: 'Superviser : équipe, assignations, coûts', en: 'Supervise: team, assignments, costs' } },
  ],
  nav: [
    { path: '', label: { fr: 'Mes priorités', en: 'My priorities' }, icon: ClipboardList },
    { path: 'equipe', label: { fr: 'Équipe', en: 'Team' }, icon: Users, permission: 'floor.supervise' },
  ],
  component: FloorRoutes,
};
