// The sky around the Earth, where it really is at a given moment: the sun, the Moon (with its phase), the five planets
// the eye can see, and the stars of the Yale Bright Star Catalogue, with the Milky Way from NASA's Deep Star Maps behind.
// Positions come from compact textbook formulas (Meeus, "Astronomical Algorithms"; JPL's approximate planet elements),
// good to a small fraction of a degree, which is less than a pixel or two here. tools/check_sky.py compares them with astropy.
//
// One frame is used everywhere: fixed to the Earth, x through 0 N 0 E, y through 0 N 90 E, z through the north pole,
// so a direction here is "the point on the ground with that thing overhead". Distances are in Earth radii.
const D2R = Math.PI / 180, AU = 23454.78;   // one astronomical unit in Earth radii
const sind = a => Math.sin(a * D2R), cosd = a => Math.cos(a * D2R);
const centuries = ms => (ms / 864e5 - 10957.5) / 36525;   // Julian centuries since 2000 Jan 1, 12:00

// how far the Earth has turned: Greenwich mean sidereal time, in radians
export function gmst(ms) {
  const d = ms / 864e5 - 10957.5, T = d / 36525;
  return ((280.46061837 + 360.98564736629 * d + .000387933 * T * T) % 360 + 360) % 360 * D2R;
}
const mul = (A, B) => [0, 1, 2].map(i => [0, 1, 2].map(j => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]));
const app = (M, v) => M.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const rz = a => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
const ry = a => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
const rx = a => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];

// star catalogues give positions for the year 2000; the Earth's axis has drifted a third of a degree since (precession).
// This turns a year-2000 direction into the Earth-fixed frame at the moment asked for. Rows are the frame's x, y, z.
export function starFrame(ms) {
  const T = centuries(ms), s = D2R / 3600;
  const zeta = (2306.2181 * T + .30188 * T * T + .017998 * T * T * T) * s, z = (2306.2181 * T + 1.09468 * T * T + .018203 * T * T * T) * s,
    th = (2004.3109 * T - .42665 * T * T - .041833 * T * T * T) * s;
  return mul(rz(-gmst(ms)), mul(rz(z), mul(ry(-th), rz(zeta))));
}

// JPL's approximate orbits of the planets for 1800 to 2050: a (au), e, inclination, mean longitude, longitude of
// perihelion, longitude of the ascending node (degrees), each with its change per century
const ORBITS = {
  mercury: [.38709927, .20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 3.7e-7, 1.906e-5, -.00594749, 149472.67411175, .16047689, -.12534081],
  venus: [.72333566, .00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 3.9e-6, -4.107e-5, -.0007889, 58517.81538729, .00268329, -.27769418],
  earth: [1.00000261, .01671123, -1.531e-5, 100.46457166, 102.93768193, 0, 5.62e-6, -4.392e-5, -.01294668, 35999.37244981, .32327364, 0],
  mars: [1.52371034, .0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 1.847e-5, 7.882e-5, -.00813131, 19140.30268499, .44441088, -.29257343],
  jupiter: [5.202887, .04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -1.1607e-4, -1.3253e-4, -.00183714, 3034.74612775, .21252668, .20469106],
  saturn: [9.53667594, .05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -.0012506, -5.0991e-4, .00193609, 1222.49362201, -.41897216, -.28867794],
};
// a planet's place around the sun, in au, in the plane of the Earth's orbit as it lay in 2000
function helio(name, T) {
  const o = ORBITS[name], [a, e, I, L, peri, node] = [0, 1, 2, 3, 4, 5].map(k => o[k] + o[k + 6] * T);
  const M = ((L - peri) % 360 + 540) % 360 - 180, w = peri - node;
  let E = M + e / D2R * sind(M);
  for (let k = 0; k < 6; k++) E += (M - (E - e / D2R * sind(E))) / (1 - e * cosd(E));
  const x = a * (cosd(E) - e), y = a * Math.sqrt(1 - e * e) * sind(E);
  return app(mul(rz(node * D2R), mul(rx(I * D2R), rz(w * D2R))), [x, y, 0]);
}
// brightness (visual magnitude; lower is brighter) from the distances to the sun and the Earth (au) and the phase angle (degrees)
const MAG = {
  mercury: (r, d, a) => -.42 + 5 * Math.log10(r * d) + .038 * a - .000273 * a * a + 2e-6 * a * a * a,
  venus: (r, d, a) => -4.4 + 5 * Math.log10(r * d) + .0009 * a + .000239 * a * a - 6.5e-7 * a * a * a,
  mars: (r, d, a) => -1.52 + 5 * Math.log10(r * d) + .016 * a,
  jupiter: (r, d, a) => -9.4 + 5 * Math.log10(r * d) + .005 * a,
  saturn: (r, d, a) => -8.88 + 5 * Math.log10(r * d) + .044 * a,
};
const TINT = { mercury: [1, .93, .84], venus: [1, .98, .9], mars: [1, .62, .38], jupiter: [1, .93, .8], saturn: [1, .9, .68] };
const len = v => Math.hypot(v[0], v[1], v[2]), norm = v => { const l = len(v); return [v[0] / l, v[1] / l, v[2] / l]; };

