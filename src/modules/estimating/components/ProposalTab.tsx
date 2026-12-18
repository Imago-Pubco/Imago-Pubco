import { Printer, Undo2 } from 'lucide-react';
import { useI18n } from '@/i18n';
import { PROPOSAL_FIELDS, proposalAuto, proposalText, type ProposalField } from '../proposal';
import type { EstimateItem, ItemProposal, Material, OperationDef } from '../types';
import type { ItemPrice } from '../extras';

const LABEL: Record<ProposalField, [string, string]> = {
  project: ['Nom du projet', 'Project name'],
  formats: ['Formats', 'Formats'],
  paper: ['Papier / Support', 'Paper / Stock'],
  print: ['Impression', 'Printing'],
  supplied: ['Fichier fourni', 'Artwork supplied'],
  proof: ['Épreuve', 'Proof'],
  operations: ['Opérations', 'Operations'],
  packaging: ['Emballage', 'Packaging'],
  delivery: ['Livraison', 'Delivery'],
  notes: ['Notes', 'Notes'],
};
/** Height in rows of each field (the long ones get room). */
const ROWS: Record<ProposalField, number> = { project: 1, formats: 4, paper: 2, print: 2, supplied: 1, proof: 1, operations: 4, packaging: 2, delivery: 2, notes: 6 };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface Props {
  item: EstimateItem;
  qty: number;
  mats: Material[];
  defs: OperationDef[];
  prices: ItemPrice[];
  editable: boolean;
  onChange: (p: Partial<EstimateItem>) => void;
  onCosts: () => void;
}

/** The proposal the customer reads for one item: generated texts you can type over, and the price per quantity. */
export function ProposalTab({ item, qty, mats, defs, prices, editable, onChange, onCosts }: Props) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const auto = proposalAuto(item, qty, mats, defs);
  const text = proposalText(item, qty, mats, defs);
  const p: ItemProposal = item.proposal ?? {};
  const mode = p.priceMode ?? 'unit';
  const patch = (x: Partial<ItemProposal>) => onChange({ proposal: { ...p, ...x } });
  const clear = (k: ProposalField | 'intro') => {
    const next = { ...p };
    delete next[k];
    onChange({ proposal: next });
  };
  const money = (n: number) => fmtMoney(mode === 'thousand' ? n * 1000 : n);

  const field = (k: ProposalField | 'intro', label: string, rows: number) => {
    const typed = p[k] !== undefined && p[k] !== auto[k];
    return (
      <div className="pr-row" key={k}>
        <span className="pr-label">{label}{k === 'intro' ? '' : ' :'}</span>
        <div className="pr-box">
          <textarea
            className={`textarea pr-text ${typed ? 'pr-typed' : 'pr-auto'}`}
            rows={rows}
            disabled={!editable}
            aria-label={label}
            value={text[k]}
            onChange={(e) => patch({ [k]: e.target.value })}
          />
          {typed && editable && (
            <button type="button" className="pr-reset" title={t('Remettre le texte généré', 'Back to the generated text')} aria-label={t('Remettre le texte généré', 'Back to the generated text')} onClick={() => clear(k)}>
              <Undo2 size={14} />
            </button>
          )}
        </div>
      </div>
    );
  };

  const print = () => {
    const w = window.open('', '_blank', 'width=820,height=1000');
    if (!w) return;
    const rows = PROPOSAL_FIELDS.filter((k) => text[k].trim()).map((k) => `<tr><th>${esc(t(...LABEL[k]))} :</th><td>${esc(text[k]).replace(/\n/g, '<br>')}</td></tr>`).join('');
    const price = prices.map((x) => `<tr><td>${esc(fmtNum(x.quantity))}</td><td class="r">${esc(money(x.unitPrice))}</td><td class="r"><b>${esc(fmtMoney(x.price))}</b></td></tr>`).join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(item.name)}</title><style>body{font:14px/1.45 Arial,sans-serif;margin:40px;color:#111}h1{font-size:20px;margin:0 0 6px}p{margin:0 0 18px}table{border-collapse:collapse;width:100%;margin-bottom:22px}th{width:150px;text-align:right;vertical-align:top;padding:6px 14px 6px 0;font-weight:700}td{padding:6px 0;vertical-align:top}.p th,.p td{border-bottom:1px solid #ccc;text-align:left;padding:6px 8px;width:auto}.r{text-align:right}</style></head><body><h1>${esc(item.name)}</h1><p>${esc(text.intro)}</p><table>${rows}</table><table class="p"><thead><tr><th>${esc(t('Quantité', 'Quantity'))}</th><th class="r">${esc(mode === 'thousand' ? t('Prix / 1 000', 'Price / 1,000') : t('Prix / un.', 'Price / unit'))}</th><th class="r">${esc(t('Total', 'Total'))}</th></tr></thead><tbody>${price}</tbody></table></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  return (
    <div className="pr">
      <p className="faint small" style={{ margin: '0 0 10px' }}>
        {t('Ce que le client lit pour cet item. Le texte bleu est généré à partir de l’item ; tapez dessus pour le remplacer (il devient noir, ↺ remet le texte généré). Aucun coût ni marge.', 'What the customer reads for this item. Blue text is generated from the item; type over it to replace it (it turns black, ↺ brings the generated text back). No costs or margins.')}
      </p>
      {field('intro', t('Introduction', 'Introduction'), 2)}
      {PROPOSAL_FIELDS.map((k) => field(k, t(...LABEL[k]), ROWS[k]))}

      <div className="pr-row pr-prices">
        <span className="pr-label">{t('Afficher', 'Show')} :</span>
        <div className="pr-box">
          <div className="pr-modes">
            <label><input type="checkbox" disabled={!editable} checked={mode === 'unit'} onChange={() => patch({ priceMode: 'unit' })} /> {t('prix unitaire', 'unit price')}</label>
            <label><input type="checkbox" disabled={!editable} checked={mode === 'thousand'} onChange={() => patch({ priceMode: 'thousand' })} /> {t('prix au 1000', 'price per 1,000')}</label>
          </div>
          <table className="table pr-table">
            <thead>
              <tr>
                <th>{t('Quantité', 'Quantity')}</th>
                <th className="num">{mode === 'thousand' ? t('Prix / 1 000', 'Price / 1,000') : t('Prix / un.', 'Price / unit')}</th>
                <th className="num">{t('Total', 'Total')}</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((x) => (
                <tr key={x.quantity} className={x.quantity === qty ? 'pr-chosen' : undefined}>
                  <td>{fmtNum(x.quantity)}</td>
                  <td className="num">{money(x.unitPrice)}</td>
                  <td className="num"><strong>{fmtMoney(x.price)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="pr-actions">
        <button type="button" className="btn" onClick={onCosts}>‹ {t('Sommaire des coûts', 'Cost summary')}</button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={print}><Printer size={15} /> {t('Imprimer / PDF', 'Print / PDF')}</button>
      </div>
    </div>
  );
}
