import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Boxes, CheckCircle2, ClipboardCheck, FileText, Lock, MessageSquare, Minus, Plus, Recycle, Repeat, Square, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, Modal, useToast } from '@/components/ui';
import { JobReports, useJobNc } from '../nonconformity/JobReports';
import { STATES, WASTE, byMachine, clock, counts, isOpen, openCard, placeFor, stateOf, times, type Entry, type Place, type State } from './model';
import { PATH, Photo, STATE_UI, UNIT, useFloor, useNow, type Floor } from './shared';
import { pullStatus, pullsFor } from '../workorders/pullSheets';
import type { FloorStep } from './steps';
import { addEntry, finish, removeEntry, setCrew, setState, startOn, type Worker } from './stores';
import { PhotoPicker, type Shot } from './PhotoPicker';
import { PlanVsActual } from './PlanVsActual';
import { MoveLog, MoveModal, MoveRequest } from './MachineMove';

export function JobCardPage() {
  const { woId = '', opKey = '' } = useParams();
  const { t } = useI18n();
  const f = useFloor();
  const x = f.steps.find((s) => s.wo.id === woId && s.key === opKey);
  if (!x) return <Page><Empty icon={<AlertTriangle size={36} />} title={f.loading ? t('Chargement…', 'Loading…') : t('Cette carte n’existe plus', 'This card no longer exists')}><Link className="btn" to={PATH}>{t('Retour', 'Back')}</Link></Empty></Page>;
  return <JobCard key={x.id} x={x} f={f} />;
}

type Dialog = 'good' | 'waste' | 'pull' | 'down' | 'finish' | 'move' | null;