// Everything that moves, at one moment. Each direction is a unit vector in the Earth-fixed frame, from the Earth's centre.
//   sun {dir, dist}   moon {dir, dist, lit (0 new to 1 full), north (the Moon's own north pole)}
//   planets [{name, dir, mag, tint}]   frame: starFrame(ms)
export function sky(ms) {
  const T = centuries(ms), F = starFrame(ms), ecl = rx(23.4392911 * D2R), toEarth = mul(F, ecl);
  const E = helio('earth', T), sunV = app(toEarth, [-E[0], -E[1], -E[2]]);
  const planets = Object.keys(MAG).map(name => {
    const p = helio(name, T), g = [p[0] - E[0], p[1] - E[1], p[2] - E[2]], r = len(p), d = len(g);
    const a = Math.acos(Math.max(-1, Math.min(1, (p[0] * g[0] + p[1] * g[1] + p[2] * g[2]) / r / d))) / D2R;
    return { name, dir: norm(app(toEarth, g)), mag: MAG[name](r, d, a), tint: TINT[name] };
  });
  // the Moon: the main terms of its motion (Astronomical Almanac's low-precision series), about a quarter of a degree
  const lon = 218.32 + 481267.881 * T + 6.29 * sind(135 + 477198.87 * T) - 1.27 * sind(259.3 - 413335.36 * T) + .66 * sind(235.7 + 890534.22 * T)
    + .21 * sind(269.9 + 954397.74 * T) - .19 * sind(357.5 + 35999.05 * T) - .11 * sind(186.5 + 966404.03 * T);
  const lat = 5.13 * sind(93.3 + 483202.02 * T) + .28 * sind(228.2 + 960400.89 * T) - .28 * sind(318.3 + 6003.15 * T) - .17 * sind(217.6 - 407332.21 * T);
  const par = .9508 + .0518 * cosd(135 + 477198.87 * T) + .0095 * cosd(259.3 - 413335.36 * T) + .0078 * cosd(235.7 + 890534.22 * T) + .0028 * cosd(269.9 + 954397.74 * T);
  const ofDate = mul(rz(-gmst(ms)), rx((23.4392911 - .0130042 * T) * D2R));
  const moonDir = app(ofDate, [cosd(lat) * cosd(lon), cosd(lat) * sind(lon), sind(lat)]), sunDir = norm(sunV);
  const cosEl = moonDir[0] * sunDir[0] + moonDir[1] * sunDir[1] + moonDir[2] * sunDir[2];
  // the Moon's north pole leans only a degree and a half from the pole of the Earth's orbit
  return { sun: { dir: sunDir, dist: len(sunV) * AU }, frame: F, planets,
    moon: { dir: moonDir, dist: 1 / sind(par), lit: (1 - cosEl) / 2, north: norm(app(ofDate, [0, 0, 1])) } };
}

// ---------- the star file (tools/make_sky.py): directions for the year 2000, brightness and colour ----------
// a star's colour from its temperature (a fit to the colour of a glowing body), washed out the way the eye sees it
function starTint(k) {
  const t = Math.max(10, Math.min(400, k / 100));
  const r = t <= 66 ? 1 : Math.min(1, 1.2929 * Math.pow(t - 60, -.1332)), b = t >= 66 ? 1 : t <= 19 ? 0 : Math.max(0, Math.min(1, .5432 * Math.log(t - 10) - 1.1963));
  const g = Math.max(0, Math.min(1, t <= 66 ? .3901 * Math.log(t) - .6318 : 1.1299 * Math.pow(t - 60, -.0755)));
  return [r, g, b].map(v => 1 - (1 - v) * .62);
}
export async function loadStars(url) {
  const dv = new DataView(await (await fetch(url)).arrayBuffer()), n = dv.byteLength / 6;
  const dir = new Float32Array(n * 3), mag = new Float32Array(n), tint = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const ra = dv.getUint16(i * 6, true) / 65536 * 2 * Math.PI, dec = dv.getInt16(i * 6 + 2, true) / 32767 * Math.PI / 2;
    dir.set([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)], i * 3);
    mag[i] = dv.getUint8(i * 6 + 4) / 25 - 2; tint.set(starTint(dv.getUint8(i * 6 + 5) * 200), i * 3);
  }
  return { n, dir, mag, tint };
}

