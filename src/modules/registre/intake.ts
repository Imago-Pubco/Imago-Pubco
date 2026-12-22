/**
 * Turns a scanned slip into a register line waiting for review: the printed part comes from Business Central
 * (the L number's posted sales shipment), the handwriting from the AI reading. Shared by the server and the
 * development simulation; the server loads it as is (relative imports carry their .ts extension).
 */
import { billingFor } from './billing.ts';
import { carrierDef, matchCarrier } from './carriers.ts';
import { checkTracking } from './tracking.ts';
import type { BcShipment, RegisterSettings, ScanRef, ShipmentEntry, SlipReading } from './types';

/** L numbers as people write them: "l 28237", "L-28237" → "L28237". */
export function normalizeLNumber(s: string): string {
  const m = s.toUpperCase().replace(/\s+/g, '').match(/L-?(\d{4,7})/);
  return m ? `L${m[1]}` : '';
}

export const shipToLine = (b: BcShipment) => [b.shipTo.city, b.shipTo.region].filter(Boolean).join(', ');

/** Fields of a register line taken from the BC shipments (first one leads; the others travel with it). */
export function fieldsFromBc(list: BcShipment[]): Partial<ShipmentEntry> {
  const b = list[0];
  if (!b) return {};
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].join(', ');
  return {
    bcShipments: list,
    shipDate: b.date,
    customer: b.shipTo.name && b.shipTo.name !== b.customerName ? `${b.customerName} → ${b.shipTo.name}` : b.customerName,
    destination: shipToLine(b),
    jobNo: uniq(list.map((x) => x.orderNo)),
    customerPo: uniq(list.map((x) => x.customerPo)),
  };
}

export type NewEntry = Omit<ShipmentEntry, 'id' | 'no' | 'createdAt' | 'createdBy'>;

/** A register line from one slip reading, with the problems a reviewer should look at. */
export function entryFromReading(opts: {
  reading: SlipReading;
  bc: BcShipment | undefined;
  settings: RegisterSettings;
  scan: ScanRef;
  /** L numbers already in the register (confirmed or waiting). */
  known: Set<string>;
}): NewEntry {
  const { reading: r, bc, settings, scan, known } = opts;
  const flags = new Set<string>(r.uncertain.map((u) => `uncertain:${u}`));
  const lNumber = normalizeLNumber(r.lNumber);
  if (!lNumber) flags.add('no_l_number');
  else if (!bc) flags.add('bc_not_found');
  if (lNumber && known.has(lNumber)) flags.add('duplicate');

  const matched = matchCarrier(`${r.carrier} ${r.service}`);
  const carrier = matched?.carrier ?? (r.carrier.trim() ? 'Autre' : '');
  if (!carrier) flags.add('no_carrier');
  const service = r.service.trim() && matched && !matched.service ? r.service.trim() : (matched?.service ?? '');
  const trackingNo = (r.trackingNumbers[0] ?? '').replace(/\s+/g, '').toUpperCase();
  if (trackingNo) {
    const check = checkTracking(carrier, trackingNo);
    if (check === 'bad_check_digit') flags.add('tracking_check');
    if (check === 'bad_format') flags.add('tracking_format');
  } else if (carrier && !carrierDef(carrier)?.noTracking) flags.add('no_tracking');

  // Billing: what the slip says first ("compte client"), then the customer's rule, then "Pubco pays and rebills" when a cost is written.
  const rule = bc ? billingFor(bc.customerName, bc.customerNo, settings) : undefined;
  const billing = r.clientPaid ? 'client_account' : (rule?.mode ?? (r.freightCost ? 'rebill' : undefined));
  if (!billing) flags.add('no_billing');
  if (billing === 'rebill' && !r.freightCost) flags.add('no_cost');

  const extraTracking = r.trackingNumbers.slice(1).join(', ');
  return {
    status: 'shipped',
    shipDate: scan.receivedAt.slice(0, 10),
    customer: '',
    destination: '',
    jobNo: '',
    customerPo: '',
    ...fieldsFromBc(bc ? [bc] : []),
    carrier,
    service,
    trackingNo,
    packages: r.boxes || 0,
    packageType: r.packageType || (r.boxes ? 'box' : undefined),
    weightKg: 0,
    notes: [r.notes, extraTracking && `Autres no de suivi : ${extraTracking}`, r.initials && `Initiales : ${r.initials}`].filter(Boolean).join('\n'),
    billing,
    freightCost: billing === 'rebill' ? (r.freightCost ?? undefined) : undefined,
    clientAccount: billing === 'client_account' ? (rule?.account ?? '') : undefined,
    appearance: r.appearance,
    truckInspection: r.truckInspection,
    scan,
    review: { state: 'to_review', flags: [...flags], reading: r },
  };
}

/** What a reviewer reads for each flag. */
export const FLAG_TEXT: Record<string, [string, string]> = {
  no_l_number: ['Numéro L illisible : saisissez-le', 'L number unreadable: type it'],
  bc_not_found: ['Envoi L introuvable dans Business Central', 'L shipment not found in Business Central'],
  duplicate: ['Ce numéro L est déjà au registre', 'This L number is already in the register'],
  no_carrier: ['Transporteur non indiqué', 'Carrier not written'],
  no_tracking: ['Numéro de suivi absent', 'Tracking number missing'],
  tracking_check: ['Numéro de suivi UPS invalide (chiffre de contrôle) : probablement mal lu', 'Invalid UPS tracking number (check digit): probably misread'],
  tracking_format: ['Numéro de suivi au mauvais format pour ce transporteur', 'Tracking number does not match this carrier’s format'],
  no_billing: ['Facturation à préciser', 'Billing to set'],
  no_cost: ['Coût du transport absent', 'Freight cost missing'],
};
