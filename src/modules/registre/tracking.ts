/**
 * Package tracking, shared by the browser and the server (no imports: the server loads this file as is).
 *  - Carrier tracking pages: a link per tracking number, for every carrier.
 *  - UPS, FedEx (also FedEx Freight) and Canpar: turn their answers into a short status the register can show.
 */

export type TrackState = 'label_created' | 'in_transit' | 'out_for_delivery' | 'delivered' | 'exception' | 'not_found';

/** The last answer from the carrier, stored on the register line by the server. */
export interface TrackingInfo {
  /** Tracking number this answer is for (if the number on the line changes, the answer no longer applies). */
  number: string;
  state: TrackState;
  /** The carrier's own words for the last scan, e.g. "Delivered", "Out For Delivery Today". */
  label: string;
  /** Where the last scan happened, e.g. "Laval, QC, CA". */
  location: string;
  /** When the last scan happened (ISO). */
  eventAt?: string;
  /** Delivery date and time (ISO), once delivered. */
  deliveredAt?: string;
  /** Expected delivery date (YYYY-MM-DD), while in transit. */
  eta?: string;
  /** When Imago last asked the carrier (ISO). */
  checkedAt: string;
  /** Set when the last check failed (the fields above then keep the previous answer). */
  error?: string;
  /** Made up in development (no server, no carrier was asked): never a real status. */
  simulated?: boolean;
}

/** Public tracking page of each carrier, by the carrier names used in the register. */
const TRACKING_PAGES: Record<string, (n: string) => string> = {
  UPS: (n) => `https://www.ups.com/track?loc=fr_CA&tracknum=${n}`,
  FedEx: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`,
  'FedEx Freight': (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`,
  DHL: (n) => `https://www.dhl.com/ca-fr/home/suivi.html?tracking-id=${n}`,
  Purolator: (n) => `https://www.purolator.com/fr/expedition/suivi?pin=${n}`,
  Canpar: (n) => `https://www.canpar.com/fr/tracking/track.htm?barcode=${n}`,
  'Postes Canada': (n) => `https://www.canadapost-postescanada.ca/track-reperage/fr#/search?searchFor=${n}`,
};

/** The carrier's tracking page for this number, or undefined (no number, or a carrier without one, like our own truck). */
export function trackingUrl(carrier: string, trackingNo: string): string | undefined {
  const n = trackingNo.replace(/\s+/g, '');
  const page = TRACKING_PAGES[carrier];
  return n && page ? page(encodeURIComponent(n)) : undefined;
}

/**
 * Checks a tracking number against its carrier's format. UPS 1Z numbers carry a check digit, which catches most
 * misread characters (handwriting). 'unchecked' = a carrier without a known format.
 */
export function checkTracking(carrier: string, trackingNo: string): 'ok' | 'bad_check_digit' | 'bad_format' | 'unchecked' {
  const n = trackingNo.replace(/\s+/g, '').toUpperCase();
  if (!n) return 'unchecked';
  if (carrier === 'UPS') {
    if (!/^1Z[0-9A-Z]{16}$/.test(n)) return 'bad_format';
    const body = n.slice(2, 17);
    let sum = 0;
    for (let i = 0; i < body.length; i++) {
      const c = body.charCodeAt(i);
      const v = c >= 65 ? (c - 63) % 10 : c - 48;
      sum += i % 2 === 1 ? v * 2 : v;
    }
    return (10 - (sum % 10)) % 10 === Number(n[17]) ? 'ok' : 'bad_check_digit';
  }
  if (carrier === 'FedEx') return /^(\d{12}|\d{15}|\d{20}|\d{22})$/.test(n) ? 'ok' : 'bad_format';
  if (carrier === 'FedEx Freight') return /^\d{9,10}(-?\d)?$/.test(n) ? 'ok' : 'bad_format';
  if (carrier === 'Canpar') return /^D\d{18,24}$/.test(n) ? 'ok' : 'bad_format';
  if (carrier === 'Purolator') return /^[0-9A-Z]{9,15}$/.test(n) ? 'ok' : 'bad_format';
  return 'unchecked';
}

/** Carriers whose status Imago knows how to read (each still needs its connection on the server). */
export const LIVE_CARRIERS = ['UPS', 'FedEx', 'FedEx Freight', 'Canpar'];
export const isLiveCarrier = (carrier: string) => LIVE_CARRIERS.includes(carrier);

/* ---------------- UPS Track API (GET /api/track/v1/details/{inquiryNumber}) ---------------- */

