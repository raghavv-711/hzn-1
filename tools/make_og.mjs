// Draws the link-preview (Open Graph) pictures in docs/assets, 1200 x 630: a headline in the site's type beside a real
// picture of that page, taken from the page itself (the 3D globes, the chip, the accuracy chart) or its drawings.
// The home picture (og.jpg) has no headline: it is the Globe page itself over North America, tidied to one flight's
// card. The flight is picked from the snapshot (see pickFlight); OG_FLIGHT=AAL341 picks one by hand.
// Also draws assets/touch-icon.png, the icon phones use for a bookmark on the home screen, from favicon.svg.
//
//   npm i playwright three@0.128.0              (in any folder, once)
//   node /path/to/tools/make_og.mjs [name ...]  (run from that folder; names such as og-chip redraw just those)
//
// It serves docs/ itself on a free local port and draws with software WebGL, so it needs no GPU. three.js comes from the
// local package, the fonts and close-up map tiles from the web. The globes show the snapshot in docs/globe/data.js; the committed
// one can be old, so put hzn1.com/globe/data.js and more.json there first (and don't commit them).
// Then run site-src/build_site.py so every page's og:image link picks up the new files.
import { createRequire } from 'module';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(process.cwd() + '/');
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DOCS = path.join(ROOT, 'docs');
const THREE_DIR = path.join(process.cwd(), 'node_modules', 'three');
const SK = JSON.parse(fs.readFileSync(path.join(ROOT, 'site-src/sketches.json'), 'utf8'));
const W = 1200, H = 630;