function JobCard({ x, f }: { x: FloorStep; f: Floor }) {
  const { t, fmtDate, fmtNum } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const nc = useJobNc(x.wo.id);
  const from = (useLocation().state as { place?: Place } | null)?.place;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const own = (c: { woId: string; opKey: string }) => c.woId === x.wo.id && c.opKey === x.key;
  const opCards = f.cards.filter(own);
  const list = f.entries.filter(own).sort((a, b) => b.at.localeCompare(a.at));
  const mineAnywhere = openCard(f.cards, f.me.id);
  const mine = mineAnywhere && own(mineAnywhere) ? mineAnywhere : undefined;
  const elsewhere = mineAnywhere && !mine ? f.steps.find((s) => s.wo.id === mineAnywhere.woId && s.key === mineAnywhere.opKey) : undefined;
  const others = opCards.filter((c) => isOpen(c) && c.userId !== f.me.id);
  const now = useNow(opCards.some(isOpen));
  const c = counts(list);
  const time = times(opCards, now);
  const unit = t(...UNIT[x.unit]);
  const pieces = t(...UNIT.pieces);
  const sheets = x.unit === 'sheets';
  // A die cut turns sheets into pieces.
  const cutUps = sheets && x.place.center === 'Découpe' ? x.ups : undefined;
  const state = mine ? stateOf(mine) : 'stop';
  const done = x.status === 'done';
  const started = opCards.length > 0;
  const home = placeFor(f.people.find((p) => p.id === f.me.id), new Date(now).toLocaleDateString('en-CA'));
  const at = (p?: Place) => (p?.center === x.place.center ? p.machine : '');
  const place: Place = { center: x.place.center, machine: x.place.machine || mine?.machine || (f.needsMachine(x) ? '' : at(from) || at(home)) || '' };
  const noMachine = f.needsMachine(x);
  const made = c.good + c.scrap + c.rejects;
  const pull = x.pull && pullStatus(x.pull, x.qtyIn, made, c.pulls);
  const onHold = x.wo.status === 'hold';
  const blocked = done || onHold || x.held.length > 0;
  const files = f.steps.filter((s) => s.wo.id === x.wo.id && x.before.length === 0 && s.next.includes(x.op.label) && s.work.note);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  const go = (s: State) => {
    if (s === 'down') return setDialog('down');
    void act(() => (mine ? setState(mine, s, f.me) : startOn(x, f.me, place, s)));
  };
  const ui = STATE_UI[state];
  return (
    <Page wide>
      <Link to={PATH} className="small row" style={{ gap: 4, marginBottom: 8 }}><ArrowLeft size={16} /> {t('Mes priorités', 'My priorities')}</Link>
      <div className="pfl-title">
        <div>
          <div className="eyebrow">{place.machine || place.center}{place.machine && ` · ${place.center}`}</div>
          {!blocked && !x.state?.ask && <button className="btn btn-sm" style={{ marginTop: 4 }} onClick={() => setDialog('move')}><Repeat size={15} /> {t('Changer de machine', 'Change machine')}</button>}
          <h1><span className="mono">{x.wo.no}</span> — {x.wo.customer}</h1>
          <div className="muted">{x.item.name || x.wo.project} · <b>{x.op.label}</b>{x.op.group && x.op.group !== 'Globale' && ` · ${x.op.group}`}</div>
        </div>
        {can('workorders.access') && <Link className="btn pfl-file" to={`/workorders/dossier/${encodeURIComponent(x.wo.id)}`}><FileText size={16} /> {t('Dossier', 'Docket')}</Link>}
      </div>

      <div className="pfl-notices">
        {!done && <MoveRequest x={x} f={f} />}
        {files.map((s) => <section key={s.id} className="card card-pad pfl-handoff"><h3><MessageSquare size={17} /> {t(`Message de ${s.op.label}`, `Message from ${s.op.label}`)}</h3><p>{s.work.note}</p></section>)}
        {noMachine && !done && <p className="pfl-alert pfl-makeready"><AlertTriangle size={18} /> {t('La planification doit choisir la machine avant de commencer. Au besoin, utilisez « Changer de machine ».', 'Planning has to choose the machine before you start. If needed, use “Change machine”.')}</p>}
        {onHold && <p className="pfl-alert pfl-down"><Lock size={18} /> {t('Le dossier est en attente dans Projet.', 'The docket is on hold in Projet.')}</p>}
        {x.held.length > 0 && <p className="pfl-alert pfl-down"><Lock size={18} /> <span>{t('Pas encore disponible. Approbations manquantes', 'Not available yet. Missing approvals')} : <b>{x.held.map((h) => t(h.fr, h.en)).join(', ')}</b></span></p>}
        {x.before.length > 0 && !done && <p className="pfl-alert pfl-makeready"><AlertTriangle size={18} /> {t('L’étape d’avant n’est pas terminée', 'The step before is not finished')} : {x.before.join(', ')}</p>}
        <JobReports reports={nc.reports.filter((n) => n.opKey === x.key)} onOpen={nc.open} />
      </div>
      <div className="pfl-card">
        <div className="pfl-col">
          <section className={`card pfl-timer ${done ? 'pfl-run' : ui.cls}`}>
            <div className="pfl-timer-top">
              <span><ui.icon size={20} /> {done ? t('Étape terminée', 'Step finished') : mine ? t(ui.fr, ui.en) : t('Pas commencé pour vous', 'You have not started')}</span>
              {mine && <span className="pfl-clock" role="timer">{clock(now - Date.parse(mine.events.at(-1)!.at))}</span>}
            </div>
            <div className="small">{t('Machine sur cette étape', 'Machine time on this step')} : <b>{clock(time.machine * 36e5)}</b> / {fmtNum(x.hours, 2)} h {t('prévues', 'planned')}</div>
            {others.length > 0 && <div className="small">{t('Aussi sur cette carte', 'Also on this card')} : {others.map((o) => `${o.name} (${t(STATE_UI[stateOf(o)].fr, STATE_UI[stateOf(o)].en).toLowerCase()})`).join(', ')}</div>}
          </section>
          {elsewhere && !blocked && <p className="pfl-alert pfl-makeready">{t(`Votre temps court sur ${elsewhere.wo.no}. Commencer ici l’arrêtera là-bas.`, `Your time is running on ${elsewhere.wo.no}. Starting here stops it there.`)}</p>}
          {!done && (
            <div className="pfl-states">
              {(mine ? STATES : (['makeready', 'run'] as const)).map((s) => {
                const b = STATE_UI[s];
                return <button key={s} className={`btn pfl-state ${b.cls}`} aria-pressed={state === s} disabled={busy || blocked || noMachine || state === s} onClick={() => go(s)}><b.icon size={22} />{t(b.fr, b.en)}</button>;
              })}
            </div>
          )}
          {mine && (
            <div className="pfl-crew">
              <span>{t('Personnes au poste', 'People at the station')}</span>
              <button className="btn btn-icon" disabled={busy || mine.crew <= 1} aria-label={t('Une personne de moins', 'One person less')} onClick={() => act(() => setCrew(mine, mine.crew - 1, f.me))}><Minus size={18} /></button>
              <b>{mine.crew}</b>
              <button className="btn btn-icon" disabled={busy} aria-label={t('Une personne de plus', 'One more person')} onClick={() => act(() => setCrew(mine, mine.crew + 1, f.me))}><Plus size={18} /></button>
              <span className="spacer" />
              <button className="btn" disabled={busy} onClick={() => act(() => setState(mine, 'stop', f.me))}><Square size={16} /> {t('Arrêter mon temps', 'Stop my time')}</button>
            </div>
          )}
          <section className="card card-pad">
            <div className="pfl-progress">
              <span className="pfl-qty">{fmtNum(c.good)}</span>
              <span className="muted">/ {fmtNum(x.target)} {unit} {t('bonnes', 'good')}</span>
              {cutUps && <span className="badge badge-ok">= {fmtNum(c.good * cutUps)} {pieces}</span>}
            </div>
            <div className="pfl-bar"><i style={{ width: `${x.target ? Math.min(100, (c.good / x.target) * 100) : 0}%` }} /></div>
            <div className="small muted" style={{ marginTop: 6 }}>{t('Rebut et rejets', 'Scrap and rejects')} : <b style={c.scrap + c.rejects > x.allowance ? { color: 'var(--err)' } : undefined}>{fmtNum(c.scrap + c.rejects)}</b> / {fmtNum(x.allowance)} {t('permis', 'allowed')}</div>
            {pull && !done && (
              <p className={`pfl-pull${pull.late ? ' is-late' : ''}`} role={pull.late ? 'alert' : undefined}>
                <ClipboardCheck size={18} />
                <span><b>Pull Sheets : {fmtNum(c.pulls)} {t('sur', 'of')} {fmtNum(pull.total)}</b>
                  {pull.late > 0 ? ` · ${t(`${pull.late} en retard`, `${pull.late} late`)}` : pull.next !== undefined && ` · ${t(`prochaine à ${fmtNum(pull.next)} ${unit}`, `next at ${fmtNum(pull.next)} ${unit}`)}`}</span>
              </p>
            )}
            {!done && (
              <div className="pfl-add">
                <button className="btn" disabled={blocked || !started} onClick={() => setDialog('good')}><Boxes size={20} /> {t('Sortie (Output)', 'Output')}</button>
                {(x.pull || sheets || x.place.center.startsWith('Impression')) && <button className="btn" disabled={blocked || !started} onClick={() => setDialog('pull')}><ClipboardCheck size={20} /> {t('Pull Sheet', 'Pull Sheet')}</button>}
                <button className="btn" disabled={blocked || !started} onClick={() => setDialog('waste')}><Recycle size={20} /> {t('Rebut', 'Waste')}</button>
              </div>
            )}
          </section>
          {!done && <button className="btn btn-primary pfl-big" disabled={blocked || !started || busy} onClick={() => setDialog('finish')}><CheckCircle2 size={20} /> {t('Terminer l’étape', 'Finish the step')}</button>}
          <section className="card card-pad">
            <h3>{t('Inscrit sur cette carte', 'Recorded on this card')}</h3>
            {!list.length ? <p className="small muted">{t('Rien pour l’instant.', 'Nothing yet.')}</p> : list.map((e) => <EntryRow key={e.id} e={e} unit={unit} canRemove={!done && (e.userId === f.me.id || f.supervisor)} onRemove={() => act(() => removeEntry(e, f.me))} />)}
          </section>
        </div>

        <div className="pfl-col">
          <section className="card card-pad">
            <h3>{t('Ce qui est prévu', 'What is planned')}</h3>
            <dl className="pfl-facts">
              <Fact k={t('À recevoir', 'To receive')} v={`${fmtNum(x.qtyIn)} ${unit}`} />
              <Fact k={t('Bonnes à produire', 'Good to produce')} v={`${fmtNum(x.target)} ${unit}`} sub={cutUps ? `${fmtNum(x.target * cutUps)} ${pieces} (${cutUps} up)` : undefined} />
              <Fact k={t('Rebut permis', 'Waste allowance')} v={`${fmtNum(x.allowance)} ${unit}`} />
              {(x.pull || c.pulls > 0) && <Fact k="Pull Sheets" v={pull ? `${fmtNum(c.pulls)} / ${fmtNum(pull.total)}` : String(c.pulls)} sub={x.pull && `${t('1 à toutes les', '1 every')} ${fmtNum(x.pull.every)} ${unit}`} />}
              <Fact k={t('Temps prévu', 'Planned time')} v={`${fmtNum(x.hours, 2)} h`} sub={x.makeready ? t(`dont ${fmtNum(x.makeready, 2)} h de mise en train`, `incl. ${fmtNum(x.makeready, 2)} h make-ready`) : undefined} />
              <Fact k={t('Cadence', 'Speed')} v={x.perHour ? `${fmtNum(x.perHour)} /h` : '—'} />
              <Fact k={t('Personnes prévues', 'Planned people')} v={x.op.detail?.crew ? String(x.op.detail.crew) : '—'} />
              <Fact k={t('Planifié le', 'Planned on')} v={x.day ? fmtDate(x.day) : '—'} />
              <Fact k={t('Livraison', 'Delivery')} v={x.due ? fmtDate(x.due) : '—'} />
            </dl>
          </section>
          <section className="card card-pad">
            <h3>{t('Matériel', 'Material')}</h3>
            {x.op.materials?.length ? x.op.materials.map((m) => <div key={m.name} className="pfl-line"><span>{m.name}</span><b>{fmtNum(m.qty)} {m.unit}</b></div>) : <p className="small muted">{t('Aucun matériel lié à cette étape dans l’estimation.', 'No material linked to this step in the estimate.')}</p>}
            {x.op.detail?.notes && <p className="small"><b>Notes :</b> {x.op.detail.notes}</p>}
          </section>
          <section className="card card-pad"><h3>{t('Prévu et réel', 'Plan and actual')}</h3><PlanVsActual x={x} time={time} count={c} machines={byMachine(opCards, list, now)} rateOf={f.supervisor ? f.rateOf : undefined} /><MoveLog x={x} /></section>
          {x.next.length > 0 && <p className="small muted">{t('Ensuite', 'Next')} : {x.next.join(' · ')}</p>}
        </div>
      </div>

      {(dialog === 'good' || dialog === 'waste' || dialog === 'pull') && <EntryModal kind={dialog} x={x} list={list} unit={unit} ups={cutUps} machine={place.machine} me={f.me} onClose={() => setDialog(null)} onSaved={(wasted) => { if (wasted) void nc.check(x.op, { qty: x.item.qty, plans: x.item.plans }, c.scrap + c.rejects + wasted); }} />}
      {dialog === 'down' && <DownModal onClose={() => setDialog(null)} onOk={(note) => { setDialog(null); if (mine) void act(() => setState(mine, 'down', f.me, note)); }} />}
      {dialog === 'move' && <MoveModal x={x} from={place} f={f} onClose={() => setDialog(null)} />}
      {dialog === 'finish' && <FinishModal x={x} good={c.good} waste={c.scrap + c.rejects} pulled={c.pulls} unit={unit} onClose={() => setDialog(null)} onOk={(more, note, missed) => act(async () => {
        if (more > 0) await addEntry({ woId: x.wo.id, opKey: x.key, kind: 'good', qty: more, machine: place.machine }, f.me);
        await finish(x, f.me, note, missed);
        nav(PATH);
      })} busy={busy} />}
      {nc.modal}
    </Page>
  );
}

