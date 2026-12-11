import { useState } from 'react';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import { LOST_REASONS, type LostInfo } from '../lost';
import { Field } from './ClientForm';

interface Props {
  open: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (info: Omit<LostInfo, 'at' | 'userId'>) => void;
}

/** Asks why the quote was lost: tick one or more reasons, add a note. "Other" needs a text; "competitor" asks who and for how much. */
export function LostReasonModal({ open, busy, onClose, onConfirm }: Props) {
  const { t } = useI18n();
  const [reasons, setReasons] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [competitor, setCompetitor] = useState('');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');

  const has = (k: string) => reasons.includes(k);
  const toggle = (k: string) => setReasons((r) => (r.includes(k) ? r.filter((x) => x !== k) : [...r, k]));
  const valid = reasons.length > 0 && (!has('other') || other.trim().length > 0);

  const submit = () => {
    const p = Number(price.replace(/[\s$]/g, '').replace(',', '.'));
    onConfirm({
      reasons,
      ...(has('other') ? { other: other.trim() } : {}),
      ...(has('competitor') && competitor.trim() ? { competitor: competitor.trim() } : {}),
      ...(has('competitor') && p > 0 ? { competitorPrice: p } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Pourquoi la soumission est perdue ?', 'Why was the quote lost?')}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={submit}>{t('Marquer comme perdue', 'Mark as lost')}</button>
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>{t('Cochez une ou plusieurs raisons : elles servent aux statistiques.', 'Tick one or more reasons: they feed the statistics.')}</p>
      <div className="lost-list">
        {LOST_REASONS.map((r) => (
          <div key={r.key}>
            <label className="check lost-opt">
              <input type="checkbox" checked={has(r.key)} onChange={() => toggle(r.key)} /> {t(r.label)}
              {r.key === 'other' && <span className="faint small"> ({t('texte obligatoire', 'text required')})</span>}
            </label>
            {r.key === 'competitor' && has('competitor') && (
              <div className="lost-sub">
                <Field label={t('Lequel ? (facultatif)', 'Which one? (optional)')}>
                  <input className="input" value={competitor} onChange={(e) => setCompetitor(e.target.value)} />
                </Field>
                <Field label={t('Prix du concurrent (facultatif)', 'Competitor price (optional)')}>
                  <input className="input" inputMode="decimal" placeholder="$" value={price} onChange={(e) => setPrice(e.target.value)} />
                </Field>
              </div>
            )}
            {r.key === 'other' && has('other') && (
              <div className="lost-sub">
                <input className="input" autoFocus value={other} onChange={(e) => setOther(e.target.value)} placeholder={t('Précisez la raison', 'Specify the reason')} aria-label={t('Autre raison', 'Other reason')} />
              </div>
            )}
          </div>
        ))}
      </div>
      <Field label={t('Note', 'Note')} span={3}>
        <textarea className="textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Détails utiles pour plus tard', 'Useful details for later')} />
      </Field>
    </Modal>
  );
}
