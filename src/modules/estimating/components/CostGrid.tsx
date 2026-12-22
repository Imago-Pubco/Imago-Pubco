import { stampedComponents } from '../ups';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { estOperations } from '../stores';
import { opCost, opHours, packCost, shipCost, type ItemPrice } from '../extras';
import type { CostKey } from '../pricing';
import type { EstimateItem, ItemOperation, ItemPackaging, OperationDef } from '../types';

const COST_NAME: Record<CostKey, { fr: string; en: string }> = {
  material: { fr: 'Matière', en: 'Material' },
  print: { fr: 'Impression', en: 'Printing' },
  tooling: { fr: 'Outillage (matrices, plaques)', en: 'Tooling (dies, plates)' },
  finishing: { fr: 'Finitions', en: 'Finishing' },
  labor: { fr: 'Main-d’œuvre', en: 'Labour' },
  assembly: { fr: 'Assemblage', en: 'Assembly' },
  overhead: { fr: 'Frais généraux', en: 'Overhead' },
  freight: { fr: 'Fret', en: 'Freight' },
};

const UNIT_LABEL = { hour: '/h', unit: '/un', thousand: '/M', flat: '' } as const;
const SPEED_UNIT = { unit: 'un', sheet: 'feuilles', sqft: 'pi²', m: 'm' } as const;

type Row =
  | { kind: 'group'; key: string; label: string }
  | {
      kind: 'line';
      key: string;
      label: string;
      sub?: string;
      /** Yellow row: work done by a supplier. */
      external?: boolean;
      tooling?: number;
      makeReady?: string;
      rate?: string;
      speed?: string;
      stock?: number;
      ups?: number;
      /** Total cost of the line for a quantity. */
      cost: (qty: number) => number;
    };

interface Props {
  item: EstimateItem;
  breaks: ItemPrice[];
  qty: number;
}

/**
 * The costing sheet of one item, laid out like the shop's spreadsheet: one line per cost (material, printing, every operation,
 * packaging, transport) with its tooling, make-ready, rate, speed and stock, and the cost of ONE piece at each quantity. The
 * lines add up to the cost used for the price, so the totals at the bottom are the prices of the summary above.
 */
