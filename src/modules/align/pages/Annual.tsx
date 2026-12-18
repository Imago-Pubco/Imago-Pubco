import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight, Mountain, Target } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useUserName } from '@/data/hooks';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty, PageHeader } from '@/components/ui';
import { STATUS_LABEL, isOverdue, priorityPct, priorityQuarter, quarterLabel } from '../lib';
import { alignPriorities, rocks, strategy, tasks } from '../stores';
import type { AlignPriority, AlignTask, Rock } from '../schemas';
import { HealthDot, ProgressBar, planFrom } from '../components/RockShared';
import { fmtDay, groupBy } from '../huddles/huddleLib';

/** A drop-down line: a chevron button, the line, and its children when open. */
function Drop({ head, children, defaultOpen = false, count }: { head: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean; count?: React.ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`align-yr-drop${open ? ' open' : ''}`}>
      <div className="align-yr-head">
        <button type="button" className="align-yr-toggle" aria-expanded={open} onClick={() => setOpen(!open)} title={open ? t('Replier', 'Collapse') : t('Déplier', 'Expand')}>
          <ChevronDown size={15} className="align-yr-chev" aria-hidden="true" />
        </button>
        <div className="align-yr-line">{head}</div>
        {count !== undefined && <span className="align-yr-count">{count}</span>}
      </div>
      {open && <div className="align-yr-body">{children}</div>}
    </div>
  );
}

