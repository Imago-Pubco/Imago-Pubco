import { useI18n } from '@/i18n';

/**
 * Says where the rows of a table come from, so nobody has to guess:
 * `bc` = read from Business Central (read-only), `portal` = data kept in Imago, `mixed` = both (counts shown).
 */
export function SourceTag({ kind, at, bc, modified, portal }: { kind: 'bc' | 'portal' | 'mixed'; at?: string; bc?: number; modified?: number; portal?: number }) {
  const { t } = useI18n();
  if (kind === 'portal') return <span className="badge" title={t('Données saisies dans le portail, pas dans Business Central', 'Data entered in the portal, not in Business Central')}>{t('Source : portail', 'Source: portal')}</span>;
  if (kind === 'bc') {
    return (
      <span className="badge badge-ok" title={t('Lu dans Business Central, lecture seule', 'Read from Business Central, read-only')}>
        {t('Source : Business Central', 'Source: Business Central')}{at ? ` · ${at.slice(0, 16).replace('T', ' ')}` : ''}
      </span>
    );
  }
  return (
    <span className="badge" title={t('BC = synchronisé de Business Central · modifié = changé dans le portail · portail = jamais venu de BC', 'BC = synced from Business Central · modified = changed in the portal · portal = never from BC')}>
      {t('Source', 'Source')} : BC {bc ?? 0} · {t('modifié', 'modified')} {modified ?? 0} · {t('portail', 'portal')} {portal ?? 0}
    </span>
  );
}

/** Per-row badge: BC (unchanged since the last sync), modified in the portal, or portal only. */
export function RowSource({ source, at }: { source: 'bc' | 'modified' | 'portal'; at?: string }) {
  const { t } = useI18n();
  const cls = source === 'bc' ? 'badge badge-ok' : source === 'modified' ? 'badge badge-warn' : 'badge';
  const label = source === 'bc' ? 'BC' : source === 'modified' ? t('Portail (modifié)', 'Portal (modified)') : t('Portail', 'Portal');
  return <span className={cls} title={at ? `BC · ${at.slice(0, 16).replace('T', ' ')}` : undefined}>{label}</span>;
}
