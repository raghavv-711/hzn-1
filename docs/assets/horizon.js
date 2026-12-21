// The home page's horizon: an orthographic globe on a 2D canvas, drawn from the latest snapshot
// (Natural Earth coastlines, and every flight as a small mark coloured by its estimated fuel left).
// Drag turns it; it turns slowly on its own unless the visitor asks for reduced motion, and stops while off screen.
import { geoOrthographic, geoPath, geoGraticule } from 'https://cdn.jsdelivr.net/npm/d3-geo@3/+esm';
import { feature } from 'https://cdn.jsdelivr.net/npm/topojson-client@3/+esm';
const D2R = Math.PI / 180;
const LAND = {};
async function land(res) {
  if (!LAND[res]) LAND[res] = fetch(`https://cdn.jsdelivr.net/npm/world-atlas@2/land-${res}.json`).then(r => r.json()).then(t => feature(t, t.objects.land));
  return LAND[res];
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export async function loadData(url) {
  const d = await (await fetch(url)).json();
  const np = d.pts.length / 4;
  // each flight: its position, a point a little way along its track (for the heading mark) and its fuel
  const P = { n: np, s: new Float32Array(np), c: new Float32Array(np), lo: new Float32Array(np),
    s2: new Float32Array(np), c2: new Float32Array(np), lo2: new Float32Array(np), f: new Float32Array(np),
    x: new Float32Array(np), y: new Float32Array(np), vis: new Uint8Array(np) };
  const dlt = 0.9 * D2R;
  for (let i = 0; i < np; i++) {
    const la = d.pts[i * 4] * D2R, lo = d.pts[i * 4 + 1] * D2R, th = d.pts[i * 4 + 3] * D2R;
    P.s[i] = Math.sin(la); P.c[i] = Math.cos(la); P.lo[i] = lo; P.f[i] = d.pts[i * 4 + 2];
    const la2 = Math.asin(Math.sin(la) * Math.cos(dlt) + Math.cos(la) * Math.sin(dlt) * Math.cos(th));
    const lo2 = lo + Math.atan2(Math.sin(th) * Math.sin(dlt) * Math.cos(la), Math.cos(dlt) - Math.sin(la) * Math.sin(la2));
    P.s2[i] = Math.sin(la2); P.c2[i] = Math.cos(la2); P.lo2[i] = lo2;
  }
  return { raw: d, P };
}

export function rampColor(stops, t) {
  const [a, b, k] = t < .5 ? [stops[0], stops[1], t / .5] : [stops[1], stops[2], (t - .5) / .5];
  const h = s => [1, 3, 5].map(j => parseInt(s.slice(j, j + 2), 16));
  const A = h(a), B = h(b);
  return 'rgb(' + A.map((v, j) => Math.round(v + (B[j] - v) * k)).join(',') + ')';
}

export function fuelWords(f) {
  if (f < 0) return 'no route known, so no fuel estimate';
  if (f < .12) return 'close to its reserve fuel';
  if (f > .44 && f < .56) return 'about half its fuel left';
  return 'about ' + Math.round(f * 100) + '% of its fuel left';
}

export function describe(data, i) {
  const d = data.raw, [cs, o, dst, type] = d.meta[i];
  const al = d.airlines[cs.slice(0, 3)];
  const route = o && dst ? (d.cities[o] || o) + ' → ' + (d.cities[dst] || dst) : '';
  return { cs, airline: al || '', type, route, fuel: fuelWords(data.P.f[i]), f: data.P.f[i] };
}

export async function mountGlobe(canvas, data, cfg) {
  const { P } = data, st = cfg.style;
  const landGeo = await land(st.landRes || '110m');
  const grat = geoGraticule().step([15, 15])();
  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, h = 0, dpr = 1, lon0 = cfg.lon0 * D2R, lat0 = cfg.lat0 * D2R, geo = { cx: 0, cy: 0, R: 1 };
  let dirty = true, drag = null, idleUntil = 0, hoverI = -1, last = performance.now();
  const bins = Array.from({ length: 12 }, () => []);
  for (let i = 0; i < P.n; i++) bins[P.f[i] < 0 ? 11 : Math.round(clamp(P.f[i], 0, 1) * 10)].push(i);
  const binColor = bins.map((_, b) => b === 11 ? st.unknown : rampColor(st.ramp, b / 10));

  function size() {
    const r = canvas.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1);
    w = r.width; h = r.height; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    geo = cfg.layout(w, h); dirty = true;
  }
  new ResizeObserver(size).observe(canvas); size();
  let onScreen = true;
  new IntersectionObserver(es => { onScreen = es[0].isIntersecting; }).observe(canvas);

  function proj(s, c, lo, cl0, sl0, out) {
    const dl = lo - lon0, cd = Math.cos(dl), cosc = sl0 * s + cl0 * c * cd;
    out[0] = geo.cx + geo.R * c * Math.sin(dl); out[1] = geo.cy - geo.R * (cl0 * s - sl0 * c * cd); out[2] = cosc;
  }

  function draw() {
    const { cx, cy, R } = geo, cl0 = Math.cos(lat0), sl0 = Math.sin(lat0), q = [0, 0, 0], q2 = [0, 0, 0];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const pr = geoOrthographic().rotate([-lon0 / D2R, -lat0 / D2R]).scale(R).translate([cx, cy]).clipAngle(90).precision(.4);
    const path = geoPath(pr, ctx);
    ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = st.ocean; ctx.fill();
    if (st.graticule) { ctx.beginPath(); path(grat); ctx.strokeStyle = st.graticule; ctx.lineWidth = st.graticuleWidth || .75; ctx.stroke(); }
    ctx.beginPath(); path(landGeo); ctx.fillStyle = st.land; ctx.fill();
    if (st.coast) { ctx.strokeStyle = st.coast; ctx.lineWidth = st.coastWidth || .8; ctx.lineJoin = 'round'; ctx.stroke(); }
    // flights, one colour bin at a time
    P.vis.fill(0);
    for (let b = 0; b < bins.length; b++) {
      ctx.beginPath();
      for (const i of bins[b]) {
        proj(P.s[i], P.c[i], P.lo[i], cl0, sl0, q); if (q[2] <= 0.02) continue;
        if (q[0] < -8 || q[0] > w + 8 || q[1] < -8 || q[1] > h + 8) continue;
        P.x[i] = q[0]; P.y[i] = q[1]; P.vis[i] = 1;
        if (st.planeMode === 'tick') {
          proj(P.s2[i], P.c2[i], P.lo2[i], cl0, sl0, q2);
          let dx = q2[0] - q[0], dy = q2[1] - q[1]; const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
          const k = st.tick * (.5 + .5 * q[2]);
          ctx.moveTo(q[0] - dx * k * .35, q[1] - dy * k * .35); ctx.lineTo(q[0] + dx * k, q[1] + dy * k);
        } else {
          const k = st.planeSize * (.55 + .45 * q[2]); ctx.rect(q[0] - k / 2, q[1] - k / 2, k, k);
        }
      }
      if (st.planeMode === 'tick') { ctx.strokeStyle = binColor[b]; ctx.lineWidth = st.tickWidth; ctx.lineCap = 'round'; ctx.stroke(); }
      else { ctx.fillStyle = binColor[b]; ctx.fill(); }
    }
    if (st.limb) { ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.strokeStyle = st.limb; ctx.lineWidth = st.limbWidth || 1; ctx.stroke(); }
    // marked flights: the featured one and the one under the pointer
    for (const [i, kind] of [[cfg.feature, 'feature'], [hoverI, 'hover']]) {
      if (i < 0 || !P.vis[i]) continue;
      ctx.beginPath(); ctx.arc(P.x[i], P.y[i], kind === 'feature' ? 7 : 6, 0, Math.PI * 2);
      ctx.strokeStyle = st.mark; ctx.lineWidth = 1.25; ctx.stroke();
    }
    cfg.onFrame && cfg.onFrame({ feature: cfg.feature >= 0 && P.vis[cfg.feature] ? [P.x[cfg.feature], P.y[cfg.feature]] : null, geo });
  }

  function tick(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (onScreen && cfg.spin && !reduce && !drag && hoverI < 0 && now > idleUntil) { lon0 += cfg.spin * D2R * dt; dirty = true; }
    if (dirty && onScreen) { dirty = false; draw(); }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); canvas.dataset.drag = '1'; });
  canvas.addEventListener('pointerup', e => { drag = null; idleUntil = performance.now() + 3500; delete canvas.dataset.drag; });
  canvas.addEventListener('pointercancel', () => { drag = null; delete canvas.dataset.drag; });
  canvas.addEventListener('pointermove', e => {
    if (drag) {
      const k = 1 / geo.R;
      lon0 -= (e.clientX - drag.x) * k * 1.4;
      if (cfg.tilt) lat0 = clamp(lat0 + (e.clientY - drag.y) * k * 1.4, -80 * D2R, 80 * D2R);
      drag = { x: e.clientX, y: e.clientY }; dirty = true; return;
    }
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = -1, bd = 12 * 12;
    for (let i = 0; i < P.n; i++) { if (!P.vis[i]) continue; const dx = P.x[i] - mx, dy = P.y[i] - my, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; best = i; } }
    if (best !== hoverI) { hoverI = best; dirty = true; }
    cfg.onHover && cfg.onHover(best, best >= 0 ? [P.x[best], P.y[best]] : null);
  });
  canvas.addEventListener('pointerleave', () => { if (hoverI >= 0) { hoverI = -1; dirty = true; } cfg.onHover && cfg.onHover(-1, null); });
  return { redraw: () => { dirty = true; } };
}

export function snapshotAge(t) {
  const h = (Date.now() / 1000 - t) / 3600;
  if (h < 1.5) return 'less than an hour old';
  if (h < 36) return Math.round(h) + (Math.round(h) === 1 ? ' hour old' : ' hours old');
  return Math.round(h / 24) + ' days old';
}