/** Last look at the totals before the step is ticked in Projet. */
function FinishModal({ x, good, waste, pulled, unit, busy, onClose, onOk }: { x: FloorStep; good: number; waste: number; pulled: number; unit: string; busy: boolean; onClose: () => void; onOk: (more: number, note: string, missed: string) => void }) {
  const { t, fmtNum } = useI18n();
  const [more, setMore] = useState('');
  const [note, setNote] = useState('');
  const n = Math.max(0, Math.round(Number(more)) || 0);
  const total = good + n;
  const missing = x.pull ? Math.max(0, pullsFor(x.pull, total + waste) - pulled) : 0;
  const [why, setWhy] = useState('');
  return (
    <Modal open onClose={onClose} title={`${t('Terminer l’étape', 'Finish the step')} — ${x.wo.no}`} footer={<><button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={busy || total <= 0 || (missing > 0 && !why.trim())} onClick={() => onOk(n, note.trim(), missing ? `${missing} Pull Sheets manquantes : ${why.trim()}` : '')}>{t('Terminer', 'Finish')}</button></>}>
      <div className="pfl-form">
        <p>{t('Bonnes inscrites', 'Good recorded')} : <b>{fmtNum(good)} {unit}</b> · {t('Rebut', 'Waste')} : <b>{fmtNum(waste)} {unit}</b></p>
        <label className="field"><span>{t('Bonnes pas encore inscrites', 'Good not recorded yet')} ({unit})</span><input className="input pfl-num" type="number" inputMode="numeric" min={0} value={more} onChange={(e) => setMore(e.target.value)} /></label>
        {total > 0 && total < x.target && <p className="pfl-alert pfl-makeready">{t(`Il manque ${fmtNum(x.target - total)} ${unit} sur ce qui était prévu.`, `${fmtNum(x.target - total)} ${unit} short of the plan.`)}</p>}
        {missing > 0 && <p className="pfl-alert pfl-down">{t(`Il manque ${fmtNum(missing)} Pull Sheets sur ${fmtNum(missing + pulled)}.`, `${fmtNum(missing)} of ${fmtNum(missing + pulled)} Pull Sheets are missing.`)}</p>}
        {missing > 0 && <label className="field"><span>{t('Pourquoi', 'Why')} *</span><input className="input" value={why} onChange={(e) => setWhy(e.target.value)} /></label>}
        <label className="field"><span>{x.next.length ? t(`Message pour l’étape suivante (${x.next.join(', ')})`, `Message for the next step (${x.next.join(', ')})`) : 'Note'}</span><textarea className="textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
    </Modal>
  );
}

