/**
 * The default sidebar menu (sections and the module ids each holds, in order). An administrator can change it in
 * Administration → Menu. Kept free of module imports: the registry, the shell and the menu editor all read it, and
 * importing the registry from here would create an import cycle (registry → admin module → menu editor → here).
 */
import type { L } from '@/i18n';

/**
 * Pubco's standard menu, the same for everyone: Admin (Align, RH, Gestion O365), Ventes (CRM, Estimation), Studio
 * (Function Fox), Production (Achats, Projet, Prod Floor, Expédition), Qualité (Non-conformité), Comptabilité (nouveau module), Base de
 * données, Développement (Punch card, Test Dynamics), Archive (outils, ancienne Comptabilité). Registre Expéditions is inside
 * Expédition's submenu (its module's `parent`). Support TI ('it') is not here: it is pinned at the bottom of the sidebar, like
 * "Tableau de bord" at the top.
 */
export const DEFAULT_SECTIONS: { id: string; label: L | null; moduleIds: string[] }[] = [
  { id: 'admin', label: { fr: 'Admin', en: 'Admin' }, moduleIds: ['align', 'rh', 'o365'] },
  { id: 'sales', label: { fr: 'Ventes', en: 'Sales' }, moduleIds: ['sales', 'estimating'] },
  { id: 'studio', label: { fr: 'Studio', en: 'Studio' }, moduleIds: ['tools.pm'] },
  { id: 'production', label: { fr: 'Production', en: 'Production' }, moduleIds: ['purchasing', 'workorders', 'prodfloor', 'shipping'] },
  { id: 'quality', label: { fr: 'Qualité', en: 'Quality' }, moduleIds: ['nonconformity'] },
  { id: 'accounting', label: { fr: 'Comptabilité', en: 'Accounting' }, moduleIds: ['compta'] },
  { id: 'database', label: { fr: 'Base de données', en: 'Database' }, moduleIds: ['database'] },
  { id: 'dev', label: { fr: 'Développement', en: 'Development' }, moduleIds: ['punchcard', 'bctest'] },
  { id: 'archive', label: { fr: 'Archive', en: 'Archive' }, moduleIds: ['tools', 'accounting', 'devarchive'] },
];

/** Standard menu names, where they differ from the module's own name. */
export const DEFAULT_NAMES: Record<string, L> = {
  sales: { fr: 'CRM', en: 'CRM' },
  purchasing: { fr: 'Achats', en: 'Purchasing' },
  // Archived: a new Comptabilité module is being rebuilt from scratch; the old one is kept for reference only.
  accounting: { fr: 'Comptabilité (ancien)', en: 'Accounting (old)' },
};

/**
 * A menu saved before Qualité existed gets that section, after Production, and Non-conformité moves there from Développement.
 * One an administrator had already put in another section stays where it is.
 */
export function withQuality<S extends { id: string; label: L | null; moduleIds: string[] }>(sections: S[]): (S | (typeof DEFAULT_SECTIONS)[number])[] {
  const quality = DEFAULT_SECTIONS.find((d) => d.id === 'quality')!;
  if (sections.some((s) => s.id === quality.id || s.label?.fr === quality.label!.fr)) return sections;
  const host = sections.find((s) => s.moduleIds.includes('nonconformity'));
  if (host && host.id !== 'dev' && host.label?.fr !== 'Développement') return sections;
  const out: (S | typeof quality)[] = sections.map((s) => ({ ...s, moduleIds: s.moduleIds.filter((id) => id !== 'nonconformity') }));
  const at = out.findIndex((s) => s.id === 'production' || s.moduleIds.includes('shipping'));
  out.splice(at < 0 ? Math.max(0, out.length - 1) : at + 1, 0, { ...quality, moduleIds: [...quality.moduleIds] });
  return out;
}

/** Former default names of sections, so a menu saved before the rename gets the new name (a name the administrator chose is kept). */
export const RENAMED_SECTIONS: Record<string, string> = {
  admin: 'Outils administratifs',
  production: 'Outils de production',
  studio: 'Outils studio',
  database: 'Base de données (temporaire)',
  archive: 'Archive temporaire',
};
