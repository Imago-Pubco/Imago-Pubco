import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Minus, Plus, Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { billingFor, rebillAmount } from './billing';
import { REGISTER_CARRIERS, carrierDef } from './carriers';
import { NO_ORDER, STEPS, missingSteps, stepDone, type StepKey } from './checklist';
import { BILLING } from './EntryEditor';
import { lookupBcOrder, useRegisterSettings } from './intakeClient';
import { nextShipmentNo, shipmentRegister } from './stores';
import { checkTracking } from './tracking';
import type { BillingMode, Inspection, ShipmentEntry } from './types';

type Draft = Omit<ShipmentEntry, 'id' | 'no' | 'createdAt' | 'createdBy'>;

const localDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fresh = (): Draft => ({
  status: 'shipped',
  shipDate: localDate(),
  customer: '',
  destination: '',
  jobNo: '',
  customerPo: '',
  description: '',
  carrier: '',
  service: '',
  trackingNo: '',
  packages: 0,
  skids: 0,
  packageType: 'box',
  weightKg: 0,
  notes: '',
});

/** A big − / number / + control, easy on a shop-floor tablet. */
function Counter({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="card card-pad" style={{ textAlign: 'center', minWidth: 170 }}>
      <div className="muted" style={{ marginBottom: 8 }}>{label}</div>
      <div className="row" style={{ gap: 10, justifyContent: 'center' }}>
        <button className="btn btn-icon" onClick={() => onChange(Math.max(0, value - 1))} aria-label={`${label} −1`}><Minus size={18} /></button>
        <input className="input" type="number" min={0} value={value} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} style={{ width: 80, fontSize: 24, textAlign: 'center' }} aria-label={label} />
        <button className="btn btn-icon" onClick={() => onChange(value + 1)} aria-label={`${label} +1`}><Plus size={18} /></button>
      </div>
    </div>
  );
}

