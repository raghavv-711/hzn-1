// The home page's horizon: the Earth seen from orbit, with every flight from the latest snapshot.
// The Earth, its sky and the flights are drawn with WebGL 2 to look as they do on the Globe page (earth.js), lit by the sun
// where it stood at the snapshot's moment. Without WebGL 2 it falls back to a flat globe of Natural Earth coastlines with
// a small square for each flight. Flights are coloured by estimated fuel left, and fly on along their headings from where
// the snapshot saw them while the page is open (it is not live). A 2D canvas above holds the picked flight's route and rings.
// Drag turns it; it turns slowly on its own unless the visitor asks for reduced motion, and stops while off screen.
// Four views, each a layout the page supplies: 'horizon' (the first screen), 'focus' (one flight at the centre), 'whole'
// (the whole Earth, matching the Globe page's first view, used for the hand-off to it) and 'far' (the small whole Earth the
// opening starts from, when cfg.opening is set; land() then flies in from it). A layout is the Earth's
// centre and radius on the canvas, and optionally k: one over the camera's distance in Earth radii, for a view with real
// perspective like the Globe page's (0, the default, is the flat far-away view), sky: how bright to draw the stars (1 by default), and skyTop: a height in pixels over which the stars fade in from the canvas's top edge, or from skyFrom pixels below it. h: the height to size things by, when it isn't the canvas's own (the opening, on phones).
// Behind the Earth is the sky as it really was at the snapshot's moment (sky.js).
import { sky } from './sky.js?v=0f4cd66d0c';
import { makeEarth, distanceFor, planePx, FLY, FLY_MAX } from './earth.js?v=029e20d276';
const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
// for a move that answers a click: under way at once, then a long soft landing, with no jolt at either end
const glide = t => { const u = 1 - Math.pow(1 - t, 1.7); return u * u * u * (u * (6 * u - 15) + 10); };
// for the opening: the Earth hangs still for a moment, then comes in and settles slowly
const land = t => { const u = 1 - Math.pow(1 - t, 1.35); return u * u * u * (u * (6 * u - 15) + 10); };
const wrap = a => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
const unit = (la, lo) => [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];

// ---------- data ----------
export async function loadData(src) {
  const d = typeof src === 'string' ? await (await fetch(src)).json() : src;
  const n = d.pts.length / 4;
  // each flight as a point on the unit sphere (x, y, z), the direction it is heading (a unit vector along the ground),
  // its fuel, its class (0 heavy widebody to 7 helicopter, 8 glider, 9 balloon, 10 drone) and whether its place is an estimate
  const P = { n, px: new Float32Array(n), py: new Float32Array(n), pz: new Float32Array(n),
    hx: new Float32Array(n), hy: new Float32Array(n), hz: new Float32Array(n), f: new Float32Array(n), cls: new Uint8Array(n).fill(2), est: new Uint8Array(n),
    x: new Float32Array(n), y: new Float32Array(n), vis: new Uint8Array(n) };
  for (let i = 0; i < n; i++) {
    const la = d.pts[i * 4] * D2R, lo = d.pts[i * 4 + 1] * D2R, th = d.pts[i * 4 + 3] * D2R;
    const [x, y, z] = unit(la, lo), sl = Math.sin(la), cl = Math.cos(la), so = Math.sin(lo), co = Math.cos(lo);
    P.px[i] = x; P.py[i] = y; P.pz[i] = z; P.f[i] = d.pts[i * 4 + 2];
    // heading: clockwise from north, so north * cos + east * sin
    P.hx[i] = -sl * co * Math.cos(th) - so * Math.sin(th);
    P.hy[i] = -sl * so * Math.cos(th) + co * Math.sin(th);
    P.hz[i] = cl * Math.cos(th);
    const c = d.cls ? d.cls.charCodeAt(i) : 50; P.est[i] = c >= 97; P.cls[i] = c >= 97 ? c - 97 : c - 48;
  }
  return { raw: d, P };
}

