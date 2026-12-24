import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronRight, Factory, Lock, MapPin, MessageSquare, Wrench } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { clock, isOpen, openCard, placeFor, stateOf, type Place } from './model';
import { STATE_UI, UNIT, cardPath, today as todayYmd, useFloor, useNow, type Floor } from './shared';
import { byPriority, type FloorStep } from './steps';

/** The operator's first screen: where to report today, then the machine's jobs in the planning's order. */
export function FloorHome() {
  const { t } = useI18n();
  const f = useFloor();
  const today = todayYmd();
  const person = f.people.find((x) => x.id === f.me.id);
  const assigned = placeFor(person, today);
  const [picked, setPicked] = useState<Place | null>(null);
  const place = picked ?? assigned ?? null;
  const areas = person?.centers.length && !f.supervisor ? person.centers : f.centers;
  const mine = openCard(f.cards, f.me.id);
  const now = useNow(!!mine);

  const mineStep = mine && f.steps.find((x) => x.wo.id === mine.woId && x.key === mine.opKey);
  const here: FloorStep[] = !place ? [] : f.steps
    .filter((x) => x.status !== 'done' && x.place.center === place.center && (!place.machine || !x.place.machine || x.place.machine === place.machine))
    .sort(byPriority);
  const machines = place ? f.machinesOf(place.center) : [];

  return (
    <Page wide>
      <PageHeader eyebrow="Prod Floor" title={t(`Bonjour ${f.me.name.split(' ')[0]}`, `Hello ${f.me.name.split(' ')[0]}`)} />
      {mine && (
        <Link to={cardPath(mine.woId, mine.opKey)} className={`pfl-now ${STATE_UI[stateOf(mine)].cls}`}>
          <span><b>{mineStep?.wo.no}</b> · {mine.machine || mine.center}<br />{t(STATE_UI[stateOf(mine)].fr, STATE_UI[stateOf(mine)].en)}</span>
          <span className="pfl-now-time">{clock(now - Date.parse(mine.events.at(-1)!.at))}</span>
          <ChevronRight size={24} />
        </Link>
      )}
      <section className="card card-pad pfl-place">
        <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
          <MapPin size={26} />
          <div>
            <div className="small muted">{assigned ? t('Aujourd’hui, vous êtes attendu à', 'Today, report to') : t('Aucun poste assigné aujourd’hui. Choisissez où vous travaillez.', 'No station assigned today. Pick where you are working.')}</div>
            {assigned && <div className="pfl-place-name">{assigned.machine || assigned.center}{assigned.machine && <span className="muted"> · {assigned.center}</span>}</div>}
          </div>
        </div>
        <div className="pfl-picks">
          <span className="label">{t('Secteur', 'Work area')}</span>
          <div className="pfl-chips">{areas.map((c) => <button key={c} className="btn" aria-pressed={place?.center === c} onClick={() => setPicked({ center: c, machine: assigned?.center === c ? assigned.machine : '' })}>{c}</button>)}</div>
          {place && machines.length > 0 && (
            <>
              <span className="label">{t('Machine', 'Machine')}</span>
              <div className="pfl-chips">
                <button className="btn" aria-pressed={!place.machine} onClick={() => setPicked({ center: place.center, machine: '' })}>{t('Toutes', 'All')}</button>
                {machines.map((m) => <button key={m} className="btn" aria-pressed={place.machine === m} onClick={() => setPicked({ center: place.center, machine: m })}>{m}</button>)}
              </div>
            </>
          )}
        </div>
      </section>
      {place && (
        <>
          <h3 className="pfl-h">{t('Priorités', 'Priorities')} — {place.machine || place.center}</h3>
          {!here.length ? (
            <div className="card"><Empty icon={<Factory size={36} />} title={t('Rien de planifié ici', 'Nothing planned here')} /></div>
          ) : (
            <div className="pfl-queue">
              {here.map((x, i) => <QueueCard key={x.id} x={x} n={i + 1} place={place} floor={f} today={today} />)}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

function QueueCard({ x, n, place, floor, today }: { x: FloorStep; n: number; place: Place; floor: Floor; today: string }) {
  const { t, fmtDate, fmtNum } = useI18n();
  const team = floor.cards.filter((c) => c.woId === x.wo.id && c.opKey === x.key && isOpen(c));
  const late = !!x.day && x.day < today;
  const pct = x.target ? Math.min(100, Math.round(((x.work.floor?.good ?? 0) / x.target) * 100)) : 0;
  return (
    <Link to={cardPath(x.wo.id, x.key)} state={{ place }} className="card pfl-item">
      <span className="pfl-rank">{n}</span>
      <span className="pfl-item-main">
        <span className="row row-wrap" style={{ gap: 8 }}><b className="mono">{x.wo.no}</b><b>{x.wo.customer}</b>{team.length > 0 && <span className={`badge ${STATE_UI[stateOf(team[0])].cls}`}>{t(STATE_UI[stateOf(team[0])].fr, STATE_UI[stateOf(team[0])].en)} · {team.map((c) => c.name).join(', ')}</span>}</span>
        <span>{x.op.label}{x.op.group && x.op.group !== 'Globale' && ` · ${x.op.group}`}</span>
        <span className="small pfl-machine"><Wrench size={13} /> {x.place.machine ? <b>{x.place.machine}</b> : <span className="muted">{t('Machine à choisir par la planification', 'Machine to be chosen by planning')}</span>}</span>
        <span className="small muted row row-wrap" style={{ gap: 10 }}>
          <span style={late ? { color: 'var(--err)', fontWeight: 600 } : undefined}><CalendarDays size={13} /> {x.day ? fmtDate(x.day) : t('non planifié', 'not scheduled')}{late && t(' · en retard', ' · late')}</span>
          <span>{fmtNum(x.qtyIn)} {t(...UNIT[x.unit])}</span>
          <span>{x.hours > 0 ? `${fmtNum(x.hours, 2)} h` : t('temps non estimé', 'time not estimated')}</span>
        </span>
        {x.before.length > 0 && <span className="small" style={{ color: 'var(--warn)' }}><MessageSquare size={13} /> {t('Attend', 'Waits for')} : {x.before.join(', ')}</span>}
        {x.wo.status === 'hold' && <span className="small" style={{ color: 'var(--err)' }}><Lock size={13} /> {t('Dossier en attente', 'Docket on hold')}</span>}
        {x.held.length > 0 && <span className="small" style={{ color: 'var(--err)' }}><Lock size={13} /> {t('Approbation manquante', 'Missing approval')} : {x.held.map((c) => t(c.fr, c.en)).join(', ')}</span>}
        {pct > 0 && <span className="pfl-bar" title={`${pct} %`}><i style={{ width: `${pct}%` }} /></span>}
      </span>
      <ChevronRight size={22} />
    </Link>
  );
}
