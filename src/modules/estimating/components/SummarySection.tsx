import { ClipboardList } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { materials } from '../stores';
import { chosenQty, itemPriceBreaks } from '../extras';
import type { CostKey } from '../pricing';
import { useEstSettings } from '../ui';
import { Section } from './bits';
import { CostGrid } from './CostGrid';
import type { Estimate, EstimateItem } from '../types';

interface Props {
  est: Estimate;
  items: EstimateItem[];
  onItems: (items: EstimateItem[]) => void;
  editable: boolean;
  seeCosts: boolean;
}

const COST_NAME: Record<CostKey, { fr: string; en: string }> = {
  material: { fr: 'Matière', en: 'Material' },
  print: { fr: 'Impression', en: 'Printing' },
  tooling: { fr: 'Outillage', en: 'Tooling' },
  finishing: { fr: 'Finitions', en: 'Finishing' },
  labor: { fr: 'Main-d’œuvre', en: 'Labour' },
  assembly: { fr: 'Assemblage', en: 'Assembly' },
  overhead: { fr: 'Frais généraux', en: 'Overhead' },
  freight: { fr: 'Fret', en: 'Freight' },
};

/**
 * Summary & proposal: for every item of the quote, the price at each quantity (the chosen one is highlighted and can be
 * changed here), where the cost goes, and the proposal as the client would read it. Costs and margins are shown only to
 * users who may see pricing.
 */
