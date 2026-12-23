/**
 * Server configuration, read once from environment variables (`.env` in Docker Compose).
 * See `.env.example` for every variable and its meaning.
 */

import { parseTimes } from '../src/modules/registre/schedule.ts';

function str(name: string, fallback = ''): string {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v.trim();
}
function int(name: string, fallback: number): number {
  const v = Number(str(name));
  return Number.isFinite(v) && v > 0 ? v : fallback;
}
function bool(name: string, fallback: boolean): boolean {
  const v = str(name).toLowerCase();
  if (!v) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v);
}

const anthropicKey = str('ANTHROPIC_API_KEY');
const geminiKey = str('GEMINI_API_KEY');
const openaiKey = str('OPENAI_API_KEY');
/** AI_PROVIDER wins; otherwise whichever key is present (Anthropic, then OpenAI, then Gemini). */
const aiProvider = (str('AI_PROVIDER').toLowerCase() || (anthropicKey ? 'anthropic' : openaiKey ? 'openai' : geminiKey ? 'gemini' : '')) as 'anthropic' | 'openai' | 'gemini' | '';

const msTenant = str('MS_TENANT_ID');
const msClientId = str('MS_CLIENT_ID');
const msClientSecret = str('MS_CLIENT_SECRET');

const smtpHost = str('SMTP_HOST');
const smtpPort = int('SMTP_PORT', 587);
const smtpFrom = str('SMTP_FROM');

function personalMail() {
  const mode = str('M365_MODE', 'off').toLowerCase();
  const tenantId = str('M365_TENANT_ID', msTenant), clientId = str('M365_CLIENT_ID'), clientSecret = str('M365_CLIENT_SECRET');
  // Another address than Microsoft's is accepted only on this computer: the tests bring their own imitation.
  const local = (name: string, fallback: string) => { const v = str(name); return /^http:\/\/localhost:\d+(\/|$)/.test(v) && process.env.NODE_ENV !== 'production' ? v.replace(/\/+$/, '') : fallback; };
  // `app`: the Entra application already used for the shared mailboxes (MS_*) reads the own mailbox of the people listed in M365_APP_USERS, with no sign-in step.
  const appUsers = str('M365_APP_USERS').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const out = { mode: 'off' as 'off' | 'demo' | 'live' | 'app', appUsers, tenantId, clientId, clientSecret, authority: local('M365_AUTHORITY', 'https://login.microsoftonline.com'), graph: local('M365_GRAPH', 'https://graph.microsoft.com/v1.0') };
  if (mode === 'demo') {
    if (process.env.NODE_ENV === 'production') console.warn('[m365] M365_MODE=demo is refused in production: the personal mailboxes stay off');
    else out.mode = 'demo';
  }
  if (mode === 'app') {
    const missing = [['MS_TENANT_ID', msTenant], ['MS_CLIENT_ID', msClientId], ['MS_CLIENT_SECRET', msClientSecret], ['M365_APP_USERS (the e-mail address of each person allowed)', appUsers.length]].filter(([, ok]) => !ok).map(([k]) => k);
    if (missing.length) console.warn(`[m365] the personal mailboxes stay off, missing: ${missing.join(', ')}`);
    else out.mode = 'app';
  }
  if (mode === 'live') {
    const missing = [['M365_TENANT_ID (the GUID)', /^[0-9a-f-]{36}$/i.test(tenantId)], ['M365_CLIENT_ID', clientId], ['M365_CLIENT_SECRET', clientSecret], ['APP_URL', str('APP_URL')], ['SETTINGS_KEY', str('SETTINGS_KEY')]].filter(([, ok]) => !ok).map(([k]) => k);
    if (missing.length) console.warn(`[m365] the personal mailboxes stay off, missing: ${missing.join(', ')}`);
    else out.mode = 'live';
  }
  return out;
}

