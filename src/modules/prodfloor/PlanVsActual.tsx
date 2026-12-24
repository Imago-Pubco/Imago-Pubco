import { useI18n } from '@/i18n';
import type { Times, byMachine, counts } from './model';
import { UNIT } from './shared';
import type { FloorStep } from './steps';

/** Hours, quantities and waste of one step against the estimate. `rateOf` (a machine's $/h) adds the cost line. */
export function PlanVsActual({ x, time, count, machines, rateOf }: { x: FloorStep; time: Times; count: ReturnType<typeof counts>; machines: ReturnType<typeof byMachine>; rateOf?: (machine: string) => number | undefined }) {
  const { t, fmtNum, fmtMoney } = useI18n();
  const good = count.good;
  const waste = count.scrap + count.rejects;
  const u = t(...UNIT[x.unit]);
  const planRate = rateOf?.(x.planned.machine);
  const rates = machines.map((m) => (m.time.machine ? rateOf?.(m.machine) : 0));
  const cost = { plan: planRate ? x.hours * planRate : undefined, real: rateOf && !rates.includes(undefined) ? machines.reduce((n, m, i) => n + m.time.machine * (rates[i] ?? 0), 0) : undefined };
  const h = (n: number) => `${fmtNum(n, 2)} h`;
  const rows: [string, string, string, boolean?][] = [
    [t('Temps machine', 'Machine time'), h(x.hours), h(time.machine), x.hours > 0 && time.machine > x.hours],
    [t('Mise en train', 'Make-ready'), x.makeready ? h(x.makeready) : '—', h(time.by.makeready), !!x.makeready && time.by.makeready > x.makeready],
    [t('Production', 'Production'), x.makeready && x.hours > x.makeready ? h(x.hours - x.makeready) : '—', h(time.by.run)],
    [t('Main-d’œuvre', 'Labour'), '—', h(time.labour)],
    [t('Arrêts (bris, attente)', 'Stops (breakdown, waiting)'), '—', h(time.by.down + time.by.wait), time.by.down > 0],
    [t('Bonnes', 'Good'), `${fmtNum(x.target)} ${u}`, `${fmtNum(good)} ${u}`, x.status === 'done' && good < x.target],
    [t('Rebut et rejets', 'Scrap and rejects'), `${fmtNum(x.allowance)} ${u}`, `${fmtNum(waste)} ${u}`, waste > x.allowance],
    ...(cost.plan !== undefined || !!cost.real ? [[t('Coût machine', 'Machine cost'), cost.plan ? fmtMoney(cost.plan) : '—', cost.real === undefined ? '—' : fmtMoney(cost.real), !!cost.plan && (cost.real ?? 0) > cost.plan] as [string, string, string, boolean]] : []),
    // More than one machine did it: each with its own hours and good count.
    ...(machines.length > 1 ? machines.map((m): [string, string, string] => [`· ${m.machine || t('Sans machine', 'No machine')}`, m.machine === x.planned.machine ? t('prévue', 'planned') : '—', `${h(m.time.machine)} · ${fmtNum(m.count.good)} ${u}`]) : []),
  ];
  return (
    <table className="table pfl-plan">
      <thead><tr><th /><th className="num">{t('Prévu', 'Plan')}</th><th className="num">{t('Réel', 'Actual')}</th></tr></thead>
      <tbody>{rows.map(([k, p, a, over]) => <tr key={k}><td>{k}</td><td className="num">{p}</td><td className="num" style={over ? { color: 'var(--err)', fontWeight: 700 } : undefined}>{a}</td></tr>)}</tbody>
    </table>
  );
}
