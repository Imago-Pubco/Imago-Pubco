import { Clock, FlaskConical } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import type { ModuleDef } from '../types';
import { FollowUp } from './punch/FollowUp';
import { TestPage } from './test/TestPage';

function PunchCardPage() {
  return (
    <RequirePermission permission="dev.punchcard">
      <FollowUp />
    </RequirePermission>
  );
}

/** Punch card: its own page in the sidebar's Development section (not a sub-page of another module). */
export const punchCardModule: ModuleDef = {
  id: 'punchcard',
  path: '/punch-card',
  name: { fr: 'Punch card', en: 'Punch card' },
  tagline: { fr: 'Pointage des employés', en: 'Employee time clock' },
  icon: Clock,
  accent: '#7c3aed',
  entryPermission: 'dev.punchcard',
  permissions: [{ key: 'dev.punchcard', label: { fr: 'Punch card', en: 'Punch card' } }],
  nav: [],
  component: PunchCardPage,
};

/** Test: a scratch page in the sidebar's Development section (currently a calculator on a red background). */
export const devTestModule: ModuleDef = {
  id: 'devtest',
  path: '/dev-test',
  name: { fr: 'Test', en: 'Test' },
  tagline: { fr: 'Page de test', en: 'Test page' },
  icon: FlaskConical,
  accent: '#d32f2f',
  permissions: [],
  nav: [],
  component: TestPage,
};
