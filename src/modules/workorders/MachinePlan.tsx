import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui';
import { MOVE_REASONS, placeName, type Place } from '../prodfloor/model';
import { cardPath, useFloor, type Floor } from '../prodfloor/shared';
import type { FloorStep } from '../prodfloor/steps';
import { planMachine } from '../prodfloor/stores';

const SEP = '\u0001';

/** The planner names the machine of each step: all open dockets in Planning, one docket on its own page. */
export function MachinePlan({ woId, canManage }: { woId?: string; canManage: boolean }) {
  const { t } = useI18n();
  const f = useFloor(woId);
  const [all, setAll] = useState(!!woId);
  const steps = f.steps.filter((x) => x.status !== 'done' && x.place.center !== 'Prépresse' && f.machinesOf(x.place.center).length > 0);
  const open = steps.filter((x) => f.needsMachine(x));
  const shown = all ? steps : open;
  if (!steps.length) return null;
  return (
    <section className={`${woId ? 'fl-card' : 'card card-pad'} pg-card mp-card`}>
      <header>
        <h2>{t('Machine de chaque étape', 'Machine of each step')}</h2>
        <span className={`pg-sum ${open.length ? 'is-open' : 'is-ok'}`}><Wrench size={14} aria-hidden="true" /> {open.length ? t(`${open.length} à choisir`, `${open.length} to choose`) : t('Toutes choisies', 'All chosen')}</span>
        {!woId && <button type="button" className="btn btn-sm" aria-pressed={all} onClick={() => setAll(!all)}>{all ? t('Seulement à choisir', 'Only to choose') : t(`Voir les ${steps.length} étapes`, `See all ${steps.length} steps`)}</button>}
      </header>
      {shown.length > 0 && <ul>{shown.map((x) => <MachineRow key={x.id} x={x} f={f} canManage={canManage} withJob={!woId} />)}</ul>}
    </section>
  );
}

function MachineRow({ x, f, canManage, withJob }: { x: FloorStep; f: Floor; canManage: boolean; withJob: boolean }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [to, setTo] = useState<Place>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const started = f.cards.some((c) => c.woId === x.wo.id && c.opKey === x.key);
  // Only another machine than the estimate's needs a reason.
  const why = !!to && !!x.planned.machine && to.machine !== x.planned.machine;
  const cur = to ?? x.place;
  const save = async () => {
    setBusy(true);
    try {
      await planMachine(x, to!, why ? reason : '', f.me);
      setTo(undefined);
      setReason('');
    } catch (e) {
      toast((e as Error).message, 'err');
    }
    setBusy(false);
  };
  return (
    <li className="ps-row">
      <div>
        {withJob && <small><b className="mono">{x.wo.no}</b> {x.wo.customer}</small>}
        <b>{x.op.label}</b>
        <small>{t('Estimé', 'Estimated')} : {x.planned.machine || t('aucune machine', 'no machine')}</small>
      </div>
      {started ? (
        <small>{placeName(x.place)} · {can('floor.access') ? <Link to={cardPath(x.wo.id, x.key)}>{t('commencée : changer sur la carte', 'started: change it on the job card')}</Link> : t('commencée', 'started')}</small>
      ) : (
        <div className="mp-pick">
          <select className="select" disabled={!canManage || busy} aria-label={`${t('Machine', 'Machine')} — ${x.wo.no}, ${x.op.label}`} value={cur.machine ? cur.center + SEP + cur.machine : ''} onChange={(e) => { const [center, machine] = e.target.value.split(SEP); setTo(machine && machine !== x.place.machine ? { center, machine } : undefined); setReason(''); }}>
            <option value="">{t('Choisir la machine…', 'Choose the machine…')}</option>
            {[x.place.center, ...f.centers.filter((c) => c !== x.place.center && c !== 'Prépresse')].map((c) => <optgroup key={c} label={c}>{f.machinesOf(c).map((m) => <option key={m} value={c + SEP + m}>{m}</option>)}</optgroup>)}
          </select>
          {why && (
            <select className="select" aria-label={t('Pourquoi', 'Why')} value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">{t('Pourquoi ce changement ?', 'Why this change?')}</option>
              {MOVE_REASONS.map((r) => <option key={r.id} value={r.id}>{t(r.fr, r.en)}</option>)}
            </select>
          )}
          {to && <button type="button" className="btn btn-primary btn-sm" disabled={busy || (why && !reason)} onClick={save}>{t('Enregistrer', 'Save')}</button>}
        </div>
      )}
    </li>
  );
}
