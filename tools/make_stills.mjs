// Draws the still pictures the Globe page shows the moment it opens, before its 3D globe has loaded: the globe page's
// own opening view, from each of the eight sides it can open on (every 45 degrees of longitude, at 28 N), with the
// flights of the current snapshot. Two kinds: "wide" (drawn from the distance and with the arrow size of a desktop
// screen) and "tall" (a phone held upright). Written to docs/globe/still/{wide,tall}{w,e}<lon>.webp.
//
//   npm i playwright-core            (or playwright; in any folder, once)
//   node /path/to/tools/make_stills.mjs                     (run from that folder)
//
// It serves docs/ itself on a free local port and renders with Chrome's software WebGL, so it needs no GPU. The page
// still loads three.js from its CDNs; set THREE_DIR to a local three@0.128.0 package folder to serve those instead.
// The deploy workflow runs it after each refresh; if it fails, the site keeps the pictures it already had.
import { createRequire } from 'module';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(process.cwd() + '/');
let pw;
try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs');
const OUT = path.join(DOCS, 'globe', 'still');
const SIZE = 1600;  // square, in pixels
const QUALITY = 0.72;  // WebP quality: about 100 to 200 KB a picture
const SIDES = [-135, -90, -45, 0, 45, 90, 135, 180];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream' };

const server = http.createServer((req, res) => {
  let f = path.join(DOCS, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DOCS)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
let browser;
try { browser = await pw.chromium.launch({ channel: 'chrome', args }); }
catch { browser = await pw.chromium.launch({ args }); }
fs.mkdirSync(OUT, { recursive: true });
let failed = false;
try {
  for (const kind of ['wide', 'tall']) {
    const ctx = await browser.newContext({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|tiles\.maps\.eox\.at|gibs\.earthdata/, r => r.abort());
    if (process.env.THREE_DIR) {
      const send = (r, rel) => r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(path.join(process.env.THREE_DIR, rel)) });
      await ctx.route(/cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/r128\/three\.min\.js/, r => send(r, 'build/three.min.js'));
      await ctx.route(/cdn\.jsdelivr\.net\/npm\/three@0\.128\.0\/(.*)/, r => send(r, /three@0\.128\.0\/(.*)$/.exec(r.request().url())[1]));
    }
    const page = await ctx.newPage();
    page.on('pageerror', e => { console.error('page error:', e.message); failed = true; });
    await page.goto(`http://127.0.0.1:${port}/globe/?still=${kind}`);
    await page.waitForFunction(() => window.__stillReady && window.__still, null, { timeout: 120000, polling: 250 });
    await page.waitForTimeout(500);
    for (const lon of SIDES) {
      const url = await page.evaluate(([l, q]) => window.__still(l, 'image/webp', q), [lon, QUALITY]);
      const buf = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
      if (!url.startsWith('data:image/webp') || buf.length < 20000) throw new Error(`${kind} ${lon}: no picture (${buf.length} bytes)`);
      const file = path.join(OUT, `${kind}${lon < 0 ? 'w' : 'e'}${Math.abs(lon)}.webp`);
      fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file);
      console.log(`${path.relative(DOCS, file)}  ${(buf.length / 1024).toFixed(0)} KB`);
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) process.exit(1);