export const config = {
  port: int('PORT', 8080),
  /** Public address of the portal, used in the links of e-mails (falls back to the address the request came to). */
  appUrl: str('APP_URL').replace(/\/+$/, ''),
  /** Outgoing e-mail (welcome message, password reset...). */
  smtp: {
    host: smtpHost,
    port: smtpPort,
    /** true = TLS from the start (port 465); false = STARTTLS when the server offers it (port 587). */
    secure: bool('SMTP_SECURE', smtpPort === 465),
    user: str('SMTP_USER'),
    password: str('SMTP_PASSWORD'),
    from: smtpFrom,
    fromName: str('SMTP_FROM_NAME', 'Pubco Hub'),
    enabled: !!(smtpHost && smtpFrom),
  },
  /** Express `trust proxy` setting, so client IPs are read from X-Forwarded-For behind a reverse proxy. */
  trustProxy: str('TRUST_PROXY', 'loopback, linklocal, uniquelocal'),
  /** Set to false only when the site is served over plain HTTP (not recommended). */
  cookieSecure: bool('COOKIE_SECURE', true),
  sessionHours: int('SESSION_HOURS', 12),

  /** First administrator, created only when the database has no users yet. */
  admin: {
    username: str('ADMIN_USERNAME', 'admin').toLowerCase(),
    password: str('ADMIN_PASSWORD'),
    email: str('ADMIN_EMAIL'),
    displayName: str('ADMIN_DISPLAY_NAME', 'Administrateur'),
  },

  /** Microsoft Entra ID app registration (client credentials) used for Business Central and Graph. */
  ms: { tenantId: msTenant, clientId: msClientId, clientSecret: msClientSecret },

  bc: {
    enabled: !!(msTenant && msClientId && msClientSecret && str('BC_COMPANY_ID')),
    environment: str('BC_ENVIRONMENT', 'Production'),
    /** Writes to BC are off unless BC_WRITE_ENABLED=true; even then they only happen from the "Push to BC" buttons (see bcPush.ts). */
    writeEnabled: str('BC_WRITE_ENABLED', 'false').toLowerCase() === 'true',
    readOnly: str('BC_WRITE_ENABLED', 'false').toLowerCase() !== 'true',
    companyId: str('BC_COMPANY_ID'),
    /** `draft` creates the purchase invoice in BC for review; `post` also posts it. */
    postMode: str('BC_POST_MODE', 'draft') === 'post' ? ('post' as const) : ('draft' as const),
    /** Currency code BC uses for local-currency documents (BC returns an empty code for LCY). */
    localCurrency: str('BC_LOCAL_CURRENCY', 'CAD'),
    /** Automatic refresh of the local copy of BC data, in minutes (0 = only when someone clicks Sync). */
    syncMinutes: Number(str('BC_SYNC_MINUTES', '0')) || 0,
    /**
     * Customers tab (Ventes → Clients): strictly read-only. A dedicated Entra app registration is strongly advised, whose
     * Business Central user only holds read permission sets (the main MS_* app can create purchase invoices, so it can write).
     * Without BC_CUSTOMERS_CLIENT_ID the main app is used, and the screen says so.
     */
    /** Item List page (31) published as a web service: gives what the API does not (reorder point, supplier, quantities on orders). Optional. */
    odataItemList: str('BC_ODATA_ITEM_LIST'),
    customers: {
      clientId: str('BC_CUSTOMERS_CLIENT_ID'),
      clientSecret: str('BC_CUSTOMERS_CLIENT_SECRET'),
      /** Names of web services published in BC (page 21 Customer Card, 300 Ship-to Address list, 5052 Contact list...). Optional. */
      /** Customer List page (22): gives the same columns as the BC list (centre, location, contact, overdue, sales, payments). */
      odataList: str('BC_ODATA_CUSTOMER_LIST'),
      odataCard: str('BC_ODATA_CUSTOMER_CARD'),
      odataShipTo: str('BC_ODATA_SHIPTO'),
      odataContacts: str('BC_ODATA_CONTACTS'),
      /** Sales Order page (42): Your Reference and Due Date, which the standard API does not give. */
      odataSalesOrder: str('BC_ODATA_SALES_ORDER'),
    },
  },

  graph: {
    enabled: !!(msTenant && msClientId && msClientSecret && str('GRAPH_MAILBOX')),
    mailbox: str('GRAPH_MAILBOX'),
    folder: str('GRAPH_FOLDER', 'inbox'),
    /** Mark imported messages as read in Outlook (needs Mail.ReadWrite instead of Mail.Read). */
    markRead: bool('GRAPH_MARK_READ', false),
    /** How far back the first sync looks, in days. */
    lookbackDays: int('GRAPH_LOOKBACK_DAYS', 30),
    /** Automatic sync interval in minutes (0 = only when someone clicks "Sync"). */
    syncMinutes: Number(str('GRAPH_SYNC_MINUTES', '0')) || 0,
    /** Sales intake mailbox (customer requests), same Entra app. */
    salesMailbox: str('GRAPH_SALES_MAILBOX'),
    salesFolder: str('GRAPH_SALES_FOLDER', 'inbox'),
    /** Automatic sales sync interval in minutes (0 = only when someone clicks "Sync"). */
    salesSyncMinutes: Number(str('GRAPH_SALES_SYNC_MINUTES', '0')) || 0,
    salesEnabled: !!(msTenant && msClientId && msClientSecret && str('GRAPH_SALES_MAILBOX')),
    /** Registre Expéditions: mailbox the scanner sends the annotated L slips to (shipping@pubco.ca), same Entra app. */
    shippingMailbox: str('GRAPH_SHIPPING_MAILBOX'),
    shippingFolder: str('GRAPH_SHIPPING_FOLDER', 'inbox'),
    /** Automatic check of the shipping mailbox, in minutes (0 = only when someone clicks "Lire la boîte"). */
    shippingSyncMinutes: Number(str('GRAPH_SHIPPING_SYNC_MINUTES', '15')) || 0,
    shippingEnabled: !!(msTenant && msClientId && msClientSecret && str('GRAPH_SHIPPING_MAILBOX')),
  },

  /**
   * Personal workspace (My inbox, My calendar): each person's own mailbox, read with their consent (delegated permissions).
   * off = nothing; demo = fictitious mailboxes, for development only; live = Microsoft, once its administrator has agreed.
   */
  m365: personalMail(),

  /**
   * Microsoft 365 management (module "Gestion O365"): a multi-tenant app registration
   * consented in each managed tenant. Falls back to the MS_* app when not set.
   */
  o365: {
    clientId: str('O365_CLIENT_ID', msClientId),
    clientSecret: str('O365_CLIENT_SECRET', str('O365_CLIENT_ID') ? '' : msClientSecret),
    get enabled() {
      return !!(this.clientId && this.clientSecret);
    },
  },

  /** UPS Track API (Registre Expéditions): an app made on developer.ups.com with the Tracking product. */
  ups: {
    clientId: str('UPS_CLIENT_ID'),
    clientSecret: str('UPS_CLIENT_SECRET'),
    /** Pubco's UPS account (shipper) number, sent as x-merchant-id. */
    accountNumber: str('UPS_ACCOUNT_NUMBER'),
    /** test = UPS's test site (wwwcie.ups.com); production = the real one (onlinetools.ups.com). */
    environment: str('UPS_ENVIRONMENT', 'production').toLowerCase() === 'test' ? ('test' as const) : ('production' as const),
    /**
     * Times of day (24 h, APP_TIMEZONE: Montreal by default) when packages not yet delivered are checked, for every
     * connected carrier. "off" = only when someone clicks Refresh.
     */
    syncTimes: parseTimes(str('TRACKING_SYNC_TIMES', '01:00,13:00')),
    timeZone: str('APP_TIMEZONE', 'America/Toronto'),
    get enabled() {
      return !!(this.clientId && this.clientSecret);
    },
  },

  /** FedEx Track API (Registre Expéditions): a project on developer.fedex.com with the Track API. Also used for FedEx Freight. */
  fedex: {
    clientId: str('FEDEX_CLIENT_ID'),
    clientSecret: str('FEDEX_CLIENT_SECRET'),
    /** test = FedEx's sandbox (apis-sandbox.fedex.com); production = apis.fedex.com. */
    environment: str('FEDEX_ENVIRONMENT', 'production').toLowerCase() === 'test' ? ('test' as const) : ('production' as const),
    get enabled() {
      return !!(this.clientId && this.clientSecret);
    },
  },

  /** Canpar tracking web service (SOAP, no key needed). Off until CANPAR_TRACKING=true. */
  canpar: {
    enabled: /^(1|true|yes|oui)$/i.test(str('CANPAR_TRACKING', '')),
    endpoint: str('CANPAR_ENDPOINT', 'https://canship.canpar.com/canshipws/services/CanparAddonsService'),
  },

  /**
   * HubSpot (Ventes → Leads): a private app token with read scopes only. Imago never writes to HubSpot.
   * HUBSPOT_PORTAL_ID (optional) adds an "Open in HubSpot" link to each lead.
   */
  hubspot: {
    /** From .env; replaced at run time by the key saved in Administration › Système, when there is one (server/hubspot.ts). */
    token: str('HUBSPOT_TOKEN'),
    portalId: str('HUBSPOT_PORTAL_ID'),
    get enabled() {
      return !!this.token;
    },
    /** Automatic copy of the HubSpot contacts into Imago every N hours (0 = only by the button). */
    syncHours: Number.isFinite(Number(str('HUBSPOT_SYNC_HOURS', '6'))) ? Math.max(0, Number(str('HUBSPOT_SYNC_HOURS', '6'))) : 6,
  },

  ai: {
    provider: aiProvider,
    enabled: aiProvider === 'anthropic' ? !!anthropicKey : aiProvider === 'openai' ? !!openaiKey : aiProvider === 'gemini' ? !!geminiKey : false,
    model: aiProvider === 'gemini' ? str('GEMINI_MODEL', 'gemini-flash-latest') : aiProvider === 'openai' ? str('OPENAI_MODEL', 'gpt-4.1') : str('ANTHROPIC_MODEL', 'claude-opus-5-5'),
    geminiKey,
    openaiKey,
    openaiBaseUrl: str('OPENAI_BASE_URL', 'https://api.openai.com/v1').replace(/\/+$/, ''),
    /** Speech-to-text for the dictaphone of the product generator. Needs OPENAI_API_KEY, whichever provider reads the documents. */
    transcribeModel: str('OPENAI_TRANSCRIBE_MODEL', 'gpt-4o-transcribe'),
  },
};

export type Config = typeof config;
