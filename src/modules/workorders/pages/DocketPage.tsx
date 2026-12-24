import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ClipboardList, Minus, Plus, Printer, RotateCcw } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { Empty } from '@/components/ui';
import { workOrders, changeWorkOrder } from '../stores';
import { projectCost } from '../actualCost';
import { CostSummary } from '../CostSummary';
import { filePlans, orderOps, syncDocket, type EstimateFile } from '../fromEstimate';
import { useEstimateFile } from '../useEstimateFile';
import { JobReports, useJobNc } from '@/modules/nonconformity/JobReports';
import { applyOpWork } from '../OperationsTable';
import type { OpWork, WorkOrder } from '../types';
import {
  BILLING,
  BLANKET,
  CERTIFICATIONS,
  METHODS,
  REPETITIONS,
  docketTotals,
  emptyMaterial,
  emptyProd,
  emptyWarn,
  hoursFromText,
  money,
  newDocket,
  num,
  plain,
  sumText,
  type Docket,
  type DocketCheck,
  type DocketProdRow,
} from '../docket';

/** A text cell that grows with what is typed, so long entries are never cut off (on screen or on paper). */
function Cell({ value, onChange, readOnly, align, placeholder, className }: { value: string; onChange: (v: string) => void; readOnly?: boolean; align?: 'right'; placeholder?: string; className?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={`dk-in ${align === 'right' ? 'dk-right' : ''} ${className ?? ''}`}
      value={value}
      placeholder={placeholder}
      readOnly={readOnly}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
    />
  );
}

