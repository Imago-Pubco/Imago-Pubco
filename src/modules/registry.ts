/**
 * Module registry — the single place where modules are plugged into Imago.
 * To add a module: create src/modules/<name>/index.tsx exporting a ModuleDef, then add it here
 * and give it a sidebar section in src/layout/menuDefaults.ts.
 */
import type { ModuleDef, NavItem } from './types';
import { accountingModule } from './accounting';
import { comptaModule } from './compta';
import { shippingModule } from './shipping';
import { estimatingModule } from './estimating';
import { purchasingModule } from './purchasing';
import { salesModule } from './sales';
import { workOrdersModule } from './workorders';
import { itModule } from './it';
import { rhModule } from './rh';
import { o365Module } from './o365';
import { alignModule } from './align';
import { toolsModule } from './tools';
import { pmModule } from './tools/pm';
import { adminModule } from './admin';
import { punchCardModule } from './dev';
import { registreModule } from './registre';
import { nonconformityModule } from './nonconformity';
import { prodFloorModule } from './prodfloor';
import { bcTestModule } from './bctest';
import { devArchiveModule } from './devarchive';
import { sandboxModule } from './sandbox';
import { databaseModule } from './database';
import { tasksModule } from './tasks';
import { API_MODE } from '@/data/db';

export const modules: ModuleDef[] = [
  // Tasks belong to people on a server: nothing to show in the browser demo.
  ...(API_MODE ? [tasksModule] : []),
  alignModule, o365Module, rhModule, comptaModule, accountingModule, salesModule, estimatingModule, purchasingModule, databaseModule, workOrdersModule, shippingModule, pmModule, punchCardModule, registreModule, nonconformityModule, prodFloorModule, bcTestModule, devArchiveModule, toolsModule, itModule, sandboxModule, adminModule];

export function canAccessModule(module: ModuleDef, can: (permission: string) => boolean): boolean {
  return module.entryPermission === undefined || [module.entryPermission].flat().some(can);
}

/** Nav items with nested sections expanded (parents first). */
export function flatNav(nav: NavItem[]): NavItem[] {
  return nav.flatMap((n) => [n, ...flatNav(n.children ?? [])]);
}

/** The dashboard's accent: the brand's main colour (Administration → Image de marque), Pubco red by default. */
export const HOME_ACCENT = 'var(--red)';

/** The module owning a path; the most specific path wins (e.g. /tools/pm is Function Fox, not KPI). */
export function moduleForPath(pathname: string): ModuleDef | undefined {
  return modules
    .filter((m) => pathname === m.path || pathname.startsWith(m.path + '/'))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

/** Sort modules by a user's saved order; unknown modules keep registry order at the end. */
export function orderModules(list: ModuleDef[], order: string[] = []): ModuleDef[] {
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length + modules.findIndex((m) => m.id === id));
  return [...list].sort((a, b) => rank(a.id) - rank(b.id));
}
