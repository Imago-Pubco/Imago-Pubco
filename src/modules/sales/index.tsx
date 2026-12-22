import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { GitMerge, Handshake, ClipboardList, Globe, KanbanSquare, PackageOpen, Plus, Route as RouteIcon, ScanSearch, UserPlus, Users } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import type { ModuleDef } from '../types';
import { Tracker } from './pages/Tracker';
import { RequestList } from './pages/RequestList';
import { RequestRedirect } from './pages/RequestDetail';
import { NewRequest } from './pages/NewRequest';
import { PublicForm } from './pages/PublicForm';
import { Customers } from './pages/Customers';
import { CustomerCard } from './pages/CustomerCard';
import { Pipeline } from './pages/Pipeline';
import { Matching } from './pages/Matching';
import { AccountPage } from './pages/AccountPage';
import { QuoteCheck } from './pages/QuoteCheck';
import { Leads } from './pages/Leads';
import { Orders } from './pages/Orders';
import { OrderCard } from './pages/OrderCard';
import { SalesBlockedWidget, SalesKpis } from './components/Widgets';
import './sales.css';

/** Someone who only confirms matches (Accounting, for example) lands on that page and sees nothing else of Sales. */
function Home() {
  const { can } = useAuth();
  return can('sales.access') || !can('sales.accounts.match') ? <RequirePermission permission="sales.access"><Tracker /></RequirePermission> : <Navigate to="/sales/matching" replace />;
}

function SalesRoutes() {
  return (
    <div className="sl-root">
      <Routes>
        <Route index element={<Home />} />
        <Route path="pipeline" element={<RequirePermission permission="sales.access"><Pipeline /></RequirePermission>} />
        <Route path="matching" element={<RequirePermission permission="sales.accounts.match"><Matching /></RequirePermission>} />
        <Route path="requests" element={<RequirePermission permission="sales.access"><RequestList /></RequirePermission>} />
        <Route path="requests/new" element={<RequirePermission permission="sales.edit"><NewRequest /></RequirePermission>} />
        <Route path="requests/:id" element={<RequestRedirect />} />
        <Route path="customers" element={<RequirePermission permission="sales.customers"><Customers /></RequirePermission>} />
        <Route path="orders" element={<RequirePermission permission="sales.orders"><Orders /></RequirePermission>} />
        <Route path="orders/:no" element={<RequirePermission permission="sales.orders"><OrderCard /></RequirePermission>} />
        <Route path="leads" element={<RequirePermission permission="sales.leads"><Leads /></RequirePermission>} />
        <Route path="customers/:no" element={<RequirePermission permission="sales.customers"><CustomerCard /></RequirePermission>} />
        <Route path="accounts/:id" element={<RequirePermission permission="sales.access"><AccountPage /></RequirePermission>} />
        <Route path="quote-check" element={<RequirePermission permission="sales.settings"><QuoteCheck /></RequirePermission>} />
        <Route path="form" element={<RequirePermission permission="sales.settings"><PublicForm /></RequirePermission>} />
        <Route path="*" element={<Navigate to="/sales" replace />} />
      </Routes>
    </div>
  );
}

