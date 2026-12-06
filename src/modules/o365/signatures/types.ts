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

export interface SigDesign {
  style: SigStyle;
  /** 1 or 2 columns; the second column is shown to the right of the first. */
  columns: 1 | 2;
  /** Width of the first column in pixels when there are two columns. */
  leftWidth: number;
  left: SigBlock[];
  right: SigBlock[];
  /** Full-width blocks under the columns (banner, legal text). */
  footer: SigBlock[];
}

export type SigSlot = 'left' | 'right' | 'footer';

export interface SigTemplate {
  id: string;
  /** Imago tenant record id. */
  tenant: string;
  name: string;
  description: string;
  design: SigDesign;
  createdAt: string;
  updatedAt: string;
}

export type SigTarget =
  | { kind: 'all' }
  | { kind: 'group'; value: string; label: string }
  | { kind: 'user'; value: string; label: string }
  | { kind: 'department'; value: string; label: string };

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
