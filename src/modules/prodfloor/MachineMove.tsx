import { useState } from 'react';
import { ArrowRight, Check, Repeat, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { MOVE_REASONS, isOpen, needsOk, placeName, sameArea, type Move, type Place } from './model';
import type { Floor } from './shared';
import type { FloorStep } from './steps';
import { answerMove, askMove, moveStep } from './stores';

/** The operator says which machine really does the step, and why. Another area is another process: a supervisor confirms. */
export function MoveModal({ x, from, f, onClose }: { x: FloorStep; from: Place; f: Floor; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [center, setCenter] = useState(from.center);
  const [machine, setMachine] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const to: Place = { center, machine };
  const machines = f.machinesOf(center).filter((m) => m !== from.machine);
  const ask = needsOk(from, to, f.supervisor);
  const other = !sameArea(from, to);
  const running = f.cards.filter((c) => c.woId === x.wo.id && c.opKey === x.key && isOpen(c) && c.userId !== f.me.id).map((c) => c.name);
  const ready = (machine || (other && !machines.length)) && reason && (reason !== 'other' || note.trim());
  const save = async () => {
    setBusy(true);
    try {
      const why = { reason, ...(note.trim() ? { note: note.trim() } : {}) };
      if (ask) await askMove(x, to, why, f.me);
      else await moveStep({ ...x, place: from }, to, why, f.me);
      toast(ask ? t('Demande envoyée au superviseur.', 'Request sent to the supervisor.') : t(`L’étape est maintenant sur ${placeName(to)}.`, `The step is now on ${placeName(to)}.`));
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`${t('Changer de machine', 'Change machine')} — ${x.wo.no}`} footer={<><button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={!ready || busy} onClick={save}>{ask ? t('Demander au superviseur', 'Ask the supervisor') : t('Changer', 'Change')}</button></>}>
      <div className="pfl-form">
        <p>{t('Maintenant', 'Now')} : <b>{placeName(from)}</b></p>
        <div className="field"><span>{t('Secteur', 'Work area')}</span>
          <div className="pfl-chips pfl-chips-sm">{f.centers.map((c) => <button key={c} type="button" className="btn btn-sm" aria-pressed={center === c} onClick={() => { setCenter(c); setMachine(''); }}>{c}</button>)}</div></div>
        <div className="field"><span>{t('Nouvelle machine', 'New machine')} *</span>
          {machines.length ? <div className="pfl-chips">{machines.map((m) => <button key={m} type="button" className="btn" aria-pressed={machine === m} onClick={() => setMachine(m)}>{m}</button>)}</div> : <span className="small muted">{t('Aucune autre machine dans ce secteur.', 'No other machine in this area.')}</span>}</div>
        <div className="field"><span>{t('Pourquoi', 'Why')} *</span>
          <div className="pfl-chips">{MOVE_REASONS.map((r) => <button key={r.id} type="button" className="btn" aria-pressed={reason === r.id} onClick={() => setReason(r.id)}>{t(r.fr, r.en)}</button>)}</div></div>
        <label className="field"><span>Note{reason === 'other' && ' *'}</span><textarea className="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {ask && <p className="pfl-alert pfl-makeready">{t('Un autre secteur, c’est un autre procédé : un superviseur doit confirmer. La carte reste sur la machine actuelle d’ici là.', 'Another area is another process: a supervisor has to confirm. The card stays on the current machine until then.')}</p>}
        {!ask && running.length > 0 && <p className="small">{t(`Le temps de ${running.join(', ')} passera aussi sur la nouvelle machine.`, `The time of ${running.join(', ')} moves to the new machine too.`)}</p>}
      </div>
    </Modal>
  );
}

/** A change of process waiting for an answer: the supervisor confirms or refuses, the person who asked can take it back. */
export function MoveRequest({ x, f }: { x: FloorStep; f: Floor }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const ask = x.state?.ask;
  if (!ask) return null;
  const answer = async (how: 'ok' | 'no' | 'cancel') => {
    setBusy(true);
    try {
      await answerMove(x, how, f.me);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
    setBusy(false);
  };
  return (
    <section className="card card-pad pfl-handoff pfl-form">
      <h3><Repeat size={17} /> {t('Changement de procédé à confirmer', 'Change of process to confirm')}</h3>
      <MoveLine m={ask} />
      <div className="small muted">{ask.by} · {fmtDate(ask.at, true)}</div>
      <div className="row row-wrap" style={{ gap: 8 }}>
        {f.supervisor && <button className="btn btn-primary" disabled={busy} onClick={() => answer('ok')}><Check size={16} /> {t('Confirmer', 'Confirm')}</button>}
        {f.supervisor && <button className="btn" disabled={busy} onClick={() => answer('no')}><X size={16} /> {t('Refuser', 'Refuse')}</button>}
        {!f.supervisor && <span className="small">{t('En attente du superviseur.', 'Waiting for the supervisor.')}</span>}
        {!f.supervisor && ask.userId === f.me.id && <button className="btn btn-sm" disabled={busy} onClick={() => answer('cancel')}>{t('Retirer ma demande', 'Take back my request')}</button>}
      </div>
    </section>
  );
}

function MoveLine({ m }: { m: Pick<Move, 'from' | 'to' | 'reason' | 'note'> }) {
  const { t } = useI18n();
  const r = MOVE_REASONS.find((x) => x.id === m.reason);
  return <div>{placeName(m.from)} <ArrowRight size={14} style={{ verticalAlign: 'middle' }} /> <b>{placeName(m.to)}</b><div className="small">{r ? t(r.fr, r.en) : m.reason}{m.note && ` — ${m.note}`}</div></div>;
}

/** The machine planned, the one that did the work, and each change with its reason. Nothing when the plan was followed. */
export function MoveLog({ x }: { x: FloorStep }) {
  const { t, fmtDate } = useI18n();
  const moves = x.state?.moves;
  if (!moves?.length) return null;
  return (
    <div>
      <p className="small">{t('Machine estimée', 'Estimated machine')} : <b>{placeName(x.planned)}</b> {x.plan && <>· {t('planifiée', 'scheduled')} : <b>{placeName(x.plan)}</b> </>}· {t('réelle', 'actual')} : <b>{placeName(x.place)}</b></p>
      {moves.map((m) => (
        <div key={m.at} className="pfl-entry"><div><MoveLine m={m} /><div className="small muted">{m.by} · {fmtDate(m.at, true)}{m.okBy && ` · ${m.refused ? t('refusé par', 'refused by') : t('confirmé par', 'confirmed by')} ${m.okBy}`}</div></div>
          {m.refused && <span className="badge badge-err">{t('Refusé', 'Refused')}</span>}</div>
      ))}
    </div>
  );
}
