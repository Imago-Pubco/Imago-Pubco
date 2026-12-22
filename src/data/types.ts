export type Lang = 'fr' | 'en';
export type ThemeMode = 'light' | 'dark';

export interface UserPrefs {
  theme?: ThemeMode;
  lang?: Lang;
  sidebarCollapsed?: boolean;
  /** Personal dashboard layout. Absent = use the organisation default. */
  dashboard?: DashboardItem[];
  /** "Ma journée" is added to layouts saved before it existed, unless the person hid it. */
  myDayHidden?: boolean;
  /** Dashboard banner: the month (1–12) this person chose; absent = automatic, the current month. */
  bannerMonth?: number;
  /** Personal order of sidebar modules (module ids). */
  menuOrder?: string[];
  /** Personal notes widget. */
  notes?: string;
}

export interface DashboardItem {
  id: string;
  size: 1 | 2;
}

export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string;
  passwordHash: string;
  salt: string;
  groupIds: string[];
  /** Rights given to this person directly, on top of their groups (Administration → Groupes d'accès → Droits individuels). */
  permissions?: string[];
  /** Limits the Microsoft 365 rights (users, signatures) to people and signatures of these e-mail domains. Empty or missing: no limit. */
  o365Domains?: string[];
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
  prefs?: UserPrefs;
  /** Profile picture: a small square image as a data URL (data:image/jpeg|png|webp;base64,…), set by the person or an admin. */
  photo?: string;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  /** Permission keys. `*` grants everything. */
  permissions: string[];
  /** System groups can't be deleted. */
  system?: boolean;
  color?: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  userId: string;
  action: string;
  detail: string;
  /** Client address, recorded server-side. */
  ip?: string;
  /** 'ui' = written by the browser (declared, not proven); absent = written by the server itself. */
  via?: 'ui';
}
