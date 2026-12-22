/**
 * Browser side of package tracking. With the Imago server, the server asks the carriers (the keys stay there).
 * In development (`npm run dev`, no server) carrier answers are simulated so the screen can be tried.
 */
import { useEffect, useState } from 'react';
import { API_MODE, api } from '@/data/db';
import type { L } from '@/i18n';
import { shipmentRegister } from './stores';
import { LIVE_CARRIERS, isLiveCarrier, type TrackState, type TrackingInfo } from './tracking';
import type { ShipmentEntry } from './types';

export const TRACK_STATE: Record<TrackState, [L, string]> = {
  label_created: [{ fr: 'Étiquette créée', en: 'Label created' }, ''],
  in_transit: [{ fr: 'En transit', en: 'In transit' }, 'badge-info'],
  out_for_delivery: [{ fr: 'En livraison', en: 'Out for delivery' }, 'badge-warn'],
  delivered: [{ fr: 'Livré', en: 'Delivered' }, 'badge-ok'],
  exception: [{ fr: 'Problème', en: 'Exception' }, 'badge-err'],
  not_found: [{ fr: 'Introuvable', en: 'Not found' }, 'badge-err'],
};

/** The carrier's answer, if it is for the number now on the line. */
export const currentTracking = (e: ShipmentEntry) => (e.tracking && e.tracking.number === e.trackingNo.trim() ? e.tracking : undefined);

/** Lines that need someone's attention: a carrier problem, or a number the carrier does not know. */
export const needsAttention = (e: ShipmentEntry) => {
  const t = currentTracking(e);
  return e.status !== 'cancelled' && !!t && (t.state === 'exception' || t.state === 'not_found' || !!t.error);
};

/** Can this line be checked with its carrier (connected ones only, when the list is given)? */
export const canTrack = (e: ShipmentEntry, carriers: string[] = LIVE_CARRIERS) => !!e.trackingNo.trim() && isLiveCarrier(e.carrier) && carriers.includes(e.carrier) && e.status !== 'cancelled';

export interface TrackingSetup {
  /** Carriers connected on the server (or all of them, simulated, in development). */
  carriers: string[];
  demo: boolean;
  /** Times of day of the automatic checks ("01:00"), Montreal time. */
  syncTimes?: string[];
}

export function useTrackingSetup(): TrackingSetup | null {
  const [setup, setSetup] = useState<TrackingSetup | null>(API_MODE ? null : { carriers: LIVE_CARRIERS, demo: true });
  useEffect(() => {
    if (!API_MODE) return;
    api<{ carriers?: string[]; ups?: boolean; syncTimes?: string[] }>('/registre/tracking').then(
      (r) => setSetup({ carriers: r.carriers ?? (r.ups ? ['UPS'] : []), demo: false, syncTimes: r.syncTimes }),
      () => setSetup({ carriers: [], demo: false }),
    );
  }, []);
  return setup;
}

/* ---------------- Development: simulated carrier answers ---------------- */

const DEMO_PLACES = ['Montréal, QC, CA', 'Laval, QC, CA', 'Toronto, ON, CA', 'Ottawa, ON, CA', 'Québec, QC, CA', 'Mississauga, ON, CA'];
const DEMO_STEPS: [TrackState, string][] = [
  ['in_transit', 'Departed from Facility'],
  ['in_transit', 'Arrived at Facility'],
  ['out_for_delivery', 'Out For Delivery Today'],
  ['delivered', 'Delivered'],
  ['exception', 'The receiver was not available for delivery. We\'ll make a second attempt the next business day.'],
];

function demoTrack(e: ShipmentEntry): TrackingInfo {
  const number = e.trackingNo.trim();
  const h = [...number].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const [state, label] = DEMO_STEPS[h % DEMO_STEPS.length];
  const at = new Date(Date.now() - (h % 20) * 3600_000).toISOString();
  const eta = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  return {
    number,
    state,
    label,
    location: DEMO_PLACES[h % DEMO_PLACES.length],
    eventAt: at,
    deliveredAt: state === 'delivered' ? at : undefined,
    eta: state === 'delivered' ? undefined : eta,
    checkedAt: new Date().toISOString(),
    simulated: true,
  };
}

async function demoRefresh(e: ShipmentEntry) {
  await new Promise((r) => setTimeout(r, 400));
  const tracking = demoTrack(e);
  const status = tracking.state === 'delivered' ? 'delivered' : e.status === 'planned' ? 'shipped' : e.status;
  return shipmentRegister.update(e.id, { tracking, status });
}

/* ---------------- Actions ---------------- */

/** Asks the carrier about one line now. */
export async function refreshTracking(e: ShipmentEntry): Promise<void> {
  if (!API_MODE) {
    await demoRefresh(e);
    return;
  }
  await api(`/registre/tracking/${encodeURIComponent(e.id)}`, { method: 'POST' });
}

/** Asks the carrier about every line not yet delivered. Returns how many were checked. */
export async function refreshAllTracking(rows: ShipmentEntry[]): Promise<number> {
  if (!API_MODE) {
    const due = rows.filter((e) => canTrack(e) && e.review?.state !== 'to_review' && currentTracking(e)?.state !== 'delivered');
    for (const e of due) await demoRefresh(e);
    return due.length;
  }
  return (await api<{ checked: number }>('/registre/tracking', { method: 'POST' })).checked;
}