// trip fuel left (0 on landing, 1 at takeoff) to a colour: amber, through white at half, to blue, as on the Globe page
export function rampColor(stops, t) {
  t = Math.min(1, Math.max(0, t));
  const [a, b, k] = t < .5 ? [stops[0], stops[1], t / .5] : [stops[1], stops[2], (t - .5) / .5];
  const h = s => [1, 3, 5].map(j => parseInt(s.slice(j, j + 2), 16));
  const A = h(a), B = h(b);
  return 'rgb(' + A.map((v, j) => Math.round(v + (B[j] - v) * k)).join(',') + ')';
}

export function fuelWords(f) {  // f: share of this trip's fuel still to burn
  if (f < 0) return 'no route known, so no fuel estimate';
  if (f < .06) return 'landing soon, with its reserve on board';
  if (f > .94) return 'just took off, with all its trip fuel';
  if (f > .44 && f < .56) return 'about half its trip fuel left';
  return 'about ' + Math.round(f * 100) + '% of its trip fuel left';
}

export function describe(data, i) {
  const d = data.raw, [cs, o, dst, type] = d.meta[i];
  const al = d.airlines[cs.slice(0, 3)];
  const route = o && dst ? (d.cities[o] || o) + ' \u2192 ' + (d.cities[dst] || dst) : '';
  return { cs, airline: al || '', type, route, from: o, to: dst, fromCity: d.cities[o] || o, toCity: d.cities[dst] || dst,
    fuel: fuelWords(data.P.f[i]), f: data.P.f[i], lat: d.pts[i * 4], lon: d.pts[i * 4 + 1] };
}