/** Pick one among a few big buttons. */
function Choices<T extends string>({ value, options, onChange }: { value: T | '' | undefined; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 6 }}>
      {options.map((o) => (
        <button key={o.value} className={`btn ${value === o.value ? 'btn-primary' : ''}`} style={{ height: 'auto', minHeight: 40, padding: '8px 10px', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', whiteSpace: 'normal', lineHeight: 1.25 }} onClick={() => onChange(o.value)}>
          <span>{o.label}</span>
          {o.hint && <span className="small" style={{ opacity: 0.75, fontWeight: 400 }}>{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * Entry of a shipment without an L slip, as a checklist: one question at a time, every item ticked before saving.
 * Enter goes to the next step.
 */
export function GuidedEntry({ onClose }: { onClose: () => void }) {
  const { t, fmtMoney, fmtDate } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const settings = useRegisterSettings();
  const [d, setD] = useState<Draft>(fresh);
  const [step, setStep] = useState(0);
  const [orderInput, setOrderInput] = useState('');
  const [looking, setLooking] = useState(false);
  const [orderNote, setOrderNote] = useState('');
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const key: StepKey | 'summary' = step < STEPS.length ? STEPS[step].key : 'summary';
  const missing = missingSteps(d);
  const def = carrierDef(d.carrier);

  // Focus the first field of each step, so the keyboard alone is enough.
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('input:not([type=radio]), select, textarea')?.focus();
  }, [step]);

  const go = (i: number) => setStep(Math.max(0, Math.min(STEPS.length, i)));
  const next = () => {
    // The tracking step is skipped for carriers without one (pickup, our truck, the customer's carrier).
    let i = step + 1;
    if (STEPS[i]?.key === 'tracking' && def?.noTracking) i++;
    go(i);
  };

  const applyRule = (customer: string, customerNo = '') => {
    const rule = billingFor(customer, customerNo, settings);
    if (rule) setD((x) => ({ ...x, billing: x.billing ?? rule.mode, clientAccount: x.clientAccount ?? rule.account }));
  };

  const findOrder = async () => {
    const no = orderInput.trim().toUpperCase();
    if (!no) return;
    setLooking(true);
    setOrderNote('');
    try {
      const o = await lookupBcOrder(no);
      if (!o) {
        set('jobNo', no);
        setOrderNote(t('Introuvable dans Business Central : gardé tel quel, complétez le client à la main.', 'Not found in Business Central: kept as typed, fill in the customer by hand.'));
        return;
      }
      setD((x) => ({
        ...x,
        jobNo: o.no,
        customerPo: o.customerPo,
        customer: o.shipToName && o.shipToName !== o.customerName ? `${o.customerName} → ${o.shipToName}` : o.customerName,
        destination: [o.city, o.region].filter(Boolean).join(', '),
        description: x.description || o.description,
      }));
      applyRule(o.customerName, o.customerNo);
      setOrderNote(t(`Trouvée : ${o.customerName}. Client, destination et description remplis.`, `Found: ${o.customerName}. Customer, destination and description filled in.`));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setLooking(false);
    }
  };

  const save = async (another: boolean) => {
    if (missing.length) return go(STEPS.findIndex((s) => s.key === missing[0].key));
    setBusy(true);
    try {
      const no = await nextShipmentNo();
      await shipmentRegister.insert({
        no,
        ...d,
        packageType: d.packages ? 'box' : d.skids ? 'skid' : 'box',
        freightCost: d.billing === 'rebill' ? d.freightCost : undefined,
        clientAccount: d.billing === 'client_account' ? d.clientAccount : undefined,
        createdAt: new Date().toISOString(),
        createdBy: user?.id ?? '',
      });
      toast(t(`Expédition ${no} ajoutée au registre`, `Shipment ${no} added to the register`));
      if (another) {
        setD(fresh());
        setOrderInput('');
        setOrderNote('');
        setStep(0);
      } else onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || (e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'BUTTON') return;
    e.preventDefault();
    if (key === 'order' && orderInput.trim() && orderInput.trim().toUpperCase() !== d.jobNo) return void findOrder();
    if (key === 'summary') return void save(false);
    next();
  };

  const trackCheck = d.trackingNo ? checkTracking(d.carrier, d.trackingNo) : 'unchecked';
  const rebill = rebillAmount(d.billing, d.freightCost, settings.markupPct);
  const insp = (v: Inspection | undefined, onChange: (v: Inspection) => void, label: string) => (
    <div>
      <div className="muted" style={{ marginBottom: 6 }}>{label}</div>
      <Choices<Exclude<Inspection, ''>>
        value={v}
        onChange={onChange}
        options={[
          { value: 'C', label: t('C — Conforme', 'C — Conforming') },
          { value: 'NC', label: t('NC — Non conforme', 'NC — Non-conforming') },
          { value: 'NA', label: t('NA — Sans objet', 'NA — Not applicable') },
        ]}
      />
    </div>
  );

  const big = { fontSize: 20, height: 48 };
  const body: Record<StepKey | 'summary', ReactElement> = {
    date: (
      <>
        <input className="input" type="date" style={{ ...big, maxWidth: 240 }} value={d.shipDate} onChange={(e) => set('shipDate', e.target.value)} />
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button className={`btn btn-sm ${d.shipDate === localDate() ? 'btn-primary' : ''}`} onClick={() => set('shipDate', localDate())}>{t('Aujourd’hui', 'Today')}</button>
          <button className={`btn btn-sm ${d.shipDate === localDate(-1) ? 'btn-primary' : ''}`} onClick={() => set('shipDate', localDate(-1))}>{t('Hier', 'Yesterday')}</button>
        </div>
      </>
    ),
    order: (
      <>
        <div className="row" style={{ gap: 8 }}>
          <input className="input mono" style={{ ...big, maxWidth: 220 }} placeholder="C24471" value={orderInput} onChange={(e) => setOrderInput(e.target.value.toUpperCase())} />
          <button className="btn" style={{ height: 48 }} onClick={findOrder} disabled={looking || !orderInput.trim()}>
            <Search size={16} className={looking ? 'spin' : undefined} /> {t('Chercher dans BC', 'Look up in BC')}
          </button>
        </div>
        {orderNote && <p className="small" style={{ marginTop: 8 }}>{orderNote}</p>}
        <label className="row small muted" style={{ gap: 6, marginTop: 12 }}>
          <input type="checkbox" checked={d.jobNo === NO_ORDER} onChange={(e) => { set('jobNo', e.target.checked ? NO_ORDER : ''); setOrderInput(''); setOrderNote(''); }} />
          {t('Pas de commande BC (échantillon, retour, envoi interne…)', 'No BC order (sample, return, internal shipment…)')}
        </label>
      </>
    ),
    customer: (
      <div className="form-grid">
        <label className="field">
          <span>{t('Client', 'Customer')}</span>
          <input className="input" style={big} value={d.customer} onChange={(e) => set('customer', e.target.value)} onBlur={() => applyRule(d.customer)} />
        </label>
        <label className="field">
          <span>{t('Destination (ville, province)', 'Destination (city, province)')}</span>
          <input className="input" style={big} value={d.destination} onChange={(e) => set('destination', e.target.value)} />
        </label>
      </div>
    ),
    description: (
      <input className="input" style={big} placeholder={t('ex. Présentoirs comptoir, échantillons, épreuves…', 'e.g. Counter displays, samples, proofs…')} value={d.description ?? ''} onChange={(e) => set('description', e.target.value)} />
    ),
    packages: (
      <div className="row row-wrap" style={{ gap: 16 }}>
        <Counter label={t('Boîtes / enveloppes', 'Boxes / envelopes')} value={d.packages} onChange={(n) => set('packages', n)} />
        <Counter label={t('Palettes', 'Skids')} value={d.skids ?? 0} onChange={(n) => set('skids', n)} />
      </div>
    ),
    carrier: (
      <>
        <Choices
          value={d.carrier}
          onChange={(c) => {
            setD((x) => ({ ...x, carrier: c, service: '', trackingNo: carrierDef(c)?.noTracking ? '' : x.trackingNo }));
            // Bring the services into view (they appear under the carriers).
            if (carrierDef(c)?.services.length) setTimeout(() => panel.current?.querySelector('[data-services]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
          }}
          options={REGISTER_CARRIERS.filter((c) => c.name !== 'Autre').map((c) => ({ value: c.name, label: c.name }))}
        />
        {def && def.services.length > 0 && (
          <div data-services style={{ marginTop: 14 }}>
            <div className="muted" style={{ marginBottom: 6 }}>{t('Service', 'Service')}</div>
            <div className="row row-wrap" style={{ gap: 6 }}>
              {def.services.map((s) => (
                <button key={s} className={`btn btn-sm ${d.service === s ? 'btn-primary' : ''}`} onClick={() => set('service', s)}>{s}</button>
              ))}
            </div>
          </div>
        )}
      </>
    ),
    tracking: def?.noTracking ? (
      <p className="muted">{t(`Pas de numéro de suivi pour « ${d.carrier} ».`, `No tracking number for “${d.carrier}”.`)}</p>
    ) : (
      <>
        <input className="input mono" style={big} placeholder={d.carrier === 'UPS' ? '1Z…' : ''} value={d.trackingNo} onChange={(e) => set('trackingNo', e.target.value.replace(/\s+/g, '').toUpperCase())} />
        <div style={{ marginTop: 8 }}>
          {trackCheck === 'ok' && <span className="badge badge-ok"><CheckCircle2 size={11} /> {t('Numéro valide', 'Valid number')}</span>}
          {trackCheck === 'bad_check_digit' && <span className="badge badge-err">{t('Numéro UPS invalide : vérifiez chaque caractère', 'Invalid UPS number: check every character')}</span>}
          {trackCheck === 'bad_format' && <span className="badge badge-warn">{t(`Format inhabituel pour ${d.carrier} : vérifiez`, `Unusual format for ${d.carrier}: please check`)}</span>}
        </div>
      </>
    ),
    freight: (
      <>
        <Choices<BillingMode>
          value={d.billing}
          onChange={(m) => set('billing', m)}
          options={[
            { value: 'rebill', label: t(BILLING.rebill[0], BILLING.rebill[1]), hint: t(`coût + ${settings.markupPct} %`, `cost + ${settings.markupPct}%`) },
            { value: 'client_account', label: t(BILLING.client_account[0], BILLING.client_account[1]), hint: t('ex. RCM', 'e.g. RCM') },
            { value: 'included', label: t(BILLING.included[0], BILLING.included[1]), hint: t('ex. USM', 'e.g. USM') },
          ]}
        />
        {d.billing === 'rebill' && (
          <div className="row row-wrap" style={{ gap: 20, marginTop: 14, alignItems: 'end' }}>
            <label className="field" style={{ margin: 0 }}>
              <span>{t('Coût du transporteur ($)', 'Carrier cost ($)')}</span>
              <input className="input" style={{ ...big, width: 160 }} type="number" min={0} step="0.01" value={d.freightCost ?? ''} onChange={(e) => set('freightCost', e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))} />
            </label>
            <div>
              <div className="small faint">{t(`À refacturer (+${settings.markupPct} %)`, `To rebill (+${settings.markupPct}%)`)}</div>
              <strong style={{ fontSize: 24 }}>{rebill ? fmtMoney(rebill) : '—'}</strong>
            </div>
          </div>
        )}
        {d.billing === 'client_account' && (
          <label className="field" style={{ marginTop: 14, maxWidth: 260 }}>
            <span>{t('Compte du client', 'Customer account')}</span>
            <input className="input" placeholder="RCM" value={d.clientAccount ?? ''} onChange={(e) => set('clientAccount', e.target.value)} />
          </label>
        )}
      </>
    ),
    quality: (
      <div style={{ display: 'grid', gap: 14 }}>
        {insp(d.appearance, (v) => set('appearance', v), t('Apparence de la marchandise', 'Appearance of the goods'))}
        {insp(d.truckInspection, (v) => set('truckInspection', v), t('Inspection du camion', 'Truck inspection'))}
        {(d.appearance === 'NC' || d.truckInspection === 'NC') && (
          <label className="field">
            <span>{t('Raison de la non-conformité (obligatoire)', 'Reason for non-conformity (required)')}</span>
            <input className="input" value={d.ncNote ?? ''} onChange={(e) => set('ncNote', e.target.value)} />
          </label>
        )}
        <label className="field">
          <span>{t('Notes (facultatif)', 'Notes (optional)')}</span>
          <textarea className="input" rows={2} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
        </label>
      </div>
    ),
    summary: (
      <div style={{ display: 'grid', gap: 6 }}>
        {[
          [t('Date d’expédition', 'Shipped date'), d.shipDate && fmtDate(d.shipDate)],
          [t('Commande', 'Order'), d.jobNo + (d.customerPo ? ` · PO ${d.customerPo}` : '')],
          [t('Client', 'Customer'), [d.customer, d.destination].filter(Boolean).join(' — ')],
          [t('Description', 'Description'), d.description],
          [t('Colis', 'Packages'), [d.packages && t(`${d.packages} boîte(s)`, `${d.packages} box(es)`), d.skids && t(`${d.skids} palette(s)`, `${d.skids} skid(s)`)].filter(Boolean).join(' + ')],
          [t('Transporteur', 'Carrier'), [d.carrier, d.service].filter(Boolean).join(' ')],
          [t('Suivi', 'Tracking'), def?.noTracking ? t('aucun requis', 'none needed') : d.trackingNo],
          [t('Frais', 'Freight'), d.billing && t(BILLING[d.billing][0], BILLING[d.billing][1]) + (d.billing === 'rebill' && rebill ? ` — ${fmtMoney(rebill)} (${fmtMoney(d.freightCost ?? 0)} + ${settings.markupPct} %)` : d.billing === 'client_account' && d.clientAccount ? ` — ${d.clientAccount}` : '')],
          [t('Contrôle', 'Check'), [d.appearance && `${t('Apparence', 'Appearance')} ${d.appearance}`, d.truckInspection && `${t('Camion', 'Truck')} ${d.truckInspection}`].filter(Boolean).join(' · ')],
        ].map(([k, v]) => (
          <div key={k as string} className="row" style={{ gap: 12, borderBottom: '1px solid var(--border)', padding: '6px 0' }}>
            <span className="muted" style={{ width: 120, flexShrink: 0 }}>{k}</span>
            <span>{v || <span style={{ color: 'var(--err)' }}>{t('manquant', 'missing')}</span>}</span>
          </div>
        ))}
      </div>
    ),
  };

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={t('Nouvelle expédition (sans bordereau L)', 'New shipment (no L slip)')}
      footer={
        <>
          <button className="btn" onClick={() => go(step - 1)} disabled={step === 0} style={{ marginRight: 'auto' }}><ArrowLeft size={16} /> {t('Précédent', 'Back')}</button>
          {key === 'summary' ? (
            <>
              <button className="btn" onClick={() => save(true)} disabled={busy || missing.length > 0}>{t('Enregistrer et en saisir une autre', 'Save and enter another')}</button>
              <button className="btn btn-primary" onClick={() => save(false)} disabled={busy || missing.length > 0}><Check size={16} /> {t('Enregistrer', 'Save')}</button>
            </>
          ) : (
            <button className="btn btn-primary" onClick={next}>{t('Suivant', 'Next')} <ArrowRight size={16} /></button>
          )}
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: '210px minmax(0, 1fr)', gap: 24, height: '100%', minHeight: 0 }} onKeyDown={onKey}>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2, alignContent: 'start', overflowY: 'auto', minHeight: 0 }} aria-label={t('Liste de contrôle', 'Checklist')}>
          {STEPS.map((s, i) => {
            const done = stepDone(s.key, d);
            const skipped = s.key === 'tracking' && def?.noTracking;
            return (
              <li key={s.key}>
                <button className={`btn btn-ghost btn-sm ${i === step ? 'active' : ''}`} style={{ width: '100%', justifyContent: 'flex-start', gap: 8, fontWeight: i === step ? 600 : 400, background: i === step ? 'var(--surface-2, rgba(0,0,0,.05))' : undefined }} onClick={() => go(i)} aria-current={i === step ? 'step' : undefined}>
                  <span style={{ width: 20, height: 20, borderRadius: 10, display: 'inline-grid', placeItems: 'center', fontSize: 11, flexShrink: 0, background: done ? 'var(--ok, #2e7d32)' : 'transparent', color: done ? '#fff' : 'var(--text-3)', border: done ? 'none' : '1.5px solid var(--border)' }}>
                    {done ? <Check size={12} /> : i + 1}
                  </span>
                  <span style={{ opacity: skipped ? 0.5 : 1 }}>{t(s.fr, s.en)}</span>
                </button>
              </li>
            );
          })}
          <li>
            <button className={`btn btn-ghost btn-sm`} style={{ width: '100%', justifyContent: 'flex-start', gap: 8, marginTop: 6, fontWeight: key === 'summary' ? 600 : 400 }} onClick={() => go(STEPS.length)}>
              <CheckCircle2 size={18} style={{ color: missing.length ? 'var(--text-3)' : 'var(--ok, #2e7d32)' }} /> {t('Vérifier et enregistrer', 'Review and save')}
            </button>
          </li>
          <li className="small faint" style={{ marginTop: 10, paddingLeft: 8 }}>
            {missing.length ? t(`${missing.length} élément(s) à compléter`, `${missing.length} item(s) left`) : t('Tout est complet', 'All complete')}
          </li>
        </ol>
        <div ref={panel} style={{ overflowY: 'auto', minHeight: 0, paddingRight: 4 }}>
          <div className="eyebrow">{key === 'summary' ? t('Dernière étape', 'Last step') : t(`Étape ${step + 1} sur ${STEPS.length}`, `Step ${step + 1} of ${STEPS.length}`)}</div>
          <h2 style={{ margin: '4px 0 16px' }}>{key === 'summary' ? t('Vérifier et enregistrer', 'Review and save') : t(STEPS[step].fr, STEPS[step].en)}</h2>
          {body[key]}
          {key === 'summary' && missing.length > 0 && (
            <div className="card card-pad small" role="alert" style={{ marginTop: 14, borderColor: 'var(--err)' }}>
              <strong>{t('Il manque :', 'Missing:')}</strong>{' '}
              {missing.map((m, i) => (
                <span key={m.key}>
                  {i > 0 && ', '}
                  <button className="btn btn-ghost btn-sm" style={{ padding: '0 4px', textDecoration: 'underline' }} onClick={() => go(STEPS.findIndex((s) => s.key === m.key))}>{t(m.fr, m.en)}</button>
                </span>
              ))}
            </div>
          )}
          {key !== 'summary' && <p className="small faint" style={{ marginTop: 24 }}>{t('Entrée = étape suivante', 'Enter = next step')}</p>}
        </div>
      </div>
    </Modal>
  );
}