/** Sales: the circuit every customer request follows, from the first e-mail to production. Vermilion. */
export const salesModule: ModuleDef = {
  id: 'sales',
  path: '/sales',
  name: { fr: 'Ventes', en: 'Sales' },
  tagline: { fr: 'Du client à la production', en: 'From customer to production' },
  icon: Handshake,
  accent: '#c2410c',
  entryPermission: ['sales.access', 'sales.accounts.match'],
  permissions: [
    { key: 'sales.access', label: { fr: 'Accéder au module', en: 'Access module' } },
    { key: 'sales.edit', label: { fr: 'Créer et modifier les demandes, notes et blocages', en: 'Create and edit requests, notes and blockers' } },
    { key: 'sales.send', label: { fr: 'Envoyer les soumissions et passer en production', en: 'Send quotes and move to production' } },
    { key: 'sales.opportunities.edit', label: { fr: 'Pipeline : créer, classer et déplacer les opportunités', en: 'Pipeline: create, classify and move opportunities' } },
    { key: 'sales.amounts.view', label: { fr: 'Pipeline : voir les montants de ses opportunités', en: 'Pipeline: view the amounts of one’s own opportunities' } },
    { key: 'sales.forecast.all', label: { fr: 'Pipeline : voir les montants de tous les représentants', en: 'Pipeline: view the amounts of all representatives' } },
    { key: 'sales.costs.view', label: { fr: 'Pipeline : voir les coûts, profits et marges', en: 'Pipeline: view costs, profits and margins' } },
    { key: 'sales.opportunities.settings', label: { fr: 'Pipeline : taux de change, probabilités et classement initial', en: 'Pipeline: exchange rate, probabilities and first sorting' } },
    { key: 'sales.studio', label: { fr: 'Travail du studio (croquis, découpes)', en: 'Studio work (sketches, dielines)' } },
    { key: 'sales.settings', label: { fr: 'Formulaire public et boîte courriel', en: 'Public form and mailbox' } },
    { key: 'sales.customers', label: { fr: 'Consulter les clients de Business Central', en: 'View Business Central customers' } },
    { key: 'sales.orders', label: { fr: 'Consulter les commandes de Business Central', en: 'View Business Central sales orders' } },
    { key: 'sales.reps', label: { fr: 'Gérer la liste des représentants Pubco', en: 'Manage the list of Pubco representatives' } },
    { key: 'sales.customers.contacts', label: { fr: 'Ajouter des contacts aux clients (HubSpot, fichier)', en: 'Add contacts to customers (HubSpot, file)' } },
    { key: 'sales.accounts.match', label: { fr: 'Confirmer les correspondances et fusionner les comptes', en: 'Confirm matches and merge accounts' } },
    { key: 'sales.leads', label: { fr: 'Consulter les leads HubSpot', en: 'View HubSpot leads' } },
    { key: 'sales.leads.import', label: { fr: 'Importer les contacts de HubSpot (lecture seule dans HubSpot)', en: 'Import contacts from HubSpot (read only in HubSpot)' } },
  ],
  nav: [
    { path: '', label: { fr: 'Suivi', en: 'Tracker' }, icon: RouteIcon, permission: 'sales.access' },
    { path: 'pipeline', label: { fr: 'Pipeline', en: 'Pipeline' }, icon: KanbanSquare, permission: 'sales.access' },
    { path: 'requests', label: { fr: 'Demandes', en: 'Requests' }, icon: ClipboardList, permission: 'sales.access' },
    { path: 'customers', label: { fr: 'Clients', en: 'Customers' }, icon: Users, permission: 'sales.customers' },
    { path: 'matching', label: { fr: 'Correspondances', en: 'Matches' }, icon: GitMerge, permission: 'sales.accounts.match' },
    { path: 'orders', label: { fr: 'Commandes', en: 'Orders' }, icon: PackageOpen, permission: 'sales.orders' },
    { path: 'leads', label: { fr: 'Leads', en: 'Leads' }, icon: UserPlus, permission: 'sales.leads' },
    { path: 'requests/new', label: { fr: 'Nouvelle demande', en: 'New request' }, icon: Plus, permission: 'sales.edit' },
    { path: 'quote-check', label: { fr: 'Vérification des prix', en: 'Price check' }, icon: ScanSearch, permission: 'sales.settings' },
    { path: 'form', label: { fr: 'Formulaire public', en: 'Public form' }, icon: Globe, permission: 'sales.settings' },
  ],
  component: SalesRoutes,
  widgets: [
    { id: 'sales.kpis', title: { fr: 'Ventes', en: 'Sales' }, permission: 'sales.access', size: 2, component: SalesKpis },
    { id: 'sales.blocked', title: { fr: 'Demandes bloquées', en: 'Blocked requests' }, permission: 'sales.access', size: 1, component: SalesBlockedWidget },
  ],
};
