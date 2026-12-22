/**
 * Browser side of the scanned-slip intake: upload, shipping@ mailbox, Business Central lookup.
 * With the Imago server everything happens there (AI, BC, mailbox). In development (`npm run dev`, no server) it is
 * simulated: BC knows a few L numbers (L28237 is a real Pubco slip) and the "AI" returns plausible handwriting,
 * including a misread UPS number, so the review screen can be tried.
 */
import { useEffect, useMemo, useState } from 'react';
import { API_MODE, ApiError, api, useCollection } from '@/data/db';
import { DEFAULT_SETTINGS } from './billing';
import { matchCarrier } from './carriers';
import { entryFromReading, normalizeLNumber } from './intake';
import { pdfTextPages } from './pdfText';
import { parseSlipText } from './slipText';
import { nextShipmentNo, registerSettings, shipmentRegister } from './stores';
import type { BcOrder, BcShipment, RegisterSettings, ScanRef, ShipmentEntry, SlipReading } from './types';

export interface IntakeSetup {
  ai: boolean;
  bc: boolean;
  /** The shipping mailbox address, '' when not configured. */
  mailbox: string;
  demo: boolean;
}

export function useIntakeSetup(): IntakeSetup | null {
  const [setup, setSetup] = useState<IntakeSetup | null>(API_MODE ? null : { ai: true, bc: true, mailbox: 'shipping@pubco.ca', demo: true });
  useEffect(() => {
    if (!API_MODE) return;
    api<Omit<IntakeSetup, 'demo'>>('/registre/intake').then(
      (r) => setSetup({ ...r, demo: false }),
      () => setSetup({ ai: false, bc: false, mailbox: '', demo: false }),
    );
  }, []);
  return setup;
}

export function useRegisterSettings(): RegisterSettings {
  const { rows } = useCollection(registerSettings);
  return useMemo(() => ({ ...DEFAULT_SETTINGS, ...(rows.find((r) => r.id === 'settings') ?? {}) }), [rows]);
}

export async function saveRegisterSettings(s: RegisterSettings) {
  const { id: _id, ...rest } = s;
  if (await registerSettings.get('settings')) await registerSettings.update('settings', rest);
  else await registerSettings.insert({ ...rest, id: 'settings' });
}

/* ---------------- scans: where to see them ---------------- */

/** Development: scans live only in this tab (object URLs), they are gone after a reload. */
const demoFiles = new Map<string, string>();

/** Address of a scan page for the preview pane (PDFs open at their page). */
export function scanUrl(scan: ScanRef): string | undefined {
  const base = API_MODE ? `/api/registre/files/${encodeURIComponent(scan.fileId)}` : demoFiles.get(scan.fileId);
  if (!base) return undefined;
  return scan.contentType === 'application/pdf' ? `${base}#page=${scan.page}&view=FitH` : base;
}

/* ---------------- Business Central ---------------- */

