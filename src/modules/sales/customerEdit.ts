/**
 * The Business Central customer fields that can be changed from Imago (Ventes → Clients → card → Modifier), shared by the
 * screen and the server. Anything not listed here can never be sent, whatever the browser asks: the "Blocked" status,
 * balances, posting groups and ids are deliberately absent.
 */
import { z } from 'zod';

export const CUSTOMER_EDIT_FIELDS = [
  { key: 'displayName', label: { fr: 'Nom', en: 'Name' }, max: 100, required: true },
  { key: 'addressLine1', label: { fr: 'Adresse', en: 'Address' }, max: 100 },
  { key: 'addressLine2', label: { fr: 'Adresse (suite)', en: 'Address 2' }, max: 50 },
  { key: 'city', label: { fr: 'Ville', en: 'City' }, max: 30 },
  { key: 'state', label: { fr: 'Province / État', en: 'Province / State' }, max: 30 },
  { key: 'postalCode', label: { fr: 'Code postal', en: 'Postal code' }, max: 20 },
  { key: 'country', label: { fr: 'Pays (code à 2 lettres)', en: 'Country (2-letter code)' }, max: 10 },
  { key: 'phoneNumber', label: { fr: 'Téléphone', en: 'Phone' }, max: 30 },
  { key: 'email', label: { fr: 'Courriel', en: 'E-mail' }, max: 80 },
  { key: 'website', label: { fr: 'Site web', en: 'Website' }, max: 80 },
  { key: 'salespersonCode', label: { fr: 'Code du représentant', en: 'Salesperson code' }, max: 20 },
  { key: 'creditLimit', label: { fr: 'Limite de crédit', en: 'Credit limit' }, number: true },
] as const;

export type CustomerEditKey = (typeof CUSTOMER_EDIT_FIELDS)[number]['key'];
export type CustomerEdit = Partial<Record<CustomerEditKey, string | number>>;

/** What the server accepts: only the listed fields, with BC's lengths; nothing else gets through. */
export const CustomerEditSchema = z
  .object({
    displayName: z.string().trim().min(1).max(100),
    addressLine1: z.string().max(100),
    addressLine2: z.string().max(50),
    city: z.string().max(30),
    state: z.string().max(30),
    postalCode: z.string().max(20),
    country: z.string().max(10),
    phoneNumber: z.string().max(30),
    email: z.union([z.literal(''), z.string().email().max(80)]),
    website: z.string().max(80),
    salespersonCode: z.string().max(20),
    creditLimit: z.number().min(0).max(1e12),
  })
  .partial()
  .strict();

/** One field that would change in BC. */
export interface CustomerFieldChange {
  key: CustomerEditKey;
  from: string;
  to: string;
}

export interface CustomerPushPreview {
  number: string;
  name: string;
  environment: string;
  changes: CustomerFieldChange[];
  /** Writing is switched on for this server (BC_WRITE_ENABLED=true). */
  writeEnabled: boolean;
}

export interface CustomerPushResult extends CustomerPushPreview {
  ok: boolean;
  error?: string;
}
