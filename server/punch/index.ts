/**
 * Local punch server (`npm run pointage`): serves the punch card app (app.ts) on its own HTTPS port to the LAN,
 * so the iPad on the same Wi-Fi can use the kiosk with its camera. The Imago dev page reaches the admin API through
 * the Vite proxy (/pointage → https://localhost:8443). Online, Imago serves the same app itself (server/index.ts).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import express from 'express';
import { generate } from 'selfsigned';
import * as store from './store.ts';
import { configurePunch, punchApp, startPunch } from './app.ts';

const PORT = Number(process.env.PUNCH_PORT) || 8443;

/** Real network addresses (Wi-Fi / Ethernet), without the virtual adapters of WSL, Docker or Hyper-V. */
function lanAddresses(): string[] {
  return Object.entries(os.networkInterfaces())
    .filter(([name]) => !/vEthernet|WSL|Docker|VirtualBox|VMware|Hyper-V|Loopback/i.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

/**
 * Stable name of this computer on the local network (mDNS / Bonjour): stays the same when the router gives
 * a new IP address. The iPad and Macs resolve *.local natively, Windows 10/11 too.
 */
const LOCAL_NAME = `${os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, '-')}.local`;

/** localhost (this computer), the stable .local name, then the current IP addresses. */
const kioskUrls = () => ['localhost', LOCAL_NAME, ...lanAddresses()].map((h) => `https://${h}:${PORT}/pointage/`);

configurePunch({
  online: false,
  publicUrl: () => `https://${LOCAL_NAME}:${PORT}/pointage`,
  kioskUrls,
  // Admin API from this computer only (the Imago dev page, through the Vite proxy).
  adminAllowed: (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? ''),
});

const app = express();
app.disable('x-powered-by');
app.use('/pointage', punchApp);
app.get('/', (_req, res) => res.redirect('/pointage/'));

/* ---------- start ---------- */

/**
 * Self-signed certificate for localhost, the .local name and every network address seen so far.
 * Addresses of earlier Wi-Fi networks are kept, so going back to a known network needs no new certificate.
 */
async function certificate() {
  const file = path.join(store.DATA_DIR, 'punch-cert.json');
  let hosts = ['localhost', '127.0.0.1', LOCAL_NAME, ...lanAddresses()];
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { key: string; cert: string; hosts: string[]; until: string };
    if (hosts.every((h) => saved.hosts.includes(h)) && Date.parse(saved.until) > Date.now() + 7 * 86_400_000) return saved;
    hosts = [...new Set([...hosts, ...saved.hosts])];
  } catch {
    /* none yet */
  }
  const until = new Date(Date.now() + 365 * 86_400_000);
  const pems = await generate([{ name: 'commonName', value: 'Pointage Pubco' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate: until,
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: hosts.map((h) => (/^\d/.test(h) ? { type: 7, ip: h } : { type: 2, value: h })) },
    ],
});
  const saved = { key: pems.private, cert: pems.cert, hosts, until: until.toISOString() };
  fs.writeFileSync(file, JSON.stringify(saved));
  return saved;
}

let cert = await certificate();
const server = https.createServer({ key: cert.key, cert: cert.cert }, app).listen(PORT, () => {
  console.log(`[pointage] Borne et API sur ${kioskUrls().join('  ')}`);
});
/**
 * Another Wi-Fi (new address): the certificate is re-made with it and swapped in without stopping the server,
 * so the iPad links keep working on any network. The links shown in Imago are always the current ones.
 */
let lastAddresses = lanAddresses().join(',');
setInterval(() => {
  const now = lanAddresses().join(',');
  if (now === lastAddresses) return;
  lastAddresses = now;
  void certificate()
    .then((c) => {
      if (c.cert !== cert.cert) server.setSecureContext({ key: c.key, cert: c.cert });
      cert = c;
      console.log(`[pointage] Nouveau réseau : borne sur ${kioskUrls().join('  ')}`);
    })
    .catch((e: unknown) => console.error('[pointage] Certificat non refait :', e));
}, 10_000);
startPunch();
