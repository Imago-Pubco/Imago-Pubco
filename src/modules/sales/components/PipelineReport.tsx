import type { ReactNode } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { byMonth, OPPORTUNITY_TYPES, totalsOf, TYPE_LABEL, type CountedLines, type OpportunityRow, type Totals } from '../opportunities';
import type { PipelineView } from '../opportunityStore';
import { LINE_LABEL } from './OpportunityPanel';

const ORDER: (keyof CountedLines)[] = ['invoiced', 'ordered', 'accepted', 'pipeline'];

/** The pipeline in figures. Each dollar is on one line only: invoiced, ordered, accepted or still open. */
export function PipelineReport({ rows, view, show, currency }: { rows: OpportunityRow[]; view: PipelineView; show: (cad: number) => string; currency: string }) {
  const { t, lang } = useI18n();
  const locale = lang === 'en' ? 'en-CA' : 'fr-CA';
  const { can } = useAuth();
  const userName = useUserName();
  const total = totalsOf(rows);
  const months = byMonth(rows);
  const top = Math.max(1, ...ORDER.map((k) => total.lines[k]));
  const costs = view.sight.costs;
  const monthName = (m: string) => (m ? new Date(`${m}-15T12:00:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' }) : t('Sans date', 'No date'));
  const groups = (key: (r: OpportunityRow) => string, keys: string[], label: (k: string) => string) =>
    keys.map((k) => ({ k, name: label(k), sum: totalsOf(rows.filter((r) => key(r) === k)) })).filter((g) => g.sum.count);
  const owners = [...new Set(rows.map((r) => r.ownerId))].sort((a, b) => userName(a).localeCompare(userName(b)));

  const table = (title: string, head: string, list: { k: string; name: string; sum: Totals }[]): ReactNode => (
    <section className="card card-pad cu-block">
      <h3>{title}</h3>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>{head}</th><th className="num">{t('Nombre', 'Count')}</th><th className="num">{t('Valeur', 'Value')}</th><th className="num">{t('Pipeline ouvert', 'Open pipeline')}</th><th className="num">{t('Pondéré', 'Weighted')}</th>{costs && <><th className="num">{t('Profit brut estimé', 'Estimated gross profit')}</th><th className="num">{t('Profit pondéré', 'Weighted profit')}</th></>}</tr></thead>
        <tbody>{list.map(({ k, name, sum }) => (
          <tr key={k || '-'}><td>{name}</td><td className="num">{sum.count}</td><td className="num">{show(sum.value)}</td><td className="num">{show(sum.lines.pipeline)}</td><td className="num">{show(sum.weighted)}</td>{costs && <><td className="num">{show(sum.profit)}{sum.noCost ? ' *' : ''}</td><td className="num">{show(sum.weightedProfit)}</td></>}</tr>
        ))}</tbody>
      </table></div>
    </section>
  );

  return (
    <>
      <section className="card card-pad cu-block">
        <h3>{t('Où en est chaque dollar', 'Where each dollar stands')} ({currency})</h3>
        <p className="small muted" style={{ marginTop: 0 }}>{t('Une vente est comptée une seule fois, à l’étape la plus avancée qu’elle a atteinte. Avant taxes.', 'A sale is counted once, at the furthest step it has reached. Before tax.')}</p>
        <table className="table op-chain">
          <tbody>
            {ORDER.map((k) => <tr key={k}><td>{t(LINE_LABEL[k])}</td><td className="op-barcell">{total.lines[k] > 0 && <span className="op-bar" style={{ width: `${(total.lines[k] / top) * 100}%` }} />}</td><td className="num">{show(total.lines[k])}</td></tr>)}
            <tr className="op-total"><td>{t('Total', 'Total')}</td><td /><td className="num">{show(total.value)}</td></tr>
          </tbody>
        </table>
        {view.unlinked && view.unlinked.count > 0 && (
          <p className="small">{t(`À part, non additionné : ${view.unlinked.count} commande(s) ouverte(s) dans Business Central liée(s) à aucune opportunité, ${show(view.unlinked.cad)} à facturer.`, `Separately, not added: ${view.unlinked.count} open Business Central order(s) linked to no opportunity, ${show(view.unlinked.cad)} to invoice.`)}{view.unlinked.noRate ? ` ${t(`${view.unlinked.noRate} en USD sans taux ne sont pas comptées.`, `${view.unlinked.noRate} in USD without a rate are not counted.`)}` : ''}</p>
        )}
        {costs && total.noCost > 0 && <p className="small">* {t(`Le profit laisse de côté ${total.noCost} opportunité(s) dont le coût est inconnu (${show(total.noCostValue)}).`, `The profit leaves out ${total.noCost} opportunity(ies) whose cost is unknown (${show(total.noCostValue)}).`)}</p>}
        <dl className="op-facts">
          <div><dt>{t('Revenu annuel récurrent', 'Annual recurring revenue')}</dt><dd>{show(total.arr)}</dd></div>
          <div><dt>{t('Revenu unique', 'One-time revenue')}</dt><dd>{show(total.oneTime)}</dd></div>
          <div><dt>{t('Investissements requis', 'Capital investments')}</dt><dd>{show(total.capital)}</dd></div>
        </dl>
      </section>

      <section className="card card-pad cu-block">
        <h3>{t('Par mois', 'By month')}</h3>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>{t('Mois', 'Month')}</th><th className="num">{t('Fermetures prévues', 'Expected closings')}</th><th className="num">{t('Pondéré', 'Weighted')}</th><th className="num">{t('Reste à facturer', 'Left to invoice')}</th><th className="num">{t('Pondéré', 'Weighted')}</th></tr></thead>
          <tbody>{months.map((m) => <tr key={m.month || '-'}><td>{monthName(m.month)}</td><td className="num">{show(m.closing)}</td><td className="num">{show(m.closingWeighted)}</td><td className="num">{show(m.invoicing)}</td><td className="num">{show(m.invoicingWeighted)}</td></tr>)}</tbody>
        </table></div>
      </section>

      {table(t('Par type d’opportunité', 'By opportunity type'), t('Type', 'Type'), groups((r) => r.type ?? '', [...OPPORTUNITY_TYPES, ''], (k) => (k ? t(TYPE_LABEL[k as keyof typeof TYPE_LABEL]) : t('Non classées', 'Not classified'))))}
      {can('sales.forecast.all') && table(t('Par représentant', 'By representative'), t('Représentant', 'Representative'), groups((r) => r.ownerId, owners, (k) => (k ? userName(k) : t('Non assignées', 'Unassigned'))))}
    </>
  );
}
