import { Fragment, useState } from 'react';
import { useI18n } from '@/i18n';
import { quoteDetail, type DetailRow } from '../quoteDetail';
import { fmtHours } from '../prepress';
import type { EstimateItem, Material } from '../types';
import type { ItemPrice } from '../extras';

const LINE: Record<string, [string, string]> = {
  material: ['Matériaux', 'Material'],
  print: ['Impression', 'Printing'],
  tooling: ['Outillage (forme de découpe)', 'Tooling (cutting die)'],
  finishing: ['Finition', 'Finishing'],
  labor: ['Main-d’œuvre / transformation', 'Labour / converting'],
  assembly: ['Assemblage / emballage', 'Assembly / packing'],
  overhead: ['Frais généraux', 'Overhead'],
  freight: ['Transport', 'Freight'],
};
const SPEED_UNIT: Record<string, [string, string]> = { unit: ['un.', 'pcs'], sheet: ['feuilles', 'sheets'], sqft: ['pi²', 'sq ft'], m: ['m', 'm'] };
const PROCESS: Record<string, [string, string]> = { offset: ['Offset', 'Offset'], flexo: ['Flexo', 'Flexo'], digital: ['Numérique', 'Digital'], none: ['Sans impression', 'No printing'] };

/** The whole quote, line by line, for one quantity: the base model, each component with its prepress, operations and packaging, the global operations and the shipping. Cost, margin and selling price on every line. */
export function QuoteDetail({ item, prices, mats, chosen }: { item: EstimateItem; prices: ItemPrice[]; mats: Material[]; chosen: number }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const [pick, setPick] = useState<number | null>(null);
  const q = pick !== null && prices.some((p) => p.quantity === pick) ? pick : chosen;
  const price = prices.find((p) => p.quantity === q) ?? prices[0];
  if (!price) return null;
  const d = quoteDetail(item, price);
  const pct = (n: number) => `${Math.round(n * 10) / 10} %`;
  const hrs = (h: number | null | undefined) => (h && h > 0 ? fmtHours(h) : '');

  const cells = (r: DetailRow) => {
    const op = r.kind === 'op';
    return (
      <>
        <td className="num">{r.qty !== undefined ? fmtNum(r.qty) : ''}</td>
        <td className="num">{op && r.waste ? fmtNum(r.waste) : ''}</td>
        <td className="num">{r.totalQty !== undefined ? fmtNum(Math.round(r.totalQty)) : ''}</td>
        <td className="num">{r.speed && (<>{fmtNum(r.speed.value)}/h<small className="qd-sub">{t(...(SPEED_UNIT[r.speed.unit ?? 'unit'] ?? SPEED_UNIT.unit))}{r.speed.efficiency ? ` · ${r.speed.efficiency} %` : ''}</small></>)}</td>
        <td className="num">{hrs(r.hours)}</td>
        <td className="num">{r.crew ? r.crew : ''}</td>
        <td className="num">{fmtMoney(r.cost)}</td>
        <td className="num qd-margin">{fmtMoney(r.sell - r.cost)}</td>
        <td className="num"><strong>{fmtMoney(r.sell)}</strong></td>
      </>
    );
  };

  return (
    <div className="qd">
      <div className="row row-wrap" style={{ marginBottom: 10 }}>
        <span className="label">{t('Détail pour la quantité', 'Breakdown for quantity')}</span>
        {prices.map((p) => (
          <button key={p.quantity} type="button" className={`qd-q ${p.quantity === q ? 'on' : ''}`} onClick={() => setPick(p.quantity)}>
            {fmtNum(p.quantity)}
            {p.quantity === chosen && <span className="qd-star" title={t('Quantité choisie', 'Chosen quantity')}>★</span>}
          </button>
        ))}
        <span className="spacer" />
        <span className="small faint">{t('Marge de la soumission', 'Quote margin')} : <strong>{pct(d.marginPct)}</strong></span>
      </div>
      <div className="table-wrap">
        <table className="table qd-table">
          <thead>
            <tr>
              <th>{t('Composante / opération', 'Component / operation')}</th>
              <th className="num">{t('Qté', 'Qty')}</th>
              <th className="num">{t('Perte', 'Waste')}</th>
              <th className="num">{t('Qté totale', 'Total qty')}</th>
              <th className="num">{t('Vitesse', 'Speed')}</th>
              <th className="num">{t('Heures', 'Hours')}</th>
              <th className="num">{t('Empl.', 'Crew')}</th>
              <th className="num">{t('Coûtant', 'Cost')}</th>
              <th className="num">{t('Marge', 'Margin')}</th>
              <th className="num">{t('Vendant', 'Selling')}</th>
            </tr>
          </thead>
          <tbody>
            {d.groups.map((g) => {
              const mat = g.facts?.materialId ? mats.find((x) => x.id === g.facts?.materialId) : undefined;
              const facts = g.facts
                ? [
                    g.facts.qty !== undefined ? `${t('Qté', 'Qty')} ${fmtNum(g.facts.qty)}${g.facts.share && g.facts.share !== 1 ? ` (${Math.round(g.facts.share * 100)} %)` : ''}` : '',
                    g.facts.ups ? `${g.facts.ups} ups` : '',
                    g.facts.sets && g.facts.sets > 1 ? `${g.facts.sets} ${t('jeux', 'sets')}` : '',
                    g.facts.process ? `${t(...PROCESS[g.facts.process])}${g.facts.inks ? ` ${g.facts.inks}` : ''}` : '',
                    mat ? mat.name : '',
                  ].filter(Boolean).join(' · ')
                : '';
              return (
                <Fragment key={g.key}>
                  <tr className="qd-group">
                    <td colSpan={5}>
                      <strong>{g.key === 'base' ? t('Modèle de base', 'Base model') : g.key === 'global' ? t('Opérations globales', 'Global operations') : g.key === 'ship' ? t('Transport et livraison', 'Transport & delivery') : g.title}</strong>
                      {facts && <span className="qd-facts">{facts}</span>}
                    </td>
                    <td className="num">{hrs(g.hours)}</td>
                    <td></td>
                    <td className="num">{fmtMoney(g.cost)}</td>
                    <td className="num qd-margin">{fmtMoney(g.sell - g.cost)}</td>
                    <td className="num"><strong>{fmtMoney(g.sell)}</strong></td>
                  </tr>
                  {g.rows.map((r) => (
                    <tr key={r.key} className={`qd-row qd-${r.kind}`}>
                      <td>
                        <span className="qd-name">{r.kind === 'line' ? t(...(LINE[r.label] ?? [r.label, r.label])) : r.label}</span>
                        {r.note && <span className="qd-note">{r.note}</span>}
                      </td>
                      {cells(r)}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="qd-total">
              <td colSpan={5}>{t('Total', 'Total')} · {fmtNum(d.quantity)} {t('unités', 'units')}</td>
              <td className="num">{hrs(d.hours)}</td>
              <td></td>
              <td className="num">{fmtMoney(d.cost)}</td>
              <td className="num qd-margin">{fmtMoney(d.margin)}<small className="qd-sub">{pct(d.sell > 0 ? (d.margin / d.sell) * 100 : 0)}</small></td>
              <td className="num"><strong>{fmtMoney(d.sell)}</strong></td>
            </tr>
            <tr className="qd-unit">
              <td colSpan={9}>{t('Prix unitaire', 'Unit price')}</td>
              <td className="num"><strong>{fmtMoney(d.unit)}</strong></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="small faint" style={{ margin: '8px 0 0' }}>
        {t('La marge de la soumission s’applique à chaque ligne : le vendant de chaque ligne s’additionne au prix de vente du tableau ci-dessus. La marge propre d’une opération (sa fiche) est indicative.', 'The quote margin applies to every line: the selling price of each line adds up to the selling price of the table above. An operation’s own margin (its sheet) is indicative.')}
      </p>
    </div>
  );
}