export function CostGrid({ item, breaks, qty }: Props) {
  const { t, fmtNum, fmtMoney } = useI18n();
  const { rows: defs } = useCollection(estOperations);
  const defOf = (op: ItemOperation): OperationDef | undefined => (op.defId ? defs.find((d) => d.id === op.defId) : undefined);

  const qtys = breaks.map((b) => b.quantity);
  const d4 = (n: number) => fmtNum(n, 4);

  /** `mult` = how many of the component one item holds (its operations run on that many). */
  const opRow = (op: ItemOperation, mult = 1): Row => {
    const def = defOf(op);
    const hourly = op.unit === 'hour';
    return {
      kind: 'line',
      key: op.id,
      label: op.name || t('Opération', 'Operation'),
      sub: [op.supplier, op.unit === 'hour' ? `${fmtNum(opHours(op, qty) ?? op.amount, 2)} h` : op.unit === 'flat' ? `×${fmtNum(op.amount, 0)}` : `${fmtNum(op.amount, 3)}${UNIT_LABEL[op.unit]}`].filter(Boolean).join(' · '),
      external: op.kind === 'external',
      tooling: op.setup || undefined,
      makeReady: def?.makeReady || undefined,
      rate: op.rate ? `${fmtNum(op.rate, hourly ? 2 : 4)} $${UNIT_LABEL[op.unit]}` : undefined,
      speed: def?.speed ? `${fmtNum(def.speed, 0)} ${SPEED_UNIT[def.speedUnit ?? 'unit']}/h` : undefined,
      cost: (q) => opCost(op, q * mult),
    };
  };
  const packRow = (p: ItemPackaging, mult = 1): Row => ({
    kind: 'line',
    key: p.id,
    label: p.description || p.code,
    stock: p.unitCost,
    ups: p.perPackage,
    cost: (q) => packCost(p, q * mult),
  });

  const rows: Row[] = [];
  const first = breaks[0];
  const baseKeys = first ? first.lines.filter((l) => breaks.some((b) => (b.lines.find((x) => x.key === l.key)?.amount ?? 0) > 0)) : [];
  if (baseKeys.length) {
    rows.push({ kind: 'group', key: 'g-base', label: item.name || t('Item', 'Item') });
    for (const l of baseKeys) {
      rows.push({ kind: 'line', key: `base-${l.key}`, label: t(COST_NAME[l.key]), cost: (q) => breaks.find((b) => b.quantity === q)?.lines.find((x) => x.key === l.key)?.amount ?? 0 });
    }
  }
  for (const c of stampedComponents(item.components)) {
    if (!c.operations.length && !c.packaging.length) continue;
    rows.push({ kind: 'group', key: `g-${c.id}`, label: c.name || t('Composante', 'Component') });
    const mult = (c.share ?? 1) * Math.max(1, c.sets || 1);
    c.operations.forEach((o) => rows.push(opRow(o, mult)));
    c.packaging.forEach((p) => rows.push(packRow(p, mult)));
  }
  if (item.operations?.length) {
    rows.push({ kind: 'group', key: 'g-ops', label: t('Opérations globales', 'Global operations') });
    item.operations.forEach((o) => rows.push(opRow(o)));
  }
  if (item.packaging?.length) {
    rows.push({ kind: 'group', key: 'g-pack', label: t('Emballages globaux', 'Global packaging') });
    item.packaging.forEach((p) => rows.push(packRow(p)));
  }
  if (shipCost(item.shipping) > 0) {
    rows.push({ kind: 'group', key: 'g-ship', label: t('Transports & livraisons', 'Transport & delivery') });
    rows.push({ kind: 'line', key: 'ship', label: t('Livraison', 'Delivery'), cost: () => shipCost(item.shipping) });
  }

  const lines = rows.filter((r): r is Extract<Row, { kind: 'line' }> => r.kind === 'line');
  const chosenTotal = breaks.find((b) => b.quantity === qty)?.cost ?? 0;
  const per = (amount: number, q: number) => (q > 0 ? amount / q : 0);
  const dash = <span className="faint">—</span>;

  if (!lines.length) return null;

  return (
    <details className="sm-detail" open>
      <summary>{t('Détail du chiffrage', 'Costing detail')} <span className="faint small">{t('— coût d’UNE pièce à chaque quantité', '— cost of ONE piece at each quantity')}</span></summary>
      <div className="sm-grid-wrap">
        <table className="sm-grid">
          <thead>
            <tr className="sm-grid-top">
              <th rowSpan={2} className="sm-first">{t('Ligne', 'Line')}</th>
              <th colSpan={4}>{t('Centre de travail', 'Work centre')}</th>
              <th colSpan={2}>{t('Stock', 'Stock')}</th>
              <th colSpan={qtys.length}>{t('Coût par pièce', 'Cost per piece')}</th>
              <th rowSpan={2}>%</th>
            </tr>
            <tr>
              <th>{t('Outillage $', 'Tooling $')}</th>
              <th>{t('Mise en route (min)', 'Make-ready (min)')}</th>
              <th>{t('Taux', 'Rate')}</th>
              <th>{t('Vitesse', 'Speed')}</th>
              <th>{t('$/un', '$/un')}</th>
              <th>Up</th>
              {qtys.map((q) => (
                <th key={q} className={q === qty ? 'q-on' : ''}>{fmtNum(q)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) =>
              r.kind === 'group' ? (
                <tr key={r.key} className="sm-grid-group">
                  <td colSpan={8 + qtys.length}>{r.label}</td>
                </tr>
              ) : (
                <tr key={r.key} className={r.external ? 'ext' : ''}>
                  <td className="sm-first">
                    {r.label}
                    {r.sub && <div className="faint small">{r.sub}</div>}
                  </td>
                  <td>{r.tooling ? fmtMoney(r.tooling) : dash}</td>
                  <td>{r.makeReady && r.makeReady.trim() && r.makeReady.trim() !== '0' ? r.makeReady : dash}</td>
                  <td>{r.rate ?? dash}</td>
                  <td>{r.speed ?? dash}</td>
                  <td>{r.stock !== undefined ? fmtNum(r.stock, 3) : dash}</td>
                  <td>{r.ups !== undefined ? fmtNum(r.ups, 0) : dash}</td>
                  {qtys.map((q) => (
                    <td key={q} className={q === qty ? 'q-on' : ''}>{d4(per(r.cost(q), q))}</td>
                  ))}
                  <td>{chosenTotal > 0 ? `${fmtNum((r.cost(qty) / chosenTotal) * 100, 0)} %` : dash}</td>
                </tr>
              ),
            )}
          </tbody>
          <tfoot>
            <tr className="sm-grid-total">
              <td className="sm-first" colSpan={7}>{t('Coût total par pièce', 'Total cost per piece')}</td>
              {breaks.map((b) => (
                <td key={b.quantity} className={b.quantity === qty ? 'q-on' : ''}>{d4(per(b.cost, b.quantity))}</td>
              ))}
              <td />
            </tr>
            <tr>
              <td className="sm-first" colSpan={7}>{t('Marge', 'Margin')}</td>
              {breaks.map((b) => (
                <td key={b.quantity} className={b.quantity === qty ? 'q-on' : ''}>{fmtNum(b.marginPct, 1)} %</td>
              ))}
              <td />
            </tr>
            <tr className="sm-grid-total">
              <td className="sm-first" colSpan={7}>{t('Prix de vente par pièce', 'Selling price per piece')}</td>
              {breaks.map((b) => (
                <td key={b.quantity} className={b.quantity === qty ? 'q-on' : ''}>{d4(b.unitPrice)}</td>
              ))}
              <td />
            </tr>
            <tr>
              <td className="sm-first" colSpan={7}>{t('Prix de vente total', 'Total selling price')}</td>
              {breaks.map((b) => (
                <td key={b.quantity} className={b.quantity === qty ? 'q-on' : ''}><strong>{fmtMoney(b.price)}</strong></td>
              ))}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="faint small sm-note">
        {t('Les lignes jaunes sont faites par un fournisseur. La mise en route et la vitesse viennent du catalogue des opérations : elles décrivent la machine, mais le prix utilise pour l’instant le taux et la mise en route ($) de la ligne.', 'Yellow lines are done by a supplier. Make-ready and speed come from the operations catalog: they describe the machine, but the price currently uses the line’s rate and set-up ($).')}
      </p>
    </details>
  );
}
