/**
 * Registre Expéditions — scanned L slips.
 *
 * The shipping team writes the carrier, tracking number, boxes and freight cost on the printed posted sales shipment
 * (L slip) and scans the pile to shipping@pubco.ca, or uploads it. For each page:
 *   1. the AI reads the L number (printed) and the handwriting;
 *   2. Business Central gives the printed part exactly (customer, ship-to, order, PO, lines) from the L number;
 *   3. a register line is created in "À valider" with whatever looks wrong flagged; a person confirms it.
 * Business Central is only read here (GET).
 */
import { createHash, randomBytes } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { assertAiQuota, recordAiUsage } from './aiUsage.ts';
import type { AuthInfo } from './auth.ts';
import { bcCompany, bcGet } from './bc.ts';
import { config } from './config.ts';
import * as db from './db.ts';
import { broadcast } from './events.ts';
import { HttpError, msFetch } from './ms.ts';
import { openaiStructured } from './openai.ts';
import { REGISTER } from './tracking.ts';
import { DEFAULT_SETTINGS } from '../src/modules/registre/billing.ts';
import { entryFromReading, normalizeLNumber } from '../src/modules/registre/intake.ts';
import type { BcOrder, BcShipment, RegisterSettings, ScanRef, ShipmentEntry, SlipReading } from '../src/modules/registre/types.ts';

export const SETTINGS = 'dev.shipRegisterSettings';
const MB = 1024 * 1024;
const MAX_FILE = 20 * MB;

const now = () => new Date().toISOString();

/* ---------------- file types ---------------- */

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** The real type of a file from its first bytes (PDF or picture), or null. */
export function sniffType(b: Buffer): string | null {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(PNG_SIG)) return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/* ---------------- Business Central: posted sales shipments (read only) ---------------- */

// All BC reads go through bc.ts (the one file allowed to talk to Business Central, read only).

type Rec = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const date10 = (v: unknown) => (s(v) && s(v) !== '0001-01-01' ? s(v).slice(0, 10) : '');

/** One posted sales shipment by its L number, with its lines; undefined when BC does not know it. */
export async function getBcShipment(lNumber: string): Promise<BcShipment | undefined> {
  if (!config.bc.enabled) throw new HttpError(503, 'Business Central n’est pas configuré sur le serveur.');
  const no = normalizeLNumber(lNumber);
  if (!no) return undefined;
  const url = `${bcCompany()}/salesShipments?$filter=${encodeURIComponent(`number eq '${no}'`)}&$expand=salesShipmentLines`;
  const body = await bcGet<{ value?: Rec[] }>(url);
  const r = body.value?.[0];
  if (!r) return undefined;
  const lines = (Array.isArray(r.salesShipmentLines) ? (r.salesShipmentLines as Rec[]) : [])
    .filter((l) => s(l.lineType) !== 'Comment' || s(l.description))
    .map((l) => ({ itemNo: s(l.lineObjectNumber), description: [s(l.description), s(l.description2)].filter(Boolean).join(' '), uom: s(l.unitOfMeasureCode), quantity: Number(l.quantity) || 0 }));
  return {
    no: s(r.number),
    orderNo: s(r.orderNumber),
    customerPo: s(r.externalDocumentNumber),
    yourReference: s(r.yourReference),
    salesperson: s(r.salesperson) || s(r.salespersonCode),
    date: date10(r.shipmentDate) || date10(r.postingDate) || date10(r.documentDate),
    customerNo: s(r.customerNumber),
    customerName: s(r.customerName),
    shipTo: {
      name: s(r.shipToName),
      contact: s(r.shipToContact),
      address: [s(r.shipToAddressLine1), s(r.shipToAddressLine2)].filter(Boolean).join(', '),
      city: s(r.shipToCity),
      region: s(r.shipToState),
      postalCode: s(r.shipToPostCode),
      country: s(r.shipToCountry),
    },
    lines,
  };
}

