/** What the operators recorded in Prod Floor on the operation a report is about: read from there, so nothing is typed twice. */
import { useMemo } from 'react';
import { collection, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { WASTE, clock, counts, times, wasteText, type Entry, type TimeCard } from '@/modules/prodfloor/model';
import type { Nonconformity } from './model';
import { photoUrl } from './stores';

const allEntries = collection<Entry>('dev.floorEntries');
const allCards = collection<TimeCard>('dev.floorCards');

/** The step's records, the oldest first, and what they already say of the form. */
export function useFloorFacts(nc: Pick<Nonconformity, 'workOrderId' | 'opKey'>) {
  const { lang } = useI18n();
  const e = useCollection(allEntries);
  const c = useCollection(allCards);
  return useMemo(() => {
    const own = (x: { woId: string; opKey: string }) => !!nc.opKey && x.woId === nc.workOrderId && x.opKey === nc.opKey;
    const entries = e.rows.filter(own).sort((a, b) => a.at.localeCompare(b.at));
    const n = counts(entries);
    return { entries, cards: c.rows.filter(own), description: wasteText(entries, lang), scrap: n.scrap, rejects: n.rejects, good: n.good };
  }, [e.rows, c.rows, nc.workOrderId, nc.opKey, lang]);
}
export type Facts = ReturnType<typeof useFloorFacts>;

export function FloorFacts({ facts }: { facts: Facts }) {
  const { t, fmtNum, fmtDate } = useI18n();
  const { entries, cards } = facts;
  if (!entries.length && !cards.length) return null;
  const time = times(cards, Date.now());
  const uniq = (l: (string | undefined)[]) => [...new Set(l.filter(Boolean))].join(', ');
  const h = (n: number) => clock(n * 36e5);
  const stops = cards.flatMap((c) => c.events.filter((x) => x.s === 'down').map((x) => ({ ...x, by: c.name })));
  const title = (e: Entry) => {
    if (e.kind === 'good') return `${t('Sortie', 'Output')}${e.no ? `, ${t('palette', 'skid')} ${e.no}` : ''} : ${fmtNum(e.qty)}`;
    if (e.kind === 'pull') return `Pull Sheet${e.no ? ` ${e.no}` : ''} : ${e.ok ? t('conforme', 'OK') : t('non conforme', 'not OK')}`;
    const w = WASTE.find((x) => x.id === e.reason);
    return `${t('Rebut', 'Waste')}${w ? `, ${t(w.fr, w.en)}` : ''} : ${fmtNum(e.qty)}`;
  };
  const rows: [string, string][] = [
    [t('Opérateur', 'Operator'), uniq([...cards.map((c) => c.name), ...entries.map((e) => e.by)])],
    [t('Machine', 'Machine'), uniq([...cards.map((c) => c.machine), ...entries.map((e) => e.machine)]) || uniq(cards.map((c) => c.center))],
    [t('Mise en train', 'Make-ready'), h(time.by.makeready)],
    [t('Production', 'Production'), h(time.by.run)],
    ...(time.by.down ? [[t('Bris de machine', 'Breakdown'), h(time.by.down)] as [string, string]] : []),
    [t('Bonnes', 'Good'), fmtNum(facts.good)],
  ];
  return (
    <section className="nc-floor">
      <h4>{t('Inscrit par l’opérateur dans Prod Floor', 'Recorded by the operator in Prod Floor')}</h4>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl>
      {stops.map((s) => <p key={s.at} className="small"><b>{t('Bris de machine', 'Breakdown')}</b>{s.note && ` : ${s.note}`} <span className="faint">{s.by} · {fmtDate(s.at, true)}</span></p>)}
      {entries.map((e) => (
        <div key={e.id} className={`nc-floor-row${e.kind === 'waste' || e.ok === false ? ' is-bad' : ''}`}>
          <div><b>{title(e)}</b>{e.note && <div>{e.note}</div>}<div className="small faint">{e.by} · {fmtDate(e.at, true)}</div></div>
          {!!e.photoIds?.length && (
            <div className="nc-floor-photos">
              {e.photoIds.map((id, i) => <a key={id} href={photoUrl(id)} target="_blank" rel="noreferrer"><img src={photoUrl(id)} alt={`${title(e)}, photo ${i + 1}`} /></a>)}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
