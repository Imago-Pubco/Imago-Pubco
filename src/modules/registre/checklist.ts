/**
 * The checklist of a manual entry (a shipment without an L slip): every item must be done before saving,
 * so nothing is forgotten. Shared with the tests (relative imports carry their .ts extension).
 */
import { carrierDef } from './carriers.ts';
import { checkTracking } from './tracking.ts';
import type { ShipmentEntry } from './types';

export type StepKey = 'date' | 'order' | 'customer' | 'description' | 'packages' | 'carrier' | 'tracking' | 'freight' | 'quality';

export const NO_ORDER = 'SANS COMMANDE';

type Fields = Pick<ShipmentEntry, 'shipDate' | 'jobNo' | 'customer' | 'carrier' | 'trackingNo' | 'packages'> &
  Partial<Pick<ShipmentEntry, 'description' | 'skids' | 'billing' | 'freightCost' | 'appearance' | 'truckInspection' | 'ncNote'>>;

/** Is this step complete? */
export function stepDone(key: StepKey, d: Fields): boolean {
  switch (key) {
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(d.shipDate);
    case 'order':
      return !!d.jobNo.trim();
    case 'customer':
      return !!d.customer.trim();
    case 'description':
      return !!d.description?.trim();
    case 'packages':
      return d.packages + (d.skids ?? 0) > 0;
    case 'carrier':
      return !!d.carrier;
    case 'tracking':
      // An impossible UPS number (bad check digit) does not count as done.
      if (carrierDef(d.carrier)?.noTracking) return true;
      return !!d.trackingNo.trim() && checkTracking(d.carrier, d.trackingNo) !== 'bad_check_digit';
    case 'freight':
      return !!d.billing && (d.billing !== 'rebill' || (d.freightCost ?? 0) > 0);
    case 'quality': {
      const set = !!d.appearance && !!d.truckInspection;
      const nc = d.appearance === 'NC' || d.truckInspection === 'NC';
      return set && (!nc || !!d.ncNote?.trim());
    }
  }
}

export const STEPS: { key: StepKey; fr: string; en: string }[] = [
  { key: 'date', fr: 'Date d’expédition', en: 'Ship date' },
  { key: 'order', fr: 'Commande BC', en: 'BC order' },
  { key: 'customer', fr: 'Client', en: 'Customer' },
  { key: 'description', fr: 'Description', en: 'Description' },
  { key: 'packages', fr: 'Boîtes et palettes', en: 'Boxes and skids' },
  { key: 'carrier', fr: 'Transporteur', en: 'Carrier' },
  { key: 'tracking', fr: 'No de suivi', en: 'Tracking no.' },
  { key: 'freight', fr: 'Frais de transport', en: 'Freight' },
  { key: 'quality', fr: 'Contrôle qualité', en: 'Quality check' },
];

export const missingSteps = (d: Fields) => STEPS.filter((s) => !stepDone(s.key, d));
