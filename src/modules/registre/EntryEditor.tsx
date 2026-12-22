import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, Plus, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { billingFor, rebillAmount } from './billing';
import { REGISTER_CARRIERS, carrierDef } from './carriers';
import { FLAG_TEXT, fieldsFromBc, normalizeLNumber, shipToLine } from './intake';
import { lookupBcShipment, scanUrl, useRegisterSettings } from './intakeClient';
import { nextShipmentNo, shipmentRegister } from './stores';
import { checkTracking, trackingUrl } from './tracking';
import type { BcShipment, BillingMode, Inspection, PackageType, ShipmentEntry, ShipmentStatus } from './types';
import { SHIPMENT_STATUS } from './status';

export type Draft = Omit<ShipmentEntry, 'id' | 'no' | 'createdAt' | 'createdBy'> & { id?: string; no?: string };

const STATUSES = Object.keys(SHIPMENT_STATUS) as ShipmentStatus[];
const PACKAGE_TYPES: [PackageType, string, string][] = [
  ['box', 'Boîte(s)', 'Box(es)'],
  ['envelope', 'Enveloppe(s)', 'Envelope(s)'],
  ['skid', 'Palette(s)', 'Skid(s)'],
  ['other', 'Autre', 'Other'],
];
export const BILLING: Record<BillingMode, [string, string, string]> = {
  rebill: ['Pubco paie — refacturé', 'Pubco pays — rebilled', 'badge-info'],
  client_account: ['Compte client', 'Customer account', ''],
  included: ['Inclus dans le prix', 'Included in price', ''],
};
const INSPECTIONS: Inspection[] = ['', 'C', 'NC', 'NA'];

