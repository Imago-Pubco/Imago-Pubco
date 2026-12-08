/** The signature values a person types in their own Imago profile ("local" placeholders). Server in production, this browser in the demo. */
import { API_MODE, api } from '@/data/db';
import type { SigProfile } from './types';

export interface MyProfile {
  email: string;
  local: Partial<SigProfile>;
  /** What Microsoft 365 holds for the same e-mail address; null when the address is not found there. */
  o365: SigProfile | null;
  tenant: string | null;
}

const KEY = 'imago:sigLocal';
const read = (): Record<string, Partial<SigProfile>> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};

const mailKey = (s: string) => s.trim().toLowerCase();

export async function loadMyProfile(email: string): Promise<MyProfile> {
  if (API_MODE) return api<MyProfile>('/me/sig-profile');
  return { email, local: read()[mailKey(email)] ?? {}, o365: null, tenant: null };
}

export async function saveMyProfile(email: string, fields: Partial<SigProfile>): Promise<void> {
  if (API_MODE) {
    await api('/me/sig-profile', { method: 'PUT', body: fields });
    return;
  }
  localStorage.setItem(KEY, JSON.stringify({ ...read(), [mailKey(email)]: fields }));
}

/** Every person's local values by e-mail address (for the template editor's preview). */
export async function loadAllLocal(): Promise<Record<string, Partial<SigProfile>>> {
  if (API_MODE) return api<Record<string, Partial<SigProfile>>>('/o365/signatures/local').catch(() => ({}));
  return read();
}
