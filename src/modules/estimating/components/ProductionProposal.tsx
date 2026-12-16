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
  const proposal = useMemo(() => proposeProduction(base, presses, defs, settings, material), [base, presses, defs, settings, material]);

  /** Which steps are on, and the hours of each. Ticked by default: every step of the catalog that has a rate. The estimator ticks or unticks the rest. */
  const [chosen, setChosen] = useState<Record<string, number>>({});
  useEffect(() => {
    setChosen(Object.fromEntries(proposal.steps.filter((s) => s.suggested && s.def).map((s) => [s.key, s.amount])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal.steps.map((s) => `${s.key}:${s.def?.id ?? ''}`).join(',')]);

  // The budget this selection gives, live, against the budget without the template.
  const beforeP = useMemo(() => itemChosenPrice(base, material, settings), [base, material, settings]);
  const preview = useMemo(
    () => itemChosenPrice(applyProposal(base, proposal, chosen, blankComponent, { qty, unit: 0, total: 0 }, ''), material, settings),
    [base, proposal, chosen, material, settings, qty],
  );
  const prod = item.production;
  const press = presses.find((p) => p.id === prod?.pressId);
  const after = itemChosenPrice(item, material, settings);
  const added = [...(item.operations ?? []), ...(item.components ?? []).flatMap((c) => c.operations)].filter((o) => prod?.opIds.includes(o.id));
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
            <p className="muted pp-intro">{t('Soumission presque complète, construite avec les opérations de ton catalogue d’après la configuration de l’item. Vérifie, coche ou décoche, puis applique.', 'An almost complete quote built from your operations catalog and the item’s configuration. Review, tick or untick, then apply.')}</p>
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
                const amount = chosen[s.key] ?? s.amount;
                const op = toItemOperation(s, amount);
                const cost = op ? opCost(op, qty) : 0;
                const unpriced = !!s.def && !s.suggested;
                return (
                  <div key={s.key} className={`pp-step ${on ? 'on' : ''}`}>
                    <label className="pp-check">
                      <input type="checkbox" checked={on} disabled={!s.def || !editable} onChange={(e) => setChosen((x) => { const n = { ...x }; if (e.target.checked) n[s.key] = s.amount; else delete n[s.key]; return n; })} />
                    </label>
                    <div className="pp-main">
                      <strong>{t(s.label)}</strong>{' '}
                      <span className={`badge ${s.kind === 'external' ? 'badge-warn' : ''}`}>{s.kind === 'external' ? t('Sous-traitance', 'Subcontract') : t('Interne', 'In house')}</span>{' '}
                      {s.def && <span className="badge">{s.def.name}</span>}{' '}
                      {!s.def && <span className="badge badge-warn">{t('Hors catalogue', 'Not in catalog')}</span>}
                      {unpriced && <span className="badge badge-warn">{t('Taux à 0 $', 'Rate $0')}</span>}
                      <div className="faint small">{t(s.reason)}</div>
                      {s.def && (
                        <div className="faint small">
                          {fmtMoney(s.def.rate)} / {t(s.def.unit === 'hour' ? { fr: 'heure', en: 'hour' } : s.def.unit === 'unit' ? { fr: 'pièce', en: 'piece' } : s.def.unit === 'thousand' ? { fr: '1 000', en: '1,000' } : { fr: 'forfait', en: 'flat' })}
                          {s.def.setup ? ` + ${fmtMoney(s.def.setup)} ${t('de mise en route', 'set-up')}` : ''}
                          {s.basis ? ` · ${t(s.basis)}` : ''}
                          {s.replaces && seeCosts ? ` · ${t('remplace', 'replaces')} ${fmtMoney(s.baseCost)} ${t('du budget de base', 'of the base budget')}` : ''}
                        </div>
                      )}
                      {unpriced && on && <div className="small" style={{ color: 'var(--danger, #c0392b)' }}>{t('Le catalogue n’a pas de taux pour cette opération : la cocher retire le coût de base sans le remplacer. Règle le taux dans Base de données → Opérations.', 'The catalog has no rate for this operation: ticking it removes the base cost without replacing it. Set the rate in Database → Operations.')}</div>}
                    </div>
                    {s.def && (
                      <div className="pp-amt">
                        {on && s.def.unit === 'hour' && !((s.def.speed ?? 0) > 0) ? (
                          <label className="row small" style={{ gap: 6 }}>
                            <input className="input input-sm num" type="number" min={0} step="0.25" style={{ width: 70 }} disabled={!editable} value={amount} onChange={(e) => setChosen((x) => ({ ...x, [s.key]: Math.max(0, +e.target.value || 0) }))} /> h
                          </label>
                        ) : on ? <span className="faint small">× {fmtNum(amount)}</span> : null}
                        <strong className="num">{on ? money(cost) : '—'}</strong>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="pp-budget pp-live">
              <div><span className="faint small">{t('Budget sans gabarit', 'Budget without template')}</span><strong>{money(beforeP?.unitPrice ?? 0)}</strong><span className="faint small">{t('l’unité', 'per unit')}</span></div>
              <span className="pp-arrow">→</span>
              <div><span className="faint small">{t('Avec cette sélection', 'With this selection')}</span><strong>{money(preview?.unitPrice ?? 0)}</strong><span className="faint small">{t('l’unité', 'per unit')}</span></div>
              <div className="pp-total"><span className="faint small">{t('Total', 'Total')}</span><strong>{money(beforeP?.price ?? 0)} → {money(preview?.price ?? 0)}</strong></div>
            </div>
            <p className="faint small">{t('Chaque ligne cochée prend la place de l’étape correspondante du budget de base, avec les taux, les mises en route et les vitesses de ton catalogue des opérations. Coche ou décoche ce que tu veux : le budget se recalcule. Rien n’est appliqué avant « Appliquer à l’item ».', 'Each ticked line takes the place of the matching step of the base budget, with the rates, set-ups and speeds of your operations catalog. Tick or untick anything: the budget recalculates. Nothing is applied until “Apply to the item”.')}</p>          </>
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
                  {t('Opération ajoutée', 'Operation added')} : <strong>{o.name}</strong> ({o.kind === 'external' ? t('sous-traitance', 'subcontract') : t('interne', 'in house')}{o.unit === 'hour' ? `, ${fmtNum(o.amount, 2)} h` : ''}) — {money(opCost(o, qty))}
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