/** An open sales order by its C number, for entries without an L slip; undefined when BC does not know it. */
export async function getBcOrder(orderNo: string): Promise<BcOrder | undefined> {
  if (!config.bc.enabled) throw new HttpError(503, 'Business Central n’est pas configuré sur le serveur.');
  const no = orderNo.toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9-]{2,20}$/.test(no)) return undefined;
  const url = `${bcCompany()}/salesOrders?$filter=${encodeURIComponent(`number eq '${no}'`)}&$expand=salesOrderLines`;
  const body = await bcGet<{ value?: Rec[] }>(url);
  const r = body.value?.[0];
  if (!r) return undefined;
  const lines = Array.isArray(r.salesOrderLines) ? (r.salesOrderLines as Rec[]) : [];
  return {
    no: s(r.number),
    customerNo: s(r.customerNumber),
    customerName: s(r.customerName),
    customerPo: s(r.externalDocumentNumber),
    shipToName: s(r.shipToName),
    city: s(r.shipToCity),
    region: s(r.shipToState),
    description: [...new Set(lines.map((l) => s(l.description)).filter((d) => d && !/^livraison$/i.test(d)))].slice(0, 4).join(', '),
  };
}

/* ---------------- AI: read the slips ---------------- */

const Insp = z.enum(['C', 'NC', 'NA', '']);
const SlipsSchema = z.object({
  slips: z.array(
    z.object({
      page: z.number().int(),
      lNumber: z.string(),
      carrier: z.string(),
      service: z.string(),
      trackingNumbers: z.array(z.string()),
      boxes: z.number().int(),
      packageType: z.enum(['box', 'envelope', 'skid', 'other', '']),
      freightCost: z.number().nullable(),
      clientPaid: z.boolean(),
      appearance: Insp,
      truckInspection: Insp,
      initials: z.string(),
      notes: z.string(),
      uncertain: z.array(z.enum(['lNumber', 'carrier', 'service', 'trackingNumbers', 'boxes', 'freightCost', 'clientPaid', 'appearance', 'truckInspection'])),
    }),
  ),
});

const PROMPT = `These are scanned shipping slips ("SHIPMENT" documents) of Pubco, a Canadian packaging and printing company.
Each page is normally one printed posted sales shipment. Its number, printed at the top right next to "SHIPMENT", starts with L
(for example L28237). The shipping team writes BY HAND on the slip how it left. Return one entry per slip, in page order (page starts at 1).

For each slip:
- lNumber: the printed L number (e.g. "L28237"). Use the printed one, not a handwritten one, unless only a handwritten one exists.
- carrier and service: as handwritten (e.g. "UPS", "Standard"; "Canpar"; "FedEx Freight"; "Purolator Express"; "Pickup", "RCM", "Ryder").
  The printed field "Transporteur" may be filled in by hand.
- trackingNumbers: every handwritten tracking / waybill / PRO number, or one read from a carrier tracking sticker or barcode stuck on
  the slip. Copy characters exactly, without spaces. UPS numbers start with 1Z and have 18 characters. Distinguish 0/O, 1/I, 5/S, 8/B
  carefully: in UPS numbers after "1Z" letters are rare except in the first 6 characters.
- boxes: the number of boxes, envelopes or skids written (e.g. "3 boîtes" → 3; "1 palette" → 1); 0 if not written.
  packageType: box, envelope, skid (palette/pallet/skid) or other; "" if not written.
- freightCost: the freight cost written in dollars, as a number (e.g. "42,10 $" → 42.1). If the writer already added the 25 % markup and
  wrote both, give the cost BEFORE markup. null if no cost is written.
- clientPaid: true when the slip says the customer pays the freight with their own carrier account ("compte client", "RCM ACC",
  "compte RCM", "collect", "à la charge du client", "3rd party").
- appearance and truckInspection: "C" (conforme), "NC" (non conforme) or "NA" when written or ticked; "" if absent.
- initials: the handwritten initials or name of the person who shipped, if any.
- notes: any other handwritten remark, short.
- uncertain: the names of the fields you could not read with confidence (smudged, ambiguous characters). Be honest: a wrong tracking
  number is worse than a flagged one.
Never invent values: use "" / 0 / null / [] for what is not on the page. Ignore pages that are not shipping slips.`;

