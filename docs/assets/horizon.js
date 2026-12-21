// The home page's horizon: the Earth seen from orbit, with every flight from the latest snapshot.
// The Earth is drawn with WebGL 2 from NASA imagery (Blue Marble by day, Black Marble city lights by night), lit by the
// sun where it stood at the snapshot's moment, with a thin atmosphere at the edge. Without WebGL 2 it falls back to a
// flat globe of Natural Earth coastlines. Flights are small marks on a 2D canvas above it, coloured by estimated fuel
// left; each glides a short way back and forth along its real heading around where the snapshot saw it (it is not live).
// Drag turns it; it turns slowly on its own unless the visitor asks for reduced motion, and stops while off screen.
// Three views, each a layout the page supplies: 'horizon' (the first screen), 'focus' (one flight at the centre) and
// 'whole' (the whole Earth, matching the Globe page's first view, used for the hand-off to it). A layout is the Earth's
// centre and radius on the canvas, and optionally k: one over the camera's distance in Earth radii, for a view with real
// perspective like the Globe page's (0, the default, is the flat far-away view), sky: how bright to draw the stars (1 by default), and skyTop: a height in pixels over which the stars fade in from the canvas's top edge.
// Behind the Earth is the sky as it really was at the snapshot's moment (sky.js).
import { sky, skyGL } from './sky.js?v=d9c2321813';
const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const wrap = a => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
const unit = (la, lo) => [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];

// ---------- data ----------
export async function loadData(src) {
  const d = typeof src === 'string' ? await (await fetch(src)).json() : src;
  const n = d.pts.length / 4;
  // each flight as a point on the unit sphere (x, y, z), the direction it is heading (a unit vector along the ground),
  // its fuel, and a phase so the marks don't all glide in step
  const P = { n, px: new Float32Array(n), py: new Float32Array(n), pz: new Float32Array(n),
    hx: new Float32Array(n), hy: new Float32Array(n), hz: new Float32Array(n), f: new Float32Array(n), ph: new Float32Array(n),
    x: new Float32Array(n), y: new Float32Array(n), vis: new Uint8Array(n) };
  for (let i = 0; i < n; i++) {
    const la = d.pts[i * 4] * D2R, lo = d.pts[i * 4 + 1] * D2R, th = d.pts[i * 4 + 3] * D2R;
    const [x, y, z] = unit(la, lo), sl = Math.sin(la), cl = Math.cos(la), so = Math.sin(lo), co = Math.cos(lo);
    P.px[i] = x; P.py[i] = y; P.pz[i] = z; P.f[i] = d.pts[i * 4 + 2];
    // heading: clockwise from north, so north * cos + east * sin
    P.hx[i] = -sl * co * Math.cos(th) - so * Math.sin(th);
    P.hy[i] = -sl * so * Math.cos(th) + co * Math.sin(th);
    P.hz[i] = cl * Math.cos(th);
    P.ph[i] = ((i * 2654435761) >>> 0) / 4294967296;
  }
  return { raw: d, P };
}

