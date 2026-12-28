#!/usr/bin/env node
// Renders the homepage's pictures into docs/images/home/, each in light and dark (name-light.webp, name-dark.webp) so
// the page can show the one that matches the visitor's theme (docs/index.html):
//   save-popup, the popup (380x390); health, the broken links page (1000x500); health-sm, one of its cards for phones.
// Real captures of Linemark at 2x, as WebP, on the store's demo library (store/demo-seed.html). The two themes render
// side by side, in browser contexts of their own.
//
//   node tools/home-shots.mjs        (needs Google Chrome; set CHROME_PATH if it isn't found)

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'docs', 'images', 'home');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml' };

// The app as a page: a chrome.* stub. Favicons fall back to the letter tiles.
const STUB = `window.chrome = { runtime: { id: 'home', getURL: () => '', getManifest: () => ({}), sendMessage: async () => ({}) },
  permissions: { request: async () => true, contains: async () => false, remove: async () => true }, tabs: { create: () => {}, query: async () => [] } };`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, body, type = 'text/plain') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
  if (url.pathname === '/__store/stub.js') return send(200, STUB, 'text/javascript');
  if (url.pathname === '/__store/app.html') {
    const html = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8').replace(/(href|src)="(css|js|fonts|icons)\//g, '$1="/$2/')
      .replace('<script type="module" src="/js/app.js">', '<script src="/__store/stub.js"></script><script type="module" src="/js/app.js">');
    return send(200, html, 'text/html');
  }
  if (url.pathname === '/__home/popup.html') {
    // the real popup for a pretend tab (?url=, ?title=), on the test suite's stub
    const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8').replace(/(href|src)="(css|js|fonts|icons)\//g, '$1="/$2/');
    const extra = `<script src="/tests/fixtures/stub-chrome.js"></script><script>
      const q = new URLSearchParams(location.search);
      chrome.runtime.getURL = () => '';
      chrome.tabs.query = async () => [{ id: 1, windowId: 1, url: q.get('url'), title: q.get('title') || '' }];
      chrome.tabs.captureVisibleTab = async () => {
        const c = document.createElement('canvas'); c.width = 960; c.height = 600; const g = c.getContext('2d');
        const R = (x, y, w, h, f) => { g.fillStyle = f; g.fillRect(x, y, w, h); };
        R(0, 0, 960, 600, '#ffffff'); R(0, 0, 960, 70, '#f2f2ef'); R(50, 26, 140, 20, '#16171a');
        R(50, 120, 560, 44, '#16171a'); R(50, 184, 420, 44, '#16171a');
        for (let i = 0; i < 9; i++) R(50, 268 + i * 34, i % 2 ? 500 : 440, 12, '#a2a6ae');
        R(650, 120, 260, 400, '#0b7a75');
        return c.toDataURL('image/png');
      };
      chrome.scripting = { executeScript: async () => { throw new Error('no page access'); } };
    </script>`;
    return send(200, html.replace('<script type="module"', extra + '<script type="module"'), 'text/html');
  }
  const rel = url.pathname.startsWith('/__store/') ? path.join('store', url.pathname.slice(9)) : decodeURIComponent(url.pathname.slice(1));
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, 'Not found');
  send(200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
if (!CHROME) { console.error('Chrome not found. Set CHROME_PATH.'); process.exit(2); }
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-home-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${PROFILE}`, '--hide-scrollbars', '--disable-gpu', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0; const pending = new Map(); let buf = '';
chrome.stdio[4].on('data', (d) => { buf += d.toString(); for (let i; (i = buf.indexOf('\0')) >= 0;) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } });
const cdp = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pending.set(i, r); chrome.stdio[3].write(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0'); });
await sleep(800);

async function page(w, h, { dark = false } = {}) {
  const { result: ctx } = await cdp('Target.createBrowserContext');
  const { result: t } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId: ctx.browserContextId });
  const { result: a } = await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const S = a.sessionId;
  await cdp('Page.enable', {}, S); await cdp('Runtime.enable', {}, S);
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false }, S);
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] }, S);
  const ev = async (code) => (await cdp('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true }, S)).result?.result?.value;
  const p = {
    theme: dark ? 'dark' : 'light',
    go: async (url) => { await cdp('Page.navigate', { url: BASE + url }, S); },
    ev,
    until: async (code, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(code).catch(() => false)) return; await sleep(150); } throw new Error('timeout: ' + code); },
    shot: async (name, clip) => {
      await sleep(500);
      const r = await cdp('Page.captureScreenshot', { format: 'webp', quality: 88, clip: { scale: 1, ...clip } }, S);
      const file = name.replace('.webp', `-${p.theme}.webp`);
      fs.writeFileSync(path.join(OUT, file), Buffer.from(r.result.data, 'base64'));
      console.log(`  wrote docs/images/home/${file}`);
    },
    close: () => cdp('Target.disposeBrowserContext', { browserContextId: ctx.browserContextId }),
  };
  return p;
}

// Each theme's two captures don't depend on each other, so they are taken at the same time.
function render(dark) {
const seed = (to) => `/__store/demo-seed.html?view=cards${dark ? '&theme=dark' : ''}&to=${to}`;

// the popup, just after saving a page; the site's icon is a neutral letter tile, as Chrome would show the site's own
const popup = async () => {
const p = await page(380, 600, { dark });
await p.go(seed('/all')); await p.until(`return !!document.querySelector('#grid .card')`);
await p.go(`/__home/popup.html?url=${encodeURIComponent('https://en.wikipedia.org/wiki/Harry_Beck')}&title=${encodeURIComponent('Harry Beck, who drew the London Underground diagram')}`);
await p.until(`return !!document.querySelector('.pop-line')`); await sleep(900);
await p.ev(`const h = document.querySelector('.pop-host'); if (h && !h.querySelector('img')) h.insertAdjacentHTML('afterbegin', '<img alt="" src="data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#686b73"/><text x="8" y="12" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="10" font-weight="700" fill="#fff">W</text></svg>') + '">'); document.activeElement?.blur();`);
await p.shot('save-popup.webp', { x: 0, y: 0, width: 380, height: 390 }); await p.close();
};

const health = async () => {
const p = await page(1440, 900, { dark });
await p.go(seed('/broken')); await p.until(`return document.querySelector('.legend') && document.querySelectorAll('#grid .health').length === 4`);
await p.ev(`document.activeElement?.blur();`);
await p.shot('health.webp', { x: 269, y: 0, width: 1170, height: 585, scale: 1000 / 1170 }); // from just inside the work area, clear of the band's edge
await p.shot('health-sm.webp', await p.ev(`const r = document.querySelector('#grid .card').getBoundingClientRect(); return { x: Math.round(r.left - 14), y: Math.round(r.top - 14), width: Math.round(r.width + 28), height: Math.round(r.height + 28) };`));
await p.close();
};
return Promise.all([popup(), health()]);
}
await Promise.all([render(false), render(true)]);

chrome.kill(); server.close();
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
