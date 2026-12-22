/**
 * Registre Expéditions: reads package status from the carriers and writes it on the register lines.
 * UPS (Track API), FedEx and FedEx Freight (Track API), Canpar (SOAP web service). Keys stay on the server (.env).
 */
import { randomBytes } from 'node:crypto';
import type express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import type { AuthInfo } from './auth.ts';
import { LIVE_CARRIERS, isLiveCarrier, parseCanparTrack, parseFedexTrack, parseUpsTrack, type FedexTrackResponse, type TrackingInfo, type UpsTrackResponse } from '../src/modules/registre/tracking.ts';
import { lastSlot } from '../src/modules/registre/schedule.ts';
import type { ShipmentEntry } from '../src/modules/registre/types.ts';

export const REGISTER = 'dev.shipRegister';

const upsBase = () => (config.ups.environment === 'test' ? 'https://wwwcie.ups.com' : 'https://onlinetools.ups.com');

let token: { value: string; until: number } | null = null;

/** OAuth token for the UPS API, reused until a minute before it expires. */
async function upsToken(): Promise<string> {
  if (token && Date.now() < token.until) return token.value;
  const basic = Buffer.from(`${config.ups.clientId}:${config.ups.clientSecret}`).toString('base64');
  const res = await fetch(`${upsBase()}/security/v1/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(config.ups.accountNumber ? { 'x-merchant-id': config.ups.accountNumber } : {}),
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`UPS : connexion refusée (${res.status}). Vérifiez UPS_CLIENT_ID / UPS_CLIENT_SECRET.`);
  const body = (await res.json()) as { access_token?: string; expires_in?: string | number };
  if (!body.access_token) throw new Error('UPS : aucun jeton reçu.');
  token = { value: body.access_token, until: Date.now() + (Number(body.expires_in) || 3600) * 1000 - 60_000 };
  return token.value;
}

/** Asks UPS for one tracking number. */
export async function trackUps(number: string): Promise<TrackingInfo> {
  const url = `${upsBase()}/api/track/v1/details/${encodeURIComponent(number)}?locale=fr_CA&returnSignature=false&returnMilestones=false&returnPOD=false`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${await upsToken()}`,
      transId: randomBytes(12).toString('hex'),
      transactionSrc: 'imago',
      Accept: 'application/json',
    },
  });
  if (res.status === 401) token = null;
  // UPS answers 404 for a number it does not know: that is an answer, not a failure.
  if (res.status === 404) return { number, state: 'not_found', label: 'Numéro inconnu chez UPS', location: '', checkedAt: new Date().toISOString() };
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const e = (await res.json()) as { response?: { errors?: { message?: string }[] } };
      msg = e.response?.errors?.[0]?.message ?? msg;
    } catch {
      /* no body */
    }
    throw new Error(`UPS (${res.status}) : ${msg}`);
  }
  return parseUpsTrack(number, (await res.json()) as UpsTrackResponse);
}

/* ---------------- FedEx (and FedEx Freight) ---------------- */

const fedexBase = () => (config.fedex.environment === 'test' ? 'https://apis-sandbox.fedex.com' : 'https://apis.fedex.com');
let fedexTok: { value: string; until: number } | null = null;

