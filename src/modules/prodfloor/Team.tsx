import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Users } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { useCollection } from '@/data/db';
import { users } from '@/data/stores';
import { clock, isOpen, stateOf, type FloorPerson, type Place } from './model';
import { STATE_UI, cardPath, moveDay, today, useFloor, useNow } from './shared';
import { MoveLog, MoveRequest } from './MachineMove';
import { people } from './stores';

/** Supervisor: who is on what right now, and who reports where. */
export function TeamPage() {
  const { t, fmtDate } = useI18n();
  const f = useFloor();
  const { rows } = useCollection(users);
  const [day, setDay] = useState(today());
  const [q, setQ] = useState('');
  const live = f.cards.filter(isOpen);
  const now = useNow(live.length > 0);
  const list = rows.filter((u) => u.active && u.displayName.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.displayName.localeCompare(b.displayName));
  const asks = f.steps.filter((x) => x.state?.ask && x.status !== 'done');
  // The last week's changes: what was estimated on one machine and made on another.
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const moved = f.steps.filter((x) => x.state?.moves?.some((m) => m.at >= since));
  const save = async (id: string, patch: Partial<FloorPerson>) => {
    if ((await people.list()).some((p) => p.id === id)) await people.update(id, patch);
    else await people.insert({ id, centers: [], ...patch });
  };
  return (
    <Page wide>
      <PageHeader eyebrow="Prod Floor" title={t('Équipe', 'Team')} subtitle={t('Qui travaille sur quoi maintenant, et à quel poste chacun se présente.', 'Who is on what right now, and which station each person reports to.')} />
      <h3 className="pfl-h">{t('En ce moment', 'Right now')}</h3>
      {!live.length ? <div className="card"><Empty icon={<Users size={30} />} title={t('Personne n’a de temps en cours', 'Nobody has time running')} /></div> : (
        <div className="pfl-live">
          {live.map((c) => {
            const s = STATE_UI[stateOf(c)];
            const x = f.steps.find((y) => y.wo.id === c.woId && y.key === c.opKey);
            return (
              <Link key={c.id} to={cardPath(c.woId, c.opKey)} className={`card pfl-live-card ${s.cls}`}>
                <span className="row" style={{ justifyContent: 'space-between', gap: 8 }}><b>{c.machine || c.center}</b><span className="pfl-now-time">{clock(now - Date.parse(c.events.at(-1)!.at))}</span></span>
                <span>{t(s.fr, s.en)}{c.events.at(-1)!.note && ` — ${c.events.at(-1)!.note}`}</span>
                <span className="small">{c.name}{c.crew > 1 && ` + ${c.crew - 1}`} {x && ` · ${x.wo.no} · ${x.wo.customer} · ${x.op.label}`}</span>
              </Link>
            );
          })}
        </div>
      )}
      {asks.length > 0 && <h3 className="pfl-h">{t('À confirmer', 'To confirm')}</h3>}
      <div className="pfl-queue">{asks.map((x) => <div key={x.id}><Link to={cardPath(x.wo.id, x.key)}><b>{x.wo.no}</b> · {x.wo.customer} · {x.op.label}</Link><MoveRequest x={x} f={f} /></div>)}</div>
      {moved.length > 0 && <h3 className="pfl-h">{t('Changements de machine (7 jours)', 'Machine changes (7 days)')}</h3>}
      <div className="pfl-queue">{moved.map((x) => <section key={x.id} className="card card-pad"><Link to={cardPath(x.wo.id, x.key)}><b>{x.wo.no}</b> · {x.wo.customer} · {x.op.label}</Link><MoveLog x={x} /></section>)}</div>
      <h3 className="pfl-h">{t('Assignations', 'Assignments')}</h3>
      <div className="row row-wrap" style={{ gap: 8, marginBottom: 12 }}>
        <button className="btn btn-icon" aria-label={t('Jour précédent', 'Previous day')} onClick={() => setDay(moveDay(day, -1))}><ChevronLeft size={18} /></button>
        <b>{fmtDate(day)}{day === today() && ` (${t('aujourd’hui', 'today')})`}</b>
        <button className="btn btn-icon" aria-label={t('Jour suivant', 'Next day')} onClick={() => setDay(moveDay(day, 1))}><ChevronRight size={18} /></button>
        <span className="spacer" />
        <input className="input" type="search" style={{ maxWidth: 240 }} value={q} placeholder={t('Chercher une personne…', 'Search a person…')} aria-label={t('Chercher', 'Search')} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="pfl-queue">
        {list.map((u) => {
          const p = f.people.find((x) => x.id === u.id);
          const centers = p?.centers ?? [];
          return (
            <section key={u.id} className="card card-pad pfl-person">
              <b>{u.displayName}</b>
              <div className="field"><span>{t('Secteurs', 'Work areas')}</span><div className="pfl-chips pfl-chips-sm">{f.centers.map((c) => <button key={c} className="btn btn-sm" aria-pressed={centers.includes(c)} onClick={() => save(u.id, { centers: centers.includes(c) ? centers.filter((x) => x !== c) : [...centers, c] })}>{c}</button>)}</div></div>
              <PlacePick label={t('Poste habituel', 'Usual station')} empty={t('Aucun', 'None')} value={p?.usual} centers={centers.length ? centers : f.centers} machinesOf={f.machinesOf} onChange={(usual) => save(u.id, { usual })} />
              <PlacePick label={t('Ce jour-là', 'That day')} empty={t('Poste habituel', 'Usual station')} value={p?.days?.[day]} centers={f.centers} machinesOf={f.machinesOf} onChange={(v) => { const days = { ...p?.days }; if (v) days[day] = v; else delete days[day]; void save(u.id, { days }); }} />
            </section>
          );
        })}
      </div>
    </Page>
  );
}

const SEP = '\u0001';
function PlacePick({ label, empty, value, centers, machinesOf, onChange }: { label: string; empty: string; value?: Place; centers: string[]; machinesOf: (c: string) => string[]; onChange: (p: Place | undefined) => void }) {
  const { t } = useI18n();
  const all = value && !centers.includes(value.center) ? [value.center, ...centers] : centers;
  return (
    <label className="field"><span>{label}</span>
      <select className="select" value={value ? value.center + SEP + value.machine : ''} onChange={(e) => { const [center, machine = ''] = e.target.value.split(SEP); onChange(center ? { center, machine } : undefined); }}>
        <option value="">{empty}</option>
        {all.map((c) => (
          <optgroup key={c} label={c}>
            <option value={c + SEP}>{c} — {t('sans machine précise', 'no set machine')}</option>
            {[...new Set([...machinesOf(c), ...(value?.center === c && value.machine ? [value.machine] : [])])].map((m) => <option key={m} value={c + SEP + m}>{m}</option>)}
          </optgroup>
        ))}
      </select></label>
  );
}
