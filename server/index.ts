/**
 * Imago production server: serves the built front end (dist/) and the /api routes,
 * backed by PostgreSQL. Run with `node server/index.ts` (Node 24 runs TypeScript directly).
 */
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { apiRouter } from './api.ts';
import { startSalesMailboxTimer } from './sales.ts';
import { startActivities } from './activities.ts';
import { startReminders } from './notices.ts';
import { startNcReminders } from './nonconformity.ts';
import { startRules } from './taskRules.ts';
import { snapshotPipeline } from './opportunities.ts';
import { loadHubspotKey, startHubspotTimer } from './hubspot.ts';
import { loadSession, purgeExpiredSessions } from './auth.ts';
import { syncBc } from './pipeline.ts';
import { runAutomation } from './automation.ts';
import { ensureMailTemplates } from './mail.ts';
import { config } from './config.ts';
import { migrate, pool } from './db.ts';
import { broadcast } from './events.ts';
import { syncMailbox } from './mailbox.ts';
import { initialise } from './seed.ts';
import { warmOrders } from './bcCustomers.ts';
import { serveCommands, serveManifest, serveSignatureImage, sigCors } from './signatures.ts';
import { configurePunch, punchApp, startPunch } from './punch/app.ts';
import { connectedCarriers, startTrackingTimer } from './tracking.ts';
import { startShippingMailboxTimer } from './registreScan.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '../dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

// Content Security Policy for the pages (not the API): scripts only from this site, no plugins, no framing by others.
// Styles keep 'unsafe-inline' because the interface sets inline style attributes; Google Fonts is the only outside source.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-src 'self' https://portail.akab.ca https://akab.ca",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

// The Outlook add-in pages run inside Outlook (web or desktop): they load Microsoft's Office.js and may be framed by Outlook.
const ADDIN_CSP = [
  "default-src 'self'",
  "script-src 'self' https://appsforoffice.microsoft.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self' https://*.office.com https://*.office365.com https://*.outlook.com https://*.microsoft.com https://*.cloud.microsoft https://*.officeapps.live.com",
].join('; ');

app.use((req, res, next) => {
  const addin = req.path.startsWith('/addin/');
  if (addin) res.setHeader('Content-Security-Policy', ADDIN_CSP);
  else if (!req.path.startsWith('/api')) res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!addin) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Camera: Imago's own pages only (photos in Prod Floor and nonconformities); the browser still asks each person.
  res.setHeader('Permissions-Policy', `camera=(${addin ? '' : 'self'}), microphone=(), geolocation=()`);
  if (config.cookieSecure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});

app.use('/api/sig', sigCors);
app.use(loadSession);
// API answers are compressed (gzip) when the browser accepts it: the orders and customer lists from Business Central
// are large JSON, often several times smaller compressed. Small answers go as they are.
app.use('/api', (req, res, next) => {
  if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) return next();
  const json = res.json.bind(res);
  res.json = ((body: unknown) => {
    const text = JSON.stringify(body);
    if (text === undefined || text.length < 4096 || res.headersSent) return json(body);
    zlib.gzip(text, { level: 6 }, (err, buf) => {
      if (err) { res.type('application/json').send(text); return; }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.end(buf);
    });
    return res;
  }) as typeof res.json;
  next();
});
app.use('/api', apiRouter());

// Punch card (Système 1): the iPad kiosk and its API under /pointage. The kiosk opens with its own link (key in
// ?borne=…), with no Imago account; the admin API needs an Imago session with the Punch card right.
configurePunch({
  online: true,
  publicUrl: () => `${config.appUrl}/pointage`,
  kioskUrls: (key) => [`${config.appUrl}/pointage/?borne=${key}`],
  adminAllowed: (req) => !!req.auth?.can('dev.punchcard'),
});
app.use(
  '/pointage',
  (_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()'); // the kiosk's photo check
    next();
  },
  punchApp,
);

// Outlook add-in: the manifest is generated (it carries this server's address); the add-in's own files are in public/addin.
app.get('/addin/manifest.xml', serveManifest);
app.get('/addin/commands.js', serveCommands(path.join(dist, 'addin', 'commands.js')));
// Signature images must load in the recipient's mail client, so they are public (unguessable ids, images only).
app.get('/sig-img/:id', serveSignatureImage);

// Hashed build assets can be cached for a year; index.html must always be revalidated.
app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
app.use(express.static(dist, { index: false, maxAge: '1h' }));
app.get('/{*path}', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(dist, 'index.html'));
});

async function start() {
  await migrate();
  await initialise();
  await ensureMailTemplates();
  await purgeExpiredSessions();
  setInterval(() => purgeExpiredSessions().catch((e) => console.error('[sessions]', e)), 3600_000);

  // Commandes: the orders overview is read in the background (start, then every 10 minutes), so the page opens at once.
  if (config.bc.enabled) {
    setTimeout(warmOrders, 10_000);
    setInterval(warmOrders, 10 * 60_000);
  }

  if (config.bc.enabled && config.bc.syncMinutes > 0) {
    setInterval(() => {
      syncBc()
        .then(() => runAutomation())
        .catch((e) => console.error('[bc] sync failed:', e.message));
    }, config.bc.syncMinutes * 60_000);
  }

  if (config.graph.enabled && config.graph.syncMinutes > 0) {
    setInterval(() => {
      syncMailbox()
        .then((n) => n && broadcast('acc.mailbox'))
        .then(() => runAutomation())
        .catch((e) => console.error('[mailbox] sync failed:', e.message));
    }, config.graph.syncMinutes * 60_000);
  }

  startSalesMailboxTimer();
  // The pipeline as it stood each week: later compared with what was really won. Nobody can rebuild it afterwards.
  const snapshot = () => void snapshotPipeline().catch((e) => console.error('[crm] weekly copy of the pipeline failed:', e instanceof Error ? e.message : e));
  setTimeout(snapshot, 60_000);
  setInterval(snapshot, 6 * 3600_000);
  startActivities();
  startReminders();
  startNcReminders();
  startRules();
  await loadHubspotKey();
  startHubspotTimer();
  startPunch();
  startTrackingTimer();
  startShippingMailboxTimer();

  const server = app.listen(config.port, () => {
    console.log(`[imago] listening on :${config.port}`);
    console.log(
      `[imago] Business Central: ${config.bc.enabled ? config.bc.environment + ' (' + config.bc.postMode + ')' : 'not configured'}` +
        ` · Mailbox: ${config.graph.enabled ? config.graph.mailbox : 'not configured'}` +
        ` · HubSpot: ${config.hubspot.enabled ? (config.hubspot.syncHours > 0 ? `sync every ${config.hubspot.syncHours} h` : 'button only') : 'not configured'}` +
        ` · AI extraction: ${config.ai.enabled ? config.ai.model : 'off'}` +
        ` · E-mail: ${config.smtp.enabled ? config.smtp.host : 'not configured'}` +
        ` · Tracking: ${connectedCarriers().join(', ') || 'not configured'}`,
    );
  });

  const shutdown = () => {
    server.close(() => pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((e) => {
  console.error('[imago] failed to start:', e instanceof Error ? e.message : e);
  process.exit(1);
});