export function snapshotAge(t) {
  const h = (Date.now() / 1000 - t) / 3600;
  if (h < 1.5) return 'less than an hour old';
  if (h < 36) return Math.round(h) + (Math.round(h) === 1 ? ' hour old' : ' hours old');
  return Math.round(h / 24) + ' days old';
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// the flat fallback: Natural Earth coastlines through d3, loaded only when WebGL 2 isn't there
async function makeFlat(ctx, st) {
  const [{ geoOrthographic, geoPath }, { feature }] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/d3-geo@3/+esm'), import('https://cdn.jsdelivr.net/npm/topojson-client@3/+esm')]);
  const t = await (await fetch(`https://cdn.jsdelivr.net/npm/world-atlas@2/land-${st.landRes || '110m'}.json`)).json();
  const land = feature(t, t.objects.land);
  return (lon, lat, geo) => {
    const path = geoPath(geoOrthographic().rotate([-lon / D2R, -lat / D2R]).scale(geo.R).translate([geo.cx, geo.cy]).clipAngle(90).precision(.4), ctx);
    ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = st.ocean; ctx.fill();
    ctx.beginPath(); path(land); ctx.fillStyle = st.land; ctx.fill(); ctx.strokeStyle = st.coast; ctx.lineWidth = .8; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.arc(geo.cx, geo.cy, geo.R, 0, Math.PI * 2); ctx.strokeStyle = st.coast; ctx.lineWidth = 1; ctx.stroke();
  };
}

// ---------- the globe ----------
export function mountGlobe(canvas, data, cfg) {
  let { P } = data; const st = cfg.style;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ctx = canvas.getContext('2d');
  const earthCanvas = document.createElement('canvas'); earthCanvas.className = 'earth'; earthCanvas.setAttribute('aria-hidden', 'true');
  canvas.before(earthCanvas);
  let dirty = true, flat = null;
  const earth = makeEarth(earthCanvas, cfg.imagery, cfg.sky, () => { dirty = true; });
  if (!earth) { earthCanvas.remove(); makeFlat(ctx, st).then(f => { flat = f; dirty = true; }).catch(e => console.warn('Home globe: no globe could be drawn', e)); }
  let S = sky(data.raw.t * 1000);

  let w = 0, h = 0, dpr = 1, gdpr = 1;
  let lon = cfg.lon0 * D2R, lat = cfg.lat0 * D2R, mode = 'horizon', wave = null, tween = null, geo = { cx: 0, cy: 0, R: 1 };
  let drag = null, idleUntil = 0, hoverI = -1, sel = -1, selT = 0, feature = cfg.feature, last = performance.now();
  let flagUp = true, swap = null, left = null;   // left: the route of a flight just let go, fading out
  let onScreen = true;
  // the opening starts on the sunlit side, far enough round that the Earth has a good part of a turn to make on the way in
  if (cfg.opening && earth && !reduce) {
    const d = wrap(Math.atan2(S.sun.dir[1], S.sun.dir[0]) - lon);
    mode = 'far'; lon += (d < 0 ? -1 : 1) * clamp(Math.abs(d), 80 * D2R, 140 * D2R); lat = 16 * D2R; wave = [0, 0, 1, 2];
  }

  function size() {
    const r = canvas.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); gdpr = Math.min(cfg.glDpr || 2, dpr);
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    if (earth) { earthCanvas.width = Math.round(w * gdpr); earthCanvas.height = Math.round(h * gdpr); }
    dirty = true;
  }
  new ResizeObserver(size).observe(canvas); size();
  new IntersectionObserver(es => { onScreen = es[0].isIntersecting; }).observe(canvas);

  const basis = (lo, la) => ({ ex: [-Math.sin(lo), Math.cos(lo), 0],
    ey: [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)],
    ez: [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)] });
  // the point of the globe under a spot on the canvas, as [lat, lon] in degrees, or null off the globe
  function under(X, Y) {
    const x = (X - geo.cx) / geo.R, y = (geo.cy - Y) / geo.R, r2 = x * x + y * y; if (r2 >= 1) return null;
    const K = geo.k || 0, zo = Math.sqrt(1 - r2), pa = 1 + r2 * K * K / (1 - K * K), s = (1 - zo * K) / (pa * Math.sqrt(1 - K * K)), z = (r2 * K / (1 - K * K) + zo) / pa;
    const B = basis(lon, lat), v = [0, 1, 2].map(k => x * s * B.ex[k] + y * s * B.ey[k] + z * B.ez[k]);
    return [Math.asin(clamp(v[2], -1, 1)) / D2R, Math.atan2(v[1], v[0]) / D2R];
  }

  // ---------- views and the moves between them ----------
  // how far from the Earth's centre, in pixels, a point of the sphere is drawn
  function offset(p, lo, la, g) {
    const B = basis(lo, la), K = g.k || 0, s = g.R * Math.sqrt(1 - K * K) / (1 - dot(p, B.ez) * K);
    return [s * dot(p, B.ex), -s * dot(p, B.ey)];
  }
  function view(now) {
    if (!tween) { geo = cfg.layouts[mode](w, h); return; }
    const k0 = clamp((now - tween.t0) / tween.ms, 0, 1), k = (tween.about ? glide : tween.wave ? land : ease)(k0), to = cfg.layouts[tween.mode](w, h), fr = tween.geo;
    geo = { cx: fr.cx + (to.cx - fr.cx) * k, cy: fr.cy + (to.cy - fr.cy) * k, R: fr.R * Math.pow(to.R / fr.R, k), k: (fr.k || 0) + ((to.k || 0) - (fr.k || 0)) * k,
      sky: (fr.sky ?? 1) + ((to.sky ?? 1) - (fr.sky ?? 1)) * k, skyTop: (fr.skyTop || 0) + ((to.skyTop || 0) - (fr.skyTop || 0)) * k,
      skyFrom: (fr.skyFrom || 0) + ((to.skyFrom || 0) - (fr.skyFrom || 0)) * k, h: (fr.h ?? h) + ((to.h ?? h) - (fr.h ?? h)) * k };
    // coming in, it is the Earth's upper edge that moves steadily to its place
    if (tween.wave) { geo.cy = (fr.cy - fr.R) * (1 - k) + (to.cy - to.R) * k + geo.R; wave = [...tween.wave, tween.from + (-1.2 - tween.from) * clamp((k0 - .3) / .65, 0, 1)]; }
    lon = tween.lon + tween.dlon * k; lat = tween.lat + (tween.lat1 - tween.lat) * k;
    // a move about a flight carries that flight in a straight line across the screen, and the Earth turns and settles round it
    if (tween.about) {
      const p = tween.about, a = offset(p, tween.lon, tween.lat, fr), b = offset(p, tween.lon + tween.dlon, tween.lat1, to), c = offset(p, lon, lat, geo);
      geo.cx = (fr.cx + a[0]) * (1 - k) + (to.cx + b[0]) * k - c[0]; geo.cy = (fr.cy + a[1]) * (1 - k) + (to.cy + b[1]) * k - c[1];
    }
    if (k0 >= 1) { const t = tween; tween = null; if (t.wave) wave = null; mode = t.mode; t.done(); }
  }
  function moveTo(m, lon1, lat1, ms, { shift, about, wave: w0 } = {}) {
    const now = performance.now(); view(now);
    if (tween) tween.done();
    const g = shift ? { ...geo, cx: geo.cx + shift[0], cy: geo.cy + shift[1] } : { ...geo };
    const dlon = wrap(lon1 - lon);
    return new Promise(done => {
      if (reduce || !ms) { mode = m; lon = lon + dlon; lat = lat1; tween = wave = null; dirty = true; done(); return; }
      tween = { t0: now, ms, mode: m, geo: g, lon, dlon, lat, lat1, about, wave: w0, from: wave ? Math.min(1, wave[3]) : 1, done };
      dirty = true;
    });
  }

  // ---------- drawing ----------
  const NB = 12;
  const binColor = Array.from({ length: NB }, (_, b) => b === 11 ? st.unknown : rampColor(st.ramp, b / 10));
  const binOf = f => f < 0 ? 11 : Math.round(clamp(f, 0, 1) * 10);
  const groups = Array.from({ length: NB }, () => []);
  // the flights as the graphics card holds them, made once for each snapshot
  const onCard = new WeakMap(), rgb = f => (f < 0 ? st.unknown.match(/[0-9a-f]{2}/gi).map(x => parseInt(x, 16)) : rampColor(st.ramp, f).match(/\d+/g)).map(x => x / 255);
  const cardOf = p => { if (!onCard.has(p)) onCard.set(p, earth.flights(p, rgb)); return onCard.get(p); };
  // how far (in radians) flights have flown since this page first showed their snapshot
  const flown = (p, now) => reduce ? 0 : Math.min(FLY_MAX, (now - (p.t0 ??= now)) / 1000) * FLY;
  const spot = (p, i, a) => { const c = Math.cos(a), s = Math.sin(a); return [p.px[i] * c + p.hx[i] * s, p.py[i] * c + p.hy[i] * s, p.pz[i] * c + p.hz[i] * s]; };

  // where each flight is on the canvas, for the pointer, the rings and the flat globe
  function placeFlights(now, B, p) {
    const { cx, cy, R } = geo, K = geo.k || 0, Kc = Math.sqrt(1 - K * K), a = flown(p, now), c = Math.cos(a), s = Math.sin(a);
    p.vis.fill(0);
    for (let i = 0; i < p.n; i++) {
      const x = p.px[i] * c + p.hx[i] * s, y = p.py[i] * c + p.hy[i] * s, z = p.pz[i] * c + p.hz[i] * s;
      const vz = x * B.ez[0] + y * B.ez[1] + z * B.ez[2]; if (vz <= K + .02) continue;
      const Rk = R * Kc / (1 - vz * K);   // with perspective, what is nearer the camera is drawn larger
      const X = cx + Rk * (x * B.ex[0] + y * B.ex[1] + z * B.ex[2]), Y = cy - Rk * (x * B.ey[0] + y * B.ey[1] + z * B.ey[2]);
      if (X < -8 || X > w + 8 || Y < -8 || Y > h + 8) continue;
      p.x[i] = X; p.y[i] = Y; p.vis[i] = 1;
    }
  }
  // the flat globe's flights: small squares, one colour at a time
  function drawSquares(p, alpha) {
    const k = st.planeSize; for (const g of groups) g.length = 0;
    for (let i = 0; i < p.n; i++) if (p.vis[i]) groups[binOf(p.f[i])].push(i);
    ctx.globalAlpha = alpha;
    groups.forEach((g, b) => { ctx.beginPath(); for (const i of g) ctx.rect(p.x[i] - k / 2, p.y[i] - k / 2, k, k); ctx.fillStyle = binColor[b]; ctx.fill(); });
    ctx.globalAlpha = 1;
  }

  // a flight's route: flown (solid) from where it left to where it is, still to fly (dashed) to where it's going
  function drawRoute(B, i, k, now, alpha = 1) {
    const d = data.raw, [, o, dst] = d.meta[i], A = d.at && d.at[o], Z = d.at && d.at[dst]; if (!A || !Z) return;
    const F = spot(P, i, flown(P, now)), a = unit(A[0] * D2R, A[1] * D2R), z = unit(Z[0] * D2R, Z[1] * D2R);
    const K = geo.k || 0, proj = v => { const vz = dot(v, B.ez), Rk = geo.R * Math.sqrt(1 - K * K) / (1 - vz * K); return [geo.cx + Rk * dot(v, B.ex), geo.cy - Rk * dot(v, B.ey), vz - K]; };
    const slerp = (p, q, t) => { const om = Math.acos(clamp(dot(p, q), -1, 1)); if (om < 1e-6) return p; const s = Math.sin(om);
      return [0, 1, 2].map(j => (Math.sin((1 - t) * om) * p[j] + Math.sin(t * om) * q[j]) / s); };
    const arc = (p, q, t1) => { const pts = []; const n = 72; for (let j = 0; j <= n * t1; j++) pts.push(proj(slerp(p, q, j / n))); return pts; };
    const stroke = pts => { ctx.beginPath(); let on = false; for (const [x, y, vz] of pts) { if (vz < 0) { on = false; continue; } on ? ctx.lineTo(x, y) : ctx.moveTo(x, y); on = true; } ctx.stroke(); };
    const lenA = Math.acos(clamp(dot(a, F), -1, 1)), lenZ = Math.acos(clamp(dot(F, z), -1, 1)), tot = lenA + lenZ || 1;
    const kA = clamp(k * tot / (lenA || 1e-6), 0, 1), kZ = clamp((k * tot - lenA) / (lenZ || 1e-6), 0, 1);
    ctx.globalAlpha = alpha; ctx.lineCap = 'round'; ctx.strokeStyle = st.route; ctx.lineWidth = 1.75; ctx.setLineDash([]); stroke(arc(a, F, kA));
    if (kZ > 0) { ctx.setLineDash([3, 5]); ctx.lineWidth = 1.5; stroke(arc(F, z, kZ)); ctx.setLineDash([]); }
    ctx.font = '500 12px ' + st.font; ctx.textBaseline = 'middle';
    for (const [v, code, show] of [[a, o, clamp(k * 5, 0, 1)], [z, dst, clamp(k * 5 - 4, 0, 1)]]) {   // the airports' names fade in as the line leaves and arrives
      const [x, y, vz] = proj(v); if (vz < 0 || !show) continue; ctx.globalAlpha = alpha * show;
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fillStyle = st.mark; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(4,6,10,.8)'; ctx.strokeText(code, x + 8, y); ctx.fillStyle = st.mark; ctx.fillText(code, x + 8, y);
    }
    ctx.globalAlpha = 1;
  }

  const drawn = now => reduce ? 1 : ease(clamp((now - selT) / 1100, 0, 1));   // how much of the picked flight's route is drawn
  const letGo = () => { const now = performance.now(); if (sel >= 0 && now > selT && !reduce) left = { i: sel, k: drawn(now), t0: now }; };
  const spotOf = i => spot(P, i, flown(P, performance.now()));
  function draw(now) {
    view(now);
    const B = basis(lon, lat);
    let shown = [[P, 1]];   // a new snapshot: the old flights fade out, then the new ones fade in
    if (swap) { const k = clamp((now - swap.t0) / 1400, 0, 1); shown = k < .45 ? [[swap.old, 1 - k / .45]] : [[P, (k - .45) / .55]];
      if (k >= 1) { if (earth) cardOf(swap.old).free(); swap = null; } }
    if (earth) earth.render(geo, B, S, gdpr, earthCanvas.width, earthCanvas.height, tween && { geo: cfg.layouts[tween.mode](w, h), B: basis(tween.lon + tween.dlon, tween.lat1) }, shown.map(([p, a]) => [cardOf(p), flown(p, now), a]), wave);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    if (flat) flat(lon, lat, geo);
    placeFlights(now, B, P);
    if (!earth) for (const [p, a] of shown) { if (p !== P) placeFlights(now, B, p); drawSquares(p, a); }
    if (left) { const a = 1 - (now - left.t0) / 260; if (a > 0) drawRoute(B, left.i, left.k, now, a); else left = null; }
    if (sel >= 0 && now > selT) drawRoute(B, sel, drawn(now), now);
    const ring = earth ? Math.max(8, planePx(distanceFor(geo.R, geo.h ?? h), geo.h ?? h) * .75) : 7;
    for (const [i, r] of [[sel, ring + 1], [feature, ring], [hoverI, ring]]) {
      if (i < 0 || !P.vis[i] || (i === feature && i !== sel && i !== hoverI && (sel >= 0 || hoverI >= 0 || !flagUp))) continue;   // one ring at a time
      ctx.beginPath(); ctx.arc(P.x[i], P.y[i], r, 0, Math.PI * 2); ctx.strokeStyle = st.mark; ctx.lineWidth = i === sel ? 1.75 : 1.25; ctx.stroke();
    }
    const at = i => i >= 0 && P.vis[i] ? [P.x[i], P.y[i]] : null;
    flagUp = !cfg.onFrame || cfg.onFrame({ feature: at(feature), sel: at(sel), geo, mode, moving: !!tween }) !== false;
  }

  let drew = 0;
  function tick(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (onScreen && mode === 'horizon' && !tween && cfg.spin && !reduce && !drag && hoverI < 0 && now > idleUntil) { lon += cfg.spin * D2R * dt; dirty = true; }
    const live = !reduce || tween || swap || left || (earth && earth.fading) || (sel >= 0 && now - selT < 1200);
    if (earth) earth.pump(3);
    // while the Earth only turns slowly by itself, 60 pictures a second are plenty, whatever the screen can show
    if (onScreen && (dirty || live) && (tween || drag || now - drew > 10)) { dirty = false; drew = now; draw(now); }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // ---------- pointer: drag to turn, tap or click a flight or the Earth ----------
  function nearest(mx, my, rad) {
    let best = -1, bd = rad * rad;
    for (let i = 0; i < P.n; i++) { if (!P.vis[i]) continue; const dx = P.x[i] - mx, dy = P.y[i] - my, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; best = i; } }
    return best;
  }
  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => {
    drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false, touch: e.pointerType !== 'mouse' };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointerup', e => {
    const d = drag; drag = null; delete canvas.dataset.drag; idleUntil = performance.now() + 3500; if (!d) return;
    if (d.moved || performance.now() - d.t0 > 700) return;
    const [mx, my] = local(e), i = nearest(mx, my, d.touch ? 22 : 12);
    const onEarth = (mx - geo.cx) ** 2 + (my - geo.cy) ** 2 < geo.R * geo.R;
    cfg.onClick && cfg.onClick({ flight: i, earth: onEarth, at: [mx, my] });
  });
  canvas.addEventListener('pointercancel', () => { drag = null; delete canvas.dataset.drag; });
  canvas.addEventListener('pointermove', e => {
    if (drag) {
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
      if (!drag.moved) { drag.moved = true; canvas.dataset.drag = '1'; }
      if (tween) { drag.x = e.clientX; drag.y = e.clientY; return; }   // let a move finish; the drag takes over from there
      lon -= (e.clientX - drag.x) / geo.R * 1.4;
      if (mode !== 'horizon') lat = clamp(lat + (e.clientY - drag.y) / geo.R * 1.4, -80 * D2R, 80 * D2R);
      drag.x = e.clientX; drag.y = e.clientY; dirty = true; cfg.onHover && cfg.onHover(-1, null, false); return;
    }
    if (e.pointerType !== 'mouse') return;
    const [mx, my] = local(e), best = tween ? -1 : nearest(mx, my, 12);   // nothing to point at while the Earth is turning
    if (best !== hoverI) { hoverI = best; dirty = true; }
    canvas.style.cursor = best >= 0 ? 'pointer' : '';
    const onEarth = !tween && (mx - geo.cx) ** 2 + (my - geo.cy) ** 2 < geo.R * geo.R;
    cfg.onHover && cfg.onHover(best, best >= 0 ? [P.x[best], P.y[best]] : [mx, my], onEarth);
  });
  canvas.addEventListener('pointerleave', () => { if (hoverI >= 0) { hoverI = -1; dirty = true; } cfg.onHover && cfg.onHover(-1, null, false); });

  return {
    canvases: earth ? [earthCanvas, canvas] : [canvas],
    get mode() { return mode; },
    get stats() { return earth && earth.stats; },   // what the close-up tiles are doing, for checks
    get selected() { return sel; },
    get ready() { return !!earth && earth.ready; },
    // the opening: fly in from the far view to the horizon, flights appearing outward from the part it settles on. Called again on the way, it gets there sooner.
    land(ms) { return moveTo('horizon', cfg.lon0 * D2R, cfg.lat0 * D2R, ms, { wave: unit(50 * D2R, cfg.lon0 * D2R) }); },
    redraw() { size(); draw(performance.now()); },
    size,
    // where a flight is on the canvas, or null when it's out of view
    at: i => i >= 0 && P.vis[i] ? [P.x[i], P.y[i]] : null,
    // turn a flight to the middle of the view; its route starts to draw while the Earth is still settling
    focus(i, ms = 1700) { letGo(); sel = i; hoverI = -1; const p = spotOf(i); selT = performance.now() + (reduce ? -1 : ms * .45);
      return moveTo('focus', Math.atan2(p[1], p[0]), clamp(Math.asin(clamp(p[2], -1, 1)), -70 * D2R, 70 * D2R), ms, { about: p }); },
    unfocus(ms = 1300) { letGo(); const p = sel >= 0 ? spotOf(sel) : null; sel = -1; dirty = true; return moveTo('horizon', lon, cfg.lat0 * D2R, ms, { about: p }); },
    // the side of the Earth the visitor is looking at, as [lat, lon] in degrees
    facing() {
      if (mode === 'focus') return [lat / D2R, wrap(lon) / D2R];
      return under(geo.cx, (Math.max(0, geo.cy - geo.R) + h) / 2) || [lat / D2R, wrap(lon) / D2R];
    },
    // pull back to the whole Earth facing a point; shift says how far the canvas just moved on the page
    pullBack([la, lo], ms, shift) { size(); return moveTo('whole', lo * D2R, clamp(la, -60, 60) * D2R, ms, { shift }); },
    // the view as one picture (a JPEG data URL), for the Globe page to show while it gets ready
    picture(background, maxWidth = 1600) {
      draw(performance.now());
      const c = document.createElement('canvas'), k = Math.min(1, maxWidth / canvas.width); c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
      const x = c.getContext('2d'); x.fillStyle = background; x.fillRect(0, 0, c.width, c.height);
      if (earth) x.drawImage(earthCanvas, 0, 0, c.width, c.height); x.drawImage(canvas, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', .86);
    },
    reset() { if (tween) { const t = tween; tween = null; t.done(); } mode = 'horizon'; sel = -1; left = null; lat = cfg.lat0 * D2R; size(); },
    setFeature(i) { feature = i; dirty = true; },
    select(i) { sel = i; dirty = true; },
    // a new snapshot: the marks fade out and the new ones fade in, and the sun moves to the new moment
    setData(next) { left = null; if (swap && earth && swap.old !== P) cardOf(swap.old).free(); swap = { old: P, t0: performance.now() }; data = next; P = next.P; S = sky(next.raw.t * 1000); if (reduce) { if (earth) cardOf(swap.old).free(); swap = null; } dirty = true; },
  };
}