export function EntryEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { t, fmtDate, fmtMoney } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const settings = useRegisterSettings();
  const [d, setD] = useState<Draft>(draft);
  const [lInput, setLInput] = useState('');
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The user checked an unusually formatted tracking number on the slip and says it is right. */
  const [formatOk, setFormatOk] = useState(false);
  const reviewing = d.review?.state === 'to_review';
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const url = d.scan ? scanUrl(d.scan) : undefined;
  const def = carrierDef(d.carrier);
  const trackCheck = d.trackingNo ? checkTracking(d.carrier, d.trackingNo) : 'unchecked';
  const rebill = rebillAmount(d.billing, d.freightCost, settings.markupPct);
  const bc = d.bcShipments ?? [];

  // Flags still true for what is on screen now (fixing a field clears its warning).
  const flags = (d.review?.flags ?? []).filter((f) => {
    if (f === 'tracking_check' || f === 'tracking_format') return trackCheck === (f === 'tracking_check' ? 'bad_check_digit' : 'bad_format');
    if (f === 'no_tracking') return !d.trackingNo && !def?.noTracking;
    if (f === 'no_carrier') return !d.carrier;
    if (f === 'no_billing') return !d.billing;
    if (f === 'no_cost') return d.billing === 'rebill' && !d.freightCost;
    if (f === 'bc_not_found' || f === 'no_l_number') return bc.length === 0;
    return true;
  });
  const uncertain = new Set(flags.filter((f) => f.startsWith('uncertain:')).map((f) => f.slice(10)));
  const warn = (field: string) => (uncertain.has(field) ? { background: 'var(--warn-bg, #fff6d6)' } : undefined);

  const addL = async () => {
    const no = normalizeLNumber(lInput);
    if (!no) return toast(t('Numéro L invalide (ex. L28237)', 'Invalid L number (e.g. L28237)'), 'err');
    if (bc.some((b) => b.no === no)) return setLInput('');
    setLooking(true);
    try {
      const found = await lookupBcShipment(no);
      if (!found) return toast(t(`${no} introuvable dans Business Central`, `${no} not found in Business Central`), 'err');
      addBc(found);
      setLInput('');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setLooking(false);
    }
  };
  const addBc = (found: BcShipment) =>
    setD((x) => {
      const list = [...(x.bcShipments ?? []), found];
      const rule = billingFor(found.customerName, found.customerNo, settings);
      return {
        ...x,
        ...fieldsFromBc(list),
        billing: x.billing ?? rule?.mode,
        clientAccount: x.clientAccount ?? rule?.account,
        review: x.review && { ...x.review, flags: x.review.flags.filter((f) => f !== 'bc_not_found' && f !== 'no_l_number') },
      };
    });
  const removeBc = (no: string) => setD((x) => ({ ...x, ...fieldsFromBc((x.bcShipments ?? []).filter((b) => b.no !== no)), bcShipments: (x.bcShipments ?? []).filter((b) => b.no !== no) }));

  const save = async (confirm: boolean) => {
    setBusy(true);
    try {
      // The carrier's answer is not the form's to change (the server writes it).
      const { id, no: _no, tracking: _tracking, ...fields } = d;
      const clean = {
        ...fields,
        freightCost: fields.billing === 'rebill' ? fields.freightCost : undefined,
        clientAccount: fields.billing === 'client_account' ? fields.clientAccount : undefined,
        review: confirm && fields.review ? { ...fields.review, state: 'confirmed' as const, confirmedBy: user?.id, confirmedAt: new Date().toISOString() } : fields.review,
        updatedAt: new Date().toISOString(),
      };
      if (id) {
        await shipmentRegister.update(id, clean);
        toast(confirm ? t(`${d.no} confirmée et ajoutée au registre`, `${d.no} confirmed and added to the register`) : t('Expédition mise à jour', 'Shipment updated'));
      } else {
        const no = await nextShipmentNo();
        await shipmentRegister.insert({ ...clean, no, createdAt: new Date().toISOString(), createdBy: user?.id ?? '' });
        toast(t(`Expédition ${no} ajoutée`, `Shipment ${no} added`));
      }
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  // Two clicks instead of a browser pop-up (some browsers, like the preview pane, never show it).
  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = async () => {
    if (!d.id) return;
    if (!confirmDelete) return setConfirmDelete(true);
    await shipmentRegister.remove(d.id);
    toast(t('Expédition supprimée', 'Shipment deleted'));
    onClose();
  };

  const blocking = !d.customer.trim() || !d.shipDate || (reviewing && (!d.carrier || !d.billing || (d.billing === 'rebill' && !d.freightCost)));
  // What still stops a slip from leaving "À valider", said in words next to the Confirm button.
  const confirmBlockers = reviewing
    ? [
        !d.customer.trim() && t('client', 'customer'),
        !d.carrier && t('transporteur', 'carrier'),
        !d.trackingNo && !def?.noTracking && t('no de suivi manquant', 'tracking no. missing'),
        trackCheck === 'bad_check_digit' && t('no de suivi invalide', 'invalid tracking no.'),
        trackCheck === 'bad_format' && !formatOk && t('format du suivi à confirmer', 'tracking format to confirm'),
        !d.billing && t('facturation', 'billing'),
        d.billing === 'rebill' && !d.freightCost && t('coût du transport', 'freight cost'),
      ].filter((x): x is string => !!x)
    : [];
  const carrierOptions = REGISTER_CARRIERS.some((c) => c.name === d.carrier) || !d.carrier ? REGISTER_CARRIERS.map((c) => c.name) : [d.carrier, ...REGISTER_CARRIERS.map((c) => c.name)];

  const form = (
    <div style={{ display: 'grid', gap: 16 }}>
      {reviewing && flags.length > 0 && (
        <div className="card card-pad" role="status" style={{ background: 'var(--warn-bg, #fff6d6)', borderColor: 'var(--warn, #c98a00)' }}>
          <strong className="row" style={{ gap: 6 }}><AlertTriangle size={16} /> {t('À vérifier', 'To check')}</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }} className="small">
            {flags.filter((f) => !f.startsWith('uncertain:')).map((f) => (
              <li key={f}>{FLAG_TEXT[f] ? t(FLAG_TEXT[f][0], FLAG_TEXT[f][1]) : f}</li>
            ))}
            {uncertain.size > 0 && <li>{t('Écriture peu lisible : champs surlignés en jaune', 'Hard-to-read handwriting: fields highlighted in yellow')}</li>}
          </ul>
        </div>
      )}

      <section>
        <div className="small muted" style={{ marginBottom: 6 }}>{t('Envois Business Central (no L)', 'Business Central shipments (L no.)')}</div>
        <div className="row row-wrap" style={{ gap: 6 }}>
          {bc.map((b) => (
            <span key={b.no} className="badge mono">
              {b.no} · {b.orderNo}
              <button className="btn btn-ghost btn-icon btn-sm" style={{ padding: 0, height: 16, width: 16 }} onClick={() => removeBc(b.no)} aria-label={t(`Retirer ${b.no}`, `Remove ${b.no}`)}><X size={12} /></button>
            </span>
          ))}
          <input className="input mono" style={{ width: 130, ...warn('lNumber') }} placeholder="L28237" value={lInput} onChange={(e) => setLInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addL()} />
          <button className="btn btn-sm" onClick={addL} disabled={looking || !lInput.trim()}>
            {looking ? <Search size={14} className="spin" /> : <Plus size={14} />} {t('Ajouter depuis BC', 'Add from BC')}
          </button>
        </div>
        {bc.map((b) => (
          <div key={b.no} className="card card-pad small" style={{ marginTop: 8 }}>
            <div className="row row-wrap" style={{ gap: 16 }}>
              <span><span className="faint">{t('Facturé à', 'Bill to')}</span> <strong>{b.customerName}</strong> <span className="faint mono">{b.customerNo}</span></span>
              <span><span className="faint">{t('Expédié à', 'Ship to')}</span> <strong>{b.shipTo.name}</strong> — {b.shipTo.address}, {shipToLine(b)} {b.shipTo.postalCode}</span>
              <span><span className="faint">{t('Commande', 'Order')}</span> <span className="mono">{b.orderNo}</span></span>
              <span><span className="faint">PO</span> <span className="mono">{b.customerPo || '—'}</span></span>
              <span><span className="faint">{t('Date', 'Date')}</span> {fmtDate(b.date)}</span>
            </div>
            {b.lines.length > 0 && (
              <div className="faint" style={{ marginTop: 4 }}>
                {b.lines.map((l, i) => <span key={i}>{i > 0 && ' · '}{l.description} ({l.quantity.toLocaleString()} {l.uom})</span>)}
              </div>
            )}
          </div>
        ))}
      </section>

      <div className="form-grid">
        <label className="field">
          <span>{t('Client', 'Customer')} *</span>
          <input className="input" value={d.customer} onChange={(e) => set('customer', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Destination', 'Destination')}</span>
          <input className="input" placeholder={t('Ville, province', 'City, province')} value={d.destination} onChange={(e) => set('destination', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Date d’expédition', 'Ship date')} *</span>
          <input className="input" type="date" value={d.shipDate} onChange={(e) => set('shipDate', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Statut', 'Status')}</span>
          <select className="input" value={d.status} onChange={(e) => set('status', e.target.value as ShipmentStatus)}>
            {STATUSES.map((s) => <option key={s} value={s}>{t(SHIPMENT_STATUS[s][0])}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('Commande(s)', 'Order(s)')}</span>
          <input className="input mono" value={d.jobNo} onChange={(e) => set('jobNo', e.target.value.toUpperCase())} />
        </label>
        <label className="field">
          <span>{t('Bon de commande client', 'Customer PO')}</span>
          <input className="input mono" value={d.customerPo} onChange={(e) => set('customerPo', e.target.value)} />
        </label>

        <label className="field">
          <span>{t('Transporteur', 'Carrier')}{reviewing && ' *'}</span>
          <select className="input" style={warn('carrier')} value={d.carrier} onChange={(e) => setD((x) => ({ ...x, carrier: e.target.value, service: '' }))}>
            {!d.carrier && <option value="">—</option>}
            {carrierOptions.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('Service', 'Service')}</span>
          {def?.services.length ? (
            <select className="input" style={warn('service')} value={d.service ?? ''} onChange={(e) => set('service', e.target.value)}>
              <option value="">—</option>
              {def.services.map((s) => <option key={s}>{s}</option>)}
              {d.service && !def.services.includes(d.service) && <option>{d.service}</option>}
            </select>
          ) : (
            <input className="input" style={warn('service')} value={d.service ?? ''} onChange={(e) => set('service', e.target.value)} />
          )}
        </label>
        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span className="row" style={{ gap: 8 }}>
            {t('No de suivi', 'Tracking no.')}
            {trackCheck === 'ok' && <span className="badge badge-ok"><CheckCircle2 size={11} /> {t('format valide', 'valid format')}</span>}
            {trackCheck === 'bad_check_digit' && <span className="badge badge-err">{t('chiffre de contrôle invalide', 'invalid check digit')}</span>}
            {trackCheck === 'bad_format' && <span className="badge badge-err">{t('format inattendu', 'unexpected format')}</span>}
            {d.trackingNo && trackingUrl(d.carrier, d.trackingNo) && <a className="small" href={trackingUrl(d.carrier, d.trackingNo)} target="_blank" rel="noopener noreferrer">{t('Vérifier chez le transporteur', 'Check with carrier')}</a>}
          </span>
          <input className="input mono" style={warn('trackingNumbers')} value={d.trackingNo} onChange={(e) => { set('trackingNo', e.target.value.replace(/\s+/g, '').toUpperCase()); setFormatOk(false); }} placeholder={def?.noTracking ? t('Aucun requis', 'None needed') : ''} />
          {trackCheck === 'bad_check_digit' && <span className="small" style={{ color: 'var(--err)' }}>{t('Ce numéro UPS ne peut pas exister : comparez chaque caractère avec le bordereau (0/O, 1/I, 5/S, 8/B).', 'This UPS number cannot exist: compare every character with the slip (0/O, 1/I, 5/S, 8/B).')}</span>}
          {trackCheck === 'bad_format' && (
            <span className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={formatOk} onChange={(e) => setFormatOk(e.target.checked)} />
              {t(`J’ai vérifié : ce numéro ${d.carrier} est correct`, `I checked: this ${d.carrier} number is right`)}
            </span>
          )}
        </label>

        <label className="field">
          <span>{t('Nombre de colis', 'Number of packages')}</span>
          <div className="row" style={{ gap: 6 }}>
            <input className="input" style={{ width: 90, ...warn('boxes') }} type="number" min={0} value={d.packages} onChange={(e) => set('packages', Math.max(0, Number(e.target.value) || 0))} />
            <select className="input" value={d.packageType ?? 'box'} onChange={(e) => set('packageType', e.target.value as PackageType)}>
              {PACKAGE_TYPES.map(([k, fr, en]) => <option key={k} value={k}>{t(fr, en)}</option>)}
            </select>
          </div>
        </label>
        <label className="field">
          <span>{t('Palettes', 'Skids')}</span>
          <input className="input" style={{ width: 90 }} type="number" min={0} value={d.skids ?? 0} onChange={(e) => set('skids', Math.max(0, Number(e.target.value) || 0))} />
        </label>
        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span>{t('Description', 'Description')}</span>
          <input className="input" value={d.description ?? ''} onChange={(e) => set('description', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Poids total (kg)', 'Total weight (kg)')}</span>
          <input className="input" type="number" min={0} step="0.1" value={d.weightKg} onChange={(e) => set('weightKg', Math.max(0, Number(e.target.value) || 0))} />
        </label>
      </div>

      <section className="card card-pad">
        <div className="small muted" style={{ marginBottom: 6 }}>{t('Frais de transport', 'Freight')}{reviewing && ' *'}</div>
        <div className="row row-wrap" style={{ gap: 14, ...warn('clientPaid') }}>
          {(Object.keys(BILLING) as BillingMode[]).map((m) => (
            <label key={m} className="row" style={{ gap: 6 }}>
              <input type="radio" name="billing" checked={d.billing === m} onChange={() => set('billing', m)} /> {t(BILLING[m][0], BILLING[m][1])}
            </label>
          ))}
        </div>
        {d.billing === 'rebill' && (
          <div className="row row-wrap" style={{ gap: 16, marginTop: 10, alignItems: 'end' }}>
            <label className="field" style={{ margin: 0 }}>
              <span>{t('Coût du transporteur ($)', 'Carrier cost ($)')} *</span>
              <input className="input" style={{ width: 140, ...warn('freightCost') }} type="number" min={0} step="0.01" value={d.freightCost ?? ''} onChange={(e) => set('freightCost', e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))} />
            </label>
            <div>
              <div className="small faint">{t(`À refacturer (+${settings.markupPct} %)`, `To rebill (+${settings.markupPct}%)`)}</div>
              <strong style={{ fontSize: 18 }}>{rebill ? fmtMoney(rebill) : '—'}</strong>
            </div>
          </div>
        )}
        {d.billing === 'client_account' && (
          <label className="field" style={{ marginTop: 10, maxWidth: 300 }}>
            <span>{t('Compte du client', 'Customer account')}</span>
            <input className="input" placeholder="RCM" value={d.clientAccount ?? ''} onChange={(e) => set('clientAccount', e.target.value)} />
          </label>
        )}
        {d.billing === 'included' && <p className="small faint" style={{ margin: '8px 0 0' }}>{t('Pubco paie le transport ; il est compris dans le prix de vente, rien à refacturer.', 'Pubco pays the freight; it is part of the selling price, nothing to rebill.')}</p>}
      </section>

      <div className="form-grid">
        <label className="field">
          <span>{t('Apparence (C / NC / NA)', 'Appearance (C / NC / NA)')}</span>
          <select className="input" style={warn('appearance')} value={d.appearance ?? ''} onChange={(e) => set('appearance', e.target.value as Inspection)}>
            {INSPECTIONS.map((i) => <option key={i} value={i}>{i || '—'}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('Inspection du camion', 'Truck inspection')}</span>
          <select className="input" style={warn('truckInspection')} value={d.truckInspection ?? ''} onChange={(e) => set('truckInspection', e.target.value as Inspection)}>
            {INSPECTIONS.map((i) => <option key={i} value={i}>{i || '—'}</option>)}
          </select>
        </label>
        {(d.appearance === 'NC' || d.truckInspection === 'NC') && (
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>{t('Raison de la non-conformité', 'Reason for non-conformity')}</span>
            <input className="input" value={d.ncNote ?? ''} onChange={(e) => set('ncNote', e.target.value)} />
          </label>
        )}
        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span>{t('Notes', 'Notes')}</span>
          <textarea className="input" rows={2} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
        </label>
      </div>
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      wide={!!d.scan}
      large={!d.scan}
      title={reviewing ? t(`À valider — ${d.no}`, `To confirm — ${d.no}`) : d.id ? t(`Expédition ${d.no}`, `Shipment ${d.no}`) : t('Nouvelle expédition', 'New shipment')}
      footer={
        <>
          {d.id && (
            <span className="row" style={{ marginRight: 'auto', gap: 6 }}>
              <button className={`btn ${confirmDelete ? 'btn-danger' : 'btn-ghost'}`} onClick={remove} style={confirmDelete ? { background: 'var(--err)', color: '#fff' } : undefined}>
                <Trash2 size={15} /> {confirmDelete ? t(`Oui, supprimer ${d.no}`, `Yes, delete ${d.no}`) : t('Supprimer', 'Delete')}
              </button>
              {confirmDelete && <button className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>{t('Non', 'No')}</button>}
            </span>
          )}
          <button className="btn" onClick={onClose}>{t('Annuler', 'Cancel')}</button>
          {reviewing ? (
            <>
              {confirmBlockers.length > 0 && (
                <span className="small" role="status" style={{ color: 'var(--err)', flexBasis: '100%', textAlign: 'right', order: -1 }}>
                  {t('Pour confirmer :', 'To confirm:')} {confirmBlockers.join(', ')}
                </span>
              )}
              <button className="btn" onClick={() => save(false)} disabled={busy}>{t('Enregistrer sans confirmer', 'Save without confirming')}</button>
              <button className="btn btn-primary" onClick={() => save(true)} disabled={busy || blocking || confirmBlockers.length > 0}><CheckCircle2 size={16} /> {t('Confirmer', 'Confirm')}</button>
            </>
          ) : (
            <button className="btn btn-primary" onClick={() => save(false)} disabled={busy || blocking}>{t('Enregistrer', 'Save')}</button>
          )}
        </>
      }
    >
      {d.scan ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.1fr)', gap: 20, height: '100%', minHeight: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div className="small faint row" style={{ gap: 6, marginBottom: 6 }}>
              <FileText size={14} /> {d.scan.name} · {t('page', 'page')} {d.scan.page}
              {d.scan.from && <> · {d.scan.from}</>}
            </div>
            {url ? (
              d.scan.contentType === 'application/pdf' ? (
                <iframe title={t('Bordereau numérisé', 'Scanned slip')} src={url} style={{ width: '100%', flex: 1, minHeight: 300, border: '1px solid var(--border)', borderRadius: 8 }} />
              ) : (
                <div style={{ overflow: 'auto', minHeight: 0 }}><img src={url} alt={t('Bordereau numérisé', 'Scanned slip')} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 8 }} /></div>
              )
            ) : (
              <div className="card card-pad small faint">{t('Aperçu non disponible (en développement, les numérisations ne sont gardées que jusqu’au rechargement de la page).', 'Preview not available (in development, scans are only kept until the page reloads).')}</div>
            )}
          </div>
          <div style={{ overflowY: 'auto', minHeight: 0, paddingRight: 4 }}>{form}</div>
        </div>
      ) : (
        form
      )}
    </Modal>
  );
}
