/** Customer contacts: duplicates (same e-mail, phone or name), merging (overwrite / complete), photo resizing. */
import type { ContactAddress, ContactPhone, CustomerContact, PhoneKind } from './customerTypes';

/** What a contact card holds (what the editor edits and the merge combines). */
export type ContactFields = Pick<CustomerContact, 'name' | 'email' | 'phone' | 'jobTitle' | 'company'> &
  Required<Pick<CustomerContact, 'firstName' | 'lastName' | 'department' | 'phones' | 'otherEmails' | 'homeAddress' | 'linkedinUrl' | 'birthday' | 'photo' | 'notes'>>;

export const EMPTY_ADDRESS: ContactAddress = { line1: '', line2: '', city: '', province: '', postalCode: '', country: '' };
export const PHONE_KINDS: PhoneKind[] = ['work', 'mobile', 'home', 'other'];

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** The last 10 digits: 1-514-555-0100, (514) 555-0100 and +1 514 555 0100 are one number. */
export const phoneKey = (n: string) => n.replace(/\D/g, '').slice(-10);

/** Splits "Marie-Ève Roy Tremblay" into first name and the rest (older contacts only have `name`). */
export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/);
  return { firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') };
}

/** Every field of a contact, filled from what it has (older contacts: one phone, one name). */
export function toFields(c: Partial<CustomerContact>): ContactFields {
  const names = c.firstName || c.lastName ? { firstName: c.firstName ?? '', lastName: c.lastName ?? '' } : splitName(c.name ?? '');
  const phones = c.phones?.length ? c.phones : c.phone ? [{ kind: 'work' as const, number: c.phone }] : [];
  return {
    name: c.name ?? '', email: c.email ?? '', phone: c.phone ?? '', jobTitle: c.jobTitle ?? '', company: c.company ?? '',
    firstName: names.firstName, lastName: names.lastName, department: c.department ?? '', phones, otherEmails: c.otherEmails ?? [],
    homeAddress: { ...EMPTY_ADDRESS, ...(c.homeAddress ?? {}) }, linkedinUrl: c.linkedinUrl ?? '', birthday: c.birthday ?? '', photo: c.photo ?? '', notes: c.notes ?? '',
  };
}

/** Cleans what the editor produced: trims, drops empty numbers, keeps name / phone in step with the details. */
export function normalize(f: ContactFields): ContactFields {
  const phones = f.phones.map((p) => ({ kind: p.kind, number: p.number.trim() })).filter((p) => p.number);
  const name = `${f.firstName.trim()} ${f.lastName.trim()}`.trim() || f.name.trim();
  const main = phones.find((p) => p.kind === 'work') ?? phones.find((p) => p.kind === 'mobile') ?? phones[0];
  return {
    ...f, name, firstName: f.firstName.trim(), lastName: f.lastName.trim(), email: f.email.trim().toLowerCase(), jobTitle: f.jobTitle.trim(),
    company: f.company.trim(), department: f.department.trim(), phones, phone: main?.number ?? '',
    otherEmails: [...new Set(f.otherEmails.map((e) => e.trim().toLowerCase()).filter((e) => e && e !== f.email.trim().toLowerCase()))],
    homeAddress: Object.fromEntries(Object.entries(f.homeAddress).map(([k, v]) => [k, v.trim()])) as unknown as ContactAddress,
    linkedinUrl: f.linkedinUrl.trim(), notes: f.notes.trim(),
  };
}

export interface Dupe<T> { other: T; why: ('email' | 'phone' | 'name')[] }
/** The contacts that look like the same person: same e-mail (any of theirs), same phone number, or same name. */
export function findDupes<T extends { key: string; fields: ContactFields }>(c: ContactFields, list: T[], selfKey?: string): Dupe<T>[] {
  const emails = new Set([c.email, ...c.otherEmails].map((e) => e.toLowerCase()).filter(Boolean));
  const phones = new Set(c.phones.map((p) => phoneKey(p.number)).filter((k) => k.length >= 7));
  const name = fold(c.name || `${c.firstName} ${c.lastName}`);
  const out: Dupe<T>[] = [];
  for (const o of list) {
    if (o.key === selfKey) continue;
    const why: Dupe<T>['why'] = [];
    if ([o.fields.email, ...o.fields.otherEmails].some((e) => e && emails.has(e.toLowerCase()))) why.push('email');
    if (o.fields.phones.some((p) => phones.has(phoneKey(p.number)))) why.push('phone');
    if (name && name.includes(' ') && fold(o.fields.name || `${o.fields.firstName} ${o.fields.lastName}`) === name) why.push('name');
    if (why.length) out.push({ other: o, why });
  }
  return out;
}

/**
 * Two cards of one person into one. `overwrite`: the new card wins on every field it fills (what it leaves empty keeps the
 * old value, so a photo or notes are not lost by accident). `complete`: the old card wins, the new one only fills its gaps.
 * Phone numbers and e-mail addresses are always combined; notes are put together.
 */
export function mergeFields(old: ContactFields, incoming: ContactFields, mode: 'overwrite' | 'complete'): ContactFields {
  const [win, lose] = mode === 'overwrite' ? [incoming, old] : [old, incoming];
  const pick = (k: keyof ContactFields) => ((win[k] as string) || (lose[k] as string));
  const seen = new Set<string>();
  const phones: ContactPhone[] = [];
  for (const p of [...win.phones, ...lose.phones]) {
    const k = phoneKey(p.number);
    if (k && !seen.has(k)) { seen.add(k); phones.push(p); }
  }
  const email = pick('email');
  const notes = [win.notes, lose.notes].filter(Boolean);
  const address = Object.values(win.homeAddress).some(Boolean) ? win.homeAddress : lose.homeAddress;
  return normalize({
    name: pick('name'), email, phone: '', jobTitle: pick('jobTitle'), company: pick('company'), firstName: pick('firstName'), lastName: pick('lastName'),
    department: pick('department'), phones, otherEmails: [...win.otherEmails, ...lose.otherEmails, old.email, incoming.email].filter((e) => e && e !== email),
    homeAddress: address, linkedinUrl: pick('linkedinUrl'), birthday: pick('birthday'), photo: pick('photo'),
    notes: notes.length === 2 && notes[0] !== notes[1] && !notes[0].includes(notes[1]) ? `${notes[0]}\n\n${notes[1]}` : notes[0] ?? '',
  });
}

/** An image file or a pasted image → square JPEG data URL of 256 px (about 20 kB), centred. */
export async function photoFromBlob(blob: Blob): Promise<string> {
  if (!blob.type.startsWith('image/')) throw new Error('Not an image / Ce n’est pas une image');
  if (blob.size > 15_000_000) throw new Error('Image too big (15 MB max) / Image trop grosse (15 Mo max)');
  const bitmap = await createImageBitmap(blob);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** LinkedIn people search for this person (opened in a new tab: LinkedIn does not let other sites read its photos). */
export function linkedinSearch(f: ContactFields): string {
  const q = [f.firstName || f.name, f.lastName, f.company].filter(Boolean).join(' ');
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}`;
}

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