interface UpsActivity {
  location?: { address?: { city?: string; stateProvince?: string; countryCode?: string } };
  status?: { type?: string; description?: string; code?: string; statusCode?: string };
  date?: string;
  time?: string;
}
interface UpsPackage {
  trackingNumber?: string;
  activity?: UpsActivity[];
  currentStatus?: { description?: string; code?: string };
  deliveryDate?: { type?: string; date?: string }[];
}
export interface UpsTrackResponse {
  trackResponse?: {
    shipment?: { package?: UpsPackage[]; warnings?: { code?: string; message?: string }[] }[];
  };
}

/** UPS dates are YYYYMMDD and times HHMMSS, in the local time of the scan. */
function upsDate(date?: string, time?: string): string | undefined {
  if (!date || !/^\d{8}$/.test(date)) return undefined;
  const d = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  if (!time || !/^\d{6}$/.test(time)) return d;
  return `${d}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}`;
}

/** UPS status type: D delivered, I in transit, X exception, P pickup, M label created (manifest). */
function upsState(type: string | undefined, description: string): TrackState {
  if (type === 'D') return 'delivered';
  if (type === 'X' || type === 'RS') return 'exception';
  if (type === 'M' || type === 'MV') return 'label_created';
  if (/out for delivery|en cours de livraison/i.test(description)) return 'out_for_delivery';
  return 'in_transit';
}

/** Reads the UPS answer for one tracking number. */
export function parseUpsTrack(number: string, body: UpsTrackResponse, checkedAt = new Date().toISOString()): TrackingInfo {
  const shipment = body.trackResponse?.shipment?.[0];
  const pkg = shipment?.package?.[0];
  if (!pkg) {
    const warning = shipment?.warnings?.[0]?.message;
    return { number, state: 'not_found', label: warning || 'Numéro inconnu chez UPS', location: '', checkedAt };
  }
  const last = pkg.activity?.[0];
  const label = last?.status?.description?.trim() || pkg.currentStatus?.description?.trim() || '';
  const state = upsState(last?.status?.type, label);
  const a = last?.location?.address;
  const location = [a?.city, a?.stateProvince, a?.countryCode].filter(Boolean).join(', ');
  const eventAt = upsDate(last?.date, last?.time);
  const delivered = pkg.deliveryDate?.find((d) => d.type === 'DEL')?.date;
  const expected = pkg.deliveryDate?.find((d) => d.type === 'RDD' || d.type === 'SDD')?.date;
  return {
    number,
    state,
    label,
    location,
    eventAt,
    deliveredAt: state === 'delivered' ? (eventAt ?? upsDate(delivered)) : undefined,
    eta: state === 'delivered' ? undefined : upsDate(expected),
    checkedAt,
  };
}

/* ---------------- FedEx Track API (POST /track/v1/trackingnumbers), also used for FedEx Freight ---------------- */

interface FedexLocation {
  city?: string;
  stateOrProvinceCode?: string;
  countryCode?: string;
}
interface FedexTrackResult {
  error?: { code?: string; message?: string };
  latestStatusDetail?: { code?: string; derivedCode?: string; statusByLocale?: string; description?: string; scanLocation?: FedexLocation };
  dateAndTimes?: { type?: string; dateTime?: string }[];
  scanEvents?: { date?: string; eventDescription?: string; scanLocation?: FedexLocation }[];
  estimatedDeliveryTimeWindow?: { window?: { begins?: string; ends?: string } };
  standardTransitTimeWindow?: { window?: { ends?: string } };
}
export interface FedexTrackResponse {
  output?: { completeTrackResults?: { trackingNumber?: string; trackResults?: FedexTrackResult[] }[] };
  errors?: { code?: string; message?: string }[];
}

/** FedEx status codes: DL delivered, OD out for delivery, OC/IN label created, DE/SE/CD/RS/CA problems; the rest is on its way. */
function fedexState(code = ''): TrackState {
  if (code === 'DL') return 'delivered';
  if (code === 'OD') return 'out_for_delivery';
  if (code === 'OC' || code === 'IN') return 'label_created';
  if (['DE', 'SE', 'CD', 'RS', 'CA', 'DY', 'HP'].includes(code)) return 'exception';
  return 'in_transit';
}

const place = (l?: FedexLocation) => [l?.city, l?.stateOrProvinceCode, l?.countryCode].filter(Boolean).join(', ');
/** "2026-12-15T14:03:00-05:00" → "2026-12-15T14:03:00" (local time of the scan, like UPS). */
const localIso = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 19) : undefined);

