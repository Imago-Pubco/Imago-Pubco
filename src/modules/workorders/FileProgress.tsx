import { useI18n } from '@/i18n';

/** A thin progress bar with its percentage; red when the file is late and not finished. */
export function ProgressBar({ pct, late, label }: { pct: number; late?: boolean; label?: string }) {
  const { t } = useI18n();
  const p = Math.max(0, Math.min(100, pct));
  return (
    <div className={`fp ${late && p < 100 ? 'is-late' : ''} ${p >= 100 ? 'is-full' : ''}`} title={label}>
      <div className="fp-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} aria-label={t('Progression', 'Progress')}>
        <div className="fp-fill" style={{ width: `${p}%` }} />
      </div>
      <span className="fp-pct">{p} %</span>
      {label && <span className="fp-label">{label}</span>}
    </div>
  );
}