function Pills({ options, value, onChange, disabled }: { options: string[]; value: string[]; onChange: (v: string[]) => void; disabled: boolean }) {
  return (
    <span className="dk-pills">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button key={o} type="button" disabled={disabled} className={`dk-pill ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}>
            {on ? '☒' : '☐'} {o}
          </button>
        );
      })}
    </span>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dk-field">
      <b>{label}</b>
      <div className="dk-field-v">{children}</div>
    </div>
  );
}

function Section({ n, title, aside, color, tint, className, children }: { n: string; title: string; aside?: ReactNode; color: string; tint: string; className?: string; children: ReactNode }) {
  return (
    <section className={`dk-sec ${className ?? ""}`} style={{ ['--c' as string]: color, ['--tint' as string]: tint }}>
      <h2>
        <em>{n}</em>
        {title}
        {aside && <span className="dk-aside">{aside}</span>}
      </h2>
      {children}
    </section>
  );
}

function Checklist({ title, items, onChange, disabled }: { title: string; items: DocketCheck[]; onChange: (v: DocketCheck[]) => void; disabled: boolean }) {
  const patch = (i: number, p: Partial<DocketCheck>) => onChange(items.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <div className="dk-grp">
      <h3>{title}</h3>
      {items.map((c, i) => (
        <div key={i} className="dk-ck">
          <button type="button" disabled={disabled} className={`dk-box ${c.done ? 'on' : ''}`} aria-pressed={c.done} aria-label={c.label || title} onClick={() => patch(i, { done: !c.done, na: undefined, by: undefined, ...(c.na ? { date: '' } : {}) })} />
          <Cell value={c.label} onChange={(v) => patch(i, { label: v })} readOnly={disabled} />
          <input className="dk-in dk-date" value={c.date} readOnly={disabled} placeholder="date" aria-label="Date" onChange={(e) => patch(i, { date: e.target.value })} />
        </div>
      ))}
    </div>
  );
}

function RowTools({ onAdd, onRemove, canRemove, disabled }: { onAdd: () => void; onRemove: () => void; canRemove: boolean; disabled: boolean }) {
  if (disabled) return null;
  return (
    <div className="dk-rowtools dk-noprint">
      <button type="button" onClick={onAdd}>
        <Plus size={12} aria-hidden="true" /> Ligne
      </button>
      <button type="button" onClick={onRemove} disabled={!canRemove}>
        <Minus size={12} aria-hidden="true" /> Retirer la dernière
      </button>
    </div>
  );
}

/** The editor itself; remounted per work order so its draft starts from what is stored. */
function Docket2({ wo, canEdit, me, file }: { wo: WorkOrder; canEdit: boolean; me: string; file: EstimateFile | null }) {
  const { t } = useI18n();
  const [stored, setD] = useState<Docket>(() => wo.docket ?? newDocket(wo));
  const ro = !canEdit;
  const [state, setState] = useState<'saved' | 'pending' | 'error'>('saved');
  const dirty = useRef(false);
  /** What was typed in Équipe, H. réelles and Perte réal. of an operation's row: it is also saved on the operation itself, so every screen shows it. */
  const opEdits = useRef(new Map<string, Partial<Pick<DocketProdRow, 'crew' | 'hoursReal' | 'wasteReal'>>>());
  const nc = useJobNc(wo.id);
  const latest = useRef({ d: stored, wo, me, file });
  latest.current = { d: stored, wo, me, file };
  // What comes from the estimate is read from it each time: the docket shows (and, when it can be edited, stores) the current values.
  const d = !canEdit && file ? syncDocket(stored, wo, file) : stored;
  const lk = (field: string) => ro || !!d.link?.locked.includes(field);
  const lkRow = (key: string | undefined, value: string) => ro || (!!key && !!value);

  const update = (fn: (prev: Docket) => Docket) => {
    if (!canEdit) return;
    dirty.current = true;
    setState('pending');
    setD(fn);
  };
  const set = <K extends keyof Docket>(k: K, v: Docket[K]) => update((p) => ({ ...p, [k]: v }));

  const flush = async () => {
    if (!dirty.current) return;
    dirty.current = false;
    const { d: draft, wo: row, me: by } = latest.current;
    const edits = new Map(opEdits.current);
    opEdits.current.clear();
    let fileState: WorkOrder['fileState'] | undefined;
    if (edits.size) {
      let st = row.fileState ?? { printed: [], done: [], ordered: [] };
      for (const [key, e] of edits) {
        const p: Partial<OpWork> = {};
        if (e.crew !== undefined) p.crew = e.crew.trim() ? num(e.crew) : undefined;
        if (e.hoursReal !== undefined) p.spentH = hoursFromText(e.hoursReal);
        if (e.wasteReal !== undefined) p.rejects = e.wasteReal.trim() ? num(e.wasteReal) : undefined;
        st = applyOpWork(st, key, p);
      }
      fileState = st;
    }
    try {
      await changeWorkOrder(row, fileState ? { docket: draft, fileState } : { docket: draft }, by || 'system');
      setState(dirty.current ? 'pending' : 'saved');
      // Past the 5% limit the report appears above the table; the form does not open while someone is typing.
      const ops = latest.current.file?.items.flatMap((i) => i.ops.map((o) => ({ o, item: { qty: i.qty, plans: orderOps(i.plans, row.fileState?.opOrder) } }))) ?? [];
      for (const [key, e] of edits) {
        const op = e.wasteReal === undefined ? undefined : ops.find((x) => x.o.key === key);
        if (op) void nc.check(op.o, op.item, e.wasteReal!.trim() ? num(e.wasteReal!) : undefined, false);
      }
    } catch {
      for (const [k, e] of edits) opEdits.current.set(k, { ...e, ...opEdits.current.get(k) });
      dirty.current = true;
      setState('error');
    }
  };

  // Save by itself shortly after the last keystroke, and once more when the page is left.
  useEffect(() => {
    if (!dirty.current) return;
    const h = window.setTimeout(() => void flush(), 700);
    return () => window.clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored]);
  useEffect(() => () => void flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!file || !canEdit) return;
    const cur = latest.current.d;
    const next = syncDocket(cur, latest.current.wo, file);
    if (next.link?.sig !== cur.link?.sig) {
      dirty.current = true;
      setState('pending');
      setD(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, canEdit, stored.link?.sig, wo.project, wo.fileState]);

  const totals = docketTotals(d);
  const cost = projectCost(d.production, d.materials, filePlans(file, wo), nc.reports);
  const rowSet = <K extends 'materials' | 'production' | 'warnings'>(key: K, i: number, patch: Partial<Docket[K][number]>) =>
    update((p) => ({ ...p, [key]: (p[key] as unknown[]).map((r, k) => (k === i ? { ...(r as object), ...patch } : r)) }) as Docket);
  const prodSet = (i: number, patch: Partial<DocketProdRow>) => {
    rowSet('production', i, patch);
    const key = d.production[i]?.key;
    if (key && ('crew' in patch || 'hoursReal' in patch || 'wasteReal' in patch)) {
      const { crew, hoursReal, wasteReal } = patch;
      opEdits.current.set(key, { ...opEdits.current.get(key), ...(crew !== undefined ? { crew } : {}), ...(hoursReal !== undefined ? { hoursReal } : {}), ...(wasteReal !== undefined ? { wasteReal } : {}) });
    }
  };
  const addRow = (key: 'materials' | 'production' | 'warnings') => {
    const blank = key === 'materials' ? emptyMaterial() : key === 'production' ? emptyProd() : emptyWarn();
    update((p) => ({ ...p, [key]: [...(p[key] as unknown[]), blank] }) as Docket);
  };
  const delRow = (key: 'materials' | 'production' | 'warnings') => update((p) => ({ ...p, [key]: (p[key] as unknown[]).slice(0, -1) }) as Docket);

  const reset = () => {
    if (!window.confirm(t('Remplacer le docket par une version vierge reprise de l’ordre de travail ? Vos saisies seront perdues.', 'Replace the docket with a blank one from the work order? Your entries will be lost.'))) return;
    dirty.current = true;
    setState('pending');
    setD(newDocket(wo));
  };

  const statusText = state === 'saved' ? t('Enregistré automatiquement', 'Saved automatically') : state === 'pending' ? t('Enregistrement…', 'Saving…') : t('Enregistrement impossible — nouvel essai à la prochaine modification', 'Could not save — will retry on the next edit');

  return (
    <Page>
      <div className="dk-bar dk-noprint">
        <Link className="btn" to={`/workorders/dossier/${wo.id}`}>
          <ArrowLeft size={16} aria-hidden="true" /> {t('Dossier', 'File')}
        </Link>
        <span className="dk-v2">V2</span>
        <strong>{t('Dossier de production', 'Production file')}</strong>
        <span className="mono muted">{wo.no}</span>
        <span className="spacer" />
        <span className={`small ${state === 'error' ? 'dk-err' : 'faint'}`} role="status">
          {canEdit ? statusText : t('Lecture seule', 'Read only')}
        </span>
        {canEdit && (
          <button type="button" className="btn" onClick={reset} title={t('Repartir d’un docket vierge', 'Start from a blank docket')}>
            <RotateCcw size={16} aria-hidden="true" /> {t('Vierge', 'Blank')}
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> {t('Imprimer / PDF', 'Print / PDF')}
        </button>
        <Link className="btn" to={`/workorders/${wo.id}`}>
          <ClipboardList size={16} aria-hidden="true" /> {t('Projet', 'Project')}
        </Link>
      </div>

      {d.link && (
        <p className="dk-linked dk-noprint">
          <Link to={`/estimating/${d.link.estimateId}`}>{t('Relié à l’estimation', 'Linked to estimate')} {d.link.no}</Link>
          {' — '}
          {t('les cases en gris viennent de l’estimation (modifie l’estimation pour les changer) ; le reste se saisit ici.', 'greyed cells come from the estimate (edit the estimate to change them); the rest is typed here.')}
        </p>
      )}

      <div className="print-area dk-doc">
        <header className="dk-hero">
          <div className="dk-brand">
            <img src={`${import.meta.env.BASE_URL}docket-logo.png`} alt="Pubco" />
            <div className="dk-logo">
              PUBCO<small>DOCKET DE PRODUCTION</small>
            </div>
            <div className="dk-tag">
              Dossier BC <span>{d.bcNo || '—'}</span>
            </div>
          </div>
          <h1>
            <Cell value={d.title} onChange={(v) => set('title', v)} readOnly={lk('title')} placeholder="Titre du projet" />
          </h1>
          <p>
            Client : {d.client || '—'} &nbsp;·&nbsp; PO {d.po || '—'} &nbsp;·&nbsp; Livraison le {d.delivery || '—'}
          </p>
          <div className="dk-bigno">{d.bcNo || wo.no}</div>
        </header>

        <div className="dk-kpis">
          <div className="dk-kpi" style={{ ['--c' as string]: 'var(--dk-red)' }}>
            <span>Quantité</span>
            <b>{d.qty || '—'}</b>
            <i>unités</i>
          </div>
          <div className="dk-kpi" style={{ ['--c' as string]: 'var(--dk-amber)' }}>
            <span>Livraison</span>
            <b className="dk-kpi-small">{d.delivery || '—'}</b>
            <i>date prévue</i>
          </div>
          <div className="dk-kpi" style={{ ['--c' as string]: 'var(--dk-blue)' }}>
            <span>Matériaux</span>
            <b>{money(totals.materials)}</b>
            <i>{totals.qty ? `${money(totals.materials / totals.qty)} / unité` : '—'}</i>
          </div>
          <div className="dk-kpi" style={{ ['--c' as string]: 'var(--dk-purple)' }}>
            <span>Machine + M.O.</span>
            <b>{money(totals.labour)}</b>
            <i>{totals.qty ? `${money(totals.labour / totals.qty)} / unité` : '—'}</i>
          </div>
          <div className="dk-kpi" style={{ ['--c' as string]: 'var(--dk-green)' }}>
            <span>Budget total</span>
            <b>{money(totals.total)}</b>
            <i>{totals.qty ? `${money(totals.total / totals.qty)} / unité` : '—'}</i>
          </div>
        </div>

        <div className="dk-split">
          <div className="dk-lbl">
            <span>RÉPARTITION DU BUDGET (calculée automatiquement)</span>
            <span>{money(totals.total)}</span>
          </div>
          <div className="dk-bar-split" role="img" aria-label={`Matériaux ${Math.round(totals.materialsPct)} %, machine et main-d’œuvre ${Math.round(totals.labourPct)} %`}>
            <div style={{ width: `${totals.materialsPct}%`, background: 'var(--dk-blue)' }} />
            <div style={{ width: `${totals.labourPct}%`, background: 'var(--dk-purple)' }} />
          </div>
          <div className="dk-legend">
            <span>
              <i style={{ background: 'var(--dk-blue)' }} />
              Matériaux {money(totals.materials)} ({Math.round(totals.materialsPct)} %)
            </span>
            <span>
              <i style={{ background: 'var(--dk-purple)' }} />
              Machine et main-d’œuvre {money(totals.labour)} ({Math.round(totals.labourPct)} %)
            </span>
          </div>
        </div>

        <CostSummary cost={cost} french />

        <Section n="1" title="Information" color="var(--dk-red)" tint="#fbeaea">
          <div className="dk-two">
            <div>
              <Field label="Dossier BC">
                <Cell value={d.bcNo} onChange={(v) => set('bcNo', v)} readOnly={ro} placeholder="ex. C24466" />
              </Field>
              <Field label="Client">
                <Cell value={d.client} onChange={(v) => set('client', v)} readOnly={lk('client')} />
              </Field>
              <Field label="PO client">
                <Cell value={d.po} onChange={(v) => set('po', v)} readOnly={ro} />
              </Field>
              <Field label="Quantité">
                <Cell value={d.qty} onChange={(v) => set('qty', v)} readOnly={lk('qty')} />
              </Field>
              <Field label="Livraison">
                <Cell value={d.delivery} onChange={(v) => set('delivery', v)} readOnly={lk('delivery')} />
              </Field>
            </div>
            <div>
              <Field label="Certification">
                <Pills options={CERTIFICATIONS} value={d.certification} onChange={(v) => set('certification', v)} disabled={ro} />
              </Field>
              <Field label="Répétition">
                <Pills options={REPETITIONS} value={d.repetition} onChange={(v) => set('repetition', v)} disabled={ro} />
              </Field>
              <Field label="Partiel du blanket order">
                <Pills options={BLANKET} value={d.blanket} onChange={(v) => set('blanket', v)} disabled={ro} />
              </Field>
              <Field label="Procédés">
                <Cell value={d.processes} onChange={(v) => set('processes', v)} readOnly={lk('processes')} placeholder="Impression, découpe, collage…" />
              </Field>
            </div>
          </div>
          <Field label="Description du produit">
            <Cell value={d.spec} onChange={(v) => set('spec', v)} readOnly={lk('spec')} />
          </Field>
        </Section>

        <Section n="2" title="Préparation — ventes et studio" aside="Coche + date de réalisation" color="var(--dk-green)" tint="#e5f5ec">
          <div className="dk-cols">
            <Checklist title="Commercial" items={d.prepCommercial} onChange={(v) => set('prepCommercial', v)} disabled={ro} />
            <Checklist title="Studio et approbations" items={d.prepStudio} onChange={(v) => set('prepStudio', v)} disabled={ro} />
            <Checklist title="Production et qualité" items={d.prepProduction} onChange={(v) => set('prepProduction', v)} disabled={ro} />
          </div>
        </Section>

        <Section n="3" title="Achats — matériaux" aside={`${totals.sheets ? `${plain(totals.sheets)} feuilles · ` : ''}${money(totals.materials)}`} color="var(--dk-blue)" tint="#e3f2fb">
          <div className="dk-scroll">
            <table className="dk-table">
              <thead>
                <tr>
                  <th>Matériau</th>
                  <th>Code BC</th>
                  <th>Fournisseur</th>
                  <th className="n">Qté</th>
                  <th className="n">Extra</th>
                  <th className="n">Total</th>
                  <th className="n">Budget ($)</th>
                  <th className="n">Coût réel ($)</th>
                  <th>Bon d’achat</th>
                  <th>Réception</th>
                </tr>
              </thead>
              <tbody>
                {d.materials.map((r, i) => (
                  <tr key={i}>
                    <td className="dk-w-wide"><Cell value={r.material} onChange={(v) => rowSet('materials', i, { material: v })} readOnly={lkRow(r.key, r.material)} /></td>
                    <td><Cell value={r.code} onChange={(v) => rowSet('materials', i, { code: v })} readOnly={lkRow(r.key, r.code)} /></td>
                    <td><Cell value={r.supplier} onChange={(v) => rowSet('materials', i, { supplier: v })} readOnly={lkRow(r.key, r.supplier)} /></td>
                    <td className="n"><Cell align="right" value={r.qty} onChange={(v) => rowSet('materials', i, { qty: v })} readOnly={lkRow(r.key, r.qty)} /></td>
                    <td className="n"><Cell align="right" value={r.extra} onChange={(v) => rowSet('materials', i, { extra: v })} readOnly={ro} /></td>
                    <td className="n"><Cell align="right" value={r.total} onChange={(v) => rowSet('materials', i, { total: v })} readOnly={lkRow(r.key, r.total)} /></td>
                    <td className="n"><Cell align="right" value={r.budget} onChange={(v) => rowSet('materials', i, { budget: v })} readOnly={lkRow(r.key, r.budget)} /></td>
                    <td className="n"><Cell align="right" value={r.costReal ?? ''} onChange={(v) => rowSet('materials', i, { costReal: v })} readOnly={ro} /></td>
                    <td><Cell value={r.po} onChange={(v) => rowSet('materials', i, { po: v })} readOnly={ro} /></td>
                    <td><Cell value={r.receipt} onChange={(v) => rowSet('materials', i, { receipt: v })} readOnly={ro} /></td>
                  </tr>
                ))}
                <tr className="tot">
                  <td colSpan={3}>Total</td>
                  <td className="n">{sumText(d.materials, (r) => r.qty)}</td>
                  <td className="n">{sumText(d.materials, (r) => r.extra)}</td>
                  <td className="n">{sumText(d.materials, (r) => r.total)}</td>
                  <td className="n">{sumText(d.materials, (r) => r.budget)}</td>
                  <td className="n">{sumText(d.materials, (r) => r.costReal ?? '')}</td>
                  <td colSpan={2} />
                </tr>
              </tbody>
            </table>
          </div>
          <RowTools onAdd={() => addRow('materials')} onRemove={() => delRow('materials')} canRemove={d.materials.length > 1} disabled={ro} />
        </Section>

        <Section n="4" title="Budget de production — machine et main-d’œuvre" aside={money(totals.labour)} color="var(--dk-purple)" tint="#efe8fd" className="dk-break">
          <JobReports reports={nc.reports} onOpen={nc.open} />
          {nc.modal}
          <div className="dk-scroll">
            <table className="dk-table">
              <thead>
                <tr>
                  <th>Opération</th>
                  <th>Équipe</th>
                  <th>Cadence</th>
                  <th className="n">H. allouées</th>
                  <th className="n">Budget ($)</th>
                  <th className="n">H. réelles</th>
                  <th className="n">Perte réal.</th>
                  <th className="n">Coût réel ($)</th>
                </tr>
              </thead>
              <tbody>
                {d.production.map((r, i) => (
                  <tr key={i}>
                    <td className="dk-w-wide"><Cell value={r.operation} onChange={(v) => rowSet('production', i, { operation: v })} readOnly={lkRow(r.key, r.operation)} /></td>
                    <td><Cell value={r.crew} onChange={(v) => prodSet(i, { crew: v })} readOnly={ro} /></td>
                    <td><Cell value={r.rate} onChange={(v) => rowSet('production', i, { rate: v })} readOnly={lkRow(r.key, r.rate)} /></td>
                    <td className="n"><Cell align="right" value={r.hoursAllocated} onChange={(v) => rowSet('production', i, { hoursAllocated: v })} readOnly={lkRow(r.key, r.hoursAllocated)} /></td>
                    <td className="n"><Cell align="right" value={r.budget} onChange={(v) => rowSet('production', i, { budget: v })} readOnly={lkRow(r.key, r.budget)} /></td>
                    <td className="n"><Cell align="right" value={r.hoursReal} onChange={(v) => prodSet(i, { hoursReal: v })} readOnly={ro} /></td>
                    <td className="n"><Cell align="right" value={r.wasteReal ?? ''} onChange={(v) => prodSet(i, { wasteReal: v })} readOnly={ro} /></td>
                    <td className="n"><Cell align="right" className="dk-auto" value={r.costReal} placeholder={cost.rows[i] === undefined ? '' : plain(cost.rows[i]!)} onChange={(v) => rowSet('production', i, { costReal: v })} readOnly={ro} /></td>
                  </tr>
                ))}
                <tr className="tot">
                  <td colSpan={3}>Total</td>
                  <td className="n"><Cell align="right" value={d.totalHours} onChange={(v) => set('totalHours', v)} readOnly={lk('totalHours')} placeholder="h" /></td>
                  <td className="n">{sumText(d.production, (r) => r.budget)}</td>
                  <td className="n" />
                  <td className="n" />
                  <td className="n">{cost.rows.some((n) => n !== undefined) ? plain(cost.rows.reduce<number>((s, n) => s + (n ?? 0), 0)) : ''}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <RowTools onAdd={() => addRow('production')} onRemove={() => delRow('production')} canRemove={d.production.length > 1} disabled={ro} />
          <p className="dk-note">Les totaux en dollars se calculent seuls. Le total des heures se saisit à la main. « Coût réel » en italique est calculé (heures réelles × taux, plus les pièces perdues au-delà du prévu) ; écrivez un montant pour le remplacer.</p>
        </Section>

        <Section n="5" title="Transport et emballage" color="var(--dk-amber)" tint="#fdf3dc">
          <div className="dk-two">
            <div>
              <Field label="Facturation">
                <Pills options={BILLING} value={d.billing} onChange={(v) => set('billing', v)} disabled={ro} />
              </Field>
              <Field label="Budget client ($)">
                <Cell value={d.clientBudget} onChange={(v) => set('clientBudget', v)} readOnly={lk('clientBudget')} />
              </Field>
              <Field label="Méthode">
                <Pills options={METHODS} value={d.method} onChange={(v) => set('method', v)} disabled={ro} />
              </Field>
              <Field label="Adresse du client">
                <Cell value={d.address} onChange={(v) => set('address', v)} readOnly={lk('address')} placeholder="Voir Business Central" />
              </Field>
            </div>
            <div>
              <Field label="Emballage">
                <Cell value={d.packaging} onChange={(v) => set('packaging', v)} readOnly={lk('packaging')} placeholder="ex. Sur palette, en vrac" />
              </Field>
              <Field label="Nom du transporteur">
                <Cell value={d.carrier} onChange={(v) => set('carrier', v)} readOnly={lk('carrier')} />
              </Field>
              <Field label="N° de transport">
                <Cell value={d.transportNo} onChange={(v) => set('transportNo', v)} readOnly={ro} />
              </Field>
              <Field label="Coût de transport ($)">
                <Cell value={d.transportCost} onChange={(v) => set('transportCost', v)} readOnly={lk('transportCost')} />
              </Field>
              <Field label="Date de livraison réelle">
                <Cell value={d.realDelivery} onChange={(v) => set('realDelivery', v)} readOnly={ro} />
              </Field>
              <div className="dk-ck dk-ck-solo">
                <button type="button" disabled={ro} className={`dk-box ${d.deliverySlip ? 'on' : ''}`} aria-pressed={d.deliverySlip} aria-label="Bon de livraison préparé et joint" onClick={() => set('deliverySlip', !d.deliverySlip)} />
                <span>Bon de livraison préparé et joint</span>
              </div>
            </div>
          </div>
          <Field label="Notes">
            <Cell value={d.notes} onChange={(v) => set('notes', v)} readOnly={ro} className="dk-notes" />
          </Field>
        </Section>

        <Section n="!" title="Points à vérifier avant impression" color="var(--dk-red)" tint="#fbeaea">
          <div className="dk-scroll">
            <table className="dk-table">
              <thead>
                <tr>
                  <th>Point relevé</th>
                  <th>Pourquoi</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {d.warnings.map((r, i) => (
                  <tr key={i}>
                    <td><Cell value={r.point} onChange={(v) => rowSet('warnings', i, { point: v })} readOnly={ro} /></td>
                    <td><Cell value={r.why} onChange={(v) => rowSet('warnings', i, { why: v })} readOnly={ro} /></td>
                    <td><Cell value={r.action} onChange={(v) => rowSet('warnings', i, { action: v })} readOnly={ro} /></td>
                  </tr>
                ))}
                {!d.warnings.length && (
                  <tr>
                    <td colSpan={3} className="dk-empty">Aucun point relevé.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <RowTools onAdd={() => addRow('warnings')} onRemove={() => delRow('warnings')} canRemove={d.warnings.length > 0} disabled={ro} />
        </Section>

        <Section n="✓" title="Approbations" color="#2a2220" tint="#ece8e5">
          <div className="dk-sig">
            {(['Ventes / Studio', 'Production', 'Expédition'] as const).map((label, i) => (
              <div key={label}>
                <Cell value={d.approvals[i]} onChange={(v) => update((p) => ({ ...p, approvals: p.approvals.map((x, k) => (k === i ? v : x)) as Docket['approvals'] }))} readOnly={ro} placeholder="Nom et date" />
                <span>{label} — nom et date</span>
              </div>
            ))}
          </div>
        </Section>

        <footer className="dk-foot">
          <span>Pubco · Docket de production</span>
          <span>{wo.no}</span>
        </footer>
      </div>
    </Page>
  );
}

/** Production docket v2 of one work order (`/workorders/dossier/:id`). */
export function DocketPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const { user, can } = useAuth();
  const { rows, loading } = useCollection(workOrders);
  const wo = rows.find((r) => r.id === id);
  const { file } = useEstimateFile(wo);

  if (!wo) {
    return (
      <Page>
        <Link className="btn" to="/workorders/dossier">
          <ArrowLeft size={16} aria-hidden="true" /> {t('Dossiers', 'Files')}
        </Link>
        <div className="card" style={{ marginTop: 16 }}>
          <Empty icon={<ClipboardList size={36} />} title={loading ? t('Chargement…', 'Loading…') : t('Projet introuvable', 'Project not found')} />
        </div>
      </Page>
    );
  }
  return <Docket2 key={wo.id} wo={wo} canEdit={can('workorders.manage') || can('workorders.work')} me={user?.id ?? ''} file={file} />;
}
