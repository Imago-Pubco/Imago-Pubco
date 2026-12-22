import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CalendarRange, ClipboardList, ClipboardCheck, FolderOpen, Gauge, Kanban } from 'lucide-react';
import type { ModuleDef } from '../types';
import { Board } from './pages/Board';
import { Overview } from './pages/Overview';
import { ProductionFiles } from './pages/ProductionFiles';
import { FollowUp } from './pages/FollowUp';
import { DocketPage } from './pages/DocketPage';
import { FilePage } from './pages/FilePage';
import { Planning } from './pages/Planning';
import { WorkOrderDetail } from './pages/WorkOrderDetail';
import { MyTasks, WorkOrderKpis } from './widgets';
import './workorders.css';

/** The old list page now is the overview: its links (and the status filter they carry) keep working. */
function ListRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/workorders/apercu${search}`} replace />;
}

function WorkOrdersRoutes() {
  return (
    <Routes>
      <Route index element={<Board />} />
      <Route path="dossier" element={<ProductionFiles />} />
      <Route path="dossier/:id" element={<FilePage />} />
      <Route path="dossier/:id/docket" element={<DocketPage />} />
      <Route path="suivi" element={<FollowUp />} />
      <Route path="planning" element={<Planning />} />
      <Route path="apercu" element={<Overview />} />
      <Route path="list" element={<ListRedirect />} />
      <Route path=":id" element={<WorkOrderDetail />} />
    </Routes>
  );
}

/** Production work orders: the manager plans them and delegates tasks to the team. */
export const workOrdersModule: ModuleDef = {
  id: 'workorders',
  path: '/workorders',
  name: { fr: 'Projet', en: 'Project' },
  tagline: { fr: 'Suivi de production des commandes acceptées', en: 'Production tracking for accepted orders' },
  icon: ClipboardList,
  accent: '#3f6c9e',
  entryPermission: 'workorders.access',
  permissions: [
    { key: 'workorders.access', label: { fr: 'Accéder au module', en: 'Access module' } },
    {
      key: 'workorders.manage',
      label: { fr: 'Gérer les ordres (responsable, tâches, statuts)', en: 'Manage orders (manager, tasks, status)' },
    },
    {
      key: 'workorders.work',
      label: { fr: 'Travailler sur ses tâches (statut, notes)', en: 'Work on own tasks (status, notes)' },
    },
  ],
  nav: [
    { path: 'apercu', label: { fr: 'Aperçu', en: 'Overview' }, icon: Gauge },
    { path: 'dossier', label: { fr: 'Dossier de production', en: 'Production file' }, icon: FolderOpen },
    { path: 'suivi', label: { fr: 'Liste de suivi', en: 'Follow-up list' }, icon: ClipboardCheck },
    { path: '', label: { fr: 'Tableau', en: 'Board' }, icon: Kanban },
    { path: 'planning', label: { fr: 'Planification', en: 'Planning' }, icon: CalendarRange },
  ],
  component: WorkOrdersRoutes,
  widgets: [
    {
      id: 'workorders.kpis',
      title: { fr: 'Projet', en: 'Project' },
      permission: 'workorders.access',
      size: 2,
      component: WorkOrderKpis,
    },
    {
      id: 'workorders.mytasks',
      title: { fr: 'Mes tâches', en: 'My tasks' },
      permission: 'workorders.access',
      size: 1,
      component: MyTasks,
    },
  ],
};
