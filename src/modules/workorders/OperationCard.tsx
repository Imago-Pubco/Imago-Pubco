import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Flag, HandCoins, Lock, Pause, Play, RotateCcw, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { JobReports } from '@/modules/nonconformity/JobReports';
import type { Nonconformity } from '@/modules/nonconformity/model';
import { hhmm, type FileOp } from './fromEstimate';
import type { CheckState } from './prepressGate';
import type { OpWork } from './types';

const SPEED_UNIT: Record<string, [string, string]> = { unit: ['unités/h', 'units/h'], sheet: ['feuilles/h', 'sheets/h'], sqft: ['pi²/h', 'sq ft/h'], m: ['m/h', 'm/h'] };

/** h:mm:ss from hours. */
function hms(hours: number): string {
  const s = Math.max(0, Math.round((Number.isFinite(hours) ? hours : 0) * 3600));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
/** "1:30", "1h30", "1,5" → hours. */
function parseHours(v: string): number | null {
  const s = v.trim().replace(',', '.');
  if (!s) return null;
  const m = s.match(/^(\d+)\s*[:hH]\s*(\d{1,2})?$/);
  if (m) return Number(m[1]) + Number(m[2] ?? 0) / 60;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`oc-card ${className}`}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
function Row({ label, children, changed, bad }: { label: string; children: ReactNode; changed?: boolean; bad?: boolean }) {
  return (
    <div className={`oc-row ${changed ? 'is-changed' : ''} ${bad ? 'is-bad' : ''}`}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A number typed by the person: saved when they leave the field; shown in another colour when it differs from the estimate. */
export function NumField({ value, onSave, disabled, label, step = 1, suffix }: { value: number | undefined; onSave: (v: number | undefined) => void; disabled: boolean; label: string; step?: number; suffix?: string }) {
  const [v, setV] = useState(value === undefined ? '' : String(value));
  useEffect(() => setV(value === undefined ? '' : String(value)), [value]);
  const commit = () => {
    const n = v.trim() === '' ? undefined : Math.max(0, Number(v.replace(',', '.')));
    if (n !== undefined && !Number.isFinite(n)) return setV(value === undefined ? '' : String(value));
    if (n !== value) onSave(n);
  };
  return (
    <span className="oc-num">
      <input className="input" type="number" min={0} step={step} inputMode="decimal" value={v} disabled={disabled} aria-label={label} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
      {suffix && <em>{suffix}</em>}
    </span>
  );
}

/** Production notes: saved a moment after the last key, and when the card closes. */
function NoteField({ value, onSave, disabled, label }: { value: string; onSave: (v: string) => void; disabled: boolean; label: string }) {
  const [v, setV] = useState(value);
  const latest = useRef({ v, value, onSave });
  latest.current = { v, value, onSave };
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    if (v === value) return;
    const id = setTimeout(() => onSave(v), 700);
    return () => clearTimeout(id);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { const x = latest.current; if (x.v !== x.value) x.onSave(x.v); }, []);
  return <textarea className="textarea" rows={4} value={v} disabled={disabled} aria-label={label} placeholder="…" onChange={(e) => setV(e.target.value)} />;
}

/**
 * The job card (operation card) of one operation of a production file, opened from the Operations card: who does what, on which
 * component, how long it should take and how long it took, the rejects, the material, the notes. What people type is saved by
 * itself in the file; a figure that differs from the estimate is shown in another colour. No prices.
 */
export function OperationCard({ op, held, fileNo, client, project, work, done, canWork, onWork, onClose, reports, onReport }: {
  op: FileOp;
  /** Prepress checks this operation still waits for: it cannot start or finish before them. */
  held: CheckState[];
  fileNo: string;
  client: string;
  project: string;
  work: OpWork;
  done: boolean;
  canWork: boolean;
  /** Saves a change to this operation's own record; `done` also ticks or unticks it in the file (one save). */
  onWork: (patch: Partial<OpWork>, done?: boolean) => void;
  onClose: () => void;
  /** The nonconformities of this operation. */
  reports: Nonconformity[];
  onReport: (id: string) => void;
}) {
  const { t, fmtNum } = useI18n();
  const d = op.detail;
  const [now, setNow] = useState(() => Date.now());
  const running = !!work.startedAt;
  /** Someone is on it in Prod Floor: the time is kept there, so two timers never run on one operation. */
  const onFloor = !!work.floor && work.floor.state !== 'stop';
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  useEffect(() => {
    // Escape closes the window in front first.
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.modal-backdrop') && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const elapsedH = work.startedAt ? Math.max(0, (now - new Date(work.startedAt).getTime()) / 3_600_000) : 0;
  const spentH = (work.spentH ?? 0) + elapsedH;
  const plannedH = op.hours;
  const leftH = plannedH !== undefined ? plannedH - spentH : undefined;
  const crewPlanned = d?.crew;
  const crew = work.crew ?? crewPlanned;
  const wasteOver = !!d && work.rejects !== undefined && work.rejects > d.waste;
  const timeOver = plannedH !== undefined && spentH > plannedH;
  const stop = (): Partial<OpWork> => ({ spentH: (work.spentH ?? 0) + elapsedH, startedAt: undefined });

  const where = op.external ? (
    <span className="oc-ext"><HandCoins size={14} aria-hidden="true" /> {t('Sous-traitance', 'Subcontract')}{op.supplier ? ` — ${op.supplier}` : ''}</span>
  ) : (
    t('À l’interne', 'In-house')
  );

  return createPortal(
    <div className="oc-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="oc-panel" role="dialog" aria-label={`${t('Fiche d’opération', 'Operation card')} — ${op.label}`}>
        <header className="oc-head">
          <div>
            <small>{t('Dossier', 'File')} {fileNo}</small>
            <strong>{op.label}</strong>
          </div>
          {(wasteOver || timeOver) && <span className="oc-flag"><Flag size={13} aria-hidden="true" /> {wasteOver && timeOver ? t('Perte et temps dépassés', 'Waste and time exceeded') : wasteOver ? t('Perte dépassée', 'Waste exceeded') : t('Temps dépassé', 'Time exceeded')}</span>}
          <span className={`oc-state ${done ? 'is-done' : running ? 'is-run' : ''}`}>{done ? t('Terminée', 'Done') : running ? t('En cours', 'Running') : t('À faire', 'To do')}</span>
          <button type="button" className="oc-x" onClick={onClose} aria-label={t('Fermer', 'Close')}><X size={22} /></button>
        </header>

        <div className="oc-body">
          {held.length > 0 && (
            <p className="pg-stop" role="status">
              <Lock size={16} aria-hidden="true" />
              <span><b>{t('Pas encore disponible à l’atelier', 'Not available on the shop floor yet')}</b> {t('En attente', 'Waiting for')} : {held.map((c) => t(c.fr, c.en)).join(', ')}</span>
            </p>
          )}
          <Card title={t('Informations générales', 'General information')}>
            <dl>
              <Row label={t('Client', 'Client')}>{client || '—'}</Row>
              <Row label={t('Projet', 'Project')}>{project || '—'}</Row>
              <Row label={t('Composante', 'Component')}>{op.group && op.group !== 'Globale' ? op.group : t('Tout l’item', 'Whole item')}</Row>
              <Row label={t('Description', 'Description')}>{op.label}</Row>
              <Row label={t('Réalisée', 'Done by')}>{where}</Row>
              <Row label={t('Nbre d’employés', 'People')} changed={work.crew !== undefined && work.crew !== crewPlanned}>
                <NumField value={crew} onSave={(v) => onWork({ crew: v })} disabled={!canWork} label={t('Nombre d’employés', 'Number of people')} />
                {crewPlanned !== undefined && work.crew !== undefined && work.crew !== crewPlanned && <small className="oc-was">{t('estimé', 'estimated')} {fmtNum(crewPlanned)}</small>}
              </Row>
              {d && <Row label={t('Quantité', 'Quantity')}>{fmtNum(d.units)}</Row>}
              {d && d.waste > 0 && <Row label={t('Perte prévue', 'Planned waste')}>{fmtNum(d.waste)}</Row>}
              {d && <Row label={t('Quantité totale', 'Total quantity')}><b>{fmtNum(d.total)}</b></Row>}
              {d?.speed ? <Row label={t('Vitesse', 'Speed')}>{fmtNum(d.speed)} {t(...(SPEED_UNIT[d.speedUnit ?? 'unit'] ?? SPEED_UNIT.unit!))}{d.efficiency ? ` · ${d.efficiency} %` : ''}</Row> : null}
              {d?.makeReadyMin ? <Row label={t('Mise en train', 'Make-ready')}>{fmtNum(d.makeReadyMin)} min</Row> : null}
              {d?.subRef ? <Row label={t('Réf. sous-traitance', 'Subcontract ref.')}>{d.subRef}</Row> : null}
            </dl>
            {!d && <p className="oc-hint">{t('Étape calculée par l’estimation : elle n’a pas de quantité ni de vitesse propres.', 'Step calculated by the estimate: it has no quantity or speed of its own.')}</p>}
          </Card>

          <Card title={t('Production', 'Production')}>
            <dl>
              <Row label={t('Quantité de rejet', 'Rejected quantity')} changed={(work.rejects ?? 0) > 0 && !wasteOver} bad={wasteOver}>
                <NumField value={work.rejects} onSave={(v) => onWork({ rejects: v })} disabled={!canWork} label={t('Quantité de rejet', 'Rejected quantity')} />
                {d && d.waste > 0 && work.rejects !== undefined && <small className={`oc-was ${work.rejects > d.waste ? 'bad' : ''}`}>{t('perte prévue', 'planned waste')} {fmtNum(d.waste)}</small>}
              </Row>
            </dl>
            {work.floor && (
              <p className="oc-hint">
                {t('Prod Floor', 'Prod Floor')} : {fmtNum(work.floor.good)} {t('bonnes', 'good')}{work.floor.machine && ` · ${work.floor.machine}`}{onFloor && ` · ${t('en cours', 'in progress')} (${work.floor.by})`}
              </p>
            )}
            <JobReports reports={reports} onOpen={onReport} />
          </Card>

          <Card title={t('Temps', 'Time')} className="oc-time">
            <div className="oc-clock">
              <div><span>{t('Prévu', 'Planned')}</span><b>{plannedH !== undefined ? hhmm(plannedH) : '—'}</b></div>
              <div><span>{t('Réalisé', 'Spent')}</span><b className={timeOver ? 'bad' : ''}>{hms(spentH)}</b></div>
              <div><span>{t('En cours', 'Running')}</span><b className={running ? 'live' : ''}>{running ? hms(elapsedH) : '—'}</b></div>
              <div><span>{t('Budget restant', 'Budget left')}</span><b className={leftH !== undefined && leftH < 0 ? 'bad' : ''}>{leftH === undefined ? '—' : `${leftH < 0 ? '−' : ''}${hms(Math.abs(leftH))}`}</b></div>
            </div>
            {canWork && (
              <div className="oc-actions">
                {!done && !held.length && !onFloor && (
                  <button type="button" className="btn" onClick={() => (running ? onWork(stop()) : onWork({ startedAt: new Date().toISOString() }))}>
                    {running ? <><Pause size={15} aria-hidden="true" /> {t('Pause', 'Pause')}</> : <><Play size={15} aria-hidden="true" /> {t('Démarrer', 'Start')}</>}
                  </button>
                )}
                {!running && (
                  <label className="oc-adjust">
                    {t('Ajuster le réalisé', 'Adjust spent time')}
                    <input className="input" placeholder="h:mm" defaultValue={hhmm(work.spentH ?? 0)} key={work.spentH ?? 0} onBlur={(e) => { const h = parseHours(e.target.value); if (h !== null && Math.abs(h - (work.spentH ?? 0)) > 1e-6) onWork({ spentH: h }); }} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
                  </label>
                )}
                <span className="grow" />
                {done ? (
                  <button type="button" className="btn" onClick={() => onWork({ finishedAt: undefined }, false)}><RotateCcw size={15} aria-hidden="true" /> {t('Rouvrir l’opération', 'Reopen')}</button>
                ) : (
                  <button type="button" className="btn btn-primary" disabled={held.length > 0 || onFloor} onClick={() => onWork({ ...stop(), finishedAt: new Date().toISOString() }, true)}><Check size={15} aria-hidden="true" /> {t('Terminer opération', 'Finish operation')}</button>
                )}
              </div>
            )}
          </Card>

          <div className="oc-two">
            <Card title={t('Matériel — description', 'Material — description')}>
              {op.materials?.length ? <ul>{op.materials.map((m) => <li key={m.name}>{m.name}</li>)}</ul> : <p className="oc-hint">{t('*Aucun matériel lié', '*No linked material')}</p>}
            </Card>
            <Card title={t('Matériel — quantité', 'Material — quantity')}>
              {op.materials?.length ? <ul>{op.materials.map((m) => <li key={m.name}>{fmtNum(m.qty)} {m.unit}</li>)}</ul> : null}
            </Card>
          </div>

          <Card title={t('Notes', 'Notes')}>
            {d?.notes && <p className="oc-estnote"><span>{t('Estimation', 'Estimate')}</span> {d.notes}</p>}
            <NoteField value={work.note ?? ''} onSave={(note) => onWork({ note })} disabled={!canWork} label={t('Notes de production', 'Production notes')} />
          </Card>
        </div>

        <footer className="oc-foot">
          <span className="oc-saved"><Check size={14} aria-hidden="true" /> {t('Enregistré automatiquement', 'Saved automatically')}</span>
          <button type="button" className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
