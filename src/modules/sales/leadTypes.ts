/** Leads imported from HubSpot (shared by the server and the screen). */
export interface Lead {
  id: string;
  hubspotId: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  mobile: string;
  jobTitle: string;
  company: string;
  companyDomain: string;
  industry: string;
  website: string;
  address: string;
  city: string;
  province: string;
  postalCode: string;
  country: string;
  /** HubSpot lifecycle stage (subscriber, lead, marketingqualifiedlead, opportunity, customer, …). */
  lifecycleStage: string;
  /** HubSpot lead status (NEW, OPEN, IN_PROGRESS, CONNECTED, …). */
  leadStatus: string;
  owner: string;
  source: string;
  deals: number | null;
  lastContacted: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Link to the contact in HubSpot (when HUBSPOT_PORTAL_ID is set). */
  hubspotUrl: string;
}

export interface LeadsStatus {
  enabled: boolean;
  /** Automatic sync every N hours on the server (0 = by the button only). */
  syncHours?: number;
  lastImport: { at: string; count: number; companies: number } | null;
  count: number;
}

export interface LeadsImportResult {
  at: string;
  count: number;
  companies: number;
  seconds: number;
  /** Set when the owner names could not be read (missing scope); the leads are imported anyway. */
  ownersNote: string;
}
