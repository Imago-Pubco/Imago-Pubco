import { useEffect, useState } from 'react';
import { Page } from '@/components/Page';
import { Modal, PageHeader } from '@/components/ui';
import { api } from '@/data/db';
import { useI18n } from '@/i18n';
import { TASK_PRIORITY, type TaskPriorityKey } from '@/modules/tools/pm/schemas';
import { PRIORITY_LABEL, usePersonName, useRun } from './bits';
import { RULE_INFO, RULE_KEYS, type RuleKey, type RulesConfig, type RuleSettings } from './rules';
import { usePeople } from './store';

interface Result { created: number; updated: number; closed: number; waiting: number; nobody: number; quiet: number; skipped: RuleKey[]; byRule: Partial<Record<RuleKey, number>>; at: string }
interface Answer { config: RulesConfig; last: Result | null; bc: boolean }

export function RulesPage() {
  const { t, fmtDate } = useI18n();
  const people = usePeople();
  const name = usePersonName();
  const { run, busy } = useRun();
  const [a, setA] = useState<Answer>();
  const [c, setC] = useState<RulesConfig>();
  const [preview, setPreview] = useState<{ r: Result; next: RulesConfig } | null>(null);
  useEffect(() => { void run(() => api<Answer>('/tasks/rules')).then((r) => { if (r) { setA(r); setC(r.config); } }); /* once */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!a || !c) return <Page><PageHeader title={t('Règles de suivi', 'Follow-up rules')} /><p className="muted">{t('Chargement…', 'Loading…')}</p></Page>;
  const body = (x: RulesConfig) => ({ on: x.on, perDay: x.perDay, fallbackUserId: x.fallbackUserId, rules: x.rules });
  const set = (k: RuleKey, p: Partial<RuleSettings>) => setC({ ...c, rules: { ...c.rules, [k]: { ...c.rules[k], ...p } } });
  const ask = async (next: RulesConfig) => { const r = await run(() => api<Result>('/tasks/rules/preview', { method: 'POST', body: body(next) })); if (r) setPreview({ r, next }); };
  const save = async (next: RulesConfig, done: string) => { const r = await run(() => api<Answer>('/tasks/rules', { method: 'PUT', body: body(next) }), done); if (r) { setA(r); setC(r.config); setPreview(null); } };
  const changed = JSON.stringify(body(c)) !== JSON.stringify(body(a.config));
  const num = (value: number, min: number, max: number, label: string, on: (n: number) => void) => <input className="input input-sm tk-num" type="number" min={min} max={max} value={value} aria-label={label} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= min && n <= max) on(n); }} />;
  return (
    <Page wide>
      <PageHeader title={t('Règles de suivi', 'Follow-up rules')} subtitle={t('Imago crée un suivi quand une situation le demande et le ferme quand elle est réglée. Les règles calculent à partir des dossiers, sans IA, et n’envoient rien aux clients.', 'Imago creates a follow-up when a situation calls for it and closes it once resolved. Rules are calculated from records, without AI, and send nothing to customers.')}
        actions={<>
          {changed && <button type="button" className="btn" disabled={busy} onClick={() => setC(a.config)}>{t('Annuler', 'Cancel')}</button>}
          {a.config.on
            ? <><button type="button" className="btn" disabled={busy} onClick={() => void save({ ...c, on: false }, t('Règles désactivées', 'Rules turned off'))}>{t('Désactiver', 'Turn off')}</button><button type="button" className="btn btn-primary" disabled={busy || !changed} onClick={() => void ask(c)}>{t('Enregistrer', 'Save')}</button></>
            : <>{changed && <button type="button" className="btn" disabled={busy} onClick={() => void save(c, t('Réglages enregistrés', 'Settings saved'))}>{t('Enregistrer sans activer', 'Save without turning on')}</button>}<button type="button" className="btn btn-primary" disabled={busy} onClick={() => void ask({ ...c, on: true })}>{t('Activer', 'Turn on')}</button></>}
        </>} />
      <p className={`tk-state ${a.config.on ? 'on' : ''}`}><strong>{a.config.on ? t('Activées', 'On') : t('Désactivées', 'Off')}</strong>{a.config.updatedBy && ` · ${name(a.config.updatedBy)}, ${fmtDate(a.config.updatedAt, true)}`}{a.config.on && a.last && ` · ${t('dernière vérification', 'last check')} ${fmtDate(a.last.at, true)}`}</p>
      <div className="table-wrap"><table className="table tk-rules">
        <thead><tr><th>{t('Règle', 'Rule')}</th><th>{t('Seuil', 'Threshold')}</th><th>{t('Priorité', 'Priority')}</th><th>{t('Jours pour agir', 'Days to act')}</th><th>{t('Pause après fermeture', 'Pause after closing')}</th></tr></thead>
        <tbody>{RULE_KEYS.map((k) => { const i = RULE_INFO[k], s = c.rules[k]; return (
          <tr key={k} className={s.on ? '' : 'off'}>
            <td><label className="check"><input type="checkbox" checked={s.on} onChange={(e) => set(k, { on: e.target.checked })} /> <strong>{t(i.name)}</strong></label>
              <p className="small muted">{t(i.when)} {t('Fermeture :', 'Closing:')} {t(i.ends).charAt(0).toLowerCase() + t(i.ends).slice(1)}</p>
              {i.output === 'recommendation' && <p className="small muted">{t('Donne une recommandation, pas une tâche.', 'Gives a recommendation, not a task.')}{!a.bc && ` ${t('Business Central n’est pas branché ici : cette règle est en pause.', 'Business Central is not connected here: this rule is paused.')}`}</p>}</td>
            <td><span className="tk-num-cell">{num(s.days, 1, 1000, t(i.days), (n) => set(k, { days: n }))}<span className="small muted">{t(i.days)}</span></span></td>
            <td><select className="select" value={s.priority} aria-label={t('Priorité', 'Priority')} onChange={(e) => set(k, { priority: e.target.value as TaskPriorityKey })}>{[...TASK_PRIORITY].reverse().map((p) => <option key={p} value={p}>{t(PRIORITY_LABEL[p])}</option>)}</select></td>
            <td>{num(s.dueIn, 0, 90, t('Jours pour agir', 'Days to act'), (n) => set(k, { dueIn: n }))}</td>
            <td>{num(s.quiet, 0, 730, t('Jours de pause', 'Days of pause'), (n) => set(k, { quiet: n }))}</td>
          </tr>
        ); })}</tbody>
      </table></div>
      <div className="tk-two tk-block">
        <label className="field"><span>{t('Nouveaux suivis par personne et par jour, au maximum', 'New follow-ups per person per day, at most')}</span>{num(c.perDay, 1, 50, t('Maximum par jour', 'Maximum per day'), (n) => setC({ ...c, perDay: n }))}</label>
        <label className="field"><span>{t('Qui reçoit ce qui n’a pas de responsable', 'Who receives what has no owner')}</span><select className="select" value={c.fallbackUserId} onChange={(e) => setC({ ...c, fallbackUserId: e.target.value })}><option value="">{t('Personne', 'Nobody')}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </div>
      {preview && (
        <Modal open onClose={() => setPreview(null)} title={t('Ce qui va se passer', 'What will happen')} footer={<><button type="button" className="btn" onClick={() => setPreview(null)}>{t('Retour', 'Back')}</button><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save(preview.next, t('Règles activées', 'Rules turned on'))}>{a.config.on ? t('Enregistrer', 'Save') : t('Activer les règles', 'Turn the rules on')}</button></>}>
          <p>{preview.r.created ? t(`${preview.r.created} suivis seront créés maintenant :`, `${preview.r.created} follow-ups will be created now:`) : t('Aucun suivi à créer maintenant.', 'No follow-up to create now.')}</p>
          <ul>{RULE_KEYS.filter((k) => preview.r.byRule[k]).map((k) => <li key={k}>{preview.r.byRule[k]} × {t(RULE_INFO[k].name)}</li>)}</ul>
          {preview.r.waiting > 0 && <p className="muted">{t(`${preview.r.waiting} autres attendront les jours suivants (maximum par jour).`, `${preview.r.waiting} more will wait for the next days (daily maximum).`)}</p>}
          {preview.r.closed > 0 && <p className="muted">{t(`${preview.r.closed} suivis ouverts seront fermés.`, `${preview.r.closed} open follow-ups will be closed.`)}</p>}
          {preview.r.nobody > 0 && <p className="tk-warn">{t(`${preview.r.nobody} situations n’ont pas de responsable actif : choisissez qui les reçoit.`, `${preview.r.nobody} situations have no active owner: choose who receives them.`)}</p>}
          {preview.r.skipped.length > 0 && <p className="muted">{t('Non vérifiée, faute de lire Business Central :', 'Not checked, Business Central could not be read:')} {preview.r.skipped.map((k) => t(RULE_INFO[k].name)).join(', ')}</p>}
        </Modal>
      )}
    </Page>
  );
}