// ---------- drawing the sky with WebGL 2, for the home page's globe ----------
// The camera is given as `cam`: m, a 3x3 whose columns are the camera's right, up and forward in the Earth-fixed frame;
// f, its focal length in canvas pixels; and W, H, the canvas size. Each layer is laid over what is behind it, as
// see-through as it is dim, so the page's own background shows between the stars.
const TRI = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
const MILKY = `#version 300 es
precision highp float;
uniform mat3 uM;uniform vec2 uHalf;uniform float uF,uGain;uniform vec2 uTop;uniform sampler2D uTex;out vec4 o;
const float PI=3.14159265;
void main(){
  vec3 d=uM*normalize(vec3(gl_FragCoord.xy-uHalf,uF));
  float t=.5-atan(d.y,d.x)/(2.*PI),uA=fract(t),uB=fract(t+.5)-.5,u=fwidth(uA)<=fwidth(uB)+1e-6?uA:uB;
  vec3 c=texture(uTex,vec2(u,.5-asin(clamp(d.z,-1.,1.))/PI)).rgb;
  c=c*c*.8*uGain*(uTop.y>0.?smoothstep(uTop.x,uTop.x+uTop.y,2.*uHalf.y-gl_FragCoord.y):1.);
  o=vec4(c,max(c.r,max(c.g,c.b)));
}`;
const STAR_V = `#version 300 es
in vec3 aDir;in float aMag;in vec3 aTint;
uniform mat3 uM;uniform vec2 uHalf;uniform float uF,uDpr,uGain;uniform vec2 uTop;out vec4 vC;out float vR;
void main(){
  vec3 c=uM*aDir;
  if(c.z<.05){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;vC=vec4(0.);vR=1.;return;}
  gl_Position=vec4(c.xy/c.z*uF/uHalf,0.,1.);
  // brighter stars are a little larger and much brighter, the way a camera's lens spreads them
  float r=uDpr*(.8+.36*max(0.,5.4-aMag)+.05*pow(max(0.,1.5-aMag),2.));
  float b=clamp(pow(10.,-.4*(aMag-5.9)),.0,1.)*uGain;
  if(uTop.y>0.)b*=smoothstep(uTop.x,uTop.x+uTop.y,(1.-gl_Position.y)*uHalf.y);
  vR=r;gl_PointSize=r*2.+2.;vC=vec4(mix(vec3(1.),aTint,clamp(b*1.6,.0,1.))*b,b);
}`;
const STAR_F = `#version 300 es
precision highp float;in vec4 vC;in float vR;out vec4 o;
void main(){float d=length(gl_PointCoord-.5)*(vR*2.+2.)/vR;o=vC*exp(-d*d*1.9);}`;
const MOON = `#version 300 es
precision highp float;
uniform vec2 uAt;uniform float uRad,uGain;uniform vec3 uR,uU,uT,uSun,uBx,uBy,uBz,uEarth;uniform sampler2D uTex;out vec4 o;
const float PI=3.14159265;
void main(){
  vec2 p=(gl_FragCoord.xy-uAt)/uRad;float r2=dot(p,p),edge=1.-smoothstep(1.-2./uRad,1.,sqrt(r2));
  if(edge<=0.){o=vec4(0.);return;}
  vec3 n=p.x*uR+p.y*uU-sqrt(max(0.,1.-r2))*uT;
  vec2 uv=vec2(atan(dot(n,uBy),dot(n,uBx))/(2.*PI)+.5,.5-asin(clamp(dot(n,uBz),-1.,1.))/PI);
  vec3 alb=pow(texture(uTex,uv).rgb,vec3(1.5))*1.7;
  // the Moon's dusty surface scatters light back evenly, so the lit part is almost flat right to the edge
  float mu0=dot(n,uSun),mu=max(dot(n,-uT),0.);
  float lit=mu0>0.?2.*mu0/(mu0+mu+1e-3)*(.55+.45*mu0):0.;lit*=smoothstep(0.,.06,mu0);
  // the dark part is faintly lit by the Earth (earthshine), more when the Earth looks full from the Moon
  vec3 c=alb*(vec3(1.,.98,.94)*lit+vec3(.55,.7,1.)*.035*uEarth.x);
  o=vec4(c*uGain*edge,edge);
}`;
const SUN = `#version 300 es
precision highp float;
uniform vec2 uAt,uC;uniform float uRad,uR,uVis,uLow,uDpr,uBehind;out vec4 o;
void main(){
  vec2 q=gl_FragCoord.xy-uAt;float d=length(q)/uRad;
  // seen low through the air the sun goes orange, as at any sunset
  vec3 tint=mix(vec3(1.,.97,.9),vec3(1.,.6,.3),uLow);
  float disc=1.-smoothstep(.9,1.15,d);
  float glow=1.6/(1.+d*d*.6)+.5/(1.+d*.22)*exp(-d*.035);
  vec3 c=tint*(disc*3.+glow)*uVis;
  // just behind the edge of the Earth it lights the thin line of air there, the first moment of a sunrise from orbit
  vec2 e=gl_FragCoord.xy-uC;float re=length(e);vec2 lp=uC+normalize(uAt-uC)*uR;
  float ring=exp(-pow((re-uR)/(2.2*uDpr),2.)),along=exp(-dot(gl_FragCoord.xy-lp,gl_FragCoord.xy-lp)/pow(uR*.16,2.));
  c+=mix(vec3(1.,.45,.15),vec3(1.,.85,.65),uBehind)*ring*along*uBehind*1.6;
  c=min(c,vec3(1.));o=vec4(c,max(c.r,max(c.g,c.b)));
}`;

