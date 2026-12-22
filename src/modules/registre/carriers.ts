/**
 * Carriers used by Pubco (from the paper/Excel register), with their services, and a matcher that turns what
 * people write ("ups exp", "KERRY LOGISITICS", "Fedex frt") into one of them. No imports: the server loads it as is.
 */

export interface CarrierDef {
  name: string;
  services: string[];
  /** Ways people write it (lower case, no accents). */
  aliases: string[];
  /** No tracking number expected (pickup, our truck, the customer's own carrier). */
  noTracking?: boolean;
}

export const REGISTER_CARRIERS: CarrierDef[] = [
  { name: 'UPS', services: ['Standard', 'Express Saver', 'Express', 'Expedited', 'Worldwide Express', 'Worldwide Express Saver'], aliases: ['ups'] },
  { name: 'FedEx', services: ['Ground', 'Express', 'Priority Overnight', 'International Priority', 'Economy'], aliases: ['fedex', 'fed ex', 'fedex express', 'fedex ground'] },
  { name: 'FedEx Freight', services: ['Priority', 'Economy'], aliases: ['fedex freight', 'fedex frt', 'fed ex freight', 'fedfreight'] },
  { name: 'Canpar', services: ['Ground', 'Select'], aliases: ['canpar'] },
  { name: 'Purolator', services: ['Ground', 'Express', 'Express 9AM'], aliases: ['purolator', 'puro'] },
  { name: 'Postes Canada', services: ['Colis accélérés', 'Xpresspost', 'Priorité'], aliases: ['postes canada', 'canada post', 'poste canada', 'postes'] },
  { name: 'DHL', services: ['Express', 'Express Worldwide'], aliases: ['dhl'] },
  { name: 'Ryder', services: [], aliases: ['ryder'], noTracking: true },
  { name: 'Kerry Logistics', services: [], aliases: ['kerry', 'kerry logistics', 'kerry logisitics'] },
  { name: 'Air Canada Cargo', services: [], aliases: ['air canada', 'air canada cargo', 'ac cargo'] },
  { name: 'Old Dominion', services: [], aliases: ['old dominion', 'odfl', 'odl', 'odl dominion freight line inc'] },
  { name: 'Mile End Logistics', services: [], aliases: ['mile end', 'mileend', 'mile end logistics', 'mileend logisitcs'] },
  { name: 'RCM (transport du client)', services: [], aliases: ['rcm', 'rcm acc', 'compte rcm'], noTracking: true },
  { name: 'Ramassage client', services: [], aliases: ['pickup', 'pick up', 'pick-up', 'ramassage', 'cueillette'], noTracking: true },
  { name: 'Transport Pubco', services: [], aliases: ['pubco', 'transport pubco', 'notre camion'], noTracking: true },
  { name: 'Autre', services: [], aliases: [] },
];

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Best carrier and service for what was written. The longest alias found wins ("fedex freight" over "fedex"),
 * and the rest of the text picks the service ("UPS EXPRESSS" → UPS, Express).
 */
export function matchCarrier(text: string): { carrier: string; service: string } | undefined {
  const t = norm(text);
  if (!t) return undefined;
  let best: { def: CarrierDef; len: number } | undefined;
  for (const def of REGISTER_CARRIERS) {
    for (const a of def.aliases) {
      if ((` ${t} `).includes(` ${a} `) && (!best || a.length > best.len)) best = { def, len: a.length };
    }
  }
  if (!best) return undefined;
  const rest = t.replace(/(.)\1{2,}/g, '$1$1'); // "expresss" → "express"
  const service =
    [...best.def.services].sort((a, b) => b.length - a.length).find((s) => rest.includes(norm(s))) ??
    (best.def.name === 'UPS' && /\bsaver\b/.test(rest) ? 'Express Saver' : '');
  return { carrier: best.def.name, service };
}

export const carrierDef = (name: string) => REGISTER_CARRIERS.find((c) => c.name === name);