// fuel left (0 to 1) to a colour: red near the reserve (under 10%), amber when low (around 30%), and the third stop
// (a quiet white) from 50% up, matching the Globe page
export function rampColor(stops, t) {
  const [a, b, k] = t < .1 ? [stops[0], stops[0], 0] : t < .3 ? [stops[0], stops[1], (t - .1) / .2] : [stops[1], stops[2], Math.min(1, (t - .3) / .2)];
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

// ---------- the Earth in WebGL 2: one full-canvas triangle, each pixel finds its point on the sphere ----------
const VS = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
const FS = `#version 300 es
precision highp float;
uniform vec2 uC;uniform float uR,uAtm,uHas,uK;uniform vec3 uEx,uEy,uEz,uSun,uSunC;uniform sampler2D uDay,uNight;
out vec4 o;
const float PI=3.14159265;
void main(){
  vec2 p=(gl_FragCoord.xy-uC)/uR;float r2=dot(p,p);
  if(r2>1.){
    // the atmosphere just past the edge: a thin blue band, bright where the sun lights it, faint over the night side
    float r=sqrt(r2),d=(r-1.)/uAtm;if(d>=1.){o=vec4(0.);return;}
    float day=smoothstep(-.3,.4,dot(vec3(p/r,0.),uSunC));
    float a=pow(1.-d,2.4)*(.12+.78*day);
    o=vec4(mix(vec3(.12,.2,.42),vec3(.42,.66,1.),day)*a,a);return;
  }
  // the point of the Earth this pixel sees, in the camera's frame, and the direction back to the camera from there
  float zo=sqrt(1.-r2),k2=1.-uK*uK,pa=1.+r2*uK*uK/k2;
  vec3 n=vec3(p*(1.-zo*uK)/(pa*sqrt(k2)),(r2*uK/k2+zo)/pa),v=normalize(vec3(-n.xy*uK,1.-n.z*uK));
  float z=dot(n,v);vec3 w=n.x*uEx+n.y*uEy+n.z*uEz;
  float lat=asin(clamp(w.z,-1.,1.)),t=atan(w.y,w.x)/(2.*PI)+.5;
  // two ways to read the longitude; use the one without a jump here, so there is no seam at 180 degrees
  float uA=fract(t),uB=fract(t+.5)-.5,u=fwidth(uA)<=fwidth(uB)+1e-6?uA:uB;
  vec2 uv=vec2(u,.5-lat/PI);
  vec3 base=mix(vec3(.025,.04,.07),texture(uDay,uv).rgb,uHas);vec2 L=texture(uNight,uv).rg*uHas;
  float sd=dot(w,uSun),lit=smoothstep(-.1,.18,sd);
  vec3 dayc=base*(.62+.5*smoothstep(-.05,.7,sd));
  vec3 night=base*vec3(.13,.15,.2)+vec3(1.,.8,.52)*pow(L.r,1.15)*1.5;
  vec3 col=mix(night,dayc,lit);
  // the sun's glint off the sea, and a warm line where day turns to night
  vec3 h=normalize(uSunC+v);
  col+=vec3(1.,.93,.8)*pow(max(dot(n,h),0.),70.)*L.g*lit*.45;
  col+=vec3(1.,.5,.2)*exp(-sd*sd/.004)*.05;
  // seen edge-on near the limb, the air hazes the surface blue
  float fr=pow(1.-z,2.6);col=mix(col,vec3(.36,.58,.95)*(.18+.82*lit),fr*(.25+.45*lit));
  o=vec4(col,1.);
}`;

function makeEarth(canvas, imagery, skyAssets, onReady) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  let prog;
  try {
    prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) { console.warn('Home globe: WebGL shader failed, using the flat globe', e); return null; }
  gl.useProgram(prog);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; for (const n of ['uC', 'uR', 'uAtm', 'uHas', 'uK', 'uEx', 'uEy', 'uEz', 'uSun', 'uSunC', 'uDay', 'uNight']) U[n] = gl.getUniformLocation(prog, n);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const tex = unitNo => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unitNo); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([6, 10, 18, 255])); return t; };
  const T = [tex(0), tex(1)];
  gl.uniform1i(U.uDay, 0); gl.uniform1i(U.uNight, 1);
  gl.bindVertexArray(null);
  // each layer is added over the one behind: the sky, then the Earth and its air, then the sun's glare
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const stars = skyAssets ? skyGL(gl, skyAssets, onReady) : null;
  let has = 0, hasT0 = 0, lost = false;
  function upload(unitNo, img) {
    if (lost) return;
    gl.activeTexture(gl.TEXTURE0 + unitNo); gl.bindTexture(gl.TEXTURE_2D, T[unitNo]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    onReady();
  }
  const load = url => { const im = new Image(); im.decoding = 'async'; im.src = url; return im.decode().then(() => im); };
  // a small picture first, so the Earth appears quickly, then the sharpest one the screen and graphics card can take
  const max = gl.getParameter(gl.MAX_TEXTURE_SIZE), pick = imagery.day.filter(d => d.w <= Math.min(max, imagery.maxWidth)).pop();
  Promise.all([load(imagery.day[0].url), load(imagery.lights)]).then(([d, l]) => {
    upload(0, d); upload(1, l); hasT0 = performance.now(); has = 1e-3;
    if (pick && pick !== imagery.day[0]) load(pick.url).then(im => upload(0, im)).catch(() => {});
  }).catch(e => console.warn('Home globe: imagery failed to load', e));
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  return {
    get lost() { return lost; },
    get fading() { return (has > 0 && has < 1) || (stars && stars.fading); },
    render(geo, B, S, dpr, W, H) {
      if (lost) return;
      const sun = S.sun.dir;
      if (has > 0 && has < 1) has = clamp((performance.now() - hasT0) / 700, 1e-3, 1);
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      // the sky's camera: the same lens as the Globe page (38 degrees top to bottom), turned so that the Earth's centre
      // falls where the layout draws it. Close in, that leaves it looking out over the edge of the Earth.
      const f = H / 2 / Math.tan(19 * D2R), ox = geo.cx * dpr - W / 2, oy = H / 2 - geo.cy * dpr, n = Math.hypot(ox, oy, f);
      const a = [ox / n, oy / n, f / n], k = 1 / (1 + a[2]);   // the turn that takes `a` to straight ahead, by the shortest way
      const Q = [[1 - a[0] * a[0] * k, -a[0] * a[1] * k, -a[0]], [-a[0] * a[1] * k, 1 - a[1] * a[1] * k, -a[1]], [a[0], a[1], a[2]]];
      const cam = { f, W, H, m: [0, 1, 2].map(i => [0, 1, 2].map(j => Q[0][j] * B.ex[i] + Q[1][j] * B.ey[i] - Q[2][j] * B.ez[i])) };
      const far = Math.hypot(geo.R * dpr, f) / (geo.R * dpr), disc = { cx: geo.cx * dpr, cy: H - geo.cy * dpr, R: geo.R * dpr };
      if (stars) stars.back(cam, S, B.ez.map(v => v * far), dpr, ease(has) * (geo.sky ?? 1), (geo.skyTop || 0) * dpr);
      gl.useProgram(prog); gl.bindVertexArray(vao);
      gl.uniform2f(U.uC, geo.cx * dpr, H - geo.cy * dpr); gl.uniform1f(U.uR, geo.R * dpr);
      gl.uniform1f(U.uAtm, clamp(14 / geo.R, .012, .05)); gl.uniform1f(U.uHas, ease(has)); gl.uniform1f(U.uK, geo.k || 0);
      gl.uniform3fv(U.uEx, B.ex); gl.uniform3fv(U.uEy, B.ey); gl.uniform3fv(U.uEz, B.ez);
      gl.uniform3fv(U.uSun, sun); gl.uniform3f(U.uSunC, dot(sun, B.ex), dot(sun, B.ey), dot(sun, B.ez));
      gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
      if (stars) stars.front(cam, S, disc, dpr);
    },
  };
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
  let lon = cfg.lon0 * D2R, lat = cfg.lat0 * D2R, mode = 'horizon', tween = null, geo = { cx: 0, cy: 0, R: 1 };
  let drag = null, idleUntil = 0, hoverI = -1, sel = -1, selT = 0, feature = cfg.feature, last = performance.now();
  let layerA = 1, swap = null;
  let onScreen = true;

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
  function view(now) {
    if (!tween) { geo = cfg.layouts[mode](w, h); return; }
    const k0 = clamp((now - tween.t0) / tween.ms, 0, 1), k = ease(k0), to = cfg.layouts[tween.mode](w, h), fr = tween.geo;
    const dip = 1 - tween.dip * Math.sin(Math.PI * k);
    geo = { cx: fr.cx + (to.cx - fr.cx) * k, cy: fr.cy + (to.cy - fr.cy) * k, R: (fr.R + (to.R - fr.R) * k) * dip, k: (fr.k || 0) + ((to.k || 0) - (fr.k || 0)) * k,
      sky: (fr.sky ?? 1) + ((to.sky ?? 1) - (fr.sky ?? 1)) * k, skyTop: (fr.skyTop || 0) + ((to.skyTop || 0) - (fr.skyTop || 0)) * k };
    lon = tween.lon + tween.dlon * k; lat = tween.lat + (tween.lat1 - tween.lat) * k;
    if (k0 >= 1) { const t = tween; tween = null; mode = t.mode; t.done(); }
  }
  function moveTo(m, lon1, lat1, ms, shift) {
    const now = performance.now(); view(now);
    if (tween) tween.done();
    const g = shift ? { ...geo, cx: geo.cx + shift[0], cy: geo.cy + shift[1] } : { ...geo };
    const dlon = wrap(lon1 - lon), ang = Math.acos(clamp(dot(unit(lat, lon), unit(lat1, lon1)), -1, 1));
    return new Promise(done => {
      if (reduce || !ms) { mode = m; lon = lon + dlon; lat = lat1; tween = null; dirty = true; done(); return; }
      tween = { t0: now, ms, mode: m, geo: g, lon, dlon, lat, lat1, dip: m === 'focus' ? .22 * clamp(ang / 1.6, 0, 1) : 0, done };
      dirty = true;
    });
  }

  // ---------- drawing ----------
  const NB = 12, NA = 3;
  const binColor = Array.from({ length: NB }, (_, b) => b === 11 ? st.unknown : rampColor(st.ramp, b / 10));
  const binOf = f => f < 0 ? 11 : Math.round(clamp(f, 0, 1) * 10);
  const groups = Array.from({ length: NB * NA }, () => []);
  const PERIOD = 10, SPAN = 1.1 * D2R;  // each mark glides 1.1 degrees of arc (about 120 km) along its heading every 10 s

  function drawFlights(now, B, dataP, alpha, hold) {
    const { cx, cy, R } = geo, drift = !reduce, T = now / 1000, K = geo.k || 0, Kc = Math.sqrt(1 - K * K);
    for (const g of groups) g.length = 0;
    dataP.vis.fill(0);
    for (let i = 0; i < dataP.n; i++) {
      let x = dataP.px[i], y = dataP.py[i], z = dataP.pz[i], a = NA - 1;
      if (drift && !hold.includes(i)) {
        const s = (T / PERIOD + dataP.ph[i]) % 1, d = (s - .5) * SPAN, c = Math.cos(d), sn = Math.sin(d);
        x = x * c + dataP.hx[i] * sn; y = y * c + dataP.hy[i] * sn; z = z * c + dataP.hz[i] * sn;
        a = Math.min(NA - 1, Math.floor(Math.min(s, 1 - s) / .16 * NA));
      }
      const vz = x * B.ez[0] + y * B.ez[1] + z * B.ez[2]; if (vz <= K + .02) continue;
      const Rk = R * Kc / (1 - vz * K);   // with perspective, what is nearer the camera is drawn larger
      const X = cx + Rk * (x * B.ex[0] + y * B.ex[1] + z * B.ex[2]), Y = cy - Rk * (x * B.ey[0] + y * B.ey[1] + z * B.ey[2]);
      if (X < -8 || X > w + 8 || Y < -8 || Y > h + 8) continue;
      dataP.x[i] = X; dataP.y[i] = Y; dataP.vis[i] = 1 + ((vz - K) / (1 - K) * 254 | 0);
      groups[binOf(dataP.f[i]) * NA + a].push(i);
    }
    const sz = st.planeSize * clamp(R / 900, .9, 1.35);
    for (let a = 0; a < NA; a++) {
      // a dark edge under each mark keeps it readable over bright desert and ice
      ctx.globalAlpha = alpha * (a + 1) / NA * .7; ctx.beginPath();
      for (let b = 0; b < NB; b++) for (const i of groups[b * NA + a]) { const k = sz * (.55 + .45 * dataP.vis[i] / 255) + 1.6; ctx.rect(dataP.x[i] - k / 2, dataP.y[i] - k / 2, k, k); }
      ctx.fillStyle = 'rgba(4,6,10,.75)'; ctx.fill();
      for (let b = 0; b < NB; b++) {
        const g = groups[b * NA + a]; if (!g.length) continue;
        ctx.globalAlpha = alpha * (a + 1) / NA; ctx.beginPath();
        for (const i of g) { const k = sz * (.55 + .45 * dataP.vis[i] / 255); ctx.rect(dataP.x[i] - k / 2, dataP.y[i] - k / 2, k, k); }
        ctx.fillStyle = binColor[b]; ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // a flight's route: flown (solid) from where it left to where it is, still to fly (dashed) to where it's going
  function drawRoute(B, i, k) {
    const d = data.raw, [, o, dst] = d.meta[i], A = d.at && d.at[o], Z = d.at && d.at[dst]; if (!A || !Z) return;
    const F = [P.px[i], P.py[i], P.pz[i]], a = unit(A[0] * D2R, A[1] * D2R), z = unit(Z[0] * D2R, Z[1] * D2R);
    const K = geo.k || 0, proj = v => { const vz = dot(v, B.ez), Rk = geo.R * Math.sqrt(1 - K * K) / (1 - vz * K); return [geo.cx + Rk * dot(v, B.ex), geo.cy - Rk * dot(v, B.ey), vz - K]; };
    const slerp = (p, q, t) => { const om = Math.acos(clamp(dot(p, q), -1, 1)); if (om < 1e-6) return p; const s = Math.sin(om);
      return [0, 1, 2].map(j => (Math.sin((1 - t) * om) * p[j] + Math.sin(t * om) * q[j]) / s); };
    const arc = (p, q, t1) => { const pts = []; const n = 72; for (let j = 0; j <= n * t1; j++) pts.push(proj(slerp(p, q, j / n))); return pts; };
    const stroke = pts => { ctx.beginPath(); let on = false; for (const [x, y, vz] of pts) { if (vz < 0) { on = false; continue; } on ? ctx.lineTo(x, y) : ctx.moveTo(x, y); on = true; } ctx.stroke(); };
    const lenA = Math.acos(clamp(dot(a, F), -1, 1)), lenZ = Math.acos(clamp(dot(F, z), -1, 1)), tot = lenA + lenZ || 1;
    const kA = clamp(k * tot / (lenA || 1e-6), 0, 1), kZ = clamp((k * tot - lenA) / (lenZ || 1e-6), 0, 1);
    ctx.lineCap = 'round'; ctx.strokeStyle = st.route; ctx.lineWidth = 1.75; ctx.setLineDash([]); stroke(arc(a, F, kA));
    if (kZ > 0) { ctx.setLineDash([3, 5]); ctx.lineWidth = 1.5; stroke(arc(F, z, kZ)); ctx.setLineDash([]); }
    ctx.font = '500 12px ' + st.font; ctx.textBaseline = 'middle';
    for (const [v, code, show] of [[a, o, true], [z, dst, kZ >= 1]]) {
      const [x, y, vz] = proj(v); if (vz < 0 || !show) continue;
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fillStyle = st.mark; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(4,6,10,.8)'; ctx.strokeText(code, x + 8, y); ctx.fillStyle = st.mark; ctx.fillText(code, x + 8, y);
    }
  }

  function draw(now) {
    view(now);
    const B = basis(lon, lat);
    if (earth) earth.render(geo, B, S, gdpr, earthCanvas.width, earthCanvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    if (flat) flat(lon, lat, geo);
    const hold = [feature, sel];
    if (swap) {
      const k = clamp((now - swap.t0) / 1400, 0, 1);
      if (k < .45) drawFlights(now, B, swap.old, 1 - k / .45, hold.map(() => -1));
      else drawFlights(now, B, P, (k - .45) / .55, hold);
      if (k >= 1) swap = null;
    } else drawFlights(now, B, P, layerA, hold);
    if (sel >= 0 && !tween) drawRoute(B, sel, reduce ? 1 : ease(clamp((now - selT) / 800, 0, 1)));
    for (const [i, r] of [[sel, 8], [feature, 7], [hoverI, 6]]) {
      if (i < 0 || !P.vis[i] || (i === feature && sel >= 0)) continue;
      ctx.beginPath(); ctx.arc(P.x[i], P.y[i], r, 0, Math.PI * 2); ctx.strokeStyle = st.mark; ctx.lineWidth = i === sel ? 1.75 : 1.25; ctx.stroke();
    }
    const at = i => i >= 0 && P.vis[i] ? [P.x[i], P.y[i]] : null;
    cfg.onFrame && cfg.onFrame({ feature: at(feature), sel: at(sel), geo, mode, moving: !!tween });
  }

  function tick(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (onScreen && mode === 'horizon' && !tween && cfg.spin && !reduce && !drag && hoverI < 0 && now > idleUntil) { lon += cfg.spin * D2R * dt; dirty = true; }
    const live = !reduce || tween || swap || (earth && earth.fading) || (sel >= 0 && now - selT < 900);
    if (onScreen && (dirty || live)) { dirty = false; draw(now); }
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
      if (!drag.moved) { drag.moved = true; canvas.dataset.drag = '1'; if (tween) { const t = tween; view(performance.now()); tween = null; mode = t.mode; t.done(); } }
      lon -= (e.clientX - drag.x) / geo.R * 1.4;
      if (mode !== 'horizon') lat = clamp(lat + (e.clientY - drag.y) / geo.R * 1.4, -80 * D2R, 80 * D2R);
      drag.x = e.clientX; drag.y = e.clientY; dirty = true; cfg.onHover && cfg.onHover(-1, null, false); return;
    }
    if (e.pointerType !== 'mouse') return;
    const [mx, my] = local(e), best = nearest(mx, my, 12);
    if (best !== hoverI) { hoverI = best; dirty = true; }
    canvas.style.cursor = best >= 0 ? 'pointer' : '';
    const onEarth = (mx - geo.cx) ** 2 + (my - geo.cy) ** 2 < geo.R * geo.R;
    cfg.onHover && cfg.onHover(best, best >= 0 ? [P.x[best], P.y[best]] : [mx, my], onEarth);
  });
  canvas.addEventListener('pointerleave', () => { if (hoverI >= 0) { hoverI = -1; dirty = true; } cfg.onHover && cfg.onHover(-1, null, false); });

  return {
    canvases: earth ? [earthCanvas, canvas] : [canvas],
    get mode() { return mode; },
    get selected() { return sel; },
    size,
    // turn a flight to the middle of the view and draw its route
    focus(i, ms = 1300) { sel = i; hoverI = -1; const d = describe(data, i); selT = performance.now() + (reduce ? 0 : ms);
      return moveTo('focus', d.lon * D2R, clamp(d.lat, -70, 70) * D2R, ms).then(() => { selT = performance.now(); dirty = true; }); },
    unfocus(ms = 1100) { sel = -1; dirty = true; return moveTo('horizon', lon, cfg.lat0 * D2R, ms); },
    // the side of the Earth the visitor is looking at, as [lat, lon] in degrees
    facing() {
      if (mode === 'focus') return [lat / D2R, wrap(lon) / D2R];
      return under(geo.cx, (Math.max(0, geo.cy - geo.R) + h) / 2) || [lat / D2R, wrap(lon) / D2R];
    },
    // pull back to the whole Earth facing a point; shift says how far the canvas just moved on the page
    pullBack([la, lo], ms, shift) { size(); return moveTo('whole', lo * D2R, clamp(la, -60, 60) * D2R, ms, shift); },
    // the view as one picture (a JPEG data URL), for the Globe page to show while it gets ready
    picture(background, maxWidth = 1600) {
      draw(performance.now());
      const c = document.createElement('canvas'), k = Math.min(1, maxWidth / canvas.width); c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
      const x = c.getContext('2d'); x.fillStyle = background; x.fillRect(0, 0, c.width, c.height);
      if (earth) x.drawImage(earthCanvas, 0, 0, c.width, c.height); x.drawImage(canvas, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', .86);
    },
    reset() { if (tween) { const t = tween; tween = null; t.done(); } mode = 'horizon'; sel = -1; lat = cfg.lat0 * D2R; size(); },
    setFeature(i) { feature = i; dirty = true; },
    select(i) { sel = i; dirty = true; },
    // a new snapshot: the marks fade out and the new ones fade in, and the sun moves to the new moment
    setData(next) { swap = { old: P, t0: performance.now() }; data = next; P = next.P; S = sky(next.raw.t * 1000); if (reduce) swap = null; dirty = true; },
  };
}
