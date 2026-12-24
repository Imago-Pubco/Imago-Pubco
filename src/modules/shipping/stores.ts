import { collection } from '@/data/db';
import type { SavedAddress, ShipFrom, ShippingLabel } from './types';
import type { SavedBatch, Setup } from './ups/batch';

export const labels = collection<ShippingLabel>('ship.labels');
export const addressBook = collection<SavedAddress>('ship.addresses');
export const shipFroms = collection<ShipFrom>('ship.origins');

export async function nextLabelNo() {
  const all = await labels.list();
  const max = all.reduce((m, l) => Math.max(m, parseInt(l.no.replace(/\D/g, ''), 10) || 0), 0);
  return `SHP-${String(max + 1).padStart(6, '0')}`;
}
/** UPS distribution lists: how each customer's list is read, and the lists already made. */
export const upsSetups = collection<Setup>('ship.upsSetups');
export const upsBatches = collection<SavedBatch>('ship.upsBatches');
