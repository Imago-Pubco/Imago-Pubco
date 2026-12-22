import { collection } from '@/data/db';
import type { RegisterSettings, ShipmentEntry } from './types';

export const shipmentRegister = collection<ShipmentEntry>('dev.shipRegister');

export async function nextShipmentNo() {
  const all = await shipmentRegister.list();
  const max = all.reduce((m, r) => Math.max(m, parseInt(r.no.replace(/\D/g, ''), 10) || 0), 0);
  return `EXP-${String(max + 1).padStart(6, '0')}`;
}

/** Register settings: one document, id 'settings' (markup and default billing per customer). */
export const registerSettings = collection<RegisterSettings>('dev.shipRegisterSettings');
