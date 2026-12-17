import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Dev server only: serves dev-seed/<name>.json (git-ignored local data, e.g. the shop's operations) at /__dev-seed/<name>.json. Never part of a build. */
const devSeed = (): Plugin => ({
  name: 'imago-dev-seed',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__dev-seed', (req, res, next) => {
      const m = /^\/([a-z0-9-]+)\.json/i.exec(req.url ?? '');
      const file = m ? fileURLToPath(new URL('./dev-seed/' + m[1] + '.json', import.meta.url)) : '';
      if (!file || !existsSync(file)) return next();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(readFileSync(file));
    });
  },
});

/**
 * Dev server only: reads the Business Central customers for the browser demo, so they can be looked at before anything is deployed.
 * The credentials (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, BC_COMPANY_ID, BC_ENVIRONMENT...) come from `.env.local`, which git ignores.
 * GET only: it calls the same read-only functions as the server (`server/bcCustomers.ts`, no function there can write) and refuses any other method.
 * Not part of a build; without the credentials the app keeps its demo customers.
 */
const devBc = (): Plugin => ({
  name: 'imago-dev-bc',
  apply: 'serve',
  configureServer(server) {
    const env = loadEnv('development', process.cwd(), '');
    for (const k of Object.keys(env)) if (/^(MS_|BC_)/.test(k) && process.env[k] === undefined) process.env[k] = env[k];
    const configured = () => !!(process.env.MS_TENANT_ID && process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET && process.env.BC_COMPANY_ID);
    server.middlewares.use('/__dev-bc', async (req, res) => {
      const send = (code: number, body: unknown) => {
        res.statusCode = code;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(body));
      };
      if (req.method !== 'GET') return send(405, { error: 'Read only: only GET is allowed.' });
      const url = new URL(req.url ?? '/', 'http://localhost');
      try {
        if (url.pathname === '/status') return send(200, { configured: configured(), environment: process.env.BC_ENVIRONMENT || 'Production' });
        if (!configured()) return send(503, { error: 'Business Central is not configured: put MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and BC_COMPANY_ID in .env.local, then restart the dev server.' });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const bc: any = await server.ssrLoadModule('/server/bcCustomers.ts');
        if (url.pathname === '/customers') {
          const top = Math.min(Math.max(Number(url.searchParams.get('top')) || 50, 1), 200);
          const skip = Math.max(Number(url.searchParams.get('skip')) || 0, 0);
          return send(200, await bc.listCustomers(url.searchParams.get('q') ?? '', skip, top));
        }
        if (url.pathname === '/customers/probe') return send(200, await bc.probe());
        const m = /^\/customers\/([^/]+)$/.exec(url.pathname);
        if (m) {
          const card = await bc.getCustomer(decodeURIComponent(m[1]));
          return card ? send(200, card) : send(404, { error: 'customer not found' });
        }
        if (url.pathname.startsWith('/items')) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const it: any = await server.ssrLoadModule('/server/bcItems.ts');
          if (url.pathname === '/items') {
            const top = Math.min(Math.max(Number(url.searchParams.get('top')) || 50, 1), 200);
            const skip = Math.max(Number(url.searchParams.get('skip')) || 0, 0);
            const type = url.searchParams.get('type') ?? '';
            return send(200, await it.listItems(url.searchParams.get('q') ?? '', skip, top, {
              type: ['Inventory', 'Service', 'Non-Inventory'].includes(type) ? type : '',
              category: url.searchParams.get('category') ?? '',
              inStock: url.searchParams.get('inStock') === '1',
              hideBlocked: url.searchParams.get('hideBlocked') === '1',
            }));
          }
          if (url.pathname === '/items/categories') return send(200, await it.listItemCategories());
          const im = /^\/items\/([^/]+)$/.exec(url.pathname);
          if (im) {
            const item = await it.getItem(decodeURIComponent(im[1]));
            return item ? send(200, item) : send(404, { error: 'item not found' });
          }
        }
        return send(404, { error: 'not found' });
      } catch (e) {
        const err = e as { status?: number; message?: string };
        return send(err.status && err.status >= 400 && err.status < 600 ? err.status : 500, { error: err.message || String(e) });
      }
    });
  },
});

export default defineConfig({
  plugins: [react(), devSeed(), devBc()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // Only used with VITE_BACKEND=api, against a locally running `npm start`.
    proxy: {
      '/api': 'http://localhost:8080',
      // Punch card server (npm run pointage): self-signed HTTPS, local only.
      '/pointage': { target: 'https://localhost:8443', secure: false },
    },
  },
});
