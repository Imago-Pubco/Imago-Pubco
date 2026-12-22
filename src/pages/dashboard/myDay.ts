import type { DashboardItem } from '@/data/types';

export const MY_DAY = 'core.myday';
/** Right after the banner when a saved layout does not have it. */
export function withMyDay(layout: DashboardItem[], hidden: boolean | undefined): DashboardItem[] {
  if (hidden || layout.some((i) => i.id === MY_DAY)) return layout;
  const at = layout.findIndex((i) => i.id === 'core.welcome') + 1;
  return [...layout.slice(0, at), { id: MY_DAY, size: 2 }, ...layout.slice(at)];
}