export async function lookupBcShipment(lNumber: string): Promise<BcShipment | undefined> {
  const no = normalizeLNumber(lNumber);
  if (!no) return undefined;
  if (!API_MODE) {
    await new Promise((r) => setTimeout(r, 300));
    return DEMO_BC[no];
  }
  try {
    return await api<BcShipment>(`/registre/bc-shipment/${encodeURIComponent(no)}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return undefined;
    throw e;
  }
}

/** An open sales order (C number) from BC; undefined when unknown. */
export async function lookupBcOrder(orderNo: string): Promise<BcOrder | undefined> {
  const no = orderNo.toUpperCase().replace(/\s+/g, '');
  if (!no) return undefined;
  if (!API_MODE) {
    await new Promise((r) => setTimeout(r, 300));
    return DEMO_ORDERS[no];
  }
  try {
    return await api<BcOrder>(`/registre/bc-order/${encodeURIComponent(no)}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return undefined;
    throw e;
  }
}

const DEMO_ORDERS: Record<string, BcOrder> = {
  C24471: { no: 'C24471', customerNo: 'C2126', customerName: 'CopyCo (VMX)', customerPo: '67368', shipToName: 'Entreposage Herger Logistique', city: 'Saint-Hubert', region: 'QC', description: 'CARTES 11X7' },
  C24570: { no: 'C24570', customerNo: 'C0877', customerName: 'Pharmacie Jean Coutu', customerPo: 'JC-20931', shipToName: 'Pharmacie Jean Coutu', city: 'Varennes', region: 'QC', description: 'Présentoirs comptoir' },
  C24450: { no: 'C24450', customerNo: 'C0410', customerName: 'Royal Canadian Mint', customerPo: 'PO-RCM-88213', shipToName: 'Royal Canadian Mint', city: 'Ottawa', region: 'ON', description: 'Étuis de présentation' },
};

/* ---------------- intake actions ---------------- */

/** Sends a scan (PDF or photo) to be read. Returns how many slips were found. */
export async function uploadScan(file: File, userId: string): Promise<number> {
  if (!API_MODE) return demoIngest(file, userId);
  const res = await fetch(`/api/registre/scans?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': file.type || 'application/pdf', 'X-Imago': '1', Accept: 'application/json' },
    body: file,
  });
  const body = (await res.json().catch(() => ({}))) as { created?: number; error?: string };
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body.created ?? 0;
}

/** Reads the shipping mailbox now. Returns how many slips were found. */
export async function syncMailbox(): Promise<number> {
  if (!API_MODE) {
    // Development has no server, so no access to the mailbox: say so instead of pretending it is empty.
    throw new Error("Version de développement : la boîte shipping@ n’est pas lue (il faut le serveur Imago). Utilisez « Importer des bordereaux » pour essayer avec un fichier.");
  }
  return (await api<{ created: number }>('/registre/mailbox/sync', { method: 'POST' })).created;
}

/* ---------------- development simulation ---------------- */

const DEMO_BC: Record<string, BcShipment> = {
  // A real slip (L28237, 2026-11-26), as printed.
  L28237: {
    no: 'L28237',
    orderNo: 'C24471',
    customerPo: '67368',
    yourReference: 'CARTES 11X7',
    salesperson: 'SÉBASTIEN',
    date: '2026-11-26',
    customerNo: 'C2126',
    customerName: 'CopyCo (VMX)',
    shipTo: { name: 'Entreposage Herger Logistique', contact: 'Félix Guillet', address: '3655 boul. Losch', city: 'Saint-Hubert', region: 'QC', postalCode: 'J3Y 5T7', country: 'CA' },
    lines: [
      { itemNo: 'PRES', description: 'CARTES 11X7', uom: 'Unité', quantity: 21000 },
      { itemNo: 'PRES', description: 'LIVRAISON', uom: 'Unité', quantity: 1 },
    ],
  },
  L28319: {
    no: 'L28319',
    orderNo: 'C24450',
    customerPo: 'PO-RCM-88213',
    yourReference: '',
    salesperson: 'SÉBASTIEN',
    date: '2026-12-15',
    customerNo: 'C0410',
    customerName: 'Royal Canadian Mint',
    shipTo: { name: 'Royal Canadian Mint', contact: 'Réception', address: '320 Sussex Drive', city: 'Ottawa', region: 'ON', postalCode: 'K1A 0G8', country: 'CA' },
    lines: [{ itemNo: 'ETUI', description: 'Étuis de présentation', uom: 'Unité', quantity: 4800 }],
  },
  L28311: {
    no: 'L28311',
    orderNo: 'C24564',
    customerPo: '45821',
    yourReference: 'Présentoirs',
    salesperson: 'MARIE',
    date: '2026-12-15',
    customerNo: 'C1877',
    customerName: 'Tabagie Gamache',
    shipTo: { name: 'Tabagie Gamache', contact: '', address: '1200 rue King Ouest', city: 'Sherbrooke', region: 'QC', postalCode: 'J1H 1S1', country: 'CA' },
    lines: [{ itemNo: 'PRES', description: 'Présentoirs comptoir', uom: 'Unité', quantity: 60 }],
  },
};

/** Handwriting as it might be read; the second one has a misread UPS number (the check digit catches it). */
const DEMO_READINGS: Omit<SlipReading, 'page'>[] = [
  { lNumber: 'L28237', carrier: 'UPS', service: 'Standard', trackingNumbers: ['1Z999AA10123456784'], boxes: 3, packageType: 'box', freightCost: 42.1, clientPaid: false, appearance: 'C', truckInspection: 'NA', initials: 'JA', notes: '', uncertain: [] },
  { lNumber: 'L28311', carrier: 'ups exp', service: '', trackingNumbers: ['1Z999AA10123456785'], boxes: 2, packageType: 'box', freightCost: 36.05, clientPaid: false, appearance: 'C', truckInspection: 'C', initials: 'ML', notes: '', uncertain: ['trackingNumbers'] },
  { lNumber: 'L28319', carrier: 'FedEx Freight', service: '', trackingNumbers: ['869284489-3'], boxes: 1, packageType: 'skid', freightCost: null, clientPaid: true, appearance: 'C', truckInspection: 'C', initials: 'JA', notes: 'RCM ACC', uncertain: [] },
];
let demoTurn = 0;

/** Pages of a PDF, from its page objects (/Type /Page, not /Pages); 1 when they cannot be counted. */
export async function pdfPageCount(file: Blob): Promise<number> {
  const text = new TextDecoder('latin1').decode(await file.arrayBuffer());
  return Math.max(1, text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 1);
}

async function demoIngest(file: File, userId: string): Promise<number> {
  await new Promise((r) => setTimeout(r, 900));
  const fileId = 'rs_demo' + Date.now();
  demoFiles.set(fileId, URL.createObjectURL(file));
  const settings = { ...DEFAULT_SETTINGS, ...((await registerSettings.get('settings')) ?? {}) };
  const existing = await shipmentRegister.list();
  const known = new Set(existing.flatMap((e) => (e.bcShipments ?? []).map((b) => b.no)));
  // One slip per page of a PDF (a photo is one). A slip printed to PDF from BC carries its own text: it is read for
  // real (L number, order, customer, address, lines). A scan or a photo has no text: development fills it with demo
  // values, since reading handwriting needs the AI on the Imago server.
  const texts = file.type === 'application/pdf' ? await pdfTextPages(file).catch(() => null) : null;
  const count = texts?.length ?? (file.type === 'application/pdf' ? await pdfPageCount(file) : 1);
  for (let page = 1; page <= count; page++) {
    const printed = texts?.[page - 1]?.length ? parseSlipText(texts[page - 1]) : undefined;
    const scan: ScanRef = { fileId, name: file.name, contentType: file.type || 'application/pdf', page, source: 'upload', receivedAt: new Date().toISOString() };
    let reading: SlipReading;
    let bc: BcShipment | undefined;
    if (printed) {
      // What is printed is the posted shipment itself. Carrier, tracking, boxes and cost are handwritten: left to fill.
      const via = printed.carrier;
      const carrier = via && matchCarrier(via) ? via : '';
      reading = {
        page, lNumber: printed.shipment.no, carrier, service: '', trackingNumbers: [], boxes: 0, packageType: '', freightCost: null,
        clientPaid: false, appearance: '', truckInspection: '', initials: '', notes: via && !carrier ? `Expédié via (BC) : ${via}` : '', uncertain: [],
      };
      bc = printed.shipment;
    } else {
      reading = { ...DEMO_READINGS[demoTurn++ % DEMO_READINGS.length], page };
      bc = DEMO_BC[normalizeLNumber(reading.lNumber)];
    }
    const entry = entryFromReading({ reading, bc, settings, scan, known });
    await shipmentRegister.insert({ ...entry, no: await nextShipmentNo(), createdAt: new Date().toISOString(), createdBy: userId } as Omit<ShipmentEntry, 'id'>);
    known.add(normalizeLNumber(reading.lNumber));
  }
  return count;
}