// name, stamp (class, words), headline (the part after | is set in italic), layout, picture (see SHOTS and row below)
const CARDS = [
  ['og', null, null, 'screen', 'screen'],
  ['og-globe', null, 'Find a flight,|see the fuel it has left.', 'side', 'globe'],
  ['og-stats', null, 'Jet fuel burning in the sky,|at the latest snapshot.', 'side', 'routes'],
  ['og-model', null, 'Fuel estimates|within about 5% of published figures.', 'side', 'scatter'],
  ['og-chip', ['concept', 'a chip concept'], 'HZN-1, a chip|that would listen to the sky.', 'side', 'chip'],
  ['og-silicon', ['built', 'a layout, not manufactured'], 'One piece of HZN-1,|as a real chip layout.', 'side', 'layout'],
  ['og-drivers', ['idea', 'an idea'], 'Fuel Horizon|for ride-hail drivers.', 'row', ['car', 'phone', 'pump', 'coin']],
  ['og-about', null, 'What Fuel Horizon is,|in one drawing.', 'row', ['plane', 'receivers', 'laptop', 'globe']],
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  let f = path.join(DOCS, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DOCS)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(url, width, height, dpr, css) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, reducedMotion: 'reduce' });
  const send = (r, rel) => r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(path.join(THREE_DIR, rel)) });
  await ctx.route(/cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/r128\//, r => send(r, 'build/three.min.js'));
  await ctx.route(/cdn\.jsdelivr\.net\/npm\/three@0\.128\.0\//, r => send(r, /three@0\.128\.0\/([^?]*)/.exec(r.request().url())[1]));
  await ctx.addInitScript(() => { localStorage.setItem('hzn-tour', '1'); sessionStorage.setItem('hzn-intro', '1'); });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('page error:', e.message));
  await page.goto(base + url);
  await page.addStyleTag({ content: css });
  return page;
}
// the Globe page with only its globe showing, `ms` after `act` has run on it
async function globe(width, act, ms) {
  const page = await open('globe/', width, H, 1.5, 'body>:not(main):not(#globe),main>:not(#globe){visibility:hidden!important}');
  await page.waitForFunction(() => window.FH && window.FH_STATIC && window.__stillReady, null, { timeout: 90000, polling: 500 });
  await page.evaluate(act); await page.waitForTimeout(ms);
  return page.screenshot();
}
// a flight for the home picture: mid-trip across the US (so it sits in view), a long route, plenty of fuel left
function pickFlight() {
  if (process.env.OG_FLIGHT) return process.env.OG_FLIGHT;
  const box = { window: {} }; new Function('window', fs.readFileSync(path.join(DOCS, 'globe/data.js'), 'utf8'))(box.window);
  const d = box.window.FH_DATA, R = 6371, r = Math.PI / 180;
  const dist = (a, b, c, e) => 2 * R * Math.asin(Math.sqrt(Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((e - b) * r / 2) ** 2));
  let best = null;
  for (const p of d.p) { const f = p[16], o = d.ap[p[11]], t = d.ap[p[12]];
    if (!f || !f[0] || !o || !t || p[17] || p[3] < 32 || p[3] > 44 || p[4] < -104 || p[4] > -86) continue;
    const Dk = dist(o[2], o[3], t[2], t[3]), flown = Math.max(0, Dk - dist(p[3], p[4], t[2], t[3]));
    // the same fuel model as the Globe page's usedAt()
    const taxi = Math.max(0, f[0] - f[1] - f[2]), x = flown < f[3] ? f[4] * flown / Math.max(f[3], 1e-6) : f[4] + (flown - f[3]) * f[5];
    const frac = (f[0] - Math.min(f[0], taxi + Math.min(x, f[1]))) / f[0], mid = flown / Dk;
    if (Dk < 3500 || frac < .45 || frac > .8 || mid < .3 || mid > .7) continue;
    if (!best || Dk > best[1]) best = [p[1] || p[0], Dk];
  }
  if (!best) throw new Error('no flight over the US fits the home picture; set OG_FLIGHT');
  console.log('home picture flight:', best[0]); return best[0];
}
// each returns a PNG or JPEG; where it goes on the card is in the card's CSS, by the picture's name
const SHOTS = {
  // the Globe page as it is, tidied: header brand, globe and one flight's card (enlarged so it reads in a small preview)
  screen: async () => {
    const hide = 'header nav,#snap,#labels,#key,#attrib,#closeCard,#newer,div:has(>#q){visibility:hidden!important}#rideBtn,#moreBtn{display:none!important}'
      + '#card{left:64px!important;top:54%!important;bottom:auto!important;max-height:none!important;height:auto!important;'
      + 'transform:translateY(-50%) scale(1.3);transform-origin:left center;box-shadow:0 30px 60px rgba(0,0,0,.5)}';
    const page = await open('globe/#flight/' + encodeURIComponent(pickFlight()), W, H, 2, hide);
    await page.waitForFunction(() => window.FH && window.FH_STATIC && document.getElementById('card') && !document.getElementById('card').hidden, null, { timeout: 90000, polling: 500 });
    await page.evaluate(() => { let e = document.getElementById('mFuel'); while (e.parentElement !== document.body) e = e.parentElement;
      e.style.visibility = 'hidden'; FH.fly(36, -117, 2.05); });
    await page.waitForTimeout(16000); return page.screenshot(); },
  globe: () => globe(900, () => FH.fly(43, 9, 1.32), 22000),
  routes: () => globe(900, () => { document.getElementById('mRoutes').click(); FH.fly(38, -25, 2.9); }, 9000),
  scatter: async () => { const page = await open('model/', 1200, 900, 2, '.sh{display:none!important}'); await page.waitForTimeout(2500);
    await page.evaluate(() => document.querySelector('#scatterWrap svg').scrollIntoView({ block: 'center' })); await page.waitForTimeout(1500);
    return page.locator('#scatterWrap svg').screenshot(); },
  chip: async () => { const page = await open('chip/', 1100, 700, 1.5, 'body>:not(#stage){visibility:hidden!important}');
    await page.waitForTimeout(14000); return page.screenshot(); },
  layout: async () => fs.readFileSync(path.join(DOCS, 'silicon/layout-zoom.webp')),
};