function Fact({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return <div><dt>{k}</dt><dd>{v}{sub && <span className="small muted">{sub}</span>}</dd></div>;
}

function EntryRow({ e, unit, canRemove, onRemove }: { e: Entry; unit: string; canRemove: boolean; onRemove: () => void }) {
  const { t, fmtDate, fmtNum } = useI18n();
  const w = WASTE.find((x) => x.id === e.reason);
  const name = e.kind === 'good' ? `${t('Palette', 'Skid')} ${e.no ?? ''} · ${fmtNum(e.qty)} ${unit}` : e.kind === 'waste' ? `${w ? t(w.fr, w.en) : ''} · ${fmtNum(e.qty)} ${unit}` : t(`Pull Sheet${e.no ? ` n° ${e.no}` : ''}`, `Pull Sheet${e.no ? ` no. ${e.no}` : ''}`);
  return (
    <div className="pfl-entry">
      <div><b>{name}</b>{e.kind === 'pull' && <span className={`badge ${e.ok ? 'badge-ok' : 'badge-err'}`} style={{ marginLeft: 8 }}>{e.ok ? t('Conforme', 'OK') : t('Non conforme', 'Not OK')}</span>}
        {e.kind === 'waste' && <span className="badge" style={{ marginLeft: 8 }}>{w?.kind === 'scrap' ? t('rebut', 'scrap') : t('rejet', 'reject')}</span>}
        {e.note && <div className="small">{e.note}</div>}
        <div className="small muted">{e.by} · {fmtDate(e.at, true)}</div></div>
      {!!e.photoIds?.length && <div className="pfl-shots">{e.photoIds.map((id, i) => <Photo key={id} id={id} alt={`${name}, photo ${i + 1}`} />)}</div>}
      {canRemove && <button className="btn btn-ghost btn-icon btn-sm" onClick={onRemove} aria-label={t('Retirer', 'Remove')}><X size={16} /></button>}
    </div>
  );
}

function EntryModal({ kind, x, list, unit, ups, machine, me, onClose, onSaved }: { kind: Entry['kind']; x: FloorStep; onSaved: (wasted: number) => void; list: Entry[]; unit: string; ups?: number; machine: string; me: Worker; onClose: () => void }) {
  const { t, fmtNum } = useI18n();
  const toast = useToast();
  const [qty, setQty] = useState('');
  const [no, setNo] = useState(kind === 'good' ? String(Math.max(0, ...list.filter((e) => e.kind === 'good').map((e) => e.no ?? 0)) + 1) : x.pull ? String((list.filter((e) => e.kind === 'pull').length + 1) * x.pull.every) : '');
  const [reason, setReason] = useState('');
  const [ok, setOk] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const n = Math.round(Number(qty));
  // A pull sheet is a proof: without its picture there is nothing to show quality or the customer.
  const ready = kind === 'pull' ? ok !== null && shots.length > 0 && (ok || !!note.trim()) : n > 0 && (kind === 'good' || !!reason);
  const title = { good: t('Sortie (Output)', 'Output'), waste: t('Rebut à séparer', 'Waste to segregate'), pull: t('Pull Sheet', 'Pull Sheet') }[kind];
  const hint: ReactNode = kind === 'good' ? t('Photo de la palette finie et de son étiquette.', 'Picture of the finished skid and its label.') : kind === 'waste' ? t('Photo du rebut mis à part.', 'Picture of the waste set aside.') : t('Photo de la feuille, comme preuve (requise).', 'Picture of the sheet, as proof (required).');
  const save = async () => {
    setBusy(true);
    try {
      await addEntry({ woId: x.wo.id, opKey: x.key, kind, machine, qty: kind === 'pull' ? 0 : n, ...(Number(no) > 0 ? { no: Math.round(Number(no)) } : {}), ...(kind === 'waste' ? { reason } : {}), ...(kind === 'pull' ? { ok: !!ok } : {}), ...(note.trim() ? { note: note.trim() } : {}) }, me, shots.map((s) => s.file));
      onSaved(kind === 'waste' ? n : 0);
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`${title} — ${x.wo.no}`} footer={<><button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={!ready || busy} onClick={save}>{t('Enregistrer', 'Save')}</button></>}>
      <div className="pfl-form">
        {kind !== 'pull' && (
          <label className="field"><span>{t('Quantité', 'Quantity')} ({unit}) *</span><input className="input pfl-num" type="number" inputMode="numeric" min={1} autoFocus value={qty} onChange={(e) => setQty(e.target.value)} />
            {kind === 'good' && ups && n > 0 && <span className="small">= {fmtNum(n * ups)} {t('unités', 'units')} ({ups} up)</span>}</label>
        )}
        {kind === 'waste' && <div className="field"><span>{t('Pourquoi', 'Why')} *</span><div className="pfl-chips">{WASTE.map((w) => <button key={w.id} type="button" className="btn" aria-pressed={reason === w.id} onClick={() => setReason(w.id)}>{t(w.fr, w.en)}</button>)}</div></div>}
        {kind === 'pull' && <div className="pfl-chips"><button type="button" className="btn" aria-pressed={ok === true} onClick={() => setOk(true)}>{t('Conforme', 'OK')}</button><button type="button" className="btn" aria-pressed={ok === false} onClick={() => setOk(false)}>{t('Non conforme', 'Not OK')}</button></div>}
        {kind !== 'waste' && <label className="field"><span>{kind === 'good' ? t('Palette n°', 'Skid no.') : t('Pull Sheet n° (dans le tirage)', 'Sheet no. (in the run)')}</span><input className="input" type="number" inputMode="numeric" min={1} value={no} onChange={(e) => setNo(e.target.value)} /></label>}
        <div className="field"><span>{hint}</span>
          <PhotoPicker shots={shots} onChange={setShots} /></div>
        <label className="field"><span>Note{kind === 'pull' && ok === false && ' *'}</span><textarea className="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
    </Modal>
  );
}

function DownModal({ onClose, onOk }: { onClose: () => void; onOk: (note: string) => void }) {
  const { t } = useI18n();
  const [note, setNote] = useState('');
  return (
    <Modal open onClose={onClose} title={t('Bris de machine', 'Machine breakdown')} footer={<><button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button><button className="btn btn-primary" disabled={!note.trim()} onClick={() => onOk(note.trim())}>{t('Signaler le bris', 'Report the breakdown')}</button></>}>
      <div className="pfl-form">
        <label className="field"><span>{t('Que se passe-t-il?', 'What is happening?')}</span><textarea className="textarea" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <p className="small muted">{t('La page Équipe l’affiche au superviseur, et c’est noté à l’historique du dossier dans Projet.', 'The Team page shows it to the supervisor, and it is noted in the docket’s history in Projet.')}</p>
      </div>
    </Modal>
  );
}
