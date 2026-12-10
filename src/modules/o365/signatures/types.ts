/** Email signature manager (Gestion O365). Shared by the screens and the server. */

export type SigIcon = 'none' | 'phone' | 'mobile' | 'mail' | 'web' | 'pin';
export type SigLinkKind = 'none' | 'tel' | 'mailto' | 'url';
export type SigNetwork = 'linkedin' | 'facebook' | 'instagram' | 'x' | 'youtube' | 'web';

export type SigAlign = 'left' | 'center' | 'right';

/** Options every block has. */
export interface SigBlockCommon {
  /** Alignment inside the signature. */
  align?: SigAlign;
  /** Extra space above and below the block, in pixels. */
  space?: number;
  /** Background colour of the block (with a little padding). */
  bg?: string;
}

export type SigBlock = SigBlockCommon &
  (
    | { id: string; type: 'rich'; html: string }
    | { id: string; type: 'text'; text: string; bold?: boolean; italic?: boolean; size?: number; color?: string; uppercase?: boolean }
    | { id: string; type: 'line'; text: string; icon: SigIcon; link: SigLinkKind; bold?: boolean }
    | { id: string; type: 'image'; src: string; width: number; href?: string; alt?: string; from?: string; to?: string; radius?: number }
    | { id: string; type: 'social'; items: { network: SigNetwork; url: string }[] }
    | { id: string; type: 'divider'; color?: string }
    | { id: string; type: 'spacer'; height: number }
    | { id: string; type: 'legal'; text: string }
  );

export type SigBlockType = SigBlock['type'];

export interface SigStyle {
  font: string;
  size: number;
  color: string;
  accent: string;
}

/**
 * Where a placeholder takes its value from.
 *  o365        — the Microsoft 365 directory only (a person with no value there gets nothing).
 *  local       — what the person typed in their Imago profile only.
 *  o365-local  — Microsoft 365, and the Imago profile when Microsoft 365 is empty.
 *  local-o365  — the Imago profile, and Microsoft 365 when the profile is empty.
 */
export type SigSource = 'o365' | 'local' | 'o365-local' | 'local-o365';

export const SIG_SOURCES: { key: SigSource; fr: string; en: string }[] = [
  { key: 'o365', fr: 'Microsoft 365 seulement', en: 'Microsoft 365 only' },
  { key: 'local', fr: 'Profil Imago seulement', en: 'Imago profile only' },
  { key: 'o365-local', fr: 'Microsoft 365, sinon profil Imago', en: 'Microsoft 365, else Imago profile' },
  { key: 'local-o365', fr: 'Profil Imago, sinon Microsoft 365', en: 'Imago profile, else Microsoft 365' },
];

export interface SigDesign {
  /** Default source of every placeholder (Microsoft 365 only when absent). */
  source?: SigSource;
  /** Placeholders that follow another source than the default. */
  fieldSource?: Partial<Record<keyof SigProfile, SigSource>>;
  style: SigStyle;
  /** 1 or 2 columns; the second column is shown to the right of the first. */
  columns: 1 | 2;
  /** Width of the first column in pixels when there are two columns. */
  leftWidth: number;
  left: SigBlock[];
  right: SigBlock[];
  /** Full-width blocks under the columns (banner, legal text). */
  footer: SigBlock[];
  /** Stackable sections. When present they replace columns / left / right / footer. */
  sections?: SigSection[];
}

/** A horizontal band of the signature with 1 to 3 columns; sections stack top to bottom. */
export interface SigSection {
  id: string;
  columns: 1 | 2 | 3;
  /** Widths in pixels of every column but the last (which takes the rest). */
  widths?: number[];
  cols: SigBlock[][];
}

/** A drop place: `sectionId:columnIndex`. */
export type SigSlot = string;

export interface SigTemplate {
  id: string;
  /** Imago tenant record id. */
  tenant: string;
  name: string;
  description: string;
  design: SigDesign;
  /** The e-mail domain this signature belongs to (a tab of the signatures page). Missing: not filed yet. */
  domain?: string;
  createdAt: string;
  updatedAt: string;
}

export type SigTarget =
  | { kind: 'all' }
  | { kind: 'group'; value: string; label: string }
  | { kind: 'user'; value: string; label: string }
  | { kind: 'department'; value: string; label: string }
  /** Everyone whose e-mail address (or sign-in name) ends in @value. */
  | { kind: 'domain'; value: string; label: string };

export type SigApplies = 'new' | 'reply' | 'both';

/** "Give this signature to these people". Rules are checked in order; the first that matches wins. */
export interface SigRule {
  id: string;
  tenant: string;
  templateId: string;
  targets: SigTarget[];
  appliesTo: SigApplies;
  order: number;
  enabled: boolean;
  /** Never applied automatically: the signature is only offered, in the add-in, to the people the rule includes. */
  optional?: boolean;
  /** Only people of this e-mail domain can match, whatever the targets say. Missing: any domain (older rules). */
  domain?: string;
}

export interface SigSettings {
  /** Tenant record id. */
  id: string;
  /** Accept add-in requests that only carry an e-mail address (no Microsoft sign-in). Off by default. */
  allowUnauthenticated: boolean;
}

/** The directory fields a signature can use. */
export interface SigProfile {
  displayName: string;
  givenName: string;
  surname: string;
  jobTitle: string;
  department: string;
  officeLocation: string;
  mail: string;
  mobilePhone: string;
  businessPhone: string;
  companyName: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export const SIG_VARIABLES: { key: keyof SigProfile; fr: string; en: string }[] = [
  { key: 'displayName', fr: 'Nom complet', en: 'Full name' },
  { key: 'givenName', fr: 'Prénom', en: 'First name' },
  { key: 'surname', fr: 'Nom de famille', en: 'Last name' },
  { key: 'jobTitle', fr: 'Titre', en: 'Job title' },
  { key: 'department', fr: 'Département', en: 'Department' },
  { key: 'companyName', fr: 'Entreprise', en: 'Company' },
  { key: 'mail', fr: 'Courriel', en: 'E-mail' },
  { key: 'businessPhone', fr: 'Téléphone', en: 'Phone' },
  { key: 'mobilePhone', fr: 'Cellulaire', en: 'Mobile' },
  { key: 'officeLocation', fr: 'Bureau', en: 'Office' },
  { key: 'street', fr: 'Adresse', en: 'Street' },
  { key: 'city', fr: 'Ville', en: 'City' },
  { key: 'state', fr: 'Province / État', en: 'State / province' },
  { key: 'postalCode', fr: 'Code postal', en: 'Postal code' },
  { key: 'country', fr: 'Pays', en: 'Country' },
];

export const SIG_FONTS = ['Arial', 'Calibri', 'Segoe UI', 'Verdana', 'Tahoma', 'Georgia', 'Times New Roman'];

export const SIG_NETWORKS: { key: SigNetwork; label: string }[] = [
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'x', label: 'X' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'web', label: 'Web' },
];