let client: Anthropic | undefined;

/** Reads every slip of a scan (PDF of one or many pages, or a photo). */
export async function readSlips(data: Buffer, contentType: string): Promise<SlipReading[]> {
  if (!config.ai.enabled) throw new HttpError(503, 'La lecture des bordereaux demande l’IA (ANTHROPIC_API_KEY, OPENAI_API_KEY ou GEMINI_API_KEY).');
  await assertAiQuota();
  const out =
    config.ai.provider === 'openai'
      ? await openaiStructured({
          schema: SlipsSchema,
          name: 'shipping_slips',
          text: PROMPT,
          files: [{ mediaType: contentType, base64: data.toString('base64'), name: contentType === 'application/pdf' ? 'slips.pdf' : 'slip' }],
          tag: 'registre',
          feature: 'registre.scan',
        })
      : config.ai.provider === 'gemini'
        ? await readWithGemini(data, contentType)
        : await readWithClaude(data, contentType);
  if (!out) throw new HttpError(502, 'La lecture du bordereau a échoué. Réessayez ou saisissez-le à la main.');
  return out.slips;
}

async function readWithClaude(data: Buffer, contentType: string) {
  client ??= new Anthropic();
  const file =
    contentType === 'application/pdf'
      ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: data.toString('base64') } } as const)
      : ({ type: 'image', source: { type: 'base64', media_type: contentType as 'image/jpeg' | 'image/png' | 'image/webp', data: data.toString('base64') } } as const);
  try {
    const response = await client.messages.parse({
      model: config.ai.model,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: zodOutputFormat(SlipsSchema) },
      messages: [{ role: 'user', content: [file, { type: 'text', text: PROMPT }] }],
    });
    await recordAiUsage('registre.scan', response.usage.input_tokens, response.usage.output_tokens);
    return response.parsed_output ?? undefined;
  } catch (e) {
    console.error('[registre] slip reading failed:', e instanceof Error ? e.message : e);
    return undefined;
  }
}

async function readWithGemini(data: Buffer, contentType: string) {
  try {
    const { $schema: _s, ...schema } = z.toJSONSchema(SlipsSchema) as Record<string, unknown>;
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.ai.model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.ai.geminiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: contentType, data: data.toString('base64') } }, { text: PROMPT }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0 },
      }),
    });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } };
    await recordAiUsage('registre.scan', json.usageMetadata?.promptTokenCount, json.usageMetadata?.candidatesTokenCount);
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = SlipsSchema.safeParse(text ? JSON.parse(text) : undefined);
    return parsed.success ? parsed.data : undefined;
  } catch (e) {
    console.error('[registre] Gemini slip reading failed:', e instanceof Error ? e.message : e);
    return undefined;
  }
}

/* ---------------- intake ---------------- */

async function settings(): Promise<RegisterSettings> {
  return { ...DEFAULT_SETTINGS, ...((await db.getDoc<RegisterSettings>(SETTINGS, 'settings')) ?? {}) };
}

async function nextNo(): Promise<() => string> {
  const all = await db.listDocs<ShipmentEntry>(REGISTER);
  let max = all.reduce((m, r) => Math.max(m, parseInt(r.no.replace(/\D/g, ''), 10) || 0), 0);
  return () => `EXP-${String(++max).padStart(6, '0')}`;
}

