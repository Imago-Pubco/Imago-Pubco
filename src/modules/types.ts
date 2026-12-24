import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { L } from '@/i18n';

export interface PermissionDef {
  key: string;
  label: L;
  description?: L;
}

export interface NavItem {
  /** Relative to the module path ('' = module index). */
  path: string;
  label: L;
  icon: LucideIcon;
  permission?: string;
  /**
   * Nested section (shown indented under this item in the sidebar). Child paths are
   * relative to the module, like any other item (e.g. 'conformite/audits').
   */
  children?: NavItem[];
}

export interface WidgetDef {
  id: string;
  title: L;
  permission: string;
  /** Grid width on the dashboard (1 or 2 columns). */
  size?: 1 | 2;
  component: ComponentType;
}

/**
 * A module is a self-contained area of Imago (Accounting, Shipping, ...).
 * Adding a new module = create a folder under src/modules and register it in registry.ts.
 */
export interface ModuleDef {
  id: string;
  path: string;
  name: L;
  tagline: L;
  icon: LucideIcon;
  /** Accent colour used across the module and its transition. */
  accent: string;
  /** Permission needed to open the module; with a list, any one of them (each page then checks its own). Omit for access by all signed-in users. */
  entryPermission?: string | string[];
  permissions: PermissionDef[];
  nav: NavItem[];
  /**
   * Where the module is reached from: the sidebar (default) or the user menu
   * at the top right (used for Administration).
   */
  placement?: 'sidebar' | 'userMenu';
  /**
   * Sidebar shows the module as one plain row named after its first nav item (e.g. "Tableau de bord"): no submenu, no
   * expand/collapse arrow. For a module whose section already carries its name. Add more nav items later and drop the flag.
   */
  flat?: boolean;
  /** Id of the module whose submenu shows this one (e.g. Registre Expéditions inside Expédition). It keeps its own address and permissions. */
  parent?: string;
  /** 'topnav' = full-screen module: no top bar, modules shown as a thin horizontal bar on top. */
  chrome?: 'standard' | 'topnav';
  /** Extra controls rendered in the app top bar while this module is open. */
  topbarActions?: ComponentType;
  /** Renders the module's nested <Routes>. */
  component: ComponentType;
  widgets?: WidgetDef[];
  /**
   * The module's settings screen. It is opened from Administration → Modules (one card per module), only for people
   * who hold `permission`. Modules without settings are still listed there, marked "No settings yet".
   */
  settings?: { permission: string; component: ComponentType; summary?: L };
}
