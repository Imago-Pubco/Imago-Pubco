import { useEffect, useState } from 'react';
import { getCustomer, listCustomers } from '@/modules/sales/customers';
import type { CustomerCard, CustomerRow, Rec } from '@/modules/sales/customerTypes';
import { estClients } from './stores';
import type { EstClient, EstContact } from './types';

/**
 * Business Central customers inside the estimating screens (read only): the quote's "Vendu à" search finds them,
 * and picking one saves it as an Imago client (address, contacts, terms) so the quote and the production file read it from there.
 */

const str = (v: unknown) => (v == null ? '' : String(v).trim());

/** A BC customer as an Imago client. A client already saved for this BC number keeps its id and its own contacts. */
export function mergeBcClient(existing: EstClient | undefined, row: Pick<CustomerRow, 'number' | 'name'> & Partial<CustomerRow>, card: CustomerCard | null): EstClient {
  const std: Rec = card?.standard.data ?? {};
  const name = str(std.displayName) || row.name;
  const bcContacts: EstContact[] = (card?.contacts.data ?? [])
    .filter((c) => str(c.type).toLowerCase() !== 'company' && str(c.displayName))
    .map((c) => ({ id: `bc-${row.number}-${str(c.number) || str(c.displayName)}`, name: str(c.displayName), email: str(c.email) || undefined, phone: str(c.phoneNumber) || undefined, role: str(c.jobTitle) || undefined }));
  const kept = (existing?.contacts ?? []).filter((c) => !c.id.startsWith(`bc-${row.number}-`) && !bcContacts.some((b) => b.name.toLowerCase() === c.name.toLowerCase()));
  const street = [str(std.addressLine1), str(std.addressLine2)].filter(Boolean).join(', ');
  return {
    syncDynamics: 'synced',
    createdAt: new Date().toISOString(),
    ...existing,
    id: existing?.id ?? `bc-${row.number}`,
    name,
    contacts: [...bcContacts, ...kept],
    street: street || existing?.street,
    city: str(std.city) || row.city || existing?.city,
    province: str(std.state) || row.province || existing?.province,
    postalCode: str(std.postalCode) || existing?.postalCode,
    country: str(std.country) || row.country || existing?.country,
    businessNo: str(std.taxRegistrationNumber) || existing?.businessNo,
    dynamicsNo: row.number,
    phone: str(std.phoneNumber) || row.phone || existing?.phone,
    email: str(std.email) || row.email || existing?.email,
    paymentTerms: str(card?.paymentTerms.data?.displayName) || existing?.paymentTerms,
    currency: str(card?.currency.data?.code) || str(std.currencyCode) || row.currency || existing?.currency,
    salesperson: str(std.salespersonCode) || row.salesperson || existing?.salesperson,
    bcSyncedAt: new Date().toISOString(),
  };
}

/** Reads the BC card and saves (or refreshes) the Imago client for that number. A failed card read still saves what the list gave. */
export async function importBcClient(row: Pick<CustomerRow, 'number' | 'name'> & Partial<CustomerRow>, clients: EstClient[]): Promise<EstClient> {
  let card: CustomerCard | null = null;
  try {
    card = await getCustomer(row.number);
  } catch {
    card = null;
  }
  const existing = clients.find((c) => c.dynamicsNo === row.number) ?? clients.find((c) => !c.dynamicsNo && !c.archived && c.name.trim().toLowerCase() === row.name.trim().toLowerCase());
  const next = mergeBcClient(existing, row, card);
  if (existing) await estClients.update(next.id, next);
  else await estClients.insert(next);
  return next;
}

/** BC customers matching what is typed (name or number), without the ones already saved as clients. Starts at 2 characters. */
export function useBcCustomerSearch(query: string, enabled: boolean, clients: EstClient[]) {
  const [state, setState] = useState<{ rows: CustomerRow[]; loading: boolean; failed: boolean }>({ rows: [], loading: false, failed: false });
  const q = query.trim();
  useEffect(() => {
    if (!enabled || q.length < 2) {
      setState({ rows: [], loading: false, failed: false });
      return;
    }
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    const timer = window.setTimeout(() => {
      listCustomers(q)
        .then((r) => live && setState({ rows: r.rows, loading: false, failed: false }))
        .catch(() => live && setState({ rows: [], loading: false, failed: true }));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [q, enabled]);
  const saved = new Set(clients.map((c) => c.dynamicsNo).filter(Boolean));
  return { ...state, rows: state.rows.filter((r) => !saved.has(r.number)).slice(0, 8) };
}
