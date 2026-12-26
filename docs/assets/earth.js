// The home page's Earth in WebGL 2, drawn to look the same as the Globe page's (site-src/globe.html): the same imagery and
// city lights (docs/globe/earth-*.webp, lights-*.webp), the same colours for day, night, dusk, sea and air, the same
// close-up tiles streamed in for the part in view, borders, and planes with their tails. If a formula here says "as on the
// Globe page", change it in both places.
// The camera is the home page's: `geo` gives the Earth's centre and radius on the canvas and k, one over the camera's
// distance in Earth radii (0 for the flat far-away view). horizon.js explains the layouts.
import { skyGL, pictures } from './sky.js?v=0f4cd66d0c';
const D2R = Math.PI / 180, PI = Math.PI, TAN = Math.tan(19 * D2R);   // the Globe page's lens: 38 degrees top to bottom
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const angle = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));
const unit = (la, lo) => [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];

// how far away the Globe page's camera would be, in Earth radii, for the Earth to have this radius on a canvas h high
export const distanceFor = (R, h) => Math.hypot(1, h / 2 / TAN / R);
// a plane's size there, in CSS pixels, before its class and how crowded its sky is. The whole Earth matches the Globe page;
// close in they stay about that size, because the home page looks across the busiest skies at a low angle.
export const planePx = (d, h) => 12.5 * clamp(h / 800, .7, 1.3) * Math.pow(Math.max(d - 1, 1.6), -.55);
// planes fly on from where the snapshot saw them at a typical airliner's speed (850 km/h), in radians a second
export const FLY = 850 / 6371 / 3600, FLY_MAX = 3600;
const TAIL = 850 / 6371 * 8 / 60;    // eight minutes of flight
const SIZE = [1.45, 1.25, 1, .85, .75, .7, .6, .6, .6, .6, .6];   // by class, widebodies to helicopters, gliders, balloons and drones

// ---------- shaders ----------
const HEAD = `#version 300 es
precision highp float;precision highp int;
`;
// a point of the unit sphere to the canvas
const CAM = `uniform vec2 uC,uHalf;uniform float uR,uK;uniform vec3 uEx,uEy,uEz;
vec4 place(vec3 p){float w=1.-dot(p,uEz)*uK;return vec4((uC*w+uR*sqrt(1.-uK*uK)*vec2(dot(p,uEx),dot(p,uEy)))/uHalf-w,0.,w);}
`;
// the colour of the ground (as on the Globe page): the sea lifted a little so its floor shows, sunlight, the sun's glint on
// the water, faint moonlit ground, city lights, and the glow of dusk. base: the imagery; glow: the city lights' colour;
// w: the point; n and v: it and the way to the camera, in the camera's frame.
const GROUND = `uniform float uDim,uDusk;uniform vec3 uSun,uSunC;
float bell(float x,float w){return exp(-x*x/(w*w));}
vec3 duskOn(vec3 col,float sd){if(abs(sd)>.33)return col;float low=smoothstep(.26,.03,sd)*smoothstep(-.09,.02,sd);
  col*=mix(vec3(1.),vec3(1.12,.98,.86),low*uDusk);
  vec3 g=vec3(1.,.60,.44)*bell(sd-.004,.022)*.065+vec3(.80,.40,.66)*bell(sd+.026,.032)*.075+vec3(.42,.34,.86)*bell(sd+.080,.055)*.095+vec3(.13,.26,.62)*bell(sd+.155,.07)*.06;
  return col+g*uDusk*(1.-.6*max(col.r,max(col.g,col.b)));}
float sunHigh(float sd){return mix(.60,1.13,smoothstep(.0,.78,sd));}
vec3 glint(vec3 n,vec3 v,float sd,float wt){if(wt<=0.||sd<=0.)return vec3(0.);vec3 h=normalize(v+uSunC);float nh=max(dot(n,h),0.),f=.45+.55*pow(1.-max(dot(v,h),0.),2.);
  return mix(vec3(1.,.70,.42),vec3(1.,.95,.86),smoothstep(.05,.5,sd))*(pow(nh,900.)*.22+pow(nh,110.)*.17+pow(nh,18.)*.075)*f*wt*smoothstep(0.,.22,sd);}
vec3 veil(vec3 col,float ndv,float sd){float day=smoothstep(-.16,.30,sd),e=1.-ndv,k=e*e*e;k=(k*.40+k*k*e*.30)*mix(.16,1.,day);
  return col*(1.-k*.55)+mix(vec3(.16,.28,.62),vec3(.40,.68,1.),day)*k;}
vec3 ground(vec3 base,vec3 glow,float sd,vec3 n,vec3 v){float ndv=max(dot(n,v),0.);
  float wt=smoothstep(.015,.07,base.b-max(base.r,base.g));base=mix(base,pow(base,vec3(.82))*1.12,wt);
  float day=smoothstep(-.10,.14,sd);
  vec3 lit=base*uDim*(.72+.32*ndv)*sunHigh(sd),night=base*uDim*vec3(.12,.14,.19)+glow*(1.-day);
  return veil(duskOn(mix(night,lit,day),sd)+glint(n,v,sd,wt)*uDim,ndv,sd);}
`;
const FULL_V = HEAD + `in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
// the whole Earth and its air: one triangle over the canvas, each pixel finds its point on the sphere
const EARTH_F = HEAD + `uniform vec2 uC;uniform float uR,uK,uAir,uGlow,uThin,uDay,uLit;uniform vec3 uEx,uEy,uEz;uniform sampler2D uDayW,uDayE,uNightW,uNightE;out vec4 o;
const float PI=3.14159265;` + GROUND + `
// the air is a shell a little wider than the Earth, seen from inside its far wall: how squarely that wall faces the camera
float wall(float r){float S=1.+uAir;if(uK<.01)return -sqrt(max(S*S-r*r,0.))/S;
  float t=r*uK/sqrt(1.-uK*uK),c=1./sqrt(1.+t*t),d=1./uK,b=d*t*c;return (d-(d*c+sqrt(max(S*S-b*b,0.)))*c)/S;}