// Big pictures, sent to the graphics card in strips. In one piece, a large one stops the page for up to a fifth of a second;
// here each is unpacked off the main thread and goes over a few milliseconds a frame, whenever pump(ms) is called.
// load(url, options) answers with { tex, width } once it is all there: grey keeps one channel, aniso sharpens it at a slant, wrap repeats it sideways.
export function pictures(gl) {
  const queue = [], T = gl.TEXTURE_2D, UNIT = 15, max = gl.getParameter(gl.MAX_TEXTURE_SIZE), how = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  const unpack = async url => { let bm;
    try { const r = await fetch(url); if (!r.ok) throw r.status; bm = await createImageBitmap(await r.blob(), how); }
    catch { const im = new Image(); im.src = url; await im.decode(); bm = await createImageBitmap(im); }
    return bm.width <= max ? bm : createImageBitmap(bm, { ...how, resizeWidth: max, resizeHeight: Math.round(bm.height * max / bm.width) }); };
  return {
    get busy() { return queue.length > 0; },
    load: async (url, { grey = false, aniso = 0, wrap = false } = {}) => { const bm = await unpack(url); return new Promise(ok => queue.push({ bm, grey, aniso, wrap, y: 0, tex: null, ok })); },
    pump(ms) {
      const t0 = performance.now();
      while (queue.length) {
        const j = queue[0], { bm } = j, w = bm.width, h = bm.height; gl.activeTexture(gl.TEXTURE0 + UNIT);
        if (!j.tex) {
          gl.bindTexture(T, j.tex = gl.createTexture()); gl.texStorage2D(T, Math.floor(Math.log2(Math.max(w, h))) + 1, j.grey ? gl.R8 : gl.RGBA8, w, h);
          gl.texParameteri(T, gl.TEXTURE_WRAP_S, j.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          const ext = j.aniso && gl.getExtension('EXT_texture_filter_anisotropic'); if (ext) gl.texParameterf(T, ext.TEXTURE_MAX_ANISOTROPY_EXT, j.aniso);
        } else gl.bindTexture(T, j.tex);
        const n = Math.min(h - j.y, Math.max(32, Math.floor(7e5 / w)));
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, j.y); gl.texSubImage2D(T, 0, 0, j.y, w, n, j.grey ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, bm); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        if ((j.y += n) >= h) { gl.generateMipmap(T); bm.close(); queue.shift(); j.ok({ tex: j.tex, width: w }); }
        if (performance.now() - t0 >= ms) return;
      }
    },
  };
}

