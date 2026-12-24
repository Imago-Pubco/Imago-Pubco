import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { analyseStep, total, type Line, type LineId, type StepAnalysis } from '../prodfloor/analysis';
import { MOVE_REASONS, isOpen, wasteText } from '../prodfloor/model';
import { UNIT, useFloor, useNow, type Floor } from '../prodfloor/shared';

const LABEL: Record<LineId, [string, string]> = {
  hours: ['Temps machine', 'Machine time'], makeready: ['dont mise en train', 'of which make-ready'], good: ['Bonnes', 'Good'], waste: ['Rebut et rejets', 'Scrap and rejects'], pulls: ['Pull Sheets', 'Pull Sheets'], cost: ['Coût machine', 'Machine cost'],
};

function useFormat() {
  const { t, fmtNum, fmtMoney } = useI18n();
  const one = (l: { id: LineId }, n: number | undefined, unit = '') => (n === undefined ? '—' : l.id === 'cost' ? fmtMoney(n) : l.id === 'hours' || l.id === 'makeready' ? `${fmtNum(n, 2)} h` : `${fmtNum(n)}${l.id === 'pulls' ? '' : unit && ` ${unit}`}`);
  const diff = (l: Line) => (l.diff === undefined ? '—' : l.diff === 0 ? '=' : `${l.diff > 0 ? '+' : '−'}${one(l, Math.abs(l.diff))}${l.est ? ` (${l.diff > 0 ? '+' : '−'}${fmtNum(Math.abs(l.diff / l.est) * 100)} %)` : ''}`);
  return { t, one, diff };
}

/** Estimated against actual, step by step, with every difference and the reason people gave. Final once every step is finished. */
export function JobAnalysis({ woId }: { woId: string }) {
  const { t, one, diff } = useFormat();
  const { can } = useAuth();
  const f = useFloor(woId);
  const now = useNow(f.cards.some((c) => c.woId === woId && isOpen(c)));
  const steps = f.steps.map((x) => analyseStep(x, f.cards, f.entries, now, can('estimating.pricing.view') ? f.rateOf : undefined));
  if (!steps.length) return null;
  const done = steps.filter((s) => s.done).length;
  const final = done === steps.length;
  const sums = (['hours', 'cost'] as const).map((id) => total(steps, id)).filter((s) => s.id !== 'cost' || can('estimating.pricing.view'));
  const moved = steps.filter((s) => s.machineChanged).length;
  return (
    <section className="fl-card pg-card fl-wide ja">
      <header>
        <h2>{t('Estimé et réel', 'Estimated and actual')}</h2>
        <span className={`pg-sum ${final ? 'is-ok' : 'is-open'}`}>{final ? t('Analyse finale', 'Final analysis') : t(`En cours : ${done} étapes finies sur ${steps.length}`, `In progress: ${done} of ${steps.length} steps finished`)}</span>
      </header>
      <p className="small faint">{t('Les totaux comptent les étapes finies.', 'Totals count finished steps.')}</p>
      <div className="ja-sums">
        {sums.map((s) => <div key={s.id}><small>{t(...LABEL[s.id])}</small><b className={s.bad ? 'is-bad' : ''}>{s.count ? diff(s) : '—'}</b><small>{s.count ? `${one(s, s.est)} → ${one(s, s.real)}` : t('rien à comparer encore', 'nothing to compare yet')}{s.missing > 0 && ` · ${s.id === 'cost' ? t(`taux ou temps manquant sur ${s.missing} étape(s)`, `rate or time missing on ${s.missing} step(s)`) : t(`temps manquant sur ${s.missing} étape(s)`, `time missing on ${s.missing} step(s)`)}`}</small></div>)}
        <div><small>{t('Machines changées', 'Machines changed')}</small><b>{moved}</b><small>{t(`sur ${steps.length} étapes`, `of ${steps.length} steps`)}</small></div>
      </div>
      {steps.map((s) => <Step key={s.x.id} s={s} f={f} />)}
    </section>
  );
}

function Step({ s, f }: { s: StepAnalysis; f: Floor }) {
  const { t, one, diff } = useFormat();
  const { lang, fmtNum } = useI18n();
  const { x } = s;
  const unit = t(...UNIT[x.unit]);
  const reason = (id: string) => { const r = MOVE_REASONS.find((m) => m.id === id); return r ? t(r.fr, r.en) : id; };
  const plan = x.plan;
  const waste = wasteText(f.entries.filter((e) => e.woId === x.wo.id && e.opKey === x.key), lang).split('\n').filter(Boolean);
  const why: [string, string][] = [
    ...(plan?.reason ? [[t('Planification', 'Planning'), `${x.planned.machine} → ${plan.machine} : ${reason(plan.reason)} (${plan.by})`] as [string, string]] : []),
    ...(x.state?.moves ?? []).filter((m) => !m.refused).map((m): [string, string] => [t('Machine changée', 'Machine changed'), `${m.from.machine || m.from.center} → ${m.to.machine || m.to.center} : ${reason(m.reason)}${m.note ? ` — ${m.note}` : ''} (${m.by})`]),
    ...s.stops.map((p): [string, string] => [p.kind === 'down' ? t('Bris', 'Breakdown') : t('Attente', 'Waiting'), `${fmtNum(p.hours, 2)} h, ${p.machine}${p.note ? ` — ${p.note}` : ''}`]),
    ...waste.map((w): [string, string] => [t('Rebut', 'Waste'), w]),
    ...(x.state?.missed ? [['Pull Sheets', x.state.missed] as [string, string]] : []),
    ...(x.work.note ? [['Note', x.work.note] as [string, string]] : []),
  ];
  return (
    <div className="ja-step">
      <h3>{x.op.label} <small>{s.done ? t('terminée', 'finished') : s.touched ? t('en cours', 'in progress') : t('pas commencée', 'not started')}</small></h3>
      {s.touched && (
        <table className="table">
          <thead><tr><th /><th className="num">{t('Estimé', 'Estimated')}</th><th className="num">{t('Réel', 'Actual')}</th><th className="num">{t('Différence', 'Difference')}</th></tr></thead>
          <tbody>
            <tr><td>Machine</td><td className="num">{x.planned.machine || t('non précisée', 'not set')}</td><td className="num">{s.machines.join(', ') || '—'}</td><td className="num">{s.machineChanged ? t('changée', 'changed') : x.planned.machine && s.machines.length ? '=' : '—'}</td></tr>
            {s.lines.filter((l) => l.est !== undefined || l.real !== undefined).map((l) => <tr key={l.id}><td>{t(...LABEL[l.id])}</td><td className="num">{one(l, l.est, unit)}</td><td className="num">{one(l, l.real, unit)}</td><td className={`num ${l.bad ? 'is-bad' : ''}`}>{diff(l)}</td></tr>)}
          </tbody>
        </table>
      )}
      {s.touched && why.length > 0 && <dl>{why.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    </div>
  );
}