/** Reads a saved scan and creates one line per slip in "À valider". Returns the new lines. */
export async function ingestScan(file: { id: string; name: string; contentType: string; data: Buffer }, source: ScanRef['source'], createdBy: string, from?: string): Promise<ShipmentEntry[]> {
  const readings = await readSlips(file.data, file.contentType);
  const st = await settings();
  const existing = await db.listDocs<ShipmentEntry>(REGISTER);
  const known = new Set(existing.flatMap((e) => (e.bcShipments ?? []).map((b) => b.no)));
  const next = await nextNo();
  const created: ShipmentEntry[] = [];
  for (const reading of readings) {
    let bc: BcShipment | undefined;
    const l = normalizeLNumber(reading.lNumber);
    if (l && config.bc.enabled) {
      try {
        bc = await getBcShipment(l);
      } catch (e) {
        console.error(`[registre] BC lookup ${l} failed:`, e instanceof Error ? e.message : e);
      }
    }
    const scan: ScanRef = { fileId: file.id, name: file.name, contentType: file.contentType, page: reading.page || 1, source, from, receivedAt: now() };
    const entry = entryFromReading({ reading, bc, settings: st, scan, known });
    const doc: ShipmentEntry = { ...entry, id: 'sr_' + randomBytes(8).toString('hex'), no: next(), createdAt: now(), createdBy };
    await db.insertDoc(REGISTER, doc);
    if (l) known.add(l);
    created.push(doc);
  }
  if (created.length) broadcast(REGISTER);
  return created;
}

/* ---------------- shipping@ mailbox ---------------- */

const GRAPH_SCOPE = 'https://graph.microsoft.com/.default';
const GRAPH = 'https://graph.microsoft.com/v1.0';
interface GraphMessage {
  id: string;
  subject?: string;
  receivedDateTime: string;
  hasAttachments?: boolean;
  from?: { emailAddress?: { address?: string } };
}
interface GraphAttachment {
  '@odata.type': string;
  id: string;
  name: string;
  size: number;
  isInline: boolean;
  contentBytes?: string;
}

let syncing: Promise<number> | undefined;

/** Reads new scans from the shipping mailbox. Concurrent calls share one run. Returns the number of slips created. */
export function syncShippingMailbox(): Promise<number> {
  syncing ??= doMailboxSync().finally(() => (syncing = undefined));
  return syncing;
}

async function doMailboxSync(): Promise<number> {
  if (!config.graph.shippingEnabled) throw new HttpError(503, 'La boîte shipping@ n’est pas configurée sur le serveur (GRAPH_SHIPPING_MAILBOX).');
  const mailbox = config.graph.shippingMailbox;
  const base = `${GRAPH}/users/${encodeURIComponent(mailbox)}`;
  const startedAt = now();
  const seen = (await db.getMeta<string[]>('registre.mailSeen')) ?? [];
  const seenSet = new Set(seen);
  const last = await db.getMeta<string>('registre.lastSync');
  const since = new Date(last ? Date.parse(last) - 3600_000 : Date.now() - 3 * 86400_000).toISOString();
  const markSeen = async (id: string) => {
    seen.push(id);
    seenSet.add(id);
    await db.setMeta('registre.mailSeen', seen.slice(-2000));
  };
  let url: string | undefined =
    `${base}/mailFolders/${encodeURIComponent(config.graph.shippingFolder)}/messages` +
    `?$filter=${encodeURIComponent(`receivedDateTime ge ${since}`)}&$orderby=receivedDateTime asc&$top=25&$select=id,subject,receivedDateTime,from,hasAttachments`;
  let added = 0;
  while (url) {
    const page = (await (await msFetch(GRAPH_SCOPE, url)).json()) as { value: GraphMessage[]; '@odata.nextLink'?: string };
    for (const m of page.value) {
      if (seenSet.has(m.id)) continue;
      if (!m.hasAttachments) {
        await markSeen(m.id);
        continue;
      }
      try {
        const r = await msFetch(GRAPH_SCOPE, `${base}/messages/${encodeURIComponent(m.id)}/attachments`);
        for (const a of ((await r.json()) as { value: GraphAttachment[] }).value) {
          if (a['@odata.type'] !== '#microsoft.graph.fileAttachment' || a.isInline || !a.contentBytes || a.size > MAX_FILE) continue;
          const data = Buffer.from(a.contentBytes, 'base64');
          const contentType = sniffType(data);
          if (!contentType) continue;
          const id = 'rs_' + createHash('sha256').update(m.id + a.id).digest('hex').slice(0, 24);
          const name = a.name.replace(/[\\/\x00-\x1f]/g, '_').slice(0, 120) || 'scan';
          await db.saveFile(id, name, contentType, data);
          added += (await ingestScan({ id, name, contentType, data }, 'email', 'system', (m.from?.emailAddress?.address ?? '').toLowerCase())).length;
        }
        await markSeen(m.id);
      } catch (e) {
        // Left unseen: the next run tries again (AI quota reached, BC down...).
        console.error('[registre] scan e-mail not processed:', e instanceof Error ? e.message : e);
      }
    }
    url = page['@odata.nextLink'];
  }
  await db.setMeta('registre.lastSync', startedAt);
  return added;
}

