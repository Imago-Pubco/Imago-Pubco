import type { ContactFields } from './contactCard';
/**
 * Reading contacts from what people have at hand: an Outlook / Excel CSV export, vCards (.vcf) or text pasted from e-mails
 * ("Marie Roy <marie.roy@mint.ca>; jean@mint.ca"). Pure functions, no network: the file never leaves the browser.
 */
import type { ContactCandidate } from './customerTypes';

const EMAIL = /[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

export const emailDomain = (email: string) => (email.split('@')[1] ?? '').trim().toLowerCase();

/** The customer's likely domain: from its e-mail, else its website. Public mailboxes (gmail…) give nothing. */
export function guessDomain(email: unknown, website: unknown): string {
  const pub = /^(gmail|hotmail|outlook|live|yahoo|icloud|videotron|bell|sympatico|msn)\./i;
  const fromMail = typeof email === 'string' ? emailDomain(email) : '';
  if (fromMail && !pub.test(fromMail)) return fromMail;
  const w = typeof website === 'string' ? website.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0] : '';
  return w && w.includes('.') ? w : '';
}

/** Keeps addresses on the domain or one of its sub-domains (e.g. mint.ca and rcm.mint.ca). Empty domain keeps all. */
export const onDomain = (email: string, domain: string) => {
  const d = domain.trim().toLowerCase().replace(/^@/, '');
  if (!d) return true;
  const e = emailDomain(email);
  return e === d || e.endsWith('.' + d);
};

const blank = (source: string): ContactCandidate => ({ name: '', email: '', phone: '', jobTitle: '', company: '', source });

/** CSV with quotes, comma or semicolon separated (Excel in French uses ";"). */
function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
/** Column names in Outlook (EN/FR), Excel and HubSpot exports. */
const COLS: Record<'email' | 'name' | 'first' | 'last' | 'phone' | 'jobTitle' | 'company', string[]> = {
  email: ['email', 'emailaddress', 'e-mailaddress', 'adressedemessagerie', 'courriel', 'adressecourriel', 'mail', 'adressee-mail'].map(norm),
  name: ['name', 'nom complet', 'fullname', 'displayname', 'nomcomplet', 'contact'].map(norm),
  first: ['firstname', 'prenom', 'givenname'].map(norm),
  last: ['lastname', 'nom', 'surname', 'nomdefamille', 'familyname'].map(norm),
  phone: ['businessphone', 'phone', 'phonenumber', 'telephone', 'telbureau', 'telephonebureau', 'mobilephone', 'mobile', 'cellulaire'].map(norm),
  jobTitle: ['jobtitle', 'title', 'fonction', 'titre', 'poste'].map(norm),
  company: ['company', 'societe', 'entreprise', 'compagnie', 'organization', 'companyname'].map(norm),
};

function fromCsv(text: string): ContactCandidate[] {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const head = rows[0].map(norm);
  const col = (k: keyof typeof COLS) => head.findIndex((h) => COLS[k].includes(h) || (k === 'email' && h.includes('mail') && !h.includes('type') && !h.includes('display')));
  const at = { email: col('email'), name: col('name'), first: col('first'), last: col('last'), phone: col('phone'), jobTitle: col('jobTitle'), company: col('company') };
  if (at.email < 0) return fromText(text);
  return rows.slice(1).map((r) => {
    const get = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const c = blank('file');
    c.email = (get(at.email).match(EMAIL)?.[0] ?? '').toLowerCase();
    c.name = get(at.name) || [get(at.first), get(at.last)].filter(Boolean).join(' ');
    c.phone = get(at.phone);
    c.jobTitle = get(at.jobTitle);
    c.company = get(at.company);
    return c;
  });
}

function fromVcf(text: string): ContactCandidate[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  return unfolded.split(/BEGIN:VCARD/i).slice(1).map((card) => {
    const c = blank('file');
    const val = (key: string) => {
      const m = card.match(new RegExp(`^${key}(?:;[^:\\n]*)?:(.*)$`, 'im'));
      return m ? m[1].trim().replace(/\\,/g, ',').replace(/\\;/g, ';') : '';
    };
    c.name = val('FN') || val('N').split(';').filter(Boolean).reverse().join(' ');
    c.email = (val('EMAIL').match(EMAIL)?.[0] ?? '').toLowerCase();
    c.phone = val('TEL');
    c.jobTitle = val('TITLE');
    c.company = val('ORG').split(';')[0];
    return c;
  });
}

/** "Marie Roy <marie.roy@mint.ca>; "Roy, Jean" <jean@mint.ca>, paul@mint.ca" → one contact per address. */
function fromText(text: string): ContactCandidate[] {
  const out: ContactCandidate[] = [];
  const re = /(?:"?([^"<>;,\n]*?(?:,[^"<>;\n]*?)?)"?\s*)?<\s*([^<>\s]+@[^<>\s]+)\s*>|([A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi;
  for (const m of text.matchAll(re)) {
    const c = blank('file');
    c.email = (m[2] ?? m[3] ?? '').toLowerCase();
    let name = (m[1] ?? '').trim().replace(/^[;,]\s*/, '');
    if (/^[^,]+,\s*[^,]+$/.test(name)) name = name.split(',').map((x) => x.trim()).reverse().join(' '); // "Roy, Jean"
    c.name = name;
    out.push(c);
  }
  return out;
}

/** Any of the three formats, de-duplicated by e-mail; a name is made from the address when none is given. */
export function parseContacts(text: string): ContactCandidate[] {
  const t = text.replace(/^﻿/, '');
  const head = t.split(/\r?\n/, 1)[0] ?? '';
  const looksCsv = !head.includes('@') && (head.match(/[,;]/g)?.length ?? 0) >= 1 && t.includes('\n');
  const raw = /BEGIN:VCARD/i.test(t) ? fromVcf(t) : looksCsv ? fromCsv(t) : fromText(t);
  const seen = new Set<string>();
  return raw.filter((c) => {
    if (!c.email || seen.has(c.email)) return false;
    seen.add(c.email);
    if (!c.name) c.name = c.email.split('@')[0].split(/[._-]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    return true;
  });
}

/** CSV for Excel (semicolon, UTF-8 with BOM so accents show). */
/** The contacts as a CSV that Excel opens (semicolons, BOM): every detail of the card. */
export function contactsCsv(rows: (ContactFields & { source: string })[]): string {
  const esc = (s: string) => (/[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const num = (r: ContactFields, k: string) => r.phones.filter((p) => p.kind === k).map((p) => p.number).join(', ');
  const addr = (r: ContactFields) => { const a = r.homeAddress; return [a.line1, a.line2, a.city, a.province, a.postalCode, a.country].filter(Boolean).join(', '); };
  const head = ['Prénom', 'Nom', 'Nom complet', 'Courriel', 'Autres courriels', 'Bureau', 'Cellulaire', 'Domicile', 'Autre téléphone', 'Fonction', 'Département', 'Entreprise', 'Adresse personnelle', 'Anniversaire', 'LinkedIn', 'Notes', 'Source'];
  const lines = [head, ...rows.map((r) => [r.firstName, r.lastName, r.name, r.email, r.otherEmails.join(', '), num(r, 'work'), num(r, 'mobile'), num(r, 'home'), num(r, 'other'), r.jobTitle, r.department, r.company, addr(r), r.birthday, r.linkedinUrl, r.notes, r.source])];
  return '\uFEFF' + lines.map((l) => l.map((x) => esc(x ?? '')).join(';')).join('\r\n');
}
