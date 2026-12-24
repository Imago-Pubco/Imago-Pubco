import { ClipboardList } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import type { ModuleDef } from '../types';
import { RegisterKpis, RegisterPage } from './RegisterPage';

function RegistrePage() {
  return (
    <RequirePermission permission="registre.access">
      <RegisterPage />
    </RequirePermission>
  );
}

/** Registre Expéditions: the log of every shipment leaving the plant. Shown inside Expédition's submenu. */
export const registreModule: ModuleDef = {
  id: 'registre',
  parent: 'shipping',
  path: '/registre-expeditions',
  name: { fr: 'Registre Expéditions', en: 'Shipment register' },
  tagline: { fr: 'Journal des expéditions', en: 'Shipment log' },
  icon: ClipboardList,
  accent: '#0f766e',
  entryPermission: 'registre.access',
  permissions: [
    { key: 'registre.access', label: { fr: 'Consulter le registre', en: 'View the register' } },
    { key: 'registre.edit', label: { fr: 'Ajouter / modifier des expéditions', en: 'Add / edit shipments' } },
  ],
  nav: [],
  component: RegistrePage,
  widgets: [{ id: 'registre.kpis', title: { fr: 'Registre Expéditions', en: 'Shipment register' }, permission: 'registre.access', size: 2, component: RegisterKpis }],
};
