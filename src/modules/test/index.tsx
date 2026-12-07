import { FlaskConical } from 'lucide-react';
import { PageHeader } from '@/components/ui';
import type { ModuleDef } from '../types';

function TestPage() {
  return <PageHeader title="Test" />;
}

export const testModule: ModuleDef = {
  id: 'test',
  path: '/test',
  name: { fr: 'Test', en: 'Test' },
  tagline: { fr: '', en: '' },
  icon: FlaskConical,
  accent: '#1e6fd9',
  entryPermission: 'test.access',
  permissions: [{ key: 'test.access', label: { fr: 'Accéder à la page Test', en: 'Access the Test page' } }],
  nav: [],
  component: TestPage,
};
