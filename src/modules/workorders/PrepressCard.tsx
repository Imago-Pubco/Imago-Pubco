import { Check, Lock, LockOpen } from 'lucide-react';
import { useI18n } from '@/i18n';
import { longDay } from './docket';
import { checksOf, locksApply, setCheck, type CheckState, type GateScope } from './prepressGate';
import { changeWorkOrder } from './stores';
import type { WorkOrder } from './types';
import { useUsers } from './ui';

const SCOPE: Record<GateScope, [string, string]> = {
  print: ['Bloque l’impression', 'Holds printing'],
  diecut: ['Bloque la découpe', 'Holds die-cutting'],
  all: ['Bloque toute la production', 'Holds all production'],
};

/** The prepress checks of a production file: the operations they hold cannot start until they are ticked or not required. */
export function PrepressCard({ wo, me, canWork, canManage }: { wo: WorkOrder; me: string; canWork: boolean; canManage: boolean }) {
  const { t } = useI18n();
  const { byId } = useUsers();
  const checks = checksOf(wo.docket);
  const locks = locksApply(wo);
  const left = checks.filter((c) => c.state === 'todo').length;
  const set = (c: CheckState, state: CheckState['state']) => {
    const today = new Date().toLocaleDateString('en-CA');
    const word = state === 'done' ? 'fait' : state === 'na' ? 'non requis' : 'à faire';
    void changeWorkOrder(wo, { docket: setCheck(wo, c.id, state, me, longDay(today)) }, me, `Prépresse — ${c.fr} : ${word}`);
  };
  return (
    <section className="fl-card pg-card">
      <header>
        <h2>{t('Approbations prépresse', 'Prepress approvals')}</h2>
        <span className={`pg-sum ${left ? 'is-open' : 'is-ok'}`}>
          {left && locks ? <Lock size={14} aria-hidden="true" /> : <LockOpen size={14} aria-hidden="true" />}
          {left ? t(`${left} à compléter`, `${left} to complete`) : t('Prêt pour l’atelier', 'Ready for the shop floor')}
        </span>
        {!locks && <span className="small faint">{t('Ne bloque rien : docket créé avant ces approbations.', 'Holds nothing back: this docket was made before these approvals.')}</span>}
      </header>
      <ul>
        {checks.map((c) => (
          <li key={c.id} className={`is-${c.state}`}>
            <button type="button" role="checkbox" aria-checked={c.state === 'done'} className="pg-tick" disabled={!canWork} onClick={() => set(c, c.state === 'done' ? 'todo' : 'done')}>
              <i>{c.state === 'done' && <Check size={14} aria-hidden="true" />}</i>
              <span>
                <b>{t(c.fr, c.en)}</b>
                <small>
                  {c.state === 'done'
                    ? [c.date, byId.get(c.by)?.displayName].filter(Boolean).join(' · ') || t('Fait', 'Done')
                    : c.state === 'na'
                      ? [t('Non requis', 'Not required'), byId.get(c.by)?.displayName].filter(Boolean).join(' · ')
                      : locks ? t(...SCOPE[c.scope]) : t('À faire', 'To do')}
                </small>
              </span>
            </button>
            {canManage && c.state !== 'done' && (
              <button type="button" className="btn btn-sm" onClick={() => set(c, c.state === 'na' ? 'todo' : 'na')}>
                {c.state === 'na' ? t('Rendre requis', 'Make required') : t('Non requis', 'Not required')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
