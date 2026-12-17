import type { CSSProperties } from 'react';

/**
 * The module's accent colour, read from the element a popup opens from.
 * A popup drawn in the page body is outside the module's wrapper, so it would otherwise fall back to the default red.
 */
export function accentVars(from: Element | null | undefined): CSSProperties {
  if (!from) return {};
  const cs = getComputedStyle(from);
  const accent = cs.getPropertyValue('--accent').trim();
  const soft = cs.getPropertyValue('--accent-soft').trim();
  const out: Record<string, string> = {};
  if (accent) out['--accent'] = accent;
  if (soft) out['--accent-soft'] = soft;
  return out as CSSProperties;
}
