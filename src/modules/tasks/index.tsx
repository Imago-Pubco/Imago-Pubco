import { Route, Routes } from 'react-router-dom';
import { ListChecks, SlidersHorizontal, UsersRound } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import type { ModuleDef } from '../types';
import { RulesPage } from './RulesPage';
import { TasksPage } from './TasksPage';
import { TeamPage } from './TeamPage';

/** Tasks for everybody. The project tasks (Function Fox) are the same records, seen from their project. */
export const tasksModule: ModuleDef = {
  id: 'tasks',
  path: '/tasks',
  name: { fr: 'Tâches', en: 'Tasks' },
  tagline: { fr: 'Mes tâches, celles confiées, l’équipe', en: 'My tasks, those handed over, the team' },
  icon: ListChecks,
  accent: '#c02b0a',
  permissions: [
    { key: 'tasks.team', label: { fr: 'Voir la gestion et les tâches de son service', en: 'See the management view and the tasks of one’s department' } },
    { key: 'tasks.team.all', label: { fr: 'Voir la gestion et les tâches de tous les services', en: 'See the management view and the tasks of all departments' }, description: { fr: 'À donner avec le droit précédent.', en: 'To give together with the right above.' } },
    { key: 'tasks.team.edit', label: { fr: 'Réassigner et modifier les tâches qu’on supervise', en: 'Reassign and change the tasks one supervises' } },
    { key: 'tasks.rules', label: { fr: 'Régler et activer les suivis automatiques', en: 'Set up and turn on automatic follow-ups' } },
  ],
  nav: [
    { path: '', label: { fr: 'Tâches', en: 'Tasks' }, icon: ListChecks },
    { path: 'equipe', label: { fr: 'Équipe', en: 'Team' }, icon: UsersRound, permission: 'tasks.team' },
    { path: 'regles', label: { fr: 'Règles de suivi', en: 'Follow-up rules' }, icon: SlidersHorizontal, permission: 'tasks.rules' },
  ],
  component: () => (
    <Routes>
      <Route index element={<TasksPage />} />
      <Route path="equipe" element={<RequirePermission permission={['tasks.team', 'tasks.team.all']}><TeamPage /></RequirePermission>} />
      <Route path="regles" element={<RequirePermission permission="tasks.rules"><RulesPage /></RequirePermission>} />
    </Routes>
  ),
};
