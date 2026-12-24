import { useI18n } from '@/i18n';
import { areaOf } from '@/modules/prodfloor/areas';
import type { FileItem } from './fromEstimate';
import { pullRule, pullsFor, readRule, type PullRule } from './pullSheets';
import { changeWorkOrder } from './stores';
import type { WorkOrder } from './types';

const words = (r: PullRule | undefined) => (!r ? 'aucune' : `1 à toutes les ${r.every}${r.count ? `, ${r.count} en tout` : ''}`);

/** The two boxes of a rule, saved when leaving a box or on Enter. */
function PullInputs({ rule, disabled, label, onSave }: { rule?: PullRule; disabled?: boolean; label: string; onSave: (r: PullRule | undefined) => void }) {
  const { t } = useI18n();
  const save = (box: HTMLElement) => {
    const [every, count] = [...box.closest('.ps-inputs')!.querySelectorAll('input')].map((i) => i.value);
    const next = readRule(every, count);
    if (next?.every !== rule?.every || next?.count !== rule?.count) onSave(next);
  };
  const box = (k: 'every' | 'count', name: string, grey: string) => (
    <label className="ps-field"><span>{name}</span>
      <input key={`${k}${rule?.[k] ?? ''}`} className="input" type="number" inputMode="numeric" min={0} disabled={disabled} aria-label={`${label}, ${name}`} defaultValue={rule?.[k] ?? ''} placeholder={grey} onBlur={(e) => save(e.target)} onKeyDown={(e) => { if (e.key === 'Enter') save(e.currentTarget); }} /></label>
  );
  return (
    <div className="ps-inputs">
      {box('every', t('1 à toutes les', '1 every'), '—')}
      {box('count', t('Combien en tout', 'How many in all'), t('tout', 'all'))}
    </div>
  );
}

/** Pull Sheets asked for on each operation of the docket: Prod Floor tells the operator when each one is due. */
export function PullSheetCard({ wo, item, me, canManage }: { wo: WorkOrder; item: FileItem; me: string; canManage: boolean }) {
  const { t, fmtNum } = useI18n();
  const state = wo.fileState ?? { printed: [], done: [], ordered: [] };
  const ops = item.ops.filter((o) => !o.external && !o.key.includes(':base:')).filter((o) => areaOf(o) !== 'Prépresse');
  if (!ops.length) return null;
  const save = (key: string, label: string, rule: PullRule | undefined) => {
    const all = { ...state.pullSheets };
    if (rule) all[key] = rule;
    else delete all[key];
    void changeWorkOrder(wo, { fileState: { ...state, pullSheets: all } }, me, `Pull Sheets — ${label} : ${words(rule)}`);
  };
  return (
    <section className="fl-card pg-card">
      <header><h2>Pull Sheets</h2><span className="small faint">{t('Laisser vide : aucune', 'Leave empty: none')}</span></header>
      <ul>
        {ops.map((op) => {
          const own = state.pullSheets?.[op.key];
          const rule = pullRule(own);
          const qty = op.detail?.total ?? item.qty;
          return (
            <li key={op.key} className="ps-row">
              <div><b>{op.label}</b><small>{rule ? t(`${fmtNum(pullsFor(rule, qty))} sur un tirage de ${fmtNum(qty)}`, `${fmtNum(pullsFor(rule, qty))} on a run of ${fmtNum(qty)}`) : t('Aucune demandée', 'None required')}</small></div>
              <PullInputs label={op.label} rule={own} disabled={!canManage} onSave={(r) => save(op.key, op.label, r)} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