/** Level 3: the weekly actions (plan d'action) of a quarterly priority, week by week. */
function WeeklyList({ list }: { list: AlignTask[] }) {
  const { t, lang } = useI18n();
  const nameOf = useUserName();
  if (!list.length) return <p className="small faint align-yr-empty">{t('Aucune priorité hebdomadaire (action) reliée.', 'No weekly priority (action) linked.')}</p>;
  return (
    <ul className="align-yr-weekly">
      {list.map((x) => (
        <li key={x.id} className={x.done ? 'is-done' : ''}>
          <span aria-hidden="true">{x.done ? '✓' : '○'}</span>
          <span className="small faint align-yr-week">{t('sem. du', 'wk of')} {fmtDay(x.weekStart, lang)}</span>
          <span className="align-yr-wtitle">{x.title}</span>
          <span className="small muted">{nameOf(x.ownerId)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Level 2: a quarterly priority, with its weekly actions in a drop-down. */
function QuarterPriority({ p, rock, actions, rocksById }: { p: AlignPriority; rock?: Rock; actions: AlignTask[]; rocksById: Map<string, Rock> }) {
  const { t, lang } = useI18n();
  const nameOf = useUserName();
  const q = priorityQuarter(p, rocksById);
  const done = actions.filter((x) => x.done).length;
  return (
    <Drop
      count={actions.length ? `${done}/${actions.length}` : '0'}
      head={
        <>
          <HealthDot health={p.health} className="align-dot" />
          {q && <span className="align-yr-q">{quarterLabel(q)}</span>}
          <span className={`align-yr-ptitle${p.status === 'completed' ? ' is-done' : ''}`}>{p.title}</span>
          {rock && (
            <Link to={`/align/rocks/${rock.id}`} className="align-chip is-rock" title={`Objectif trimestriel · ${rock.title}`}>
              <Mountain size={12} /> <span>{rock.title}</span>
            </Link>
          )}
          <span className="small muted">{nameOf(p.ownerId ?? undefined)}</span>
          <span className={`small${isOverdue(p) ? ' align-yr-late' : ' muted'}`}>{p.dueDate ? fmtDay(p.dueDate, lang) : t('sans date', 'no date')}</span>
          <span className="small muted">{t(STATUS_LABEL[p.status])}</span>
          <ProgressBar pct={priorityPct(p)} className="align-yr-bar" />
        </>
      }
    >
      <WeeklyList list={actions} />
    </Drop>
  );
}

/**
 * Align › Annuel: the year's big priorities (the strategy's one-year key initiatives), each with a drop-down of its
 * quarterly priorities (the priorities of the Rocks linked to it, quarter by quarter), each with a drop-down of its weekly
 * priorities (the plan d'action). Read only here: everything is edited where it lives (Stratégie, Trimestre, Huddles).
 */
export function Annual() {
  const { t } = useI18n();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const { rows: strategyRows } = useCollection(strategy);
  const { rows: allRocks } = useCollection(rocks);
  const { rows: allPriorities } = useCollection(alignPriorities);
  const { rows: allTasks } = useCollection(tasks);

  const plan = useMemo(() => planFrom(strategyRows), [strategyRows]);
  const rocksById = useMemo(() => new Map(allRocks.map((r): [string, Rock] => [r.id, r])), [allRocks]);
  const actionsBy = useMemo(
    () => groupBy([...allTasks].sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.order - b.order), (x) => x.priorityId),
    [allTasks],
  );

  // The year's quarterly priorities, by annual priority (initiative index), or '' when linked to none.
  const { byInitiative, unlinked } = useMemo(() => {
    const inYear = allPriorities
      .filter((p) => !p.archived && priorityQuarter(p, rocksById)?.startsWith(`${year}-`))
      .sort((a, b) => (priorityQuarter(a, rocksById) ?? '').localeCompare(priorityQuarter(b, rocksById) ?? '') || a.order - b.order);
    const m = new Map<number, AlignPriority[]>();
    const none: AlignPriority[] = [];
    for (const p of inYear) {
      const ini = p.rockId ? rocksById.get(p.rockId)?.initiative : null;
      if (ini === null || ini === undefined || ini >= plan.keyInitiatives.length) none.push(p);
      else m.set(ini, [...(m.get(ini) ?? []), p]);
    }
    return { byInitiative: m, unlinked: none };
  }, [allPriorities, rocksById, year, plan.keyInitiatives.length]);

  const rocksOf = (i: number) => allRocks.filter((r) => !r.archived && r.initiative === i && r.quarter.startsWith(`${year}-`));
  const stat = (list: AlignPriority[]) => {
    const n = list.length;
    const pct = n ? Math.round(list.reduce((s, p) => s + priorityPct(p), 0) / n) : 0;
    return { n, pct, done: list.filter((p) => p.status === 'completed').length };
  };

  const yearPicker = (
    <span className="align-quarter-pick">
      <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setYear(year - 1)} aria-label={t('Année précédente', 'Previous year')} title={t('Année précédente', 'Previous year')}>
        <ChevronLeft size={14} />
      </button>
      <span className="align-quarter-label">{year}</span>
      <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setYear(year + 1)} aria-label={t('Année suivante', 'Next year')} title={t('Année suivante', 'Next year')}>
        <ChevronRight size={14} />
      </button>
    </span>
  );

  return (
    <Page wide>
      <PageHeader
        eyebrow="Align"
        title={t('Annuel', 'Annual')}
        subtitle={t("Les grandes priorités de l'année, leurs priorités trimestrielles et leurs priorités hebdomadaires.", "The year's big priorities, their quarterly priorities and their weekly priorities.")}
        actions={yearPicker}
      />
      <p className="small muted" style={{ marginTop: 0 }}>
        {t('Les grandes priorités annuelles sont les « Initiatives clés » (1 an) de ', 'The big annual priorities are the “Key initiatives” (1 year) of ')}
        <Link to="/align/strategy">{t('Stratégie', 'Strategy')}</Link>
        {t(" ; une priorité trimestrielle y est reliée par son objectif trimestriel (« Initiative clé liée », dans ", '; a quarterly priority is linked through its quarterly goal (“Linked key initiative”, in ')}
        <Link to="/align/rocks">{t('Trimestre', 'Quarter')}</Link>
        {t(') ; les priorités hebdomadaires sont les actions du plan d’action reliées à la priorité.', '); the weekly priorities are the plan d’action items linked to the priority.')}
      </p>

      {!plan.keyInitiatives.length && !unlinked.length ? (
        <Empty icon={<CalendarRange size={36} />} title={t('Aucune grande priorité annuelle', 'No big annual priority')}>
          <Link to="/align/strategy" className="btn btn-primary">{t('Les définir dans Stratégie', 'Set them in Strategy')}</Link>
        </Empty>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {plan.keyInitiatives.map((ini, i) => {
            const list = byInitiative.get(i) ?? [];
            const s = stat(list);
            const rs = rocksOf(i);
            return (
              <section key={i} className="card card-pad align-yr-card">
                <Drop
                  defaultOpen
                  count={t(`${s.n} priorité(s) trimestrielle(s)`, `${s.n} quarterly priorit(ies)`)}
                  head={
                    <>
                      <Target size={16} aria-hidden="true" />
                      <span className="align-yr-title">{ini.text || t('(sans titre)', '(untitled)')}</span>
                      {ini.quarter && <span className="align-yr-q">{t('cible', 'target')} {quarterLabel(ini.quarter)}</span>}
                      {s.n > 0 && (
                        <>
                          <ProgressBar pct={s.pct} className="align-yr-bar" />
                          <span className="small mono">{s.pct} %</span>
                        </>
                      )}
                    </>
                  }
                >
                  {rs.length > 0 && (
                    <p className="small muted align-yr-rocks">
                      Rocks {year} :{' '}
                      {rs.map((r, k) => (
                        <span key={r.id}>
                          {k > 0 && ' · '}
                          <Link to={`/align/rocks/${r.id}`}>{r.title}</Link> <span className="faint">({quarterLabel(r.quarter)})</span>
                        </span>
                      ))}
                    </p>
                  )}
                  {list.length ? (
                    list.map((p) => <QuarterPriority key={p.id} p={p} rock={p.rockId ? rocksById.get(p.rockId) : undefined} actions={actionsBy.get(p.id) ?? []} rocksById={rocksById} />)
                  ) : (
                    <p className="small faint align-yr-empty">
                      {t(`Aucune priorité trimestrielle reliée en ${year}. Reliez un objectif trimestriel à cette initiative (« Initiative clé liée ») et ajoutez-y des priorités.`, `No quarterly priority linked in ${year}. Link a quarterly goal to this initiative (“Linked key initiative”) and add priorities to it.`)}
                    </p>
                  )}
                </Drop>
              </section>
            );
          })}
          {unlinked.length > 0 && (
            <section className="card card-pad align-yr-card is-unlinked">
              <Drop
                count={t(`${unlinked.length} priorité(s) trimestrielle(s)`, `${unlinked.length} quarterly priorit(ies)`)}
                head={<span className="align-yr-title">{t('Non reliées à une grande priorité annuelle', 'Not linked to a big annual priority')}</span>}
              >
                {unlinked.map((p) => <QuarterPriority key={p.id} p={p} rock={p.rockId ? rocksById.get(p.rockId) : undefined} actions={actionsBy.get(p.id) ?? []} rocksById={rocksById} />)}
              </Drop>
            </section>
          )}
        </div>
      )}
    </Page>
  );
}
