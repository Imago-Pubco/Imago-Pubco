import { Route, Routes } from 'react-router-dom';
import { BadgeDollarSign, Building2, ClipboardList, FileCheck2, FileSearch, FileText, LayoutDashboard, PackageSearch, ShoppingCart, Truck } from 'lucide-react';
import type { ModuleDef } from '../types';
import { Orders, PurchasingOverview, Requisitions } from './pages';
import { Replenishment } from './Replenishment';
import { Suppliers } from './Suppliers';
import { Receiving } from './Receiving';
import { Rfqs } from './Rfqs';
import { Invoices } from './Invoices';
import { NegotiatedPrices } from './NegotiatedPrices';

function PurchasingRoutes() {
  return (
    <Routes>
      <Route index element={<PurchasingOverview />} />
      <Route path="requisitions" element={<Requisitions />} />
      <Route path="orders" element={<Orders />} />
      <Route path="replenishment" element={<Replenishment />} />
      <Route path="receiving" element={<Receiving />} />
      <Route path="rfqs" element={<Rfqs />} />
      <Route path="suppliers" element={<Suppliers />} />
      <Route path="invoices" element={<Invoices />} />
      <Route path="prices" element={<NegotiatedPrices />} />
    </Routes>
  );
}

/** Purchasing and requisitions: the request, its approval, then the supplier order. */
export const purchasingModule: ModuleDef = {
  id: 'purchasing',
  path: '/purchasing',
  name: { fr: 'Achats et réquisitions', en: 'Purchasing & requisitions' },
  tagline: { fr: 'Demandes d’achat et commandes fournisseurs', en: 'Purchase requests and supplier orders' },
  icon: ShoppingCart,
  accent: '#b45309',
  entryPermission: 'purchasing.access',
  permissions: [
    { key: 'purchasing.access', label: { fr: 'Accéder au module', en: 'Access module' } },
    { key: 'purchasing.requisition', label: { fr: 'Créer des réquisitions', en: 'Create requisitions' } },
    { key: 'purchasing.approve', label: { fr: 'Approuver ou refuser les réquisitions', en: 'Approve or reject requisitions' } },
    { key: 'purchasing.order', label: { fr: 'Créer et suivre les commandes d’achat', en: 'Create and track purchase orders' } },
  ],
  nav: [
    { path: '', label: { fr: 'Aperçu', en: 'Overview' }, icon: LayoutDashboard },
    { path: 'requisitions', label: { fr: 'Réquisitions', en: 'Requisitions' }, icon: ClipboardList },
    { path: 'orders', label: { fr: 'Commandes d’achat', en: 'Purchase orders' }, icon: FileText },
    { path: 'replenishment', label: { fr: 'Réapprovisionnement', en: 'Replenishment' }, icon: PackageSearch },
    { path: 'receiving', label: { fr: 'Réceptions et retards', en: 'Receiving & late' }, icon: Truck },
    { path: 'rfqs', label: { fr: 'Demandes de prix', en: 'Quotations' }, icon: FileSearch },
    { path: 'suppliers', label: { fr: 'Fournisseurs', en: 'Suppliers' }, icon: Building2 },
    { path: 'invoices', label: { fr: 'Factures', en: 'Invoices' }, icon: FileCheck2 },
    { path: 'prices', label: { fr: 'Prix négociés', en: 'Negotiated prices' }, icon: BadgeDollarSign },
  ],
  component: PurchasingRoutes,
};