vec4 air(vec2 p,float r){float t=r*uK/sqrt(1.-uK*uK),b=uK<.01?r:t/sqrt(1.+t*t)/uK;if(b>=1.+uAir)return vec4(0.);
  float e=(1.+uAir)*uK,x=clamp((e-wall(r))/(e-wall(1.)),0.,1.),i=pow(mix(.22,1.,x),4.);
  float sd=dot(vec3(p/r*sqrt(1.-uK*uK),uK),uSunC),day=smoothstep(-.35,.45,sd);
  vec3 c=mix(vec3(.16,.26,.55),vec3(.38,.66,1.),day)*(.45+.65*day);
  c+=(vec3(1.,.55,.25)*bell(sd+.01,.09)*.55+vec3(.80,.30,.50)*bell(sd+.13,.09)*.28)*i;
  c=min(c*i*i*uGlow,vec3(1.));
  // seen whole, the Earth has the Globe page's air: a thin bright line and a faint haze, by how high each line of sight passes
  if(uThin>0.){float up=max(b-1.,0.),j=(exp(-up/.009)*.46+exp(-up/.0306)*.13)*smoothstep(.08,.045,up),dt=smoothstep(-.22,.35,sd);
    vec3 q=mix(vec3(.10,.18,.42)*.45,vec3(.42,.69,1.),dt)+vec3(1.,.52,.24)*exp(-sd*sd/.006)*.50*exp(-up/.009)+vec3(.72,.30,.55)*exp(-(sd+.11)*(sd+.11)/.007)*.24;c=mix(c,q*j,uThin);}
  return vec4(c,max(c.r,max(c.g,c.b)));}
