/**
 * Leads imported from HubSpot. HubSpot itself is only ever read (by the server, with a read-only private app token);
 * the import copies the contacts into Imago. With `npm run dev` (no server) the screen shows fictional demo leads.
 */
import { API_MODE, api } from '@/data/db';
import type { Lead, LeadsImportResult, LeadsStatus } from './leadTypes';

export const LEADS_DEMO = !API_MODE;
const PAGE = 50;

const demo = (id: string, name: string, company: string, email: string, city: string, stage: string, status: string, owner: string, updated: string): Lead => {
  const [firstName, ...rest] = name.split(' ');
  return {
    id: `hs-${id}`,
    hubspotId: id,
    name,
    firstName,
    lastName: rest.join(' '),
    email,
    phone: '514 555-01' + id.slice(-2),
    mobile: '',
    jobTitle: 'Directrice marketing',
    company,
    companyDomain: email.split('@')[1] ?? '',
    industry: 'Consumer Goods',
    website: '',
    address: '',
    city,
    province: 'QC',
    postalCode: '',
    country: 'Canada',
    lifecycleStage: stage,
    leadStatus: status,
    owner,
    source: 'ORGANIC_SEARCH',
    deals: stage === 'opportunity' ? 1 : 0,
    lastContacted: updated,
    createdAt: '2026-09-01T12:00:00Z',
    updatedAt: updated,
    hubspotUrl: '',
  };
};
const DEMO: Lead[] = [
  demo('101', 'Sophie Gagnon', 'Atelier Boréal', 'sophie@boreal.example', 'Montréal', 'lead', 'NEW', 'Patrick Z.', '2026-12-15T15:20:00Z'),
  demo('102', 'Marc-André Roy', 'Brasserie du Fjord', 'ma.roy@fjord.example', 'Saguenay', 'marketingqualifiedlead', 'OPEN', 'Julie T.', '2026-12-12T10:05:00Z'),
  demo('103', 'Émilie Côté', 'Savonnerie Lumen', 'emilie@lumen.example', 'Québec', 'opportunity', 'IN_PROGRESS', 'Patrick Z.', '2026-12-09T18:40:00Z'),
  demo('104', 'Daniel Ouellet', 'Thés Kaori', 'daniel@kaori.example', 'Sherbrooke', 'salesqualifiedlead', 'CONNECTED', 'Marc L.', '2026-11-28T09:30:00Z'),
  demo('105', 'Chloé Bérubé', 'Chocolats Ambre', 'chloe@ambre.example', 'Laval', 'subscriber', '', '', '2026-11-20T14:10:00Z'),
];

export async function leadsStatus(): Promise<LeadsStatus> {
  if (!API_MODE) return { enabled: false, lastImport: { at: '2026-12-16T08:00:00Z', count: DEMO.length, companies: DEMO.length }, count: DEMO.length };
  return api<LeadsStatus>('/hubspot/leads/status');
}

export async function listLeads(q: string, skip = 0): Promise<{ rows: Lead[]; total: number; hasMore: boolean }> {
  if (!API_MODE) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = DEMO.filter((l) => words.every((w) => [l.name, l.email, l.company, l.city, l.owner].join(' ').toLowerCase().includes(w)));
    return { rows: rows.slice(skip, skip + PAGE), total: rows.length, hasMore: skip + PAGE < rows.length };
  }
  return api(`/hubspot/leads?q=${encodeURIComponent(q)}&skip=${skip}&top=${PAGE}`);
}

/** Copies all HubSpot contacts into Imago (server only; reads HubSpot, writes nothing there). */
export async function importLeads(): Promise<LeadsImportResult> {
  return api<LeadsImportResult>('/hubspot/leads/import', { method: 'POST' });
}
