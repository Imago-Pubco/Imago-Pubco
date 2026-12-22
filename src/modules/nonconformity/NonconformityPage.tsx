import { useState, type ReactNode } from 'react';
import { Plus, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { Kpi, KpiGrid } from '@/components/Kpi';
import { Page } from '@/components/Page';
import { Empty, Modal, PageHeader, useToast } from '@/components/ui';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { STEPS, canClose, cleanJobNo, ncCheck, nextNcNo, sameOpen, type Nonconformity, type Tick } from './model';
import { nonconformities } from './stores';

function Stamp({ tick }: { tick?: Tick }) {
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

function NewModal({ all, onClose }: { all: Nonconformity[]; onClose: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const [jobNo, setJobNo] = useState('');
  const [step, setStep] = useState('');
  const [qtyIn, setQtyIn] = useState<number | ''>('');
  const [extraPct, setExtraPct] = useState<number | ''>('');
  const [scrap, setScrap] = useState<number | ''>('');
  const [rejects, setRejects] = useState<number | ''>('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const qty = { qtyIn: Number(qtyIn) || 0, extraPct: Number(extraPct) || 0, scrap: Number(scrap) || 0, rejects: Number(rejects) || 0 };
  const chk = ncCheck(qty);
  const twins = jobNo && step ? sameOpen(all, jobNo, step) : [];
  const ready = !!jobNo.trim() && !!step && !!description.trim();

  const save = async () => {
    setBusy(true);
    try {
      const no = nextNcNo(await nonconformities.list());
      await nonconformities.insert({
        no, jobNo: cleanJobNo(jobNo), step, ...qty, description: description.trim(), cause: '', action: '', cost: 0,
        status: 'open', opened: { by: user?.displayName ?? '', at: new Date().toISOString() },
      });
      toast(t(`${no} ouverte`, `${no} opened`));
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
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
          <button className="btn btn-primary" onClick={save} disabled={!ready || busy}>{t('Ouvrir la non-conformité', 'Open the nonconformity')}</button>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <label className="field" style={{ margin: 0 }}>
          <span>{t('Commande (numéro C)', 'Order (C number)')} *</span>
          <input className="input" value={jobNo} placeholder="C24445" onChange={(e) => setJobNo(e.target.value)} onBlur={() => setJobNo(cleanJobNo(jobNo))} />
        </label>
        <label className="field" style={{ margin: 0 }}>
          <span>{t('Étape', 'Step')} *</span>
          <select className="input" value={step} onChange={(e) => setStep(e.target.value)}>
            <option value="">{t('— choisir —', '— choose —')}</option>
            {STEPS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      </div>
      {twins.length > 0 && (
        <p className="small" style={{ color: 'var(--warn, #b45309)' }}>
          {t(`Déjà ouverte pour cette commande et cette étape : ${twins.map((n) => n.no).join(', ')}. Complétez-la plutôt, sauf si c’est un autre problème.`, `Already open for this order and step: ${twins.map((n) => n.no).join(', ')}. Complete it instead, unless this is another problem.`)}
        </p>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12, marginTop: 12 }}>
        <Num label={t('Quantité reçue', 'Quantity received')} value={qtyIn} onChange={setQtyIn} />
        <Num label={t('Extra prévu (%)', 'Planned extra (%)')} value={extraPct} onChange={setExtraPct} step={0.5} />
        <Num label={t('Gâche', 'Scrap')} value={scrap} onChange={setScrap} />
        <Num label={t('Rejets', 'Rejects')} value={rejects} onChange={setRejects} />
      </div>
      {qty.qtyIn > 0 && (
        <p className="small" style={{ color: chk.required ? 'var(--err)' : 'var(--text-2)' }}>
          {t(`${chk.overPlan} au-delà de l’extra prévu (${chk.allowance}). Limite de 5 % : ${chk.limit}.`, `${chk.overPlan} beyond the planned extra (${chk.allowance}). 5% limit: ${chk.limit}.`)}{' '}
          {chk.required ? t('Rapport requis.', 'Report required.') : t('Sous la limite : rapport facultatif.', 'Under the limit: report optional.')}
        </p>
      )}
      <label className="field" style={{ marginTop: 12 }}>
        <span>{t('Ce qui s’est passé', 'What happened')} *</span>
        <textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
    </Modal>
  );
}

function EditModal({ nc, canEdit, onClose }: { nc: Nonconformity; canEdit: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const [d, setD] = useState({ cause: nc.cause, action: nc.action, cost: nc.cost });
  const [busy, setBusy] = useState(false);
  const locked = !canEdit || nc.status === 'closed';
  const save = async (close: boolean) => {
    setBusy(true);
    try {
      await nonconformities.update(nc.id, { ...d, ...(close ? { status: 'closed' as const, closed: { by: user?.displayName ?? '', at: new Date().toISOString() } } : {}) });
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      large
      title={`${nc.no} — ${nc.jobNo} · ${nc.step}`}
      footer={
        locked ? (
          <button className="btn" onClick={onClose}>{t('Fermer la fenêtre', 'Close window')}</button>
        ) : (
          <>
            <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
            <button className="btn" onClick={() => save(false)} disabled={busy}>{t('Enregistrer', 'Save')}</button>
            <button className="btn btn-primary" onClick={() => save(true)} disabled={busy || !canClose(d)} title={canClose(d) ? undefined : t('Cause et action corrective requises', 'Cause and corrective action required')}>{t('Fermer la non-conformité', 'Close the nonconformity')}</button>
          </>
        )
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        {t('Reçu', 'Received')} {nc.qtyIn.toLocaleString('fr-CA')} · {t('gâche', 'scrap')} {nc.scrap} · {t('rejets', 'rejects')} {nc.rejects} · {t(`${ncCheck(nc).overPlan} au-delà de l’extra prévu`, `${ncCheck(nc).overPlan} beyond the planned extra`)}
      </p>
      <p style={{ whiteSpace: 'pre-wrap' }}>{nc.description}</p>
      <label className="field"><span>{t('Cause', 'Cause')}</span><textarea className="input" rows={2} value={d.cause} onChange={(e) => setD({ ...d, cause: e.target.value })} disabled={locked} /></label>
      <label className="field"><span>{t('Action corrective', 'Corrective action')}</span><textarea className="input" rows={2} value={d.action} onChange={(e) => setD({ ...d, action: e.target.value })} disabled={locked} /></label>
      <label className="field" style={{ maxWidth: 200 }}><span>{t('Coût de la non-qualité ($)', 'Cost of quality ($)')}</span><input className="input" type="number" min={0} step="0.01" value={d.cost || ''} onChange={(e) => setD({ ...d, cost: Math.max(0, Number(e.target.value) || 0) })} disabled={locked} /></label>
    </Modal>
  );
}

export function NonconformityPage() {
  const { t, fmtMoney } = useI18n();
  const { can } = useAuth();
  const { rows } = useCollection(nonconformities);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Nonconformity | null>(null);
  const canEdit = can('nc.edit');
  const byStep = rows.reduce<Record<string, number>>((m, n) => ({ ...m, [n.step]: (m[n.step] ?? 0) + 1 }), {});
  const top = Object.entries(byStep).sort((a, b) => b[1] - a[1])[0];
  return (
    <Page wide>
      <PageHeader
        eyebrow={t('Développement — Qualité', 'Development — Quality')}
        title={t('Non-conformités', 'Nonconformities')}
        subtitle={t('Requise quand la gâche et les rejets dépassent l’extra prévu de plus de 5 %. Chacune est liée à sa commande et à son étape.', 'Required when scrap and rejects exceed the planned extra by more than 5%. Each is tied to its order and step.')}
        actions={canEdit && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> {t('Nouvelle', 'New')}</button>}
      />
      <KpiGrid>
        <Kpi label={t('Ouvertes', 'Open')} value={rows.filter((n) => n.status === 'open').length} icon={<ShieldAlert size={17} />} tone="warn" />
        <Kpi label={t('Coût de la non-qualité', 'Cost of quality')} value={fmtMoney(rows.reduce((s, n) => s + n.cost, 0))} icon={<ShieldAlert size={17} />} />
        <Kpi label={t('Étape la plus touchée', 'Most affected step')} value={top ? `${top[0]} (${top[1]})` : '—'} icon={<ShieldAlert size={17} />} />
      </KpiGrid>
      <div className="card" style={{ marginTop: 14 }}>
        {!rows.length ? (
          <Empty icon={<ShieldCheck size={32} />} title={t('Aucune non-conformité', 'No nonconformity')} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>No</th><th>{t('Commande', 'Order')}</th><th>{t('Étape', 'Step')}</th><th className="num">{t('Gâche / rejets', 'Scrap / rejects')}</th><th>{t('Ce qui s’est passé', 'What happened')}</th><th className="num">{t('Coût', 'Cost')}</th><th>{t('Statut', 'Status')}</th></tr>
              </thead>
              <tbody>
                {[...rows].sort((a, b) => b.no.localeCompare(a.no)).map((n) => (
                  <tr key={n.id} className="clickable" onClick={() => setOpen(n)}>
                    <td className="mono">{n.no}<Stamp tick={n.opened} /></td>
                    <td className="mono">{n.jobNo}</td>
                    <td>{n.step}</td>
                    <td className="num">{n.scrap} / {n.rejects}<div className="small faint">{t(`${ncCheck(n).overPlan} au-delà du prévu`, `${ncCheck(n).overPlan} over plan`)}</div></td>
                    <td className="small">{n.description}</td>
                    <td className="num">{n.cost ? fmtMoney(n.cost) : '—'}</td>
                    <td>{n.status === 'open' ? <span className="badge badge-err">{t('Ouverte', 'Open')}</span> : <><span className="badge badge-ok">{t('Fermée', 'Closed')}</span><Stamp tick={n.closed} /></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {adding && <NewModal all={rows} onClose={() => setAdding(false)} />}
      {open && <EditModal nc={open} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </Page>
  );
}