const css = `html,body{margin:0}
body{width:${W}px;height:${H}px;position:relative;overflow:hidden;background:var(--ground);color:var(--ink);font:500 24px/1.3 var(--f-sans);-webkit-font-smoothing:antialiased}
.pic{position:absolute;background:center/cover no-repeat}
.brand{position:absolute;left:60px;right:60px;top:46px;display:flex;justify-content:space-between;align-items:center;font-size:27px;font-weight:600}
.brand b{display:flex;align-items:center;gap:13px;font-weight:600}.brand svg{width:34px;height:34px}
.txt{position:absolute;left:60px;right:60px;display:flex;flex-direction:column;align-items:flex-start;gap:22px}
h1{margin:0;font:400 80px/1.02 var(--f-display);letter-spacing:-.02em;text-wrap:balance}
h1 em{display:block;font-style:italic}
.stamp{font-size:30px;padding:6px 14px 8px}
.side .txt{top:70px;bottom:0;width:480px;justify-content:center}.side h1{font-size:72px}
.row .txt{top:138px}
.row .sks{position:absolute;left:60px;right:60px;bottom:40px;display:grid;grid-template-columns:1fr 70px 1fr 70px 1fr 70px 1fr;align-items:center;gap:22px}
.screen{inset:0}
.screen .brand{top:26px;right:30px;font-size:18px;justify-content:flex-end}.screen .brand b{display:none}
.globe{right:-150px;top:0;width:900px;height:${H}px}
.routes{right:-250px;top:0;width:900px;height:${H}px}
.scatter{right:36px;top:72px;width:620px;height:504px;background-size:contain}
.chip{right:-235px;top:-10px;width:1006px;height:640px}
.layout{right:0;top:0;width:600px;height:${H}px}
.shade{position:absolute;inset:0;background:linear-gradient(to right,var(--ground) 38%,transparent 66%)}
.screen .shade,.p-scatter .shade,.row .shade{display:none}.p-layout .shade{background:linear-gradient(to right,var(--ground) 50%,transparent 66%)}`;
const LOGO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/></svg>';
const FONTS = 'https://fonts.googleapis.com/css2?family=Caveat:wght@600&family=Figtree:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;1,6..72,400&display=block';

const only = process.argv.slice(2);
async function draw([name, stamp, line, kind, pic]) {
  const row = Array.isArray(pic), shot = row ? null : (await SHOTS[pic]()), [a, b] = line ? line.split('|') : [];
  const type = shot && (shot[0] === 0x89 ? 'png' : 'webp');
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${FONTS}"><link rel="stylesheet" href="${base}assets/site.css"><style>${css}</style>
<body class="${kind} p-${row ? 'row' : pic}">${shot ? `<div class="pic ${pic}" style="background-image:url(data:image/${type};base64,${shot.toString('base64')})"></div>` : ''}
<div class="shade"></div><div class="brand"><b>${LOGO}Fuel Horizon</b>${kind === 'side' ? '' : '<span>hzn1.com</span>'}</div>
${line ? `<div class="txt">${stamp ? `<span class="stamp ${stamp[0]}">${stamp[1]}</span>` : ''}<h1>${a}<em>${b}</em></h1></div>` : ''}
${row ? `<div class="sks">${pic.map(n => SK[n]).join(SK.arrow)}</div>` : ''}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(DOCS, 'assets', name + '.jpg'), type: 'jpeg', quality: 86 });
  await page.close();
  console.log('wrote', name + '.jpg');
}
const todo = CARDS.filter(c => !only.length || only.includes(c[0]));
for (let i = 0; i < todo.length; i += 2) await Promise.all(todo.slice(i, i + 2).map(draw));

if (!only.length || only.includes('touch-icon')) {
  const page = await browser.newPage({ viewport: { width: 180, height: 180 }, deviceScaleFactor: 1 });
  // square corners: phones round the icon themselves
  await page.setContent('<style>body{margin:0}svg{display:block;width:180px;height:180px}</style>' + fs.readFileSync(path.join(DOCS, 'assets/favicon.svg'), 'utf8').replace(' rx="7"', ''));
  await page.screenshot({ path: path.join(DOCS, 'assets/touch-icon.png') });
  console.log('wrote touch-icon.png');
}
await browser.close(); server.close();