async function fedexToken(): Promise<string> {
  if (fedexTok && Date.now() < fedexTok.until) return fedexTok.value;
  const res = await fetch(`${fedexBase()}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: config.fedex.clientId, client_secret: config.fedex.clientSecret }),
  });
  if (!res.ok) throw new Error(`FedEx : connexion refusée (${res.status}). Vérifiez FEDEX_CLIENT_ID / FEDEX_CLIENT_SECRET.`);
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error('FedEx : aucun jeton reçu.');
  fedexTok = { value: body.access_token, until: Date.now() + (Number(body.expires_in) || 3600) * 1000 - 60_000 };
  return fedexTok.value;
}

/** Asks FedEx for one number; FedEx Freight PRO numbers go with carrier code FXFR. */
export async function trackFedex(number: string, freight: boolean): Promise<TrackingInfo> {
  const res = await fetch(`${fedexBase()}/track/v1/trackingnumbers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await fedexToken()}`, 'Content-Type': 'application/json', 'X-locale': 'fr_CA' },
    body: JSON.stringify({
      includeDetailedScans: true,
      trackingInfo: [{ trackingNumberInfo: freight ? { trackingNumber: number.replace(/-/g, ''), carrierCode: 'FXFR' } : { trackingNumber: number } }],
    }),
  });
  if (res.status === 401) fedexTok = null;
  const body = (await res.json().catch(() => ({}))) as FedexTrackResponse;
  if (!res.ok) throw new Error(`FedEx (${res.status}) : ${body.errors?.[0]?.message ?? res.statusText}`);
  return parseFedexTrack(number, body);
}

/* ---------------- Canpar ---------------- */

const xmlEsc = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Asks Canpar's web service (SOAP trackByBarcodeV2) for one barcode. */
export async function trackCanpar(number: string): Promise<TrackingInfo> {
  const envelope =
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ws="http://ws.canparaddons.canpar.com" xmlns:xsd="http://ws.dto.canshipws.canpar.com/xsd">' +
    `<soapenv:Body><ws:trackByBarcodeV2><ws:request><xsd:barcode>${xmlEsc(number)}</xsd:barcode><xsd:track_shipment>false</xsd:track_shipment></ws:request></ws:trackByBarcodeV2></soapenv:Body></soapenv:Envelope>`;
  const res = await fetch(config.canpar.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset=UTF-8', SOAPAction: 'urn:trackByBarcodeV2' },
    body: envelope,
  });
  const xml = await res.text();
  if (!res.ok) throw new Error(`Canpar (${res.status}) : ${/<faultstring>([\s\S]*?)<\/faultstring>/.exec(xml)?.[1] ?? res.statusText}`);
  return parseCanparTrack(number, xml);
}

/* ---------------- Any carrier ---------------- */

/** Is this carrier connected on this server? */
export function carrierConnected(carrier: string): boolean {
  if (carrier === 'UPS') return config.ups.enabled;
  if (carrier === 'FedEx' || carrier === 'FedEx Freight') return config.fedex.enabled;
  if (carrier === 'Canpar') return config.canpar.enabled;
  return false;
}
export const connectedCarriers = () => LIVE_CARRIERS.filter(carrierConnected);

function trackWith(carrier: string, number: string): Promise<TrackingInfo> {
  if (carrier === 'UPS') return trackUps(number);
  if (carrier === 'FedEx' || carrier === 'FedEx Freight') return trackFedex(number, carrier === 'FedEx Freight');
  if (carrier === 'Canpar') return trackCanpar(number);
  return Promise.reject(new Error(`Pas de suivi automatique pour ${carrier}`));
}

/** A line Imago should (re)check: a connected carrier, a number, confirmed, not cancelled, not already delivered for this number. */
export function needsTracking(e: ShipmentEntry): boolean {
  const n = e.trackingNo.trim();
  if (!n || e.status === 'cancelled' || e.review?.state === 'to_review' || !isLiveCarrier(e.carrier) || !carrierConnected(e.carrier)) return false;
  return !(e.tracking?.number === n && e.tracking.state === 'delivered');
}

/** Checks one line with its carrier and saves the answer (and marks the line delivered when the carrier says so). */
export async function refreshEntry(e: ShipmentEntry): Promise<ShipmentEntry> {
  const number = e.trackingNo.trim();
  let tracking: TrackingInfo;
  try {
    tracking = await trackWith(e.carrier, number);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const prev = e.tracking?.number === number ? e.tracking : undefined;
    tracking = { ...(prev ?? { number, state: 'not_found' as const, label: '', location: '' }), checkedAt: new Date().toISOString(), error: msg };
  }
  const patch: Partial<ShipmentEntry> = { tracking };
  if (tracking.state === 'delivered' && e.status !== 'delivered') patch.status = 'delivered';
  else if (!tracking.error && tracking.state !== 'not_found' && tracking.state !== 'label_created' && e.status === 'planned') patch.status = 'shipped';
  return (await db.updateDoc<ShipmentEntry>(REGISTER, e.id, patch)) ?? { ...e, ...patch };
}

let running = false;

/** Checks every line that still needs it, one at a time. Returns how many were checked. */
export async function syncTracking(): Promise<number> {
  if (!connectedCarriers().length || running) return 0;
  running = true;
  try {
    const due = (await db.listDocs<ShipmentEntry>(REGISTER)).filter(needsTracking);
    for (const e of due) {
      await refreshEntry(e);
      await new Promise((r) => setTimeout(r, 300)); // stay well under UPS's rate limits
    }
    if (due.length) broadcast(REGISTER);
    return due.length;
  } finally {
    running = false;
  }
}

/** Checks the carriers at the set times of day (TRACKING_SYNC_TIMES), and not at startup. */
export function startTrackingTimer() {
  const { syncTimes, timeZone } = config.ups;
  if (!connectedCarriers().length || !syncTimes.length) return;
  let done = lastSlot(new Date(), syncTimes, timeZone);
  setInterval(() => {
    const slot = lastSlot(new Date(), syncTimes, timeZone);
    if (!slot || slot === done) return;
    done = slot;
    syncTracking().catch((e) => console.error('[tracking] sync failed:', e.message));
  }, 30_000);
}

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
}

export function registerTrackingRoutes(r: express.Router, { wrap, me, forbid }: Helpers) {
  /** Which carriers are connected (the register shows a note when none is). */
  r.get('/registre/tracking', wrap(async (req, res) => {
    if (!me(req).can('registre.access')) return forbid(res);
    res.json({ carriers: connectedCarriers(), ups: config.ups.enabled, syncTimes: config.ups.syncTimes });
  }));

  /** Refresh one line now. */
  r.post('/registre/tracking/:id', wrap(async (req, res) => {
    if (!me(req).can('registre.access')) return forbid(res);
    const e = await db.getDoc<ShipmentEntry>(REGISTER, String(req.params.id));
    if (!e) return res.status(404).json({ error: 'not_found' });
    if (!e.trackingNo.trim()) return res.status(422).json({ error: 'Aucun numéro de suivi sur cette ligne.' });
    if (!carrierConnected(e.carrier)) return res.status(503).json({ error: `Le suivi ${e.carrier} n’est pas branché sur le serveur.` });
    const updated = await refreshEntry(e);
    broadcast(REGISTER);
    res.json(updated);
  }));

  /** Refresh every line not yet delivered. */
  r.post('/registre/tracking', wrap(async (req, res) => {
    if (!me(req).can('registre.edit')) return forbid(res);
    if (!connectedCarriers().length) return res.status(503).json({ error: 'Aucun transporteur branché sur le serveur (clés UPS, FedEx ou CANPAR_TRACKING).' });
    res.json({ checked: await syncTracking() });
  }));
}
