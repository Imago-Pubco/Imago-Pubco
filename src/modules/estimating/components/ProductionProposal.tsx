import { useEffect, useMemo, useState } from 'react';
import { Check, Factory, Printer, Undo2 } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { estOperations, estPresses, materials } from '../stores';
import { ensureCatalogs } from '../items';
import { itemChosenPrice, opCost } from '../extras';
import { applyProposal, proposeProduction, toItemOperation, withdrawProposal, PROPOSED_NOTE } from '../production';
import { useEstSettings } from '../ui';
import { blankComponent } from './ProductionPanels';
import type { EstimateItem } from '../types';

interface Props {
  item: EstimateItem;
  seeCosts: boolean;
  editable: boolean;
  onChange: (item: EstimateItem) => void;
  onClose: () => void;
}

/** Proposes how to price the item (press, operations, subcontracting), lets the estimator review what changed, then confirm. */
export function ProductionProposal({ item, seeCosts, editable, onChange, onClose }: Props) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const settings = useEstSettings();
  const { rows: presses } = useCollection(estPresses);
  const { rows: defs } = useCollection(estOperations);
  const { rows: mats } = useCollection(materials);

  useEffect(() => {
    ensureCatalogs().catch(() => {});
  }, []);

  const material = mats.find((m) => m.id === item.spec.materialId);
  const qty = item.production?.qty ?? item.quantity ?? item.quantities[0] ?? 0;
  const base = useMemo(() => withdrawProposal(item), [item]);
  const proposal = useMemo(() => proposeProduction(base, presses, defs), [base, presses, defs]);

  /** Which extra steps are on, and the hours of each. Everything the shop does itself or subcontracts, apart from what the base budget already counts. */
  const [chosen, setChosen] = useState<Record<string, number>>({});
  useEffect(() => {
    setChosen(Object.fromEntries(proposal.steps.filter((s) => !s.covered && s.def).map((s) => [s.key, s.amount])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal.steps.map((s) => `${s.key}:${s.def?.id ?? ''}`).join(',')]);

  const prod = item.production;
  const press = presses.find((p) => p.id === prod?.pressId);
  const after = itemChosenPrice(item, material, settings);
  const added = (item.operations ?? []).filter((o) => prod?.opIds.includes(o.id));
  const money = (n: number) => (seeCosts ? fmtMoney(n) : '—');

  const apply = () => {
    const before = itemChosenPrice(base, material, settings);
    onChange(applyProposal(base, proposal, chosen, blankComponent, { qty, unit: before?.unitPrice ?? 0, total: before?.price ?? 0 }, new Date().toISOString()));
  };
  const confirm = () => prod && onChange({ ...item, production: { ...prod, status: 'confirmed', confirmedAt: new Date().toISOString() } });
  const reopen = () => prod && onChange({ ...item, production: { ...prod, status: 'proposed', confirmedAt: undefined } });
  const withdraw = () => onChange(withdrawProposal(item));

  const title = prod?.status === 'confirmed' ? t('Gabarit de soumission confirmé', 'Quote template confirmed') : prod ? t('Revue du gabarit de soumission', 'Quote template review') : t('Gabarit de soumission proposé', 'Proposed quote template');

  const footer = !prod ? (
    <>
      <button type="button" className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>
      <button type="button" className="btn btn-primary" disabled={!editable} onClick={apply}>{t('Appliquer à l’item', 'Apply to the item')}</button>
    </>
  ) : prod.status === 'proposed' ? (
    <>
      <button type="button" className="btn" onClick={withdraw} disabled={!editable}><Undo2 size={14} /> {t('Retirer la proposition', 'Withdraw the proposal')}</button>
      <button type="button" className="btn btn-primary" onClick={confirm} disabled={!editable}><Check size={14} /> {t('Confirmer le gabarit', 'Confirm the template')}</button>
    </>
  ) : (
    <>
      <button type="button" className="btn" onClick={reopen} disabled={!editable}>{t('Réviser à nouveau', 'Review again')}</button>
      <button type="button" className="btn btn-primary" onClick={onClose}>{t('Fermer', 'Close')}</button>
    </>
  );

  return (
    <Modal open onClose={onClose} title={title} large footer={footer}>
      <div className="pp">
        <p className="pp-item"><strong>{item.name || t('Item', 'Item')}</strong> · {fmtNum(qty)} {t('ex.', 'pcs')}</p>

        {!prod && (
          <>
            <p className="muted pp-intro">{t('Voici comment chiffrer la soumission de cet item, d’après sa configuration et les machines du catalogue. Rien ne change tant que tu n’appliques pas la proposition.', 'This is how to price the quote for this item, from its configuration and the machines in the catalog. Nothing changes until you apply the proposal.')}</p>
            <div className="pp-press">
              <Printer size={18} />
              <div>
                <strong>{proposal.press ? proposal.press.name : t('Aucune impression', 'No printing')}</strong>
                {proposal.pressReason && <div className="faint small">{t(proposal.pressReason)}</div>}
              </div>
            </div>
            <div className="pp-steps">
              {proposal.steps.map((s) => {
                const on = s.key in chosen;
                const op = toItemOperation(s, chosen[s.key] ?? s.amount);
                return (
                  <div key={s.key} className={`pp-step ${s.covered ? 'covered' : ''}`}>
                    <label className="pp-check">
                      <input type="checkbox" checked={s.covered || on} disabled={s.covered || !s.def || !editable} onChange={(e) => setChosen((x) => { const n = { ...x }; if (e.target.checked) n[s.key] = s.amount; else delete n[s.key]; return n; })} />
                    </label>
                    <div className="pp-main">
                      <strong>{t(s.label)}</strong>{' '}
                      <span className={`badge ${s.kind === 'external' ? 'badge-warn' : ''}`}>{s.kind === 'external' ? t('Sous-traitance', 'Subcontract') : t('Interne', 'In house')}</span>{' '}
                      {s.covered && <span className="badge">{t('Inclus au budget', 'In the budget')}</span>}
                      {!s.def && <span className="badge badge-warn">{t('Hors catalogue', 'Not in catalog')}</span>}
                      <div className="faint small">{t(s.reason)}</div>
                    </div>
                    {!s.covered && s.def && on && (
                      <div className="pp-amt">
                        {s.def.unit === 'hour' ? (
                          <label className="row small" style={{ gap: 6 }}>
                            <input className="input input-sm num" type="number" min={0} step="0.25" style={{ width: 70 }} value={chosen[s.key] ?? 0} onChange={(e) => setChosen((x) => ({ ...x, [s.key]: Math.max(0, +e.target.value || 0) }))} /> h
                          </label>
                        ) : <span className="faint small">× 1</span>}
                        <strong className="num">{op ? money(opCost(op, qty)) : '—'}</strong>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="faint small">{t('Les heures sont des estimations de départ, à ajuster. Les taux viennent du catalogue des opérations (Estimation → Base de données) : un taux à 0 $ ne change pas le budget.', 'Hours are starting estimates to adjust. Rates come from the operations catalog: a $0 rate does not change the budget.')}</p>
          </>
        )}

        {prod && (
          <>
            <div className="pp-badge">
              <span className={`badge ${prod.status === 'confirmed' ? 'badge-ok' : 'badge-warn'}`}>{prod.status === 'confirmed' ? t('Confirmé', 'Confirmed') : t('À confirmer', 'To confirm')}</span>
              <span className="faint small">
                {prod.status === 'confirmed' && prod.confirmedAt ? `${t('Confirmé le', 'Confirmed on')} ${new Date(prod.confirmedAt).toLocaleDateString()}` : `${t('Proposé le', 'Proposed on')} ${new Date(prod.at).toLocaleDateString()}`}
              </span>
            </div>
            <h4 className="pp-h"><Factory size={15} /> {t('Ce qui a changé sur l’item', 'What changed on the item')}</h4>
            <ul className="pp-changes">
              {press && <li>{t('Presse', 'Press')} : <strong>{press.name}</strong></li>}
              {added.length === 0 && !press && <li className="faint">{t('Aucun changement : tout est déjà compris dans le budget de base.', 'No change: everything is already in the base budget.')}</li>}
              {added.map((o) => (
                <li key={o.id}>
                  {t('Opération ajoutée', 'Operation added')} : <strong>{o.name}</strong> ({o.kind === 'external' ? t('sous-traitance', 'subcontract') : t('interne', 'in house')}{o.unit === 'hour' ? `, ${fmtNum(o.amount)} h` : ''}) — {money(opCost(o, qty))}
                </li>
              ))}
            </ul>
            <h4 className="pp-h">{t('Budget', 'Budget')}</h4>
            <div className="pp-budget">
              <div><span className="faint small">{t('Avant', 'Before')}</span><strong>{money(prod.beforeUnit)}</strong><span className="faint small">{t('l’unité', 'per unit')}</span></div>
              <span className="pp-arrow">→</span>
              <div><span className="faint small">{t('Après', 'After')}</span><strong>{money(after?.unitPrice ?? 0)}</strong><span className="faint small">{t('l’unité', 'per unit')}</span></div>
              <div className="pp-total"><span className="faint small">{t('Total', 'Total')}</span><strong>{money(prod.beforeTotal)} → {money(after?.price ?? 0)}</strong></div>
            </div>
            <p className="faint small">
              {t('Tu peux ajuster les opérations dans l’item avant de confirmer. Les lignes ajoutées portent la note', 'You can adjust the operations in the item before confirming. Added lines carry the note')} « {PROPOSED_NOTE} ».
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
