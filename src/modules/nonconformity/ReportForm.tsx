/** The report's form: opening one by hand, completing one raised by production, correcting, closing, reopening, deleting. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ImagePlus, RotateCcw, Trash2, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { effectivePermissions, hasPermission } from '@/auth/permissions';
import { LiveCamera, hasCamera } from '@/components/LiveCamera';
import { Modal, useToast } from '@/components/ui';
import { useCollection } from '@/data/db';
import { groups } from '@/data/stores';
import { useI18n } from '@/i18n';
import { workOrders } from '@/modules/workorders/stores';
import { useUsers } from '@/modules/workorders/ui';
import { STEPS, canClose, changedDetails, cleanJobNo, isReady, jobNoOf, lossOf, lostUnits, ncCheck, sameOpen, type NcAct, type NcCosts, type NcDetails, type NcPatch, type Nonconformity, type Tick, type TrackedField } from './model';
import { FloorFacts, useFloorFacts } from './FloorFacts';
import { createReport, deleteReport, photoUrl, updateReport, uploadPhoto } from './stores';

/** Who can follow a report: active people allowed to handle nonconformities. */
function useResponsibles() {
  const { active } = useUsers();
  const { rows: allGroups } = useCollection(groups);
  return useMemo(() => active.filter((u) => hasPermission(effectivePermissions(u, allGroups), 'nc.edit')), [active, allGroups]);
}

function Stamp({ tick }: { tick?: Tick | null }) {
  const { fmtDate } = useI18n();
  return tick ? <div className="small faint">{tick.by} · {fmtDate(tick.at, true)}</div> : null;
}

function Num({ label, value, onChange, step = 1 }: { label: ReactNode; value: number | ''; onChange: (n: number | '') => void; step?: number }) {
  return (
    <label className="field" style={{ margin: 0 }}>
      <span>{label}</span>
      <input className="input" type="number" min={0} step={step} value={value} onChange={(e) => onChange(e.target.value === '' ? '' : Math.max(0, Number(e.target.value)))} />
    </label>
  );
}

type Draft = Omit<NcDetails, 'qtyIn' | 'extraPct' | 'scrap' | 'rejects'> & Record<'qtyIn' | 'extraPct' | 'scrap' | 'rejects', number | ''>;

const EMPTY: Draft = { jobNo: '', step: '', qtyIn: '', extraPct: '', scrap: '', rejects: '', description: '', owner: null, dueDate: '', photos: [] };
const draftOf = (n: Nonconformity): Draft => ({
  jobNo: n.jobNo, step: n.step, qtyIn: n.qtyIn, extraPct: n.extraPct, scrap: n.scrap, rejects: n.rejects,
  description: n.description, owner: n.owner ?? null, dueDate: n.dueDate ?? '', photos: n.photos ?? [], extraQty: n.extraQty ?? null,
});
const detailsOf = (d: Draft): NcDetails => ({
  ...d,
  jobNo: cleanJobNo(d.jobNo),
  description: d.description.trim(),
  qtyIn: Number(d.qtyIn) || 0,
  extraPct: Number(d.extraPct) || 0,
  scrap: Number(d.scrap) || 0,
  rejects: Number(d.rejects) || 0,
});

const GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 } as const;