/** Reads the FedEx answer for one tracking number. */
export function parseFedexTrack(number: string, body: FedexTrackResponse, checkedAt = new Date().toISOString()): TrackingInfo {
  const r = body.output?.completeTrackResults?.[0]?.trackResults?.[0];
  if (!r || r.error) {
    const msg = r?.error?.message || body.errors?.[0]?.message;
    return { number, state: 'not_found', label: msg || 'Numéro inconnu chez FedEx', location: '', checkedAt };
  }
  const s = r.latestStatusDetail ?? {};
  const state = fedexState(s.derivedCode || s.code);
  const when = (type: string) => localIso(r.dateAndTimes?.find((d) => d.type === type)?.dateTime);
  const eventAt = localIso(r.scanEvents?.[0]?.date);
  const delivered = when('ACTUAL_DELIVERY');
  const eta = when('ESTIMATED_DELIVERY') ?? localIso(r.estimatedDeliveryTimeWindow?.window?.ends) ?? localIso(r.standardTransitTimeWindow?.window?.ends);
  return {
    number,
    state,
    label: s.statusByLocale || s.description || '',
    location: place(s.scanLocation) || place(r.scanEvents?.[0]?.scanLocation),
    eventAt,
    deliveredAt: state === 'delivered' ? (delivered ?? eventAt) : undefined,
    eta: state === 'delivered' ? undefined : eta?.slice(0, 10),
    checkedAt,
  };
}

/* ---------------- Canpar web service (SOAP trackByBarcodeV2) ---------------- */

/** The text of every <tag> (any namespace prefix) directly found in this XML piece. */
function xmlAll(xml: string, tag: string): string[] {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'g');
  return [...xml.matchAll(re)].map((m) => m[1]);
}
const xmlOne = (xml: string, tag: string) => {
  const v = xmlAll(xml, tag)[0];
  return v === undefined ? '' : v.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
};

/** Canpar dates come as "20261215 140300" or "2026-12-15 14:03:00" (local time). */
function canparDate(s: string): string | undefined {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})(?:[ T]?(\d{2}):?(\d{2})(?::?(\d{2}))?)?/.exec(s.trim());
  if (!m) return undefined;
  const d = `${m[1]}-${m[2]}-${m[3]}`;
  return m[4] ? `${d}T${m[4]}:${m[5]}:${m[6] ?? '00'}` : d;
}

function canparState(text: string, delivered: boolean, onlyEvent: boolean): TrackState {
  if (delivered) return 'delivered';
  if (/out for delivery|en livraison|en cours de livraison|on vehicle for delivery|sur le v[ée]hicule/i.test(text)) return 'out_for_delivery';
  if (/exception|delay|retard|refus|damage|endommag|return|retour|unable|impossible|missort|address|adresse|attempt|tentative|closed|ferm[ée]/i.test(text)) return 'exception';
  if (onlyEvent && /information|manifest|label|[ée]tiquette|donn[ée]es|electronic|[ée]lectronique/i.test(text)) return 'label_created';
  return 'in_transit';
}

/** Reads Canpar's SOAP answer for one barcode. */
export function parseCanparTrack(number: string, xml: string, checkedAt = new Date().toISOString()): TrackingInfo {
  const error = xmlOne(xml, 'error');
  const result = xmlAll(xml, 'result')[0];
  if (!result) return { number, state: 'not_found', label: error || 'Numéro inconnu chez Canpar', location: '', checkedAt };
  const events = xmlAll(result, 'events')
    .map((ev) => ({
      at: canparDate(xmlOne(ev, 'local_date_time')),
      text: xmlOne(ev, 'code_description_fr') || xmlOne(ev, 'web_description_fr') || xmlOne(ev, 'code_description_en'),
      where: [xmlOne(ev, 'city'), xmlOne(ev, 'province')].filter(Boolean).join(', '),
    }))
    .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
  const delivered = xmlOne(result, 'delivered') === 'true';
  const last = events[0];
  const label = last?.text || xmlOne(result, 'status_description_fr') || xmlOne(result, 'status_description_en');
  if (!last && !label) return { number, state: 'not_found', label: error || 'Numéro inconnu chez Canpar', location: '', checkedAt };
  const state = canparState(label, delivered, events.length <= 1);
  return {
    number,
    state,
    label,
    location: last?.where ?? '',
    eventAt: last?.at,
    deliveredAt: state === 'delivered' ? last?.at : undefined,
    eta: state === 'delivered' ? undefined : canparDate(xmlOne(result, 'estimated_delivery_date'))?.slice(0, 10),
    checkedAt,
  };
}
