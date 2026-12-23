import { useI18n } from '@/i18n';
import type { ProjectCost } from './actualCost';
import { money } from './docket';

/** Planned cost, actual cost without and with nonconformities. The docket is always in French (it is printed for the shop). */
export function CostSummary({ cost, french }: { cost: ProjectCost; french?: boolean }) {
  const { t: tr, fmtMoney: fmt } = useI18n();
  const fmtMoney = french ? money : fmt;
  const t = french ? (fr: string, _en: string) => fr : tr;
  const vs = (n: number) => {
    const d = n - cost.planned;
    return Math.abs(d) < 0.005 ? t('égal au prévu', 'same as planned') : t(`${fmtMoney(Math.abs(d))} ${d > 0 ? 'de plus' : 'de moins'} que prévu`, `${fmtMoney(Math.abs(d))} ${d > 0 ? 'over' : 'under'} plan`);
  };
  const pct = cost.planned > 0 ? Math.round((cost.nonconformity / cost.planned) * 1000) / 10 : 0;
  return (
    <div className="pc">
      <div className="pc-row">
        <div><span>{t('Coût prévu', 'Planned cost')}</span><b>{fmtMoney(cost.planned)}</b><i>{t('selon l’estimation', 'from the estimate')}</i></div>
        <div><span>{t('Réel sans non-conformités', 'Actual without nonconformities')}</span><b>{fmtMoney(cost.without)}</b><i>{vs(cost.without)}</i></div>
        <div className={cost.nonconformity > 0 ? 'is-nc' : ''}><span>{t('Non-conformités', 'Nonconformities')}</span><b>{fmtMoney(cost.nonconformity)}</b><i>{t(`${String(pct).replace('.', ',')} % du prévu`, `${pct}% of plan`)}</i></div>
        <div><span>{t('Réel avec non-conformités', 'Actual with nonconformities')}</span><b>{fmtMoney(cost.actual)}</b><i>{vs(cost.actual)}</i></div>
      </div>
      <p>
        {cost.estimated > 0 && <strong>{t(`En partie estimé : ${cost.estimated} ligne(s) sans données réelles, calculée(s) à leur budget. `, `Partly estimated: ${cost.estimated} line(s) with nothing recorded use their budget. `)}</strong>}
        {t('Matériaux, machine et main-d’œuvre ; le transport n’est pas compris.', 'Materials, machine and labour; shipping is not included.')}
      </p>
    </div>
  );
}