export function startShippingMailboxTimer() {
  if (!config.graph.shippingEnabled || config.graph.shippingSyncMinutes <= 0) return;
  setInterval(() => syncShippingMailbox().catch((e) => console.error('[registre] mailbox sync failed:', e instanceof Error ? e.message : e)), config.graph.shippingSyncMinutes * 60_000);
}

/* ---------------- routes ---------------- */

interface Helpers {
  wrap: (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
  me: (req: Request) => AuthInfo;
  forbid: (res: Response) => unknown;
}

export function registerScanRoutes(r: express.Router, { wrap, me, forbid }: Helpers) {
  /** What is connected (the register shows the matching buttons). */
  r.get('/registre/intake', wrap(async (req, res) => {
    if (!me(req).can('registre.access')) return forbid(res);
    res.json({ ai: config.ai.enabled, bc: config.bc.enabled, mailbox: config.graph.shippingEnabled ? config.graph.shippingMailbox : '' });
  }));

  /** A posted sales shipment from BC, for typing an L number by hand. */
  r.get('/registre/bc-shipment/:no', wrap(async (req, res) => {
    if (!me(req).can('registre.edit')) return forbid(res);
    const b = await getBcShipment(String(req.params.no));
    if (!b) return res.status(404).json({ error: 'Envoi introuvable dans Business Central.' });
    res.json(b);
  }));

  /** An open sales order from BC (C number), for entries without an L slip. */
  r.get('/registre/bc-order/:no', wrap(async (req, res) => {
    if (!me(req).can('registre.edit')) return forbid(res);
    const o = await getBcOrder(String(req.params.no));
    if (!o) return res.status(404).json({ error: 'Commande introuvable dans Business Central (ou déjà fermée).' });
    res.json(o);
  }));

  /** Upload a scan (PDF or photo): read now, lines go to "À valider". */
  r.post(
    '/registre/scans',
    express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], limit: '20mb' }),
    wrap(async (req, res) => {
      const a = me(req);
      if (!a.can('registre.edit')) return forbid(res);
      const data = req.body as unknown;
      if (!Buffer.isBuffer(data) || !data.length) return res.status(400).json({ error: 'Fichier requis : PDF, JPEG, PNG ou WebP, 20 Mo max.' });
      const contentType = sniffType(data);
      if (!contentType) return res.status(400).json({ error: 'Ce fichier n’est ni un PDF ni une image.' });
      const name = (String(req.query.name ?? '') || 'scan').replace(/[\\/\x00-\x1f]/g, '_').slice(0, 120);
      const id = 'rs_' + randomBytes(12).toString('hex');
      await db.saveFile(id, name, contentType, data);
      const created = await ingestScan({ id, name, contentType, data }, 'upload', a.user.id);
      res.status(201).json({ created: created.length });
    }),
  );

  /** Read the shipping mailbox now. */
  r.post('/registre/mailbox/sync', wrap(async (req, res) => {
    if (!me(req).can('registre.edit')) return forbid(res);
    res.json({ created: await syncShippingMailbox() });
  }));

  /** A scan, to show next to the line being reviewed. Only register scans (rs_ ids). */
  r.get('/registre/files/:id', wrap(async (req, res) => {
    if (!me(req).can('registre.access')) return forbid(res);
    const id = String(req.params.id);
    if (!id.startsWith('rs_')) return res.status(404).end();
    const f = await db.getFile(id);
    if (!f) return res.status(404).end();
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(f.data);
  }));
}