function Photos({ d, patch, locked, onBusy }: { d: Draft; patch: (f: (d: Draft) => Partial<Draft>) => void; locked: boolean; onBusy: (b: boolean) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [camera, setCamera] = useState(false);
  /** Photos can be taken faster than they are sent: the form waits for the last one. */
  const pending = useRef(0);
  const photos = d.photos ?? [];
  const add = async (files: ArrayLike<File> | null) => {
    if (!files?.length) return;
    pending.current++;
    setSending(true);
    onBusy(true);
    try {
      for (const f of Array.from(files)) {
        try {
          const photo = await uploadPhoto(f);
          patch((x) => ({ photos: [...(x.photos ?? []), photo] }));
        } catch (e) {
          toast(e instanceof Error ? e.message : t('Envoi impossible', 'Upload failed'), 'err');
        }
      }
    } finally {
      if (--pending.current === 0) {
        setSending(false);
        onBusy(false);
      }
      if (input.current) input.current.value = '';
    }
  };
  if (locked && !photos.length) return null;
  return (
    <div className="field" style={{ marginTop: 12 }}>
      <span>Photos</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {photos.map((p) => (
          <div key={p.id} style={{ position: 'relative' }}>
            {/* Development photos are data: addresses, which browsers refuse to open in a tab. */}
            <a href={photoUrl(p.id)} target="_blank" rel="noreferrer" title={p.name}>
              <img src={photoUrl(p.id)} alt={p.name} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-strong)', display: 'block' }} />
            </a>
            {!locked && (
              <button type="button" className="btn btn-icon btn-sm" style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24 }} aria-label={t(`Retirer ${p.name}`, `Remove ${p.name}`)} onClick={() => patch((x) => ({ photos: (x.photos ?? []).filter((q) => q.id !== p.id) }))}>
                <X size={13} />
              </button>
            )}
          </div>
        ))}
        {!locked && camera && <LiveCamera onShot={(f) => void add([f])} onClose={() => setCamera(false)} />}
        {!locked && (
          <>
            {hasCamera() && !camera && (
              <button type="button" className="btn btn-sm" onClick={() => setCamera(true)}>
                <Camera size={14} /> {t('Prendre une photo', 'Take a picture')}
              </button>
            )}
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => void add(e.target.files)} />
            <button type="button" className="btn btn-sm" disabled={sending} onClick={() => input.current?.click()}>
              <ImagePlus size={14} /> {sending ? t('Envoi…', 'Uploading…') : t('Choisir des photos', 'Choose photos')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** The fields shared by the opening and correcting windows. */
function Details({ d, patch, all, selfId, locked, onBusy }: { d: Draft; patch: (f: (d: Draft) => Partial<Draft>) => void; all: Nonconformity[]; selfId?: string; locked: boolean; onBusy: (b: boolean) => void }) {
  const { t } = useI18n();
  const active = useResponsibles();
  const { can } = useAuth();
  const { rows: jobs } = useCollection(workOrders);
  const job = jobs.find((w) => jobNoOf(w) === cleanJobNo(d.jobNo) || w.no === cleanJobNo(d.jobNo));
  const set = (p: Partial<Draft>) => patch(() => p);
  const qty = detailsOf(d);
  const chk = ncCheck(qty);
  const twins = !locked && d.jobNo && d.step ? sameOpen(all, d.jobNo, d.step).filter((n) => n.id !== selfId) : [];
  return (
    <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div style={GRID}>
        <label className="field">
          <span>{t('Commande (numéro C)', 'Order (C number)')} *</span>
          <input className="input" value={d.jobNo} placeholder="C24445" list="nc-jobs" autoComplete="off" onChange={(e) => set({ jobNo: e.target.value })} onBlur={() => set({ jobNo: cleanJobNo(d.jobNo) })} />
          <datalist id="nc-jobs">{jobs.filter((w) => w.status !== 'cancelled').map((w) => <option key={w.id} value={jobNoOf(w)}>{[w.no, w.customer, w.project].filter(Boolean).join(' · ')}</option>)}</datalist>
          {job && (
            <small className="faint">
              {can('workorders.access') ? <Link className="nc-file" to={`/workorders/dossier/${job.id}`}>{t('Dossier', 'Docket')} {job.no}</Link> : job.no} · {job.customer}
            </small>
          )}
        </label>
        <label className="field">
          <span>{t('Étape', 'Step')} *</span>
          <select className="select" value={d.step} onChange={(e) => set({ step: e.target.value })}>
            <option value="">{t('— choisir —', '— choose —')}</option>
            {STEPS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('Responsable', 'Responsible')}</span>
          <select className="select" value={d.owner?.id ?? ''} onChange={(e) => { const u = active.find((x) => x.id === e.target.value); set({ owner: u ? { id: u.id, name: u.displayName } : null }); }}>
            <option value="">{t('— personne —', '— nobody —')}</option>
            {d.owner && !active.some((u) => u.id === d.owner?.id) && <option value={d.owner.id}>{d.owner.name}</option>}
            {active.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('Échéance', 'Due date')}</span>
          <input className="input" type="date" value={d.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
        </label>
      </div>
      {twins.length > 0 && (
        <p className="small" style={{ color: 'var(--warn, #b45309)' }}>
          {t(`Déjà ouverte pour cette commande et cette étape : ${twins.map((n) => n.no).join(', ')}. Complétez-la plutôt, sauf si c’est un autre problème.`, `Already open for this order and step: ${twins.map((n) => n.no).join(', ')}. Complete it instead, unless this is another problem.`)}
        </p>
      )}
      <div style={{ ...GRID, gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', marginTop: 12 }}>
        <Num label={t('Quantité reçue', 'Quantity received')} value={d.qtyIn} onChange={(qtyIn) => set({ qtyIn })} />
        <Num label={t('Extra prévu (%)', 'Planned extra (%)')} value={d.extraPct} onChange={(extraPct) => set({ extraPct, extraQty: null })} step={0.5} />
        <Num label={t('Gâche', 'Scrap')} value={d.scrap} onChange={(scrap) => set({ scrap })} />
        <Num label={t('Rejets', 'Rejects')} value={d.rejects} onChange={(rejects) => set({ rejects })} />
      </div>
      {qty.qtyIn > 0 && (
        <p className="small" style={{ color: chk.required ? 'var(--err)' : 'var(--text-2)' }}>
          {t(`${chk.overPlan} au-delà de l’extra prévu (${chk.allowance}). Limite de 5 % : ${chk.limit}.`, `${chk.overPlan} beyond the planned extra (${chk.allowance}). 5% limit: ${chk.limit}.`)}{' '}
          {chk.required ? t('Rapport requis.', 'Report required.') : t('Sous la limite : rapport facultatif.', 'Under the limit: report optional.')}
        </p>
      )}
      <label className="field" style={{ marginTop: 12 }}>
        <span>{t('Ce qui s’est passé', 'What happened')} *</span>
        <textarea className="textarea" rows={3} value={d.description} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <Photos d={d} patch={patch} locked={locked} onBusy={onBusy} />
    </fieldset>
  );
}

export function NewModal({ all, onClose }: { all: Nonconformity[]; onClose: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const patch = (f: (d: Draft) => Partial<Draft>) => setD((x) => ({ ...x, ...f(x) }));
  const save = async () => {
    setBusy(true);
    try {
      const n = await createReport(detailsOf(d), user?.displayName ?? '');
      toast(t(`${n.no} ouverte`, `${n.no} opened`));
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      large
      title={t('Nouvelle non-conformité', 'New nonconformity')}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={!isReady(d) || busy}>{t('Ouvrir la non-conformité', 'Open the nonconformity')}</button>
        </>
      }
    >
      <Details d={d} patch={patch} all={all} locked={false} onBusy={setBusy} />
    </Modal>
  );
}

const FIELD_LABEL: Record<TrackedField, { fr: string; en: string }> = {
  jobNo: { fr: 'Commande', en: 'Order' },
  step: { fr: 'Étape', en: 'Step' },
  qtyIn: { fr: 'Quantité reçue', en: 'Quantity received' },
  extraPct: { fr: 'Extra prévu (%)', en: 'Planned extra (%)' },
  scrap: { fr: 'Gâche', en: 'Scrap' },
  rejects: { fr: 'Rejets', en: 'Rejects' },
  description: { fr: 'Ce qui s’est passé', en: 'What happened' },
  owner: { fr: 'Responsable', en: 'Responsible' },
  dueDate: { fr: 'Échéance', en: 'Due date' },
  photos: { fr: 'Photos', en: 'Photos' },
  cause: { fr: 'Cause', en: 'Cause' },
  action: { fr: 'Action corrective', en: 'Corrective action' },
  cost: { fr: 'Coût ($)', en: 'Cost ($)' },
};

export function ReportModal({ nc, all, onClose }: { nc: Nonconformity; all: Nonconformity[]; onClose: () => void }) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const { user, can } = useAuth();
  const toast = useToast();
  /** The report as it was when the window opened: what differs from it is what this person changed. */
  const [base] = useState(nc);
  const [d, setD] = useState<Draft>(() => draftOf(nc));
  const [end, setEnd] = useState({ cause: nc.cause, action: nc.action });
  const [costs0] = useState<NcCosts>(() => nc.costs ?? { loss: nc.lossUnit?.length ? null : nc.cost, rework: 0, other: 0 });
  const [costs, setCosts] = useState(costs0);
  /** The report with what is typed: its calculated loss follows the quantities. */
  const live = { ...nc, ...detailsOf(d) };
  const auto = lossOf(live);
  const [busy, setBusy] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [note, setNote] = useState('');
  const draft = nc.status === 'draft';
  const canEdit = can('nc.edit') || (draft && (can('workorders.manage') || can('workorders.work')));
  const locked = !canEdit || nc.status === 'closed';
  const patch = (f: (d: Draft) => Partial<Draft>) => setD((x) => ({ ...x, ...f(x) }));

  // To complete: what the operator recorded fills in the form, until someone types their own words.
  const facts = useFloorFacts(nc);
  const filled = useRef('');
  useEffect(() => {
    if (!draft || !facts.description) return;
    const last = filled.current;
    filled.current = facts.description;
    const total = nc.scrap + nc.rejects;
    setD((x) => ({
      ...x,
      ...(x.description === last ? { description: facts.description } : {}),
      ...(facts.scrap + facts.rejects === total && x.scrap === nc.scrap && x.rejects === nc.rejects ? { scrap: facts.scrap, rejects: facts.rejects } : {}),
    }));
  }, [draft, facts, nc.scrap, nc.rejects]);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      toast(await fn());
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
      setBusy(false);
    }
  };
  const save = (act?: NcAct) =>
    run(async () => {
      const after = { ...detailsOf(d), ...end, cost: base.cost };
      // Only what was changed in this window is sent, so another person's correction is not undone.
      const mine = changedDetails(base, after).map((c) => c.field).filter((f) => f !== 'cost');
      const changes = Object.fromEntries(mine.map((f) => [f, after[f]])) as NcPatch;
      if (JSON.stringify(costs) !== JSON.stringify(costs0)) changes.costs = costs;
      if (mine.includes('extraPct')) changes.extraQty = after.extraQty;
      const n = await updateReport(nc.id, changes, act, note, user?.displayName ?? '');
      return act === 'close' ? t(`${n.no} fermée`, `${n.no} closed`) : act === 'reopen' ? t(`${n.no} rouverte`, `${n.no} reopened`) : act === 'complete' ? t(`${n.no} ouverte`, `${n.no} opened`) : t(`${n.no} enregistrée`, `${n.no} saved`);
    });
  const remove = () => {
    if (!window.confirm(t(`Supprimer ${nc.no || 'ce rapport'} et ses photos ? C’est définitif.`, `Delete ${nc.no || 'this report'} and its photos? This cannot be undone.`))) return;
    void run(async () => {
      await deleteReport(nc.id);
      return t('Non-conformité supprimée', 'Nonconformity deleted');
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      large
      title={draft ? t(`Non-conformité à compléter — ${nc.jobNo}`, `Nonconformity to complete — ${nc.jobNo}`) : `${nc.no} — ${nc.jobNo} · ${nc.step}`}
      footer={
        <>
          {can('nc.delete') && <button className="btn btn-danger" onClick={remove} disabled={busy} title={t('Supprimer', 'Delete')} aria-label={t('Supprimer', 'Delete')}><Trash2 size={15} /></button>}
          <span className="spacer" />
          {draft && canEdit ? (
            <>
              <button className="btn" onClick={onClose}>{t('Plus tard', 'Later')}</button>
              <button className="btn btn-primary" onClick={() => void save('complete')} disabled={busy || !isReady(d)}>{t('Ouvrir la non-conformité', 'Open the nonconformity')}</button>
            </>
          ) : nc.status === 'closed' && canEdit ? (
            <>
              <button className="btn" onClick={onClose}>{t('Fermer la fenêtre', 'Close window')}</button>
              {reopening ? (
                <button className="btn btn-primary" onClick={() => void save('reopen')} disabled={busy || !note.trim()}>{t('Confirmer la réouverture', 'Confirm reopening')}</button>
              ) : (
                <button className="btn" onClick={() => setReopening(true)}><RotateCcw size={15} /> {t('Rouvrir', 'Reopen')}</button>
              )}
            </>
          ) : locked ? (
            <button className="btn" onClick={onClose}>{t('Fermer la fenêtre', 'Close window')}</button>
          ) : (
            <>
              <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
              <button className="btn" onClick={() => void save()} disabled={busy || !isReady(d)}>{t('Enregistrer', 'Save')}</button>
              <button className="btn btn-primary" onClick={() => void save('close')} disabled={busy || !isReady(d) || !canClose(end)} title={canClose(end) ? undefined : t('Cause et action corrective requises', 'Cause and corrective action required')}>{t('Fermer la non-conformité', 'Close the nonconformity')}</button>
            </>
          )}
        </>
      }
    >
      {draft && (
        <p className="alert alert-warn" style={{ marginTop: 0 }}>
          {t(`La perte inscrite sur « ${nc.opLabel} » dépasse l’extra prévu de plus de 5 %. ${facts.description ? 'Vérifiez ce que l’opérateur a inscrit et complétez.' : 'Décrivez ce qui s’est passé.'}`, `The waste recorded on "${nc.opLabel}" exceeds the planned extra by more than 5%. ${facts.description ? 'Check what the operator recorded and complete it.' : 'Describe what happened.'}`)}
        </p>
      )}
      {!draft && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 28px', marginBottom: 14 }}>
          <div><span className="small">{t('Créée', 'Created')}</span><Stamp tick={nc.opened} /></div>
          {nc.closed && <div><span className="small">{t('Fermée', 'Closed')}</span><Stamp tick={nc.closed} /></div>}
        </div>
      )}
      {reopening && (
        <label className="field" style={{ marginBottom: 14 }}>
          <span>{t('Pourquoi la rouvrir ?', 'Why reopen it?')} *</span>
          <textarea className="textarea" rows={2} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      <Details d={d} patch={patch} all={all} selfId={nc.id} locked={locked} onBusy={setBusy} />
      <FloorFacts facts={facts} />
      {!draft && (
        <>
          <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '18px 0' }} />
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="field"><span>{t('Cause', 'Cause')}</span><textarea className="textarea" rows={2} value={end.cause} onChange={(e) => setEnd({ ...end, cause: e.target.value })} disabled={locked} /></label>
            <label className="field"><span>{t('Action corrective', 'Corrective action')}</span><textarea className="textarea" rows={2} value={end.action} onChange={(e) => setEnd({ ...end, action: e.target.value })} disabled={locked} /></label>
            <fieldset className="nc-cost">
              <legend>{t('Coût de la non-qualité', 'Cost of quality')} : <b>{fmtMoney((costs.loss ?? auto) + costs.rework + costs.other)}</b></legend>
              <div className="nc-cost-row">
                {([['loss', t('Pièces perdues ($)', 'Lost pieces ($)')], ['rework', t('Reprise ou réimpression ($)', 'Rework or reprint ($)')], ['other', t('Autres : transport, achats ($)', 'Other: freight, purchases ($)')]] as const).map(([k, label]) => (
                  <label className="field" key={k}><span>{label}</span><input className="input" type="number" min={0} step="0.01" value={(k === 'loss' ? (costs.loss ?? auto) : costs[k]) || ''} onChange={(e) => setCosts({ ...costs, [k]: Math.max(0, Number(e.target.value) || 0) })} disabled={locked} /></label>
                ))}
              </div>
              {!!nc.lossUnit?.length && (
                <details className="small">
                  <summary>{t(`Calcul : ${fmtNum(lostUnits(live))} de plus que prévu × ${fmtMoney(nc.lossUnit.reduce((s, l) => s + l.amount, 0))} = ${fmtMoney(auto)}`, `Calculation: ${fmtNum(lostUnits(live))} over plan × ${fmtMoney(nc.lossUnit.reduce((s, l) => s + l.amount, 0))} = ${fmtMoney(auto)}`)}</summary>
                  {nc.lossUnit.map((l, i) => <div key={i} className="nc-cost-line"><span>{l.label === 'Matériau' ? t('Matériau', 'Material') : l.label}</span><span>{l.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $</span></div>)}
                  {!!nc.counted && <div className="faint">{t(`${fmtNum(nc.counted)} déjà compté(es) dans une non-conformité précédente`, `${fmtNum(nc.counted)} already counted in an earlier nonconformity`)}</div>}
                </details>
              )}
              {costs.loss !== null && !!nc.lossUnit?.length && !locked && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCosts({ ...costs, loss: null })}>{t('Reprendre le montant calculé', 'Use the calculated amount')}</button>}
              <p className="small faint">{t('Reprise : inscrivez aussi les heures dans « H. réelles » du dossier de production ; elles n’y sont pas comptées deux fois.', 'Rework: also enter its hours under "H. réelles" in the production docket; they are not counted twice.')}</p>
            </fieldset>
          </div>
        </>
      )}
      {!!nc.changes?.length && (
        <details style={{ marginTop: 16 }}>
          <summary className="small" style={{ cursor: 'pointer' }}>{t('Historique', 'History')} ({nc.changes.length})</summary>
          {[...nc.changes].reverse().map((c, i) => (
            <div key={i} className="small" style={{ marginTop: 8 }}>
              <Stamp tick={c} />
              {c.event && <div>{c.event === 'closed' ? t('Fermée', 'Closed') : t('Rouverte', 'Reopened')}{c.note ? t(` : ${c.note}`, `: ${c.note}`) : ''}</div>}
              {c.fields.map((f) => <div key={f.field}>{t(FIELD_LABEL[f.field])}{t(' : ', ': ')}{f.from || '—'} → {f.to || '—'}</div>)}
            </div>
          ))}
        </details>
      )}
    </Modal>
  );
}
