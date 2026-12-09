/**
 * Calls to the punch card API (server/punch/app.ts), always under /pointage/punch-api:
 *  - online, Imago serves it itself (https://<Imago>/pointage);
 *  - in development, the local punch server (npm run pointage), reached through the Vite proxy (/pointage).
 */
import type { StandardShift } from './engine.ts';
import type { Agency, Department, JobTitle, OutboxMessage, Presence, PunchEmployee, PunchEvent, PunchKind, PunchSettings, WeekSchedule, WeekSummary } from './types.ts';

export class PunchApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const PUNCH_API = '/pointage/punch-api';

/**
 * Key of the tablet kiosk: in its link (?borne=…), kept in the URL so « Sur l'écran d'accueil » keeps it,
 * and saved on the tablet in case the page is reopened without it.
 */
export function kioskKey(): string {
  const fromUrl = new URLSearchParams(window.location.search).get('borne');
  try {
    if (fromUrl) localStorage.setItem('pointage:borne', fromUrl);
    return fromUrl ?? localStorage.getItem('pointage:borne') ?? '';
  } catch {
    return fromUrl ?? '';
  }
}

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  const headers: Record<string, string> = { 'X-Imago': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (path.startsWith('/kiosk/')) headers['X-Kiosk-Key'] = kioskKey();
  try {
    res = await fetch(PUNCH_API + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  } catch {
    throw new PunchApiError(0, 'Serveur de pointage injoignable');
  }
  const json = (res.headers.get('Content-Type') ?? '').includes('application/json');
  if (!res.ok || !json) {
    let msg =
      res.status === 502 || res.status === 504 || (res.ok && !json)
        ? 'Le serveur de pointage ne répond pas (en local : lancez npm run pointage)'
        : res.status === 401 && !path.startsWith('/kiosk/')
          ? 'Session Imago expirée : reconnectez-vous'
          : res.statusText;
    if (json) {
      try {
        msg = ((await res.json()) as { error?: string }).error ?? msg;
      } catch {
        /* no JSON body */
      }
    }
    throw new PunchApiError(res.status, msg);
  }
  return (await res.json()) as T;
}

/* ---------- kiosk ---------- */

export interface KioskView {
  employee: { id: string; firstName: string; agency: Agency | null; jobTitle: JobTitle | null };
  /** Department of the shift going on (chosen at the entry); null when not in. */
  department: Department | null;
  /** Department of the last entry, shown first when choosing again. */
  lastDepartment: Department | null;
  /** Agency or job title missing: asked once on the tablet. */
  needsProfile: boolean;
  summary: WeekSummary;
  /** This week's 30 h question (sent once 30 h are reached), with the answer if given. */
  question: { mailId: string; answer: 'yes' | 'no' | null; justification: string | null } | null;
  /** Photo checks are on but the admin has not taken this employee's reference face yet. */
  needsReference: boolean;
}

export const kioskApi = {
  now: () => call<{ now: string; photoCheck: boolean; shift: StandardShift | null }>('/kiosk/now'),
  profile: (body: { code: string; agency: Agency; jobTitle: JobTitle }) => call<KioskView>('/kiosk/profile', 'POST', body),
  identify: (code: string) => call<KioskView & { reference: number[] | null; photoCheck: boolean }>('/kiosk/identify', 'POST', { code }),
  punch: (body: { code: string; kind: PunchKind; department?: Department; descriptor?: number[]; photo?: string; faceStatus?: string }) =>
    call<KioskView & { event: PunchEvent }>('/kiosk/punch', 'POST', body),
  answer: (body: { code: string; mailId: string; answer: 'yes' | 'no'; justification: string }) => call<KioskView>('/kiosk/answer', 'POST', body),
  /** New employee signing up alone on the tablet. */
  register: (body: { name: string; phoneLast4: string; phone: string; email: string; agency: Agency; jobTitle: JobTitle; descriptor?: number[]; photo?: string }) =>
    call<KioskView & { reference: number[] | null; photoCheck: boolean }>('/kiosk/register', 'POST', body),
};

/* ---------- admin ---------- */

export interface AdminState {
  now: string;
  weekStart: string;
  settings: PunchSettings;
  mail: { enabled: boolean; user: string };
  /** Kiosk links: online, the one link to open on the tablet (it carries the kiosk key); locally, the LAN addresses. */
  kioskUrls: string[];
  /** Served online by Imago (true) or by the local punch server (false). */
  online: boolean;
  /** Face setup page for an employee (add &e=<id>): used online, where Imago's own pages block the camera. */
  faceSetupUrl: string;
  /** Protected live follow-up link for the administrator. */
  followUpLink: string;
  employees: PunchEmployee[];
  summaries: Record<string, WeekSummary>;
  events: PunchEvent[];
  mails: OutboxMessage[];
}

export interface EmployeeInput {
  name: string;
  phoneLast4: string;
  phone: string;
  email: string;
  role: string;
  agency: Agency | null;
  jobTitle: JobTitle | null;
  schedule: WeekSchedule;
  active: boolean;
}

export const adminApi = {
  state: (week = 0) => call<AdminState>(`/admin/state?week=${week}`),
  createEmployee: (e: EmployeeInput) => call<PunchEmployee>('/admin/employees', 'POST', e),
  updateEmployee: (id: string, e: EmployeeInput) => call<PunchEmployee>(`/admin/employees/${id}`, 'PUT', e),
  deleteEmployee: (id: string) => call<{ ok: true }>(`/admin/employees/${id}`, 'DELETE'),
  approve: (id: string) => call<{ ok: true }>(`/admin/employees/${id}/approve`, 'POST'),
  setFace: (id: string, descriptor: number[], photo: string) => call<{ ok: true }>(`/admin/employees/${id}/face`, 'POST', { descriptor, photo }),
  resetFace: (id: string) => call<{ ok: true }>(`/admin/employees/${id}/reset-face`, 'POST'),
  addEvent: (e: { employeeId: string; at: string; kind: PunchKind; note: string }) => call<PunchEvent>('/admin/events', 'POST', e),
  updateEvent: (id: string, e: { at: string; kind: PunchKind; note: string }) => call<{ ok: true }>(`/admin/events/${id}`, 'PUT', e),
  deleteEvent: (id: string) => call<{ ok: true }>(`/admin/events/${id}`, 'DELETE'),
  saveSettings: (s: Partial<Pick<PunchSettings, 'directorEmail' | 'photoCheck' | 'digestHours'>>) => call<PunchSettings>('/admin/settings', 'PUT', s),
  resendMail: (id: string) => call<OutboxMessage>(`/admin/mails/${id}/resend`, 'POST'),
  sendDigest: () => call<{ ok: true }>('/admin/digest', 'POST'),
  renewKey: () => call<{ followUpLink: string }>('/admin/renew-key', 'POST'),
  renewKioskKey: () => call<{ kioskUrls: string[] }>('/admin/renew-kiosk-key', 'POST'),
};

/** iPad profile (.mobileconfig) with the kiosk icon; saved by the browser as a file. */
export async function downloadIpadProfile(removalPassword: string): Promise<void> {
  const res = await fetch(PUNCH_API + '/admin/ipad-profile', {
    method: 'POST',
    headers: { 'X-Imago': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ removalPassword }),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* no JSON body */
    }
    throw new PunchApiError(res.status, msg);
  }
  const url = URL.createObjectURL(new Blob([await res.blob()], { type: 'application/x-apple-aspen-config' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Pointage-Pubco.mobileconfig';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/* ---------- labels ---------- */

const pad = (n: number) => String(n).padStart(2, '0');
export const clockOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const clockSecondsOf = (d: Date) => `${clockOf(d)}:${pad(d.getSeconds())}`;

export const KIND_LABEL: Record<PunchKind, string> = { in: 'Entrée', pause_start: 'Pause', pause_end: 'Fin de pause', out: 'Sortie' };
export const STATUS_LABEL = { off: 'Hors poste', working: 'Au travail', pause: 'En pause' } as const;

/** Today's presence, as shown to the administrator: « Présent », « En attente », « Absent »… */
export function presenceLabel(p: Presence): { text: string; detail: string } {
  switch (p.state) {
    case 'present':
      return { text: 'Présent', detail: p.arrivedAt ? `arrivé à ${p.arrivedAt}` : 'depuis hier' };
    case 'expected':
      return { text: 'Prévu', detail: `à ${p.plannedAt}` };
    case 'waiting':
      return { text: 'En attente', detail: `prévu à ${p.plannedAt}` };
    case 'absent':
      return { text: 'Absent', detail: `prévu à ${p.plannedAt}` };
    default:
      return { text: '—', detail: 'pas prévu aujourd’hui' };
  }
}
export const IDENTITY_LABEL = {
  verified: 'Visage confirmé',
  enrolled: 'Photo d’identité prise',
  mismatch: 'Visage non reconnu',
  no_camera: 'Sans photo',
  no_reference: 'Pas de visage de référence',
  off: 'Sans vérification',
} as const;
