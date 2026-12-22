import { useState, type ReactNode } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n, type L } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { LostReasonModal } from '@/modules/estimating/components/LostReasonModal';
import { COMMERCIAL_LABEL, type CommercialStage, type OpportunityRow, type Warning } from '../opportunities';
import { moveOpportunity } from '../opportunityStore';

export const WARNING_LABEL: Record<Warning, L> = {
  no_amount: { fr: 'Aucun montant : inscrivez un revenu estimé.', en: 'No amount: enter an estimated revenue.' },
  no_cost: { fr: 'Coût inconnu : le profit et la marge ne peuvent pas être calculés.', en: 'Unknown cost: profit and margin cannot be calculated.' },
  no_rate: { fr: 'Aucun taux de change USD : ce montant n’est pas compté en CAD.', en: 'No USD exchange rate: this amount is not counted in CAD.' },
  schedule: { fr: 'Le total des factures prévues ne correspond plus au revenu estimé.', en: 'The expected invoices no longer add up to the estimated revenue.' },
  order_missing: { fr: 'Commande introuvable dans Business Central : le montant confirmé est utilisé.', en: 'Order not found in Business Central: the confirmed amount is used.' },
  order_shared: { fr: 'Commande déjà comptée sur une autre opportunité.', en: 'Order already counted on another opportunity.' },
  order_lost: { fr: 'Marquée perdue, mais une commande y est liée.', en: 'Marked as lost, but an order is linked to it.' },
  bc_unread: { fr: 'Business Central n’a pas été lu : le montant confirmé de la commande est utilisé.', en: 'Business Central was not read: the confirmed order amount is used.' },
};

export function CommercialBadge({ stage }: { stage: CommercialStage | null }) {
  const { t } = useI18n();
  if (!stage) return <span className="badge">{t('À classer', 'To sort')}</span>;
  return <span className={`badge ${stage === 'won' ? 'badge-ok' : stage === 'lost' ? 'badge-err' : 'badge-info'}`}>{t(COMMERCIAL_LABEL[stage])}</span>;
}

/** Reads « 1 234,56 » or 1,234.56; null when empty, NaN when it is not a number. */
export function parseAmount(v: string): number | null {
  const s = v.replace(/[\s\u00a0\u202f$%]/g, '');
  if (!s) return null;
  // With both signs the last one is the decimal; a lone comma followed by 3 digits groups thousands only in 1,234.56 style.
  const n = s.includes(',') && s.includes('.') ? (s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')) : s.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : NaN;
}

/** Asks what a commercial move needs (why it is lost, why it is reopened), then makes it. */
export function useMoves(onDone: () => void) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const [asking, setAsking] = useState<{ row: OpportunityRow; to: CommercialStage } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (row: OpportunityRow, to: CommercialStage, extra: Parameters<typeof moveOpportunity>[2] = {}) => {
    setBusy(true);
    try {
      await moveOpportunity(row, to, extra, user?.id);
      toast(`${row.no} : ${t(COMMERCIAL_LABEL[to])}`);
      setAsking(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
      onDone();
    }
  };
  const move = (row: OpportunityRow, to: CommercialStage) => {
    if (row.commercialStage === to) return;
    if (to === 'lost' || row.commercialStage === 'won' || row.commercialStage === 'lost') {
      setNote('');
      setAsking({ row, to });
    } else void run(row, to);
  };
  const reopening = asking && (asking.row.commercialStage === 'won' || asking.row.commercialStage === 'lost');
  const dialogs: ReactNode = asking && (reopening ? (
    <NoteModal title={t(`${asking.row.no} : pourquoi changer une vente ${asking.row.commercialStage === 'won' ? 'gagnée' : 'perdue'} ?`, `${asking.row.no}: why change a ${asking.row.commercialStage} sale?`)}
      note={note} setNote={setNote} busy={busy} onClose={() => setAsking(null)}
      onConfirm={() => void run(asking.row, asking.to, { note, ...(asking.to === 'lost' ? { lost: { reasons: ['other'], other: note } } : {}) })} />
  ) : <LostReasonModal open busy={busy} onClose={() => setAsking(null)} onConfirm={(lost) => void run(asking.row, 'lost', { lost })} />);
  return { move, busy, dialogs };
}

function NoteModal({ title, note, setNote, busy, onClose, onConfirm }: { title: string; note: string; setNote: (v: string) => void; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const { t } = useI18n();
  return (
    <Modal open onClose={onClose} title={title} footer={<><button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={busy || !note.trim()} onClick={onConfirm}>{t('Confirmer', 'Confirm')}</button></>}>
      <label className="field"><span>{t('Raison', 'Reason')}</span><textarea className="textarea" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></label>
    </Modal>
  );
}
