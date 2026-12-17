/**
 * The default sidebar menu (sections and the module ids each holds, in order). An administrator can change it in
 * Administration → Menu. Kept free of module imports: the registry, the shell and the menu editor all read it, and
 * importing the registry from here would create an import cycle (registry → admin module → menu editor → here).
 */
import type { L } from '@/i18n';

/** Support TI ('it') is not here: it is pinned at the bottom of the sidebar, like "Tableau de bord" at the top. */
export const DEFAULT_SECTIONS: { id: string; label: L | null; moduleIds: string[] }[] = [
  { id: 'admin', label: { fr: 'Administratif', en: 'Administrative' }, moduleIds: ['align', 'o365', 'rh'] },
  { id: 'accounting', label: { fr: 'Comptabilité', en: 'Accounting' }, moduleIds: ['accounting'] },
  { id: 'sales', label: { fr: 'Ventes', en: 'Sales' }, moduleIds: ['sales'] },
  { id: 'production', label: { fr: 'Production', en: 'Production' }, moduleIds: ['estimating', 'purchasing', 'workorders', 'shipping'] },
  { id: 'database', label: { fr: 'Base de données (temporaire)', en: 'Database (temporary)' }, moduleIds: ['database'] },
  { id: 'studio', label: { fr: 'Studio', en: 'Studio' }, moduleIds: ['tools.pm'] },
  { id: 'dev', label: { fr: 'Développement', en: 'Development' }, moduleIds: ['punchcard', 'bctest'] },
  { id: 'archive', label: { fr: 'Archive temporaire', en: 'Archive (temporary)' }, moduleIds: ['tools'] },
];

/** Former default names of sections, so a menu saved before the rename gets the new name (a name the administrator chose is kept). */
export const RENAMED_SECTIONS: Record<string, string> = {
  admin: 'Outils administratifs',
  production: 'Outils de production',
  studio: 'Outils studio',
};
