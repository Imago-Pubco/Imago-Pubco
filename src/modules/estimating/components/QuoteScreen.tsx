import { useState } from 'react';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { materials } from '../stores';
import { chosenQty, itemChosenPrice, itemPriceBreaks } from '../extras';
import { withdrawProposal } from '../production';
import { useEstSettings } from '../ui';
import { ProductionProposal } from './ProductionProposal';
import { ProductionPanels } from './ProductionPanels';
import type { EstimateItem } from '../types';

interface Props {
  item: EstimateItem;
  seeCosts: boolean;
  editable: boolean;
  onChange: (item: EstimateItem) => void;
  onClose: () => void;
}

/** The quote of one item laid out like the shop's costing screen: quantities, components, global operations, packaging, transport. */
export function QuoteScreen({ item, seeCosts, editable, onChange, onClose }: Props) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const settings = useEstSettings();
  const { rows: mats } = useCollection(materials);
  const [view, setView] = useState<'build' | 'summary'>('build');
  const [menu, setMenu] = useState(false);
  const [template, setTemplate] = useState(false);

  const material = mats.find((m) => m.id === item.spec.materialId);
  const qty = chosenQty(item);
  const prod = item.production;
  const patch = (p: Partial<EstimateItem>) => onChange({ ...item, ...p });
  const money = (n: number) => (seeCosts ? fmtMoney(n) : '—');

  /** Quantities: sorted, no duplicates, and the chosen one always among them. */
  const setQuantities = (list: number[], chosen = qty) => {
    const qs = [...new Set(list.filter((n) => n > 0))].sort((a, b) => a - b);
    if (!qs.length) return;
    patch({ quantities: qs, quantity: qs.includes(chosen) ? chosen : qs[0] });
  };

  const after = itemChosenPrice(item, material, settings);
  const confirmTemplate = () => prod && patch({ production: { ...prod, status: 'confirmed', confirmedAt: new Date().toISOString() } });

  const templateBar = (
    <div className={`qs-template ${prod?.status ?? 'none'}`}>
      <div>
        <strong>{t('Gabarit de soumission', 'Quote template')}</strong>{' '}
        <span className={`badge ${prod?.status === 'confirmed' ? 'badge-ok' : prod ? 'badge-warn' : ''}`}>
          {prod?.status === 'confirmed' ? t('Confirmé', 'Confirmed') : prod ? t('À confirmer', 'To confirm') : t('Aucun', 'None')}
        </span>
        <div className="faint small">
          {prod
            ? `${t('Budget', 'Budget')} : ${money(prod.beforeUnit)} → ${money(after?.unitPrice ?? 0)} ${t('l’unité', 'per unit')}`
            : t('Une proposition de presse, d’opérations et de sous-traitance, d’après la configuration et vos machines.', 'A proposed press, operations and subcontracting, from the configuration and your machines.')}
        </div>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn btn-sm" onClick={() => setTemplate(true)}>{prod ? t('Voir les changements', 'See the changes') : t('Proposer un gabarit', 'Propose a template')}</button>
        {prod?.status === 'proposed' && editable && <button type="button" className="btn btn-primary btn-sm" onClick={confirmTemplate}><Check size={14} /> {t('Confirmer', 'Confirm')}</button>}
      </div>
    </div>
  );

  return (
    <Modal open onClose={onClose} title={t('Soumission', 'Quote')} wide>
      <div className="qs">
        <div className="qs-bar">
          <h3>{item.name || t('Item sans nom', 'Unnamed item')}</h3>
          <div className="row" style={{ gap: 10 }}>
            <div className="qs-menu">
              <button type="button" className="btn btn-sm" onClick={() => setMenu((m) => !m)}>{t('Actions', 'Actions')} <ChevronDown size={14} /></button>
              {menu && (
                <div className="qs-menu-list" onMouseLeave={() => setMenu(false)}>
                  <button type="button" onClick={() => { setMenu(false); setTemplate(true); }}>{prod ? t('Voir le gabarit', 'See the template') : t('Proposer un gabarit', 'Propose a template')}</button>
                  {prod && editable && <button type="button" onClick={() => { setMenu(false); onChange(withdrawProposal(item)); }}>{t('Retirer la proposition', 'Withdraw the proposal')}</button>}
                  <button type="button" onClick={() => { setMenu(false); onClose(); }}>{t('Fermer', 'Close')}</button>
                </div>
              )}
            </div>
            <button type="button" className="btn btn-primary" onClick={() => setView(view === 'build' ? 'summary' : 'build')}>
              {view === 'build' ? t('Sommaire & Proposition', 'Summary & Proposal') : t('Retour au chiffrage', 'Back to costing')}
            </button>
          </div>
        </div>

        {view === 'build' && (
          <>
            {templateBar}
            <section className="card qs-qty">
              <div className="qs-qty-left">
                <strong className="qs-title">{t('Quantités', 'Quantities')}</strong>
                <div className="qs-chips">
                  {item.quantities.map((q) => (
                    <div key={q} className={`qs-chip ${q === qty ? 'on' : ''}`}>
                      <button type="button" className="qs-pick" title={t('Quantité retenue', 'Chosen quantity')} onClick={() => patch({ quantity: q })}>{fmtNum(q)}</button>
                      {editable && item.quantities.length > 1 && (
                        <button type="button" className="qs-x" aria-label={t('Retirer', 'Remove')} onClick={() => setQuantities(item.quantities.filter((x) => x !== q))}><X size={12} /></button>
                      )}
                    </div>
                  ))}
                  {editable && (
                    <button type="button" className="qs-add" aria-label={t('Ajouter une quantité', 'Add a quantity')} onClick={() => {
                      const raw = window.prompt(t('Nouvelle quantité', 'New quantity'), String((item.quantities[item.quantities.length - 1] ?? 1000) * 2));
                      const n = Math.round(Number(String(raw ?? '').replace(/[\s,]/g, '')));
                      if (n > 0) setQuantities([...item.quantities, n]);
                    }}><Plus size={18} /></button>
                  )}
                </div>
                <div className="faint small">{t('La quantité en rouge est celle du chiffrage ci-dessous.', 'The quantity in red is the one costed below.')}</div>
              </div>
              <label className="qs-desc">
                <span className="faint small">{t('Description additionnelle', 'Additional description')}</span>
                <input className="input" disabled={!editable} value={item.description ?? ''} onChange={(e) => patch({ description: e.target.value })} />
              </label>
            </section>
            <ProductionPanels item={item} onChange={patch} qty={qty} editable={editable} />
          </>
        )}

        {view === 'summary' && (
          <section className="card qs-sum">
            <h4>{t('Sommaire & Proposition', 'Summary & Proposal')}</h4>
            <table className="table qs-table">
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
                {itemPriceBreaks(item, material, settings).map((p) => (
                  <tr key={p.quantity} className={p.quantity === qty ? 'on' : ''}>
                    <td>{fmtNum(p.quantity)}{p.quantity === qty ? ` · ${t('retenue', 'chosen')}` : ''}</td>
                    {seeCosts && <td className="num">{fmtMoney(p.cost)}</td>}
                    {seeCosts && <td className="num">{p.marginPct} %</td>}
                    <td className="num">{money(p.unitPrice)}</td>
                    <td className="num"><strong>{money(p.price)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {item.description && <p className="muted" style={{ marginBottom: 0 }}>{item.description}</p>}
            {prod?.status !== 'confirmed' && <p className="faint small" style={{ marginBottom: 0 }}>{t('Le gabarit de soumission n’est pas encore confirmé.', 'The quote template is not confirmed yet.')}</p>}
          </section>
        )}
      </div>

      {template && <ProductionProposal item={item} seeCosts={seeCosts} editable={editable} onChange={onChange} onClose={() => setTemplate(false)} />}
    </Modal>
  );
}