export function SummarySection({ est, items, onItems, editable, seeCosts }: Props) {
  const { t, fmtMoney, fmtNum, fmtDate } = useI18n();
  const settings = useEstSettings();
  const { rows: mats } = useCollection(materials);
  const money = (n: number) => (seeCosts ? fmtMoney(n) : '—');

  /** Where the cost of an item goes at its chosen quantity: the base lines, then the operations, packaging and transport added to the item. */
  const partsOf = (c: NonNullable<ReturnType<typeof itemPriceBreaks>[number]>) =>
    [
      ...c.lines.map((l) => ({ k: l.key as string, label: t(COST_NAME[l.key]), amount: l.amount })),
      { k: 'prep', label: t('Prépresse', 'Prepress'), amount: c.extras.prepress },
      { k: 'ops', label: t('Opérations', 'Operations'), amount: c.extras.operations },
      { k: 'pack', label: t('Emballage', 'Packaging'), amount: c.extras.packaging },
      { k: 'ship', label: t('Transport', 'Shipping'), amount: c.extras.shipping },
    ].filter((x) => x.amount > 0);
  const rows = items.map((it) => {
    const material = mats.find((m) => m.id === it.spec.materialId);
    const breaks = itemPriceBreaks(it, material, settings);
    const qty = chosenQty(it);
    const chosen = breaks.find((p) => p.quantity === qty) ?? breaks[0];
    return { it, breaks, chosen, qty };
  });

  const total = rows.reduce((s, r) => s + (r.chosen?.price ?? 0), 0);
  const cost = rows.reduce((s, r) => s + (r.chosen?.cost ?? 0), 0);
  const margin = total - cost;
  const marginPct = total > 0 ? (margin / total) * 100 : 0;

  const choose = (it: EstimateItem, quantity: number) => {
    if (!editable || chosenQty(it) === quantity) return;
    onItems(items.map((x) => (x.id === it.id ? { ...x, quantity } : x)));
  };

  return (
    <Section
      id="summary"
      title={t('Sommaire & Proposition', 'Summary & Proposal')}
      icon={<ClipboardList size={16} />}
      badge={rows.length > 0 && seeCosts ? <span className="badge">{t('Total', 'Total')} {fmtMoney(total)}</span> : undefined}
    >
      {!rows.length ? (
        <p className="muted" style={{ margin: 0 }}>{t('Ajoute un item à la soumission : son prix par quantité et la proposition apparaîtront ici.', 'Add an item to the quote: its price per quantity and the proposal will appear here.')}</p>
      ) : (
        <div className="sm-wrap">
          {rows.map(({ it, breaks, chosen, qty }) => (
            <article key={it.id} className="sm-item">
              <header className="sm-item-head">
                <div>
                  <strong>{it.name || t('Sans nom', 'Unnamed')}</strong>
                  {it.no && <span className="faint small mono" style={{ marginLeft: 8 }}>{it.no}</span>}
                  <div className="faint small mono">{it.spec.lengthMm}×{it.spec.widthMm}×{it.spec.heightMm} mm</div>
                </div>
                {chosen && (
                  <div className="sm-chosen" aria-label={t('Quantité retenue', 'Chosen quantity')}>
                    <span className="faint small">{fmtNum(qty)} {t('unités', 'units')}</span>
                    <strong>{money(chosen.price)}</strong>
                  </div>
                )}
              </header>

              <div className="table-wrap">
                <table className="table sm-table">
                  <thead>
                    <tr>
                      <th>{t('Quantité', 'Quantity')}</th>
                      {seeCosts && <th className="num">{t('Coût', 'Cost')}</th>}
                      {seeCosts && <th className="num">{t('Marge', 'Margin')}</th>}
                      <th className="num">{t('Prix unitaire', 'Unit price')}</th>
                      <th className="num">{t('Prix total', 'Total price')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breaks.map((p) => {
                      const on = p.quantity === qty;
                      return (
                        <tr
                          key={p.quantity}
                          className={`${on ? 'on' : ''} ${editable ? 'clickable' : ''}`}
                          onClick={() => choose(it, p.quantity)}
                          aria-selected={on}
                        >
                          <td>
                            <label className="sm-pick">
                              <input type="radio" name={`sm-${it.id}`} checked={on} disabled={!editable} onChange={() => choose(it, p.quantity)} />
                              <span>{fmtNum(p.quantity)}</span>
                              {on && <span className="badge badge-accent">{t('retenue', 'chosen')}</span>}
                            </label>
                          </td>
                          {seeCosts && <td className="num">{fmtMoney(p.cost)}</td>}
                          {seeCosts && <td className="num">{fmtNum(p.marginPct, 1)} % <span className="faint small">({fmtMoney(p.margin)})</span></td>}
                          <td className="num">{money(p.unitPrice)}</td>
                          <td className="num"><strong>{money(p.price)}</strong></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {seeCosts && <CostGrid item={it} breaks={breaks} qty={qty} />}

              {seeCosts && chosen && (
                <div className="sm-split">
                  <div className="sm-bar" role="img" aria-label={t('Répartition du coût à la quantité retenue', 'Cost split at the chosen quantity')}>
                    {partsOf(chosen).map((x, i, all) => (
                      <span key={x.k} className={`sm-seg s${i % 6}`} style={{ flexGrow: x.amount / all.reduce((s, y) => s + y.amount, 0) }} title={`${x.label} · ${fmtMoney(x.amount)}`} />
                    ))}
                  </div>
                  <ul className="sm-legend">
                    {partsOf(chosen).map((x, i) => (
                      <li key={x.k}>
                        <i className={`sm-dot s${i % 6}`} />
                        <span>{x.label}</span>
                        <b>{fmtMoney(x.amount)}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              )}            </article>
          ))}

          <article className="sm-proposal" aria-label={t('Proposition', 'Proposal')}>
            <header>
              <h4>{t('Proposition', 'Proposal')}</h4>
              <span className="faint small">{fmtDate(est.requestedAt ?? est.createdAt)}</span>
            </header>
            <p className="sm-to">
              <strong>{est.customer || t('Client à préciser', 'Customer to be filled in')}</strong>
              {est.contact && <span> · {est.contact}</span>}
              {est.project && <span className="muted"> — {est.project}</span>}
            </p>
            <table className="table sm-lines">
              <thead>
                <tr>
                  <th>{t('Description', 'Description')}</th>
                  <th className="num">{t('Quantité', 'Quantity')}</th>
                  <th className="num">{t('Prix unitaire', 'Unit price')}</th>
                  <th className="num">{t('Montant', 'Amount')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ it, chosen, qty }) => (
                  <tr key={it.id}>
                    <td>
                      {it.name || t('Sans nom', 'Unnamed')}
                      {it.description && <div className="faint small">{it.description}</div>}
                    </td>
                    <td className="num">{fmtNum(qty)}</td>
                    <td className="num">{chosen ? money(chosen.unitPrice) : '—'}</td>
                    <td className="num">{chosen ? money(chosen.price) : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}><strong>{t('Total avant taxes', 'Total before tax')}</strong></td>
                  <td className="num"><strong className="sm-total">{money(total)}</strong></td>
                </tr>
                {seeCosts && (
                  <tr className="sm-internal">
                    <td colSpan={3} className="faint small">{t('Interne : coût', 'Internal: cost')} {fmtMoney(cost)} · {t('marge', 'margin')} {fmtMoney(margin)} ({fmtNum(marginPct, 1)} %)</td>
                    <td />
                  </tr>
                )}
              </tfoot>
            </table>
            {est.quoteNotes && <p className="muted small" style={{ marginBottom: 0 }}>{est.quoteNotes}</p>}
          </article>
        </div>
      )}
    </Section>
  );
}