void main(){
  vec2 p=(gl_FragCoord.xy-uC)/uR;float r=length(p),cover=clamp((1.-r)*uR+.5,0.,1.);
  if(cover<=0.){o=air(p,r);return;}
  vec4 sky=cover<1.?air(p*max(1.,1./r),max(r,1.)):vec4(0.);
  p*=min(1.,.99999/max(r,1e-6));float r2=dot(p,p);
  // the point of the Earth this pixel sees, in the camera's frame, and the direction back to the camera from there
  float zo=sqrt(1.-r2),k2=1.-uK*uK,pa=1.+r2*uK*uK/k2;
  vec3 n=vec3(p*(1.-zo*uK)/(pa*sqrt(k2)),(r2*uK/k2+zo)/pa),v=normalize(vec3(-n.xy*uK,1.-n.z*uK)),w=n.x*uEx+n.y*uEy+n.z*uEz;
  // the imagery is two halves, west and east of 0 degrees. The slopes come from whichever way of counting longitude has no jump here.
  float u=atan(w.y,w.x)/(2.*PI)+.5,u2=fract(u+.5),lat=.5-asin(clamp(w.z,-1.,1.))/PI;
  vec2 da=vec2(dFdx(u),dFdy(u)),db=vec2(dFdx(u2),dFdy(u2)),du=(dot(da,da)<=dot(db,db)?da:db)*2.;
  vec2 dx=vec2(du.x,dFdx(lat)),dy=vec2(du.y,dFdy(lat));vec3 base;float L;
  if(u<.5){vec2 q=vec2(u*2.,lat);base=textureGrad(uDayW,q,dx,dy).rgb;L=textureGrad(uNightW,q,dx,dy).r;}
  else{vec2 q=vec2(u*2.-1.,lat);base=textureGrad(uDayE,q,dx,dy).rgb;L=textureGrad(uNightE,q,dx,dy).r;}
  base=mix(vec3(.04,.08,.13),base,uDay);
  vec3 col=ground(base,vec3(1.,.78,.48)*pow(L,.8)*2.6*uLit,dot(w,uSun),n,v);
  o=mix(sky,vec4(col,1.),cover);
}`;
// a close-up tile: a curved patch of the sphere, worked out from its place in the Web Mercator grid
const TILE_V = HEAD + CAM + `in vec2 a;uniform vec3 uT;out vec2 vUv;out vec3 vW;
void main(){vUv=a;vec2 q=(uT.xy+a)*uT.z;float lon=(q.x*2.-1.)*3.14159265,lat=atan(sinh(3.14159265*(1.-2.*q.y)));
  vW=vec3(cos(lat)*cos(lon),cos(lat)*sin(lon),sin(lat));gl_Position=place(vW);}`;
const TILE_F = HEAD + `in vec2 vUv;in vec3 vW;uniform sampler2D uMap,uNightW,uNightE;uniform float uFade,uLit,uK;uniform vec3 uEx,uEy,uEz;out vec4 o;` + GROUND + `
void main(){vec3 w=normalize(vW),n=vec3(dot(w,uEx),dot(w,uEy),dot(w,uEz));if(n.z<uK+.002)discard;
  vec3 v=normalize(vec3(-n.xy*uK,1.-n.z*uK));float sd=dot(w,uSun),u=atan(w.y,w.x)/3.14159265+1.,y=.5-asin(clamp(w.z,-1.,1.))/3.14159265;
  // a tile lies in one half or the other, so its slopes have no jump, except on the 180 degree line itself
  vec2 dx=vec2(dFdx(u),dFdx(y)),dy=vec2(dFdy(u),dFdy(y));if(abs(dx.x)+abs(dy.x)>1.)dx.x=dy.x=0.;
  float L=u<1.?textureGrad(uNightW,vec2(u,y),dx,dy).r:textureGrad(uNightE,vec2(u-1.,y),dx,dy).r;
  vec3 col=ground(texture(uMap,vUv).rgb,vec3(1.,.78,.48)*pow(L,.8)*2.6*uLit,sd,n,v);
  o=vec4(col*uFade,uFade);}`;
// country and state lines: each short piece is a thin quad, its width in screen pixels
const LINE_V = HEAD + CAM + `in vec3 aA,aB;uniform float uW;out float vS,vF;
void main(){vec4 p=place(aA),q=place(aB);float z=min(dot(aA,uEz),dot(aB,uEz))-uK;if(z<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  vec2 d=(q.xy/q.w-p.xy/p.w)*uHalf;d=length(d)>1e-4?normalize(d):vec2(1.,0.);float s=(gl_VertexID&1)==0?-1.:1.;
  vec4 c=gl_VertexID<2?p:q;vS=s*(uW*.5+1.);vF=smoothstep(0.,.18,z);c.xy+=vec2(-d.y,d.x)*vS/uHalf*c.w;gl_Position=c;}`;
const LINE_F = HEAD + `in float vS,vF;uniform float uW,uA;out vec4 o;void main(){float a=clamp(uW*.5+.5-abs(vS),0.,1.)*vF*uA;o=vec4(vec3(.875,.902,.933)*a,a);}`;
// planes and their tails. aP: where the snapshot saw it, aH: its heading, aS: size, how crowded its sky is
const FLIGHT = CAM + `in vec3 aP,aH,aCol;in vec2 aS;uniform float uGone,uAlpha;uniform vec4 uWave;
// a wave of flights appearing outward from a place (uWave.xyz) as far as uWave.w, a cosine: 0 not yet, 1 here
float here(){return smoothstep(uWave.w,uWave.w+.16,dot(aP,uWave.xyz));}
vec3 on(float a){return aP*cos(a)+aH*sin(a);}
`;
const PLANE_V = HEAD + FLIGHT + `uniform float uPx;out vec3 vC;out vec2 vR;
void main(){vec3 p=on(uGone);vC=aCol;vR=vec2(1.,0.);if(dot(p,uEz)<uK+.02){gl_PointSize=1.;gl_Position=vec4(2.,2.,2.,1.);return;}
  gl_Position=place(p);vec4 q=place(on(uGone+.002));vec2 s=(q.xy/q.w-gl_Position.xy/gl_Position.w)*uHalf;float l=length(s);if(l>0.)vR=s.yx/l;
  gl_PointSize=aS.x*aS.y*uPx*mix(.8,1.,dot(p,uEz))*here();if(gl_PointSize<.5)gl_Position=vec4(2.,2.,2.,1.);}`;
const PLANE_F = HEAD + `in vec3 vC;in vec2 vR;uniform sampler2D uIcon;uniform float uAlpha;out vec4 o;
void main(){vec2 q=gl_PointCoord-.5;q.y=-q.y;vec2 r=vec2(vR.x*q.x-vR.y*q.y,vR.y*q.x+vR.x*q.y);if(abs(r.x)>.5||abs(r.y)>.5)discard;
  vec4 t=texture(uIcon,vec2(r.x,-r.y)+.5);float a=t.a*uAlpha;o=vec4(vC*t.r*a,a);}`;
const TAIL_V = HEAD + FLIGHT + `out vec3 vC;void main(){float end=float(gl_VertexID);vec3 p=on(uGone-end*${TAIL.toFixed(6)}*aS.y);
  vC=(aCol*.5+.5)*.38*(1.-end)*uAlpha*here();gl_Position=dot(on(uGone),uEz)<uK+.02?vec4(2.,2.,2.,1.):place(p);}`;
const TAIL_F = HEAD + `in vec3 vC;out vec4 o;void main(){o=vec4(vC,0.);}`;   // only ever over the Earth, so it just adds light

// ---------- close-up tiles (as on the Globe page) from EOxCloudless ----------
// They sharpen the ground; the city lights over them stay the Earth's own, which are sharp enough for this view.
const TILE_URL = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/${z}/${y}/${x}.jpg`;
const ROOT = 3, ZMAX = 7, MOST = 90, CACHE = 180, GRID = 24;
function tileInfo(z, x, y) {
  const n = 1 << z, lat = j => Math.atan(Math.sinh(PI * (1 - 2 * j / n))), la = lat(y), lb = lat(y + 1), lo = (x / n * 2 - 1) * PI, lo2 = ((x + 1) / n * 2 - 1) * PI;
  const c = unit((la + lb) / 2, (lo + lo2) / 2), r = Math.max(...[[la, lo], [la, lo2], [lb, lo], [lb, lo2]].map(q => angle(c, unit(...q))));
  return { key: z + '/' + x + '/' + y, z, x, y, c, r, texel: 2 * PI / n / 256 * Math.cos((la + lb) / 2) };
}

export function makeEarth(canvas, imagery, skyAssets, onReady) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const U = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; U[n] = gl.getUniformLocation(p, n); }
    return { p, U }; };
  let G, tileP, lineP, planeP, tailP;
  try { G = program(FULL_V, EARTH_F); tileP = program(TILE_V, TILE_F); lineP = program(LINE_V, LINE_F); planeP = program(PLANE_V, PLANE_F); tailP = program(TAIL_V, TAIL_F); }
  catch (e) { console.warn('Home globe: WebGL shader failed, using the flat globe', e); return null; }
  const buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  // point a program's inputs at the buffer bound now: [name, size, offset], in floats
  const inputs = (prog, list, stride, each) => { for (const [name, size, at] of list) { const l = gl.getAttribLocation(prog.p, name); if (l < 0) continue;
    gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride * 4, at * 4); if (each) gl.vertexAttribDivisor(l, 1); } };
  const vao = fill => { const v = gl.createVertexArray(); gl.bindVertexArray(v); fill(); gl.bindVertexArray(null); return v; };
  const fullV = vao(() => { buffer(new Float32Array([-1, -1, 3, -1, -1, 3])); inputs(G, [['a', 2, 0]], 2); });
  const gridV = vao(() => { const g = [], ix = [], W = GRID + 1;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) g.push(i / GRID, j / GRID);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const a = j * W + i; ix.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
    buffer(new Float32Array(g)); inputs(tileP, [['a', 2, 0]], 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW); });

  // textures: 0 and 1 the day halves, 2 and 3 the sky's, 4 and 5 the night halves, 6 the tile being drawn, 8 the plane
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic'), sharp = aniso ? Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;
  const bind = (no, t) => { gl.activeTexture(gl.TEXTURE0 + no); gl.bindTexture(gl.TEXTURE_2D, t); };
  const texture = (no, img) => { const t = gl.createTexture(); bind(no, t);
    if (img) picture(img); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t; };
  function picture(img) {   // into the texture bound now
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, sharp);
  }
  const T = {}; for (const no of [0, 1, 4, 5]) T[no] = texture(no);
  // the Globe page's plane shape, white with a dark edge
  { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.lineJoin = 'round'; g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,.6)'; g.fillStyle = '#fff';
    const s = new Path2D('M64 4C69 4 72 10 72 18V44L122 74V86L72 72V98L96 114V124L64 116L32 124V114L56 98V72L6 86V74L56 44V18C56 10 59 4 64 4Z'); g.stroke(s); g.fill(s); texture(8, c); }
  // each layer is added over the one behind: the sky, the Earth and its air, tiles, lines, tails and planes, then the sun's glare
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const pics = pictures(gl), stars = skyAssets ? skyGL(gl, skyAssets, onReady, pics) : null;

  // ---------- the imagery: small pictures first so the Earth appears quickly, then the lights, then sharper ones ----------
  let lost = false, dayT = 0, litT = 0, linesT = 0, baseTexel = 0;
  const fade = (t, ms = 700) => t ? clamp((performance.now() - t) / ms, 1e-3, 1) : 0;
  const load = (url, cors) => { const im = new Image(); if (cors) im.crossOrigin = 'anonymous'; im.decoding = 'async'; im.src = url; return im.decode().then(() => im); };
  async function halves(urls, nos) {
    const grey = nos[0] === 4, ts = await Promise.all(urls.map(u => pics.load(u, { grey, aniso: sharp }))); if (lost) return;
    ts.forEach((t, i) => { gl.deleteTexture(T[nos[i]]); bind(nos[i], T[nos[i]] = t.tex); });
    if (!grey) baseTexel = PI / ts[0].width;
    onReady();
  }
  (async () => {
    const lights = halves(imagery.lights, [4, 5]).then(() => { litT = performance.now(); }).catch(e => console.warn('Home globe: city lights failed to load', e));
    await halves(imagery.first, [0, 1]); dayT = performance.now(); await lights;
    if (!imagery.sharp) return;
    await halves(imagery.sharp, [0, 1]); if (imagery.tiles) tiles.on = true;
    if (imagery.lines) await loadLines(imagery.lines);
  })().catch(e => console.warn('Home globe: imagery failed to load', e));

  // country and state lines, from the Globe page's lines.bin (tools/make_lines.py says how it is laid out)
  let lines = null;
  async function loadLines(url) {
    const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
    const buf = await r.arrayBuffer(), H = new Int32Array(buf, 0, 4), nB = H[1], nS = H[2], heads = new Int32Array(buf, 16, 3 * (nB + nS)), D = new Int16Array(buf, 16 + 12 * (nB + nS), 2 * H[3]);
    let k = 0;
    const build = (from, to) => { const pts = [];
      for (let i = from; i < to; i++) { let lon = heads[3 * i + 1] / 1e4, lat = heads[3 * i + 2] / 1e4, a = unit(lat * D2R, lon * D2R), da = 0, db = 0;
        for (let j = 1; j < heads[3 * i]; j++) {
          da += D[2 * k] / 1e4; db += D[2 * k + 1] / 1e4; k++;
          // from this far off, steps shorter than a twentieth of a degree can't be seen; long ones are cut so they follow the curve
          const far = Math.max(Math.abs(da), Math.abs(db)); if (far < .05 && j < heads[3 * i] - 1) continue;
          const steps = Math.max(1, Math.ceil(far / 1));
          for (let m = 1; m <= steps; m++) { const b = unit((lat + db * m / steps) * D2R, (lon + da * m / steps) * D2R); pts.push(...a, ...b); a = b; }
          lon += da; lat += db; da = db = 0;
        } }
      return { n: pts.length / 6, v: vao(() => { buffer(new Float32Array(pts)); inputs(lineP, [['aA', 3, 0], ['aB', 3, 3]], 6, true); }) }; };
    if (lost) return;
    const borders = build(0, nB); lines = { borders, states: build(nB, nB + nS) }; linesT = performance.now(); onReady();
  }

  // ---------- which tiles to show ----------
  const tiles = { on: false, all: new Map(), want: new Set(), queue: [], loading: 0, ok: 0, failed: 0, at: 0, seen: '' };
  // start from 64 big tiles and split any whose pixels would look bigger than a screen pixel, blurriest first, until the
  // view is sharp or the budget is spent; keep those sharper than the Earth's own imagery
  function pick(cam) {
    const { cx, cy, R, K, B, W, H } = cam, Kc = Math.sqrt(1 - K * K), edge = Math.acos(K);
    const seen = t => { if (angle(t.c, B.ez) - t.r > edge) return false;
      const s = R * Kc / (1 - dot(t.c, B.ez) * K), X = cx + s * dot(t.c, B.ex), Y = cy - s * dot(t.c, B.ey), m = s * 2 * Math.sin(t.r / 2) * 1.1; return X > -m && X < W + m && Y > -m && Y < H + m; };
    const blur = t => t.texel * R * Kc / (1 - Math.min(1, dot(t.c, B.ez) + t.r) * K) / 1.4 * Math.max(dot(t.c, B.ez), .6);  // edge-on near the limb can be coarser
    const useful = t => t.texel < baseTexel * .8 && t.b * baseTexel / t.texel > 1;
    let open = [], count = 0; const leaves = [], add = (list, t) => { if (seen(t)) { t.b = blur(t); list.push(t); } };
    for (let y = 0; y < 1 << ROOT; y++) for (let x = 0; x < 1 << ROOT; x++) add(open, tileInfo(ROOT, x, y));
    while (open.length) {
      open.sort((p, q) => q.b - p.b); const t = open.shift();
      if (t.b > 1 && t.z < ZMAX) { const kids = []; for (let k = 0; k < 4; k++) add(kids, tileInfo(t.z + 1, t.x * 2 + (k & 1), t.y * 2 + (k >> 1)));
        const next = count - (useful(t) ? 1 : 0) + kids.filter(useful).length; if (next <= MOST) { count = next; open.push(...kids); continue; } }
      leaves.push(t);
    }
    return leaves.filter(useful).sort((p, q) => dot(q.c, B.ez) - dot(p.c, B.ez));
  }
  function next() {
    while (tiles.loading < 8 && tiles.queue.length) {
      const t = tiles.queue.shift(); if (t.state || !tiles.want.has(t.key)) continue;
      t.state = 'loading'; tiles.loading++;
      load(TILE_URL(t.z, t.x, t.y), true).then(im => { if (lost) return; tiles.ok++; t.map = texture(6, im); t.born = performance.now(); t.state = 'ready'; onReady(); })
        .catch(() => { t.state = t.tried ? 'failed' : ''; t.tried = true; if (!t.state) tiles.queue.push(t); if (++tiles.failed > 5 && !tiles.ok) tiles.on = false; })   // the server isn't answering: the Earth's own imagery stays
        .finally(() => { tiles.loading--; next(); });
    }
  }
  function choose(cam, now) {
    if (now - tiles.at < 250) return; tiles.at = now;
    const s = [cam.cx, cam.cy, cam.R, cam.K, cam.W, cam.H, baseTexel * 1e4, ...cam.B.ez.map(v => v * 100)].map(Math.round).join(); if (s === tiles.seen) return; tiles.seen = s;
    const list = pick(cam); for (const t of tiles.all.values()) t.keep = t.shown;
    tiles.want = new Set(list.map(t => t.key)); tiles.queue = [];
    for (const it of list) { const t = tiles.all.get(it.key) || it; tiles.all.delete(t.key); tiles.all.set(t.key, t); if (!t.state) tiles.queue.push(t); }  // most recently wanted last
    next();
    for (const [k, t] of tiles.all) { if (tiles.all.size <= CACHE) break; if (tiles.want.has(k) || t.shown || t.state === 'loading') continue;
      if (t.map) gl.deleteTexture(t.map); tiles.all.delete(k); }
  }

  // ---------- flights: sent to the graphics card once for each snapshot; it moves and turns them from the clock ----------
  function flights(P, color) {
    const n = P.n, a = new Float32Array(n * 11), cell = new Map(), C = 1.2, at = i => [Math.floor(Math.asin(P.pz[i]) / D2R / C), Math.floor(Math.atan2(P.py[i], P.px[i]) / D2R / C)], key = (x, y) => x * 1000 + y;
    for (let i = 0; i < n; i++) { const k = key(...at(i)); cell.set(k, (cell.get(k) || 0) + 1); }
    for (let i = 0; i < n; i++) {
      // where the sky is crowded, planes are drawn smaller, so each stays readable
      let near = 0; const [x, y] = at(i); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) near += (cell.get(key(x + dx, y + dy)) || 0) * (dx || dy ? .5 : 1);
      let c = color(P.f[i]), s = SIZE[P.cls[i]] * (P.f[i] < 0 ? .85 : 1);
      if (P.est[i]) { c = [c[0] * .55 + .06, c[1] * .55 + .07, c[2] * .55 + .09]; s *= .85; }   // out of receivers' range, placed along its route
      a.set([P.px[i], P.py[i], P.pz[i], P.hx[i], P.hy[i], P.hz[i], ...c, s, clamp(Math.sqrt(9 / Math.max(near, 1)), .42, 1)], i * 11);
    }
    const list = [['aP', 3, 0], ['aH', 3, 3], ['aCol', 3, 6], ['aS', 2, 9]]; let b;
    const planes = vao(() => { b = buffer(a); inputs(planeP, list, 11, true); });
    return { n, planes, tails: vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, b); inputs(tailP, list, 11, true); }),
      free() { gl.deleteBuffer(b); gl.deleteVertexArray(this.planes); gl.deleteVertexArray(this.tails); } };
  }

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  return {
    flights,
    get lost() { return lost; },
    get fading() { if ([dayT, litT, linesT].some(t => t && fade(t) < 1) || (stars && stars.fading)) return true;
      const now = performance.now(); for (const t of tiles.all.values()) if (t.map && now - t.born < 400) return true; return false; },
    get stats() { return { tiles: tiles.want.size, ready: [...tiles.want].filter(k => tiles.all.get(k).map).length, zooms: [...new Set([...tiles.want].map(k => k[0]))].join(), lines: lines && lines.borders.n + lines.states.n }; },
    pump(ms) { if (!lost) pics.pump(ms); },   // send waiting pictures to the graphics card, for about this long
    get ready() { return !!dayT; },   // the Earth's first pictures are in
    // wave: [x, y, z, cosine], the flights within that far of a point of the sphere (all of them by default)
    // ahead: during a move, the view it ends on ({geo, B}), so that its tiles are already loading. shown: the flights to draw, as [flights(...), radians flown since the snapshot, opacity]
    render(geo, B, S, dpr, W, H, ahead, shown, wave) {
      if (lost) return;
      const sun = S.sun.dir, now = performance.now(), K = geo.k || 0, R = geo.R * dpr, cx = geo.cx * dpr, cy = geo.cy * dpr, Hs = (geo.h ?? H / dpr) * dpr, d = distanceFor(R, Hs);
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      // the sky's camera: the same lens as the Globe page, turned so that the Earth's centre
      // falls where the layout draws it. Close in, that leaves it looking out over the edge of the Earth.
      const f = H / 2 / TAN, ox = cx - W / 2, oy = H / 2 - cy, n = Math.hypot(ox, oy, f);
      const a = [ox / n, oy / n, f / n], k = 1 / (1 + a[2]);   // the turn that takes `a` to straight ahead, by the shortest way
      const Q = [[1 - a[0] * a[0] * k, -a[0] * a[1] * k, -a[0]], [-a[0] * a[1] * k, 1 - a[1] * a[1] * k, -a[1]], [a[0], a[1], a[2]]];
      const cam = { f, W, H, m: [0, 1, 2].map(i => [0, 1, 2].map(j => Q[0][j] * B.ex[i] + Q[1][j] * B.ey[i] - Q[2][j] * B.ez[i])) };
      if (stars) stars.back(cam, S, B.ez.map(v => v * d), dpr, fade(dayT) * (geo.sky ?? 1), [(geo.skyFrom || 0) * dpr, (geo.skyTop || 0) * dpr]);

      const sunC = [dot(sun, B.ex), dot(sun, B.ey), dot(sun, B.ez)], dim = mix(.85, .7, clamp(K / .31, 0, 1));   // brighter up close, as on the Globe page
      const use = ({ p, U }) => { gl.useProgram(p); gl.uniform2f(U.uC, cx, H - cy); gl.uniform1f(U.uR, R); gl.uniform1f(U.uK, K); gl.uniform2f(U.uHalf, W / 2, H / 2);
        gl.uniform3fv(U.uEx, B.ex); gl.uniform3fv(U.uEy, B.ey); gl.uniform3fv(U.uEz, B.ez); gl.uniform3fv(U.uSun, sun); gl.uniform3fv(U.uSunC, sunC);
        gl.uniform1f(U.uDim, dim); gl.uniform1f(U.uDusk, mix(.45, 1, clamp((d - 1.03) / .5, 0, 1))); return U; };
      let U = use(G);
      for (const no of [0, 1, 4, 5]) bind(no, T[no]);
      gl.uniform1i(U.uDayW, 0); gl.uniform1i(U.uDayE, 1); gl.uniform1i(U.uNightW, 4); gl.uniform1i(U.uNightE, 5);
      gl.uniform1f(U.uAir, clamp(40 / geo.R, .02, .08)); gl.uniform1f(U.uGlow, mix(.8, .06, clamp(K / .31, 0, 1))); gl.uniform1f(U.uThin, clamp(K / .3, 0, 1));
      gl.uniform1f(U.uDay, fade(dayT)); gl.uniform1f(U.uLit, fade(litT));
      gl.bindVertexArray(fullV); gl.drawArrays(gl.TRIANGLES, 0, 3);

      const close = clamp((2.4 - d) / .25, 0, 1);   // the tiles are for close up; the whole Earth is sharp without them
      if (tiles.on && close > 0) {
        const g = ahead ? ahead.geo : geo;
        if (distanceFor(g.R * dpr, H) < 2.4) choose({ cx: g.cx * dpr, cy: g.cy * dpr, R: g.R * dpr, K: g.k || 0, B: ahead ? ahead.B : B, W, H }, now);
        let waiting = false; for (const key of tiles.want) { const t = tiles.all.get(key); if (t.state !== 'ready' && t.state !== 'failed') waiting = true; }
        const show = []; for (const t of tiles.all.values()) { t.shown = !!t.map && (tiles.want.has(t.key) || (waiting || !!ahead) && !!t.keep); if (t.shown) show.push(t); }
        show.sort((p, q) => p.z - q.z); U = use(tileP); gl.bindVertexArray(gridV); gl.uniform1i(U.uMap, 6); gl.uniform1i(U.uNightW, 4); gl.uniform1i(U.uNightE, 5); gl.uniform1f(U.uLit, fade(litT));
        for (const t of show) { bind(6, t.map); gl.uniform3f(U.uT, t.x, t.y, 1 / (1 << t.z));
          gl.uniform1f(U.uFade, Math.min(1, (now - t.born) / 350) * close);
          gl.drawElements(gl.TRIANGLES, GRID * GRID * 6, gl.UNSIGNED_SHORT, 0); }
      }
      if (lines) {
        const far = clamp((d - 1.1) / 1.6, 0, 1); U = use(lineP);
        for (const [l, alpha, w] of [[lines.states, clamp((2.4 - d) / .6, 0, 1) * .14, .9], [lines.borders, mix(.5, .45, far), mix(1.2, 1, far)]]) {
          if (alpha < .01) continue; gl.uniform1f(U.uA, alpha * fade(linesT)); gl.uniform1f(U.uW, w * dpr); gl.bindVertexArray(l.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, l.n); }
      }
      for (const [prog, part, mode, count] of [[tailP, 'tails', gl.LINES, 2], [planeP, 'planes', gl.POINTS, 1]]) {
        U = use(prog); gl.uniform4fv(U.uWave, wave || [0, 0, 1, -9]); if (part === 'planes') { gl.uniform1i(U.uIcon, 8); gl.uniform1f(U.uPx, planePx(d, Hs / dpr) * dpr); }
        for (const [fl, gone, alpha] of shown) { gl.uniform1f(U.uGone, gone); gl.uniform1f(U.uAlpha, alpha); gl.bindVertexArray(fl[part]); gl.drawArraysInstanced(mode, 0, count, fl.n); }
      }
      gl.bindVertexArray(null);
      if (stars) stars.front(cam, S, { cx, cy: H - cy, R }, dpr);
    },
  };
}