export function skyGL(gl, assets, onReady, pics) {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = (vs, fs, uniforms) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const U = {}; for (const n of uniforms) U[n] = gl.getUniformLocation(p, n); return { p, U }; };
  let milky, star, moon, sunP;
  try {
    milky = program(TRI, MILKY, ['uM', 'uHalf', 'uF', 'uGain', 'uTop', 'uTex']);
    star = program(STAR_V, STAR_F, ['uM', 'uHalf', 'uF', 'uDpr', 'uGain', 'uTop']);
    moon = program(TRI, MOON, ['uAt', 'uRad', 'uGain', 'uR', 'uU', 'uT', 'uSun', 'uBx', 'uBy', 'uBz', 'uEarth', 'uTex']);
    sunP = program(TRI, SUN, ['uAt', 'uC', 'uRad', 'uR', 'uVis', 'uLow', 'uDpr', 'uBehind']);
  } catch (e) { console.warn('Sky: shader failed, drawing the Earth without it', e); return null; }
  // one triangle that covers the canvas, for everything but the stars
  const triVao = gl.createVertexArray(); gl.bindVertexArray(triVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  for (const pr of [milky, moon, sunP]) gl.bindAttribLocation(pr.p, 0, 'a');
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  for (const pr of [milky, moon, sunP]) gl.linkProgram(pr.p);
  for (const pr of [milky, moon, sunP]) for (const n in pr.U) pr.U[n] = gl.getUniformLocation(pr.p, n);
  const points = (data, count) => { const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const bufs = {};
    for (const [name, size] of [['aDir', 3], ['aMag', 1], ['aTint', 3]]) { const loc = gl.getAttribLocation(star.p, name);
      bufs[name] = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufs[name]); gl.bufferData(gl.ARRAY_BUFFER, data[name], gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); }
    return { vao, bufs, count }; };
  let stars = null, planets = points({ aDir: new Float32Array(15), aMag: new Float32Array(5), aTint: new Float32Array(15) }, 5);
  gl.bindVertexArray(null);
  const tex = unitNo => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unitNo); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); return t; };
  const T = { milky: tex(2), moon: tex(3) }, has = { milky: 0, moon: 0 }, born = { stars: 0, milky: 0 };
  let lost = false;
  gl.canvas.addEventListener('webglcontextlost', () => { lost = true; });
  const image = (name, unitNo, url) => { if (!url) return; 
    pics.load(url, { wrap: true }).then(({ tex: t }) => { if (lost) return; gl.deleteTexture(T[name]); T[name] = t; gl.activeTexture(gl.TEXTURE0 + unitNo); gl.bindTexture(gl.TEXTURE_2D, t);
      has[name] = 1; born[name] = performance.now(); onReady(); }).catch(e => console.warn('Sky: ' + name + ' failed to load', e)); };
  image('milky', 2, assets.milky); image('moon', 3, assets.moon);
  loadStars(assets.stars).then(s => { if (lost) return; stars = points({ aDir: s.dir, aMag: s.mag, aTint: s.tint }, s.n); gl.bindVertexArray(null); born.stars = performance.now(); onReady(); })
    .catch(e => console.warn('Sky: stars failed to load', e));
  const cols = m => new Float32Array([m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);
  const T3 = m => [0, 1, 2].map(i => [0, 1, 2].map(j => m[j][i]));
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const fadeIn = t => t ? Math.min(1, (performance.now() - t) / 900) : 0;
  let planetsAt = null;
  // where a far-off direction lands on the canvas, in its pixels from the bottom left; z <= 0 means behind the camera
  const place = (cam, d) => { const c = app(T3(cam.m), d); return [cam.W / 2 + c[0] / c[2] * cam.f, cam.H / 2 + c[1] / c[2] * cam.f, c[2]]; };
  return {
    get fading() { return (born.stars && fadeIn(born.stars) < 1) || (born.milky && fadeIn(born.milky) < 1); },
    // behind the Earth: the Milky Way, the stars and planets, the Moon. `eye` is where the camera is, in Earth radii;
    // `top` fades the stars in over that many pixels from the canvas's top edge, for a canvas that starts mid-page.
    back(cam, S, eye, dpr, gain, top = [0, 0]) {
      if (lost) return;
      const camT = T3(cam.m), toCam = mul(camT, S.frame);   // camera <- year-2000 directions
      gl.bindVertexArray(triVao);
      if (has.milky) { gl.useProgram(milky.p); gl.uniformMatrix3fv(milky.U.uM, false, cols(T3(toCam))); gl.uniform2f(milky.U.uHalf, cam.W / 2, cam.H / 2);
        gl.uniform1f(milky.U.uF, cam.f); gl.uniform2fv(milky.U.uTop, top); gl.uniform1f(milky.U.uGain, gain * fadeIn(born.milky)); gl.uniform1i(milky.U.uTex, 2); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      gl.useProgram(star.p); gl.uniform2f(star.U.uHalf, cam.W / 2, cam.H / 2); gl.uniform1f(star.U.uF, cam.f); gl.uniform1f(star.U.uDpr, dpr); gl.uniform2fv(star.U.uTop, top);
      if (stars) { gl.bindVertexArray(stars.vao); gl.uniformMatrix3fv(star.U.uM, false, cols(toCam)); gl.uniform1f(star.U.uGain, gain * fadeIn(born.stars)); gl.drawArrays(gl.POINTS, 0, stars.count); }
      if (planetsAt !== S) { planetsAt = S; const P = S.planets;
        for (const [name, get] of [['aDir', p => p.dir], ['aMag', p => [p.mag]], ['aTint', p => p.tint]]) { gl.bindBuffer(gl.ARRAY_BUFFER, planets.bufs[name]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(P.flatMap(get))); } }
      gl.bindVertexArray(planets.vao); gl.uniformMatrix3fv(star.U.uM, false, cols(camT)); gl.uniform1f(star.U.uGain, gain * fadeIn(born.stars)); gl.drawArrays(gl.POINTS, 0, 5);
      // the Moon, from where the camera is rather than from the Earth's centre: up close that shifts it by a degree or two
      if (has.moon) {
        const M = S.moon, v = [0, 1, 2].map(k => M.dir[k] * M.dist - eye[k]), dist = len(v), t = norm(v), at = place(cam, t);
        const rad = Math.max(1.5 * dpr, cam.f * Math.asin(.2727 / dist) * (assets.moonScale || 1));
        if (at[2] > .05 && at[0] > -rad && at[0] < cam.W + rad && at[1] > -rad && at[1] < cam.H + rad) {
          const right = [cam.m[0][0], cam.m[1][0], cam.m[2][0]], r = norm(right.map((x, k) => x - t[k] * dot3(right, t))), u = cross(r, t);
          const bx = t.map(x => -x), bz = norm(M.north.map((x, k) => x - bx[k] * dot3(M.north, bx))), by = cross(bz, bx);
          gl.bindVertexArray(triVao); gl.useProgram(moon.p); gl.uniform2f(moon.U.uAt, at[0], at[1]); gl.uniform1f(moon.U.uRad, rad); gl.uniform1f(moon.U.uGain, 1);
          gl.uniform3fv(moon.U.uR, r); gl.uniform3fv(moon.U.uU, u); gl.uniform3fv(moon.U.uT, t); gl.uniform3fv(moon.U.uSun, S.sun.dir);
          gl.uniform3fv(moon.U.uBx, bx); gl.uniform3fv(moon.U.uBy, by); gl.uniform3fv(moon.U.uBz, bz); gl.uniform3f(moon.U.uEarth, 1 - M.lit, 0, 0); gl.uniform1i(moon.U.uTex, 3);
          gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.floor(at[0] - rad - 2), Math.floor(at[1] - rad - 2), Math.ceil(rad * 2 + 4), Math.ceil(rad * 2 + 4));
          gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
        }
      }
      gl.bindVertexArray(null);
    },
    // in front of everything: the sun and its glare, unless the Earth (a disc at cx, cy of radius R, in canvas pixels) hides it
    front(cam, S, disc, dpr) {
      if (lost) return;
      const at = place(cam, S.sun.dir); if (at[2] <= .05) return;
      const rad = Math.max(2 * dpr, cam.f * Math.asin(109.1 / S.sun.dist)), air = Math.max(3 * dpr, disc.R * .012);
      const out = Math.hypot(at[0] - disc.cx, at[1] - disc.cy) - disc.R;   // how far the sun is past the Earth's edge
      const vis = Math.max(0, Math.min(1, (out + rad) / (2 * rad + air))), behind = out < rad ? Math.max(0, 1 + (out - rad) / (disc.R * .2 + 6 * rad)) : 0;
      if (vis <= 0 && behind <= 0) return;
      const reach = rad * 120;
      if (at[0] < -reach || at[0] > cam.W + reach || at[1] < -reach || at[1] > cam.H + reach) return;
      gl.bindVertexArray(triVao); gl.useProgram(sunP.p); gl.uniform2f(sunP.U.uAt, at[0], at[1]); gl.uniform2f(sunP.U.uC, disc.cx, disc.cy);
      gl.uniform1f(sunP.U.uRad, rad); gl.uniform1f(sunP.U.uR, disc.R); gl.uniform1f(sunP.U.uVis, vis * vis); gl.uniform1f(sunP.U.uDpr, dpr);
      gl.uniform1f(sunP.U.uLow, Math.max(0, Math.min(1, 1 - (out - rad) / (air * 3)))); gl.uniform1f(sunP.U.uBehind, behind * behind * (1 - vis * .5));
      gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    },
  };
}

