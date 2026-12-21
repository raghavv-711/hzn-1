// Draws the link-preview (Open Graph) images in docs/assets: 1200 x 630, the site's night look, the name
// Fuel Horizon, one line per page, and the horizon drawn from the latest snapshot (docs/assets/horizon.json).
//
//   npm i playwright esbuild d3-geo topojson-client world-atlas     (in any folder, once)
//   node /path/to/tools/make_og.mjs                                 (run from that folder)
//
// Then run site-src/build_site.py so every page's og:image link picks up the new files.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(process.cwd() + '/');
const { chromium } = require('playwright');
const esbuild = require('esbuild');
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs');

// file, status label (or ''), line (the part after | is set in italic), picture
const CARDS = [
  ['og.jpg', '', 'Every airliner in the sky,|and the fuel it has left.', 'globe'],
  ['og-globe.jpg', 'The globe', 'Find a flight you know,|and see the fuel it has left.', 'globe'],
  ['og-stats.jpg', 'Dashboard', 'Fuel burned and CO\u2082,|at every snapshot.', 'globe'],
  ['og-model.jpg', 'Accuracy', 'Fuel estimates within about 5%|of published figures.', 'globe'],
  ['og-chip.jpg', 'Concept', 'HZN-1, a chip concept|that listens to the sky.', 'globe'],
  ['og-silicon.jpg', 'Built as a chip layout, not manufactured', 'One block of HZN-1,|laid out as a real chip.', 'layout'],
  ['og-drivers.jpg', 'An idea', 'The same estimate,|for ride-hail drivers.', 'globe'],
];

const lib = (await esbuild.build({ stdin: { contents: "export * from 'd3-geo'; export { feature } from 'topojson-client';", resolveDir: process.cwd() },
  bundle: true, format: 'iife', globalName: 'G', write: false })).outputFiles[0].text;
const land = fs.readFileSync(require.resolve('world-atlas/land-50m.json'), 'utf8');
const data = fs.readFileSync(path.join(DOCS, 'assets/horizon.json'), 'utf8');
const layout = 'data:image/webp;base64,' + fs.readFileSync(path.join(DOCS, 'silicon/layout-zoom.webp')).toString('base64');

const html = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;1,6..72,400&display=swap">
<style>
html,body{margin:0}
body{width:1200px;height:630px;position:relative;overflow:hidden;background:#0b0d10;color:#eceef1;font:500 24px/1.3 Figtree,sans-serif;-webkit-font-smoothing:antialiased}
canvas,#pic{position:absolute;left:0;top:0;width:1200px;height:630px}
#pic{top:400px;height:230px;object-fit:cover;border-top:1px solid #3a434d}
.top{position:absolute;left:56px;right:56px;top:44px;display:flex;justify-content:space-between;align-items:baseline}
.top b{font-weight:600;font-size:32px;letter-spacing:.01em}
.top span{color:#a7afb8}
.mid{position:absolute;left:60px;right:60px;top:122px;height:262px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.tag{font-size:22px;color:#a7afb8;border:1px solid #3a434d;border-radius:8px;padding:7px 14px;margin-bottom:22px}
.tag:empty{display:none}
h1{font:400 78px/1.03 Newsreader,serif;letter-spacing:-.02em;margin:0}
h1 em{display:block;font-style:italic}
</style>
<canvas id="c" width="1200" height="630"></canvas><img id="pic" hidden>
<div class="top"><b>Fuel Horizon</b><span>hzn1.com</span></div>
<div class="mid"><span class="tag" id="tag"></span><h1 id="h"></h1></div>
<script>${lib}</script>
<script>
const LAND = G.feature(${land}, ${land}.objects.land), D = ${data}, RAMP = ['#ff6b5e', '#f5b041', '#4fd1c5'];
const hex = s => [1, 3, 5].map(j => parseInt(s.slice(j, j + 2), 16));
const ramp = t => { const [a, b, k] = t < .5 ? [RAMP[0], RAMP[1], t / .5] : [RAMP[1], RAMP[2], (t - .5) / .5]; const A = hex(a), B = hex(b);
  return 'rgb(' + A.map((v, j) => Math.round(v + (B[j] - v) * k)).join(',') + ')'; };
function globe() {
  const ctx = document.getElementById('c').getContext('2d'), R = 900, top = 396;
  const pr = G.geoOrthographic().rotate([-14, 14]).scale(R).translate([600, top + R]).clipAngle(90).precision(.3), p = G.geoPath(pr, ctx);
  ctx.beginPath(); p({ type: 'Sphere' }); ctx.fillStyle = '#0e1115'; ctx.fill(); ctx.strokeStyle = '#3a434d'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); p(LAND); ctx.fillStyle = '#1a1f25'; ctx.fill(); ctx.strokeStyle = '#3a434d'; ctx.lineWidth = 1; ctx.stroke();
  const vis = G.geoCircle().center([14, -14]).radius(88)(), inside = (lo, la) => G.geoContains(vis, [lo, la]);
  for (let i = 0; i < D.pts.length; i += 4) {
    const la = D.pts[i], lo = D.pts[i + 1], f = D.pts[i + 2]; if (!inside(lo, la)) continue;
    const q = pr([lo, la]); if (!q || q[1] > 640) continue;
    ctx.fillStyle = f < 0 ? '#5d6670' : ramp(Math.min(1, f)); ctx.fillRect(q[0] - 2.5, q[1] - 2.5, 5, 5);
  }
}
window.card = (tag, line, pic) => {
  const [a, b] = line.split('|'); const h = document.getElementById('h'); h.textContent = a; const em = document.createElement('em'); em.textContent = b; h.append(em);
  h.style.fontSize = (a.length > 30 || b.length > 30 ? 66 : 78) + 'px';
  document.getElementById('tag').textContent = tag;
  if (pic === 'layout') { const im = document.getElementById('pic'); im.src = '${layout}'; im.hidden = false; document.getElementById('c').hidden = true; return im.decode(); }
  globe();
};
</script>`;

const browser = await chromium.launch();
for (const [file, tag, line, pic] of CARDS) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(([t, l, p]) => window.card(t, l, p), [tag, line, pic]);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(DOCS, 'assets', file), type: 'jpeg', quality: 88 });
  await page.close();
  console.log('wrote', file);
}
await browser.close();