// ---------- the same sky as three.js objects, for the Globe page ----------
// `axes` are the scene's directions for this file's x, y and z; the scene is fixed to the Earth, one unit per Earth
// radius, so the Moon sits at its true distance and size. Returns update(ms), which moves everything to a moment and
// gives back the sun's direction in the scene, and frame(camera), to call before each render.
export function skyThree(THREE, scene, axes, assets, dpr) {
  const A = new THREE.Matrix4().makeBasis(axes[0], axes[1], axes[2]);
  const m4 = F => new THREE.Matrix4().set(F[0][0], F[0][1], F[0][2], 0, F[1][0], F[1][1], F[1][2], 0, F[2][0], F[2][1], F[2][2], 0, 0, 0, 0, 1);
  const toScene = d => new THREE.Vector3(d[0], d[1], d[2]).applyMatrix4(A);
  const FAR = 80, gain = { value: 0 }, uDpr = { value: dpr };
  // each layer is laid over what is behind it, as see-through as it is dim, so the page's background shows between the stars
  const ADD = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
  const fixed = new THREE.Group(); fixed.matrixAutoUpdate = false; scene.add(fixed);   // turns with the stars
  const add = (o, order, parent = fixed) => { o.frustumCulled = false; o.renderOrder = order; parent.add(o); return o; };
  const starMat = () => new THREE.ShaderMaterial({ uniforms: { uDpr, uGain: gain }, transparent: true, depthWrite: false, ...ADD,
    vertexShader: `attribute float mag;attribute vec3 tint;uniform float uDpr,uGain;varying vec3 vC;varying float vR;
      void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        float r=uDpr*(.8+.36*max(0.,5.4-mag)+.05*pow(max(0.,1.5-mag),2.)),b=clamp(pow(10.,-.4*(mag-5.9)),0.,1.)*uGain;
        vR=r;gl_PointSize=r*2.+2.;vC=mix(vec3(1.),tint,clamp(b*1.6,0.,1.))*b;}`,
    fragmentShader: `varying vec3 vC;varying float vR;void main(){float d=length(gl_PointCoord-.5)*(vR*2.+2.)/vR;vec3 c=vC*exp(-d*d*1.9);gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));}` });
  const pointsOf = (dir, mag, tint) => { const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(dir, 3)); g.setAttribute('mag', new THREE.BufferAttribute(mag, 1)); g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    return new THREE.Points(g, starMat()); };
  let born = 0;
  loadStars(assets.stars).then(s => { add(pointsOf(s.dir.map(v => v * FAR), s.mag, s.tint), -10); born = performance.now(); }).catch(e => console.warn('Sky: stars failed to load', e));
  const planets = add(pointsOf(new Float32Array(15), new Float32Array(5), new Float32Array(15)), -10, scene);
  // assets.picture(url, options) loads a picture onto the graphics card without holding the page up; its first row is the top one
  if (assets.milky) assets.picture(assets.milky, { mips: false }).then(t => {
    add(new THREE.Mesh(new THREE.SphereGeometry(FAR + 5, 48, 24), new THREE.ShaderMaterial({ uniforms: { uTex: { value: t }, uGain: gain }, side: THREE.BackSide, transparent: true, depthWrite: false, ...ADD,
      vertexShader: `varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D uTex;uniform float uGain;varying vec3 vD;void main(){vec3 d=normalize(vD);
        vec3 c=texture2D(uTex,vec2(fract(.5-atan(d.y,d.x)/6.2831853),.5-asin(clamp(d.z,-1.,1.))/3.14159265)).rgb;c=c*c*.8*uGain;gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));}` })), -11); }).catch(() => {});
  // the Moon: a ball at its real distance, lit by the real sun, its near side turned to the Earth
  const sunDir = { value: new THREE.Vector3(1, 0, 0) }, moonU = { uTex: { value: null }, uSun: sunDir, uEarth: { value: 0 } };
  const moon = add(new THREE.Mesh(new THREE.SphereGeometry(.2727 * (assets.moonScale || 1), 48, 24), new THREE.ShaderMaterial({ uniforms: moonU,
    vertexShader: `varying vec3 vL,vN,vV;void main(){vL=normal;vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `uniform sampler2D uTex;uniform vec3 uSun;uniform float uEarth;varying vec3 vL,vN,vV;void main(){vec3 l=normalize(vL),n=normalize(vN);
      vec3 alb=texture2D(uTex,vec2(atan(l.y,l.x)/6.2831853+.5,.5-asin(clamp(l.z,-1.,1.))/3.14159265)).rgb;alb=pow(alb,vec3(1.5))*1.7;
      float mu0=dot(n,uSun),mu=max(dot(n,normalize(vV)),0.),lit=mu0>0.?2.*mu0/(mu0+mu+1e-3)*(.55+.45*mu0):0.;lit*=smoothstep(0.,.06,mu0);
      gl_FragColor=vec4(alb*(vec3(1.,.98,.94)*lit+vec3(.55,.7,1.)*.035*uEarth),1.);}` })), -5, scene);
  moon.matrixAutoUpdate = false; moon.visible = false;
  assets.picture(assets.moon).then(t => { moonU.uTex.value = t; moon.visible = true; }).catch(() => {});
  // the sun: its disc and the glare a camera gives it, drawn over everything unless the Earth is in the way
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  { const c = cv.getContext('2d'), im = c.createImageData(512, 512), R = 256 / 70;   // the disc's radius, in this picture's pixels
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const d = Math.hypot(x - 255.5, y - 255.5) / R, edge = Math.max(0, 1 - Math.pow(d / 70, 4));
      const v = (d < .9 ? 3 : d < 1.15 ? 3 * (1.15 - d) / .25 : 0) + (1.6 / (1 + d * d * .6) + .5 / (1 + d * .22) * Math.exp(-d * .035)) * edge;
      const i = (y * 512 + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = Math.min(1, v) * 255; }
    c.putImageData(im, 0, 0); }
  const sun = add(new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false })), 20, scene);
  let S = null, at = -1e15;
  return {
    dpr(v) { uDpr.value = v; },   // when the picture's resolution changes, so stars keep their size
    update(ms) {
      if (Math.abs(ms - at) < 60000) return sunDir.value;
      at = ms; S = sky(ms);
      fixed.matrix.multiplyMatrices(A, m4(S.frame)); fixed.matrixWorldNeedsUpdate = true;
      sunDir.value.copy(toScene(S.sun.dir));
      const g = planets.geometry;
      S.planets.forEach((p, i) => { g.attributes.position.setXYZ(i, ...toScene(p.dir).multiplyScalar(FAR).toArray()); g.attributes.mag.setX(i, p.mag); g.attributes.tint.setXYZ(i, ...p.tint); });
      for (const k in g.attributes) g.attributes[k].needsUpdate = true;
      const M = S.moon, bx = M.dir.map(v => -v), d3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const bz = norm(M.north.map((v, k) => v - bx[k] * d3(M.north, bx))), by = [bz[1] * bx[2] - bz[2] * bx[1], bz[2] * bx[0] - bz[0] * bx[2], bz[0] * bx[1] - bz[1] * bx[0]];
      moon.matrix.makeBasis(toScene(bx), toScene(by), toScene(bz)).setPosition(toScene(M.dir).multiplyScalar(M.dist)); moon.matrixWorldNeedsUpdate = true;
      moonU.uEarth.value = 1 - M.lit;
      const s = 2 * 70 * Math.asin(109.1 / S.sun.dist); sun.scale.set(s, s, 1); sun.position.copy(sunDir.value).multiplyScalar(FAR);
      return sunDir.value;
    },
    frame(camera, show = 1, stars = 1) {   // stars: dims the stars alone, for a view from inside a daylit sky
      gain.value = show * stars * (born ? Math.min(1, (performance.now() - born) / 900) : 0);
      fixed.visible = gain.value > 0;
      if (!S) return;
      // is the Earth between the camera and the sun? Fade the sun as it slips behind the edge, and redden it in the air there
      const c = camera.position, b = c.dot(sunDir.value), miss = Math.sqrt(Math.max(0, c.lengthSq() - b * b)), rs = .00465 * Math.max(0, -b), air = .012;
      const vis = b >= 0 ? 1 : Math.max(0, Math.min(1, (miss - 1 + rs) / (2 * rs + air))), low = b >= 0 ? 0 : Math.max(0, Math.min(1, 1 - (miss - 1 - rs) / (air * 3)));
      sun.material.opacity = vis * vis * show; sun.material.color.setRGB(1, .97 - .37 * low, .9 - .6 * low); sun.visible = vis > 0;
    },
  };
}
