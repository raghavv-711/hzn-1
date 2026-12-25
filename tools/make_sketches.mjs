// Draws the site's hand-drawn sketches (plane, radio waves, antenna, chip, fuel gauge and the rest) with rough.js and
// writes them to site-src/sketches.json. site-src/build_site.py inlines them wherever a page source says __SK_name__
// (and into docs/index.html between <!-- sketch name --> and <!-- /sketch --> markers), so they can draw themselves in.
//
//   npm i roughjs                                (in any folder, once)
//   node /path/to/tools/make_sketches.mjs        (run from that folder)
//
// Then run site-src/build_site.py. Every sketch uses a fixed seed, so running this again gives the same drawings.
// Colours are classes (c-ink, c-hi, c-mid, c-lo, c-faint) that assets/sketch.css maps onto the palette, so one drawing
// works on the night and the paper sheets. Each sketch is split into groups (--k) that draw in one after another.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(process.cwd() + '/');
const rough = require('roughjs/bundled/rough.cjs.js');
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site-src/sketches.json');
const PI = Math.PI;

const sketches = {};
function sketch(name, w, h, draw, attrs = '') {
  const gen = rough.generator();
  let seed = [...name].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 100000 + 1;
  const groups = [];
  let cur = null;
  const base = { roughness: 1.15, bowing: 1.2, strokeWidth: 2.2, stroke: 'ink', fill: undefined, hachureGap: 5, fillWeight: 1.6, hachureAngle: -50, disableMultiStrokeFill: true };
  const add = (cls, d) => cur.items.push(...d);
  const emit = (drawable, extra = '') => {
    for (const p of gen.toPaths(drawable)) {
      if ((p.fill && p.fill !== 'none') || p.stroke === 'none') continue;  // solid fills and hidden outlines are not used
      const cls = 'c-' + p.stroke;
      // one <path> per sub-path, so each pencil line draws in from its own start
      const subs = p.d.match(/M[^M]*/g) || [];
      for (const s of subs) {
        // whole units are plenty at the size these are shown (a pencil line wobbles more than that), and keep pages light
        const d = s.replace(/-?\d+(\.\d+)?/g, n => String(Math.round(+n) || 0)).replace(/\s*,\s*/g, ',').replace(/\s+/g, ' ').replace(/ (?=-)/g, '').trim();
        const w = +(+p.strokeWidth).toFixed(2);
        cur.items.push(`<path${cls === 'c-ink' ? '' : ` class="${cls}"`} d="${d}"${w === base.strokeWidth ? '' : ` stroke-width="${w}"`} pathLength="1"/>`);
      }
    }
  };
  const o = x => ({ ...base, seed: seed++, ...x });
  const api = {
    g(cls = '') { cur = { cls, items: [] }; groups.push(cur); },
    L: (a, b, c, d, x = {}) => emit(gen.line(a, b, c, d, o(x))),
    R: (a, b, c, d, x = {}) => emit(gen.rectangle(a, b, c, d, o(x))),
    C: (a, b, d, x = {}) => emit(gen.circle(a, b, d, o(x))),
    E: (a, b, c, d, x = {}) => emit(gen.ellipse(a, b, c, d, o(x))),
    A: (a, b, c, d, s, e, x = {}) => emit(gen.arc(a, b, c, d, s, e, false, o(x))),
    P: (d, x = {}) => emit(gen.path(d, o(x))),
    PL: (pts, x = {}) => emit(gen.linearPath(pts, o(x))),
    CV: (pts, x = {}) => emit(gen.curve(pts, o(x))),
    T: (x, y, t, size = 22, cls = 'c-ink', anchor = 'middle') =>
      cur.items.push(`<text x="${x}" y="${y}" style="font-size:${size}px" text-anchor="${anchor}" class="sk-t ${cls}">${t}</text>`),
  };
  draw(api);
  const body = groups.map((g, k) => `<g class="sk-g${g.cls ? ' ' + g.cls : ''}" style="--k:${k}">${g.items.join('')}</g>`).join('');
  sketches[name] = `<svg class="sk sk-${name}" viewBox="0 0 ${w} ${h}" stroke-width="${base.strokeWidth}"${attrs} aria-hidden="true" focusable="false">${body}</svg>`;
}
const hatch = (c, x = {}) => ({ fill: c, fillStyle: 'hachure', stroke: c, ...x });
const dots = c => ({ fill: c, fillStyle: 'hachure', hachureGap: 2.4, stroke: c, strokeWidth: 1.8 });

// ---------- the drawings, each on a 200 x 140 page ----------
sketch('plane', 200, 140, ({ g, P, L, E, A }) => {
  g();
  P('M28 46 L148 46 C166 46 180 51 186 57 C180 64 166 68 148 68 L40 68 C32 68 26 62 26 56 Z');
  P('M42 46 L28 16 L44 16 L68 46');
  P('M102 62 L78 92 L92 92 L124 62');
  E(100, 77, 24, 11);
  for (let x = 64; x <= 144; x += 12) L(x, 54, x + 4, 54, { strokeWidth: 2.4, roughness: .5 });
  L(166, 53, 177, 56, { roughness: .5 });
  g('waves');
  for (const r of [24, 42, 60]) A(112, 74, 2 * r, 2 * r, .3 * PI, .7 * PI, { stroke: 'hi' });
});

sketch('receivers', 200, 140, ({ g, L, C, A, CV }) => {
  g();
  CV([[6, 126], [50, 118], [100, 128], [150, 117], [194, 123]]);
  for (const [x, b, h] of [[46, 121, 56], [100, 127, 74], [154, 118, 48]]) {
    const t = b - h;
    L(x - 9, b, x, t); L(x + 9, b, x, t);
    L(x - 6, b - h * .35, x + 6, b - h * .35, { roughness: .7 });
    L(x - 3, b - h * .68, x + 3, b - h * .68, { roughness: .5 });
    C(x, t - 3, 8);
  }
  g('waves');
  for (const [x, t] of [[46, 62], [100, 50], [154, 67]]) for (const r of [11, 20]) A(x, t, 2 * r, 2 * r, 1.2 * PI, 1.8 * PI, { stroke: 'hi', strokeWidth: 2 });
});

sketch('laptop', 200, 140, ({ g, R, P, L }) => {
  g();
  R(48, 20, 104, 72);
  P('M40 94 L160 94 L178 114 L22 114 Z');
  L(86, 104, 114, 104, { roughness: .6 });
  g();
  L(62, 36, 124, 36, { stroke: 'faint' }); L(62, 47, 106, 47, { stroke: 'faint' });
  R(62, 62, 25, 14, hatch('lo')); R(88, 62, 25, 14, hatch('mid')); R(114, 62, 25, 14, hatch('hi'));
});

sketch('globe', 200, 140, ({ g, C, E, L, CV }) => {
  g();
  C(100, 70, 112);
  E(100, 70, 50, 112);
  L(44, 70, 156, 70, { roughness: .9 });
  CV([[56, 40], [100, 49], [144, 40]]); CV([[56, 100], [100, 91], [144, 100]]);
  g();
  for (const [x, y, c] of [[76, 50, 'hi'], [124, 60, 'mid'], [112, 94, 'lo'], [70, 86, 'hi'], [132, 84, 'hi']]) C(x, y, 9, dots(c));
});

sketch('antenna', 200, 140, ({ g, L, R, C, A }) => {
  g();
  L(36, 126, 164, 126, { roughness: .8 });
  R(82, 104, 36, 22);
  L(100, 104, 100, 42);
  C(100, 36, 11);
  L(82, 60, 118, 60); L(87, 78, 113, 78);
  g('waves');
  for (const r of [22, 38, 54]) A(100, 36, 2 * r, 2 * r, 1.12 * PI, 1.88 * PI, { stroke: 'hi', strokeWidth: 2 });
});

sketch('chip', 200, 140, ({ g, R, L, C, T }) => {
  g();
  R(56, 30, 88, 80);
  for (let i = 0; i < 5; i++) {
    const y = 40 + i * 15, x = 66 + i * 17;
    L(40, y, 56, y, { roughness: .6 }); L(144, y, 160, y, { roughness: .6 });
    L(x, 14, x, 30, { roughness: .6 }); L(x, 110, x, 126, { roughness: .6 });
  }
  C(66, 40, 6);
  g();
  R(70, 46, 60, 48, { stroke: 'hi', strokeWidth: 1.8 });
  T(100, 77, 'HZN-1', 20, 'c-ink');
});

sketch('gauge', 200, 140, ({ g, A, L, C, T }) => {
  const cx = 100, cy = 112;
  g();
  A(cx, cy, 152, 152, PI, 2 * PI);
  L(20, cy, 180, cy, { roughness: .7 });
  for (let t = 0; t <= 6; t++) {
    const a = PI + t * PI / 6, c = Math.cos(a), s = Math.sin(a);
    L(cx + 66 * c, cy + 66 * s, cx + 74 * c, cy + 74 * s, { roughness: .4 });
  }
  A(cx, cy, 112, 112, PI, 1.3 * PI, { stroke: 'lo', strokeWidth: 5 });
  A(cx, cy, 112, 112, 1.32 * PI, 1.64 * PI, { stroke: 'mid', strokeWidth: 5 });
  A(cx, cy, 112, 112, 1.66 * PI, 2 * PI, { stroke: 'hi', strokeWidth: 5 });
  T(46, 134, 'E', 20, 'c-ink'); T(154, 134, 'F', 20, 'c-ink');
  g('needle');
  L(cx, cy, cx + 50 * Math.cos(1.53 * PI), cy + 50 * Math.sin(1.53 * PI), { strokeWidth: 3, roughness: .6 });
  C(cx, cy, 12, dots('ink'));
});

sketch('layout', 200, 140, ({ g, R }) => {
  g();
  R(16, 16, 168, 108);
  g();
  const rows = [[22, [24, 30, 18, 36, 26]], [44, [34, 20, 28, 22, 36]], [66, [20, 38, 26, 30, 24]], [88, [30, 24, 36, 18, 28]]];
  const cols = ['hi', 'mid', 'faint', 'lo', 'hi', 'faint', 'mid'];
  let n = 0;
  for (const [y, ws] of rows) {
    let x = 24;
    for (const w of ws) { R(x, y, w, 16, hatch(cols[n++ % cols.length], { hachureGap: 7.5, strokeWidth: 1.6, fillWeight: 1.4, roughness: .9 })); x += w + 4; }
  }
});

sketch('car', 200, 140, ({ g, P, C, L }) => {
  g();
  L(8, 112, 192, 112, { roughness: .8 });
  P('M20 94 L26 74 C30 66 38 62 50 62 L72 62 L94 42 L140 42 L164 62 L178 66 C184 68 186 74 186 82 L186 94 Z');
  P('M82 62 L99 49 L116 49 L116 62 Z'); P('M124 49 L138 49 L152 62 L124 62 Z');
  g();
  C(56, 96, 30); C(150, 96, 30); C(56, 96, 9, dots('ink')); C(150, 96, 9, dots('ink'));
});

sketch('message', 200, 140, ({ g, R, L, T }) => {
  g();
  R(12, 50, 176, 40);
  for (let i = 1; i < 11; i++) L(12 + i * 16, 50, 12 + i * 16, 90, { roughness: .5, strokeWidth: 1.6 });
  g();
  '10001101'.split('').forEach((b, i) => T(20 + i * 16, 77, b, 19, 'c-ink'));
  for (let i = 8; i < 11; i++) R(12 + i * 16, 50, 16, 40, hatch('mid', { hachureGap: 4, stroke: 'none' }));
  R(140, 50, 48, 40, { stroke: 'mid', strokeWidth: 2.6 });
});

sketch('ok', 200, 140, ({ g, C, P }) => {
  g(); C(100, 70, 100, { stroke: 'hi' });
  g(); P('M74 72 L94 92 L130 48', { stroke: 'hi', strokeWidth: 4 });
});
sketch('bad', 200, 140, ({ g, C, L }) => {
  g(); C(100, 70, 100, { stroke: 'lo' });
  g(); L(80, 50, 120, 90, { stroke: 'lo', strokeWidth: 4 }); L(120, 50, 80, 90, { stroke: 'lo', strokeWidth: 4 });
});

sketch('verdict', 200, 140, ({ g, C, P, L }) => {
  g(); C(52, 70, 80, { stroke: 'hi' }); C(148, 70, 80, { stroke: 'lo' });
  g(); P('M32 72 L47 88 L74 52', { stroke: 'hi', strokeWidth: 3.6 });
  L(132, 54, 164, 86, { stroke: 'lo', strokeWidth: 3.6 }); L(164, 54, 132, 86, { stroke: 'lo', strokeWidth: 3.6 });
});

sketch('camera', 200, 140, ({ g, R, P, C }) => {
  g();
  R(36, 44, 128, 78);
  P('M72 44 L84 28 L116 28 L128 44');
  R(140, 52, 14, 9);
  g();
  C(100, 83, 52); C(100, 83, 26, { stroke: 'hi' });
});

sketch('envelope', 200, 140, ({ g, R, PL }) => {
  g(); R(36, 34, 128, 78);
  g(); PL([[36, 34], [100, 80], [164, 34]]);
});

sketch('ocean', 200, 140, ({ g, CV, T }) => {
  g();
  for (const y of [70, 92, 114]) CV([[20, y], [50, y - 9], [80, y], [110, y - 9], [140, y], [170, y - 9], [184, y - 4]], { stroke: 'hi' });
  g();
  T(100, 52, '?', 52, 'c-ink');
});

sketch('trip', 200, 140, ({ g, C, CV, P }) => {
  g();
  C(30, 112, 12, dots('ink')); C(170, 112, 12, dots('ink'));
  CV([[30, 112], [60, 52], [100, 34], [140, 52], [170, 112]], { strokeLineDash: [7, 8], stroke: 'faint' });
  g();
  P('M124 32 L114 28 L102 28 L92 10 L85 10 L91 28 L80 28 L75 21 L70 21 L72 32 L70 43 L75 43 L80 36 L91 36 L85 54 L92 54 L102 36 L114 36 Z', { strokeWidth: 2 });
});

sketch('balance', 200, 140, ({ g, L, A, P }) => {
  g();
  P('M84 126 L116 126 L100 112 Z');
  L(100, 112, 100, 30);
  L(36, 40, 164, 32);
  g();
  L(36, 40, 22, 84); L(36, 40, 50, 84); A(36, 84, 40, 26, 0, PI, { stroke: 'hi' });
  L(164, 32, 150, 76); L(164, 32, 178, 76); A(164, 76, 40, 26, 0, PI, { stroke: 'mid' });
});

sketch('knob', 200, 140, ({ g, C, L, T }) => {
  g();
  C(100, 74, 96);
  for (let t = 0; t <= 8; t++) {
    const a = .75 * PI + t * 1.5 * PI / 8, c = Math.cos(a), s = Math.sin(a);
    L(100 + 56 * c, 74 + 56 * s, 100 + 64 * c, 74 + 64 * s, { roughness: .4 });
  }
  g('needle');
  L(100, 74, 100 + 34 * Math.cos(1.62 * PI), 74 + 34 * Math.sin(1.62 * PI), { stroke: 'hi', strokeWidth: 3.4 });
  T(100, 112, '×0.9', 20, 'c-ink');
});

sketch('target', 200, 140, ({ g, C, L, P }) => {
  g();
  C(92, 74, 110); C(92, 74, 70); C(92, 74, 30, { stroke: 'hi' });
  g();
  L(176, 20, 96, 70, { strokeWidth: 2.6 });
  P('M168 14 L184 12 L180 28', { roughness: .6 });
});

sketch('bars', 200, 140, ({ g, L, R }) => {
  g();
  L(26, 18, 26, 122); L(26, 122, 186, 122);
  g();
  [[44, 80, 'ink'], [80, 58, 'mid'], [116, 92, 'hi'], [152, 40, 'faint']].forEach(([x, h, c]) => R(x, 122 - h, 24, h, hatch(c)));
});

sketch('cloud', 200, 140, ({ g, P, T }) => {
  g();
  P('M52 104 C30 104 24 82 40 72 C36 50 62 40 76 52 C84 30 120 28 130 50 C150 42 172 56 164 78 C182 84 176 106 156 104 Z');
  g();
  T(100, 88, 'CO₂', 28, 'c-ink');
});

sketch('phone', 200, 140, ({ g, R, P, C, CV }) => {
  g();
  R(70, 8, 60, 124);
  R(78, 20, 44, 96, { stroke: 'faint', strokeWidth: 1.6 });
  g();
  CV([[84, 106], [96, 92], [92, 78], [104, 70]], { strokeLineDash: [5, 6], stroke: 'faint' });
  P('M104 34 C94 34 90 42 90 48 C90 58 104 72 104 72 C104 72 118 58 118 48 C118 42 114 34 104 34 Z', { stroke: 'hi' });
  C(104, 48, 9, dots('hi'));
});

sketch('pump', 200, 140, ({ g, R, P, L }) => {
  g();
  R(46, 26, 64, 98);
  R(56, 38, 44, 24, { stroke: 'faint' });
  L(36, 126, 122, 126, { roughness: .7 });
  P('M110 52 C138 52 144 68 144 88 L144 100');
  P('M138 100 L152 100 L150 114 L140 114 Z');
  g();
  P('M170 40 C170 40 156 58 156 68 C156 76 162 82 170 82 C178 82 184 76 184 68 C184 58 170 40 170 40 Z', hatch('mid'));
});

sketch('coin', 200, 140, ({ g, C, T }) => {
  g(); C(100, 70, 96, { stroke: 'mid' }); C(100, 70, 76, { stroke: 'mid', strokeWidth: 1.6 });
  g(); T(100, 88, '$', 50, 'c-ink');
});

// for the home page's 30-second walkthrough (assets/tour.js): a radio signal travelling down to the ground, and the
// colour key (three dots, each with a handwritten label)
sketch('beam', 200, 140, ({ g, CV, PL }) => {
  g('waves');
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, x = 14 + t * 160, y = 18 + t * 96, w = Math.sin(t * PI * 7) * 9;
    pts.push([x + w * .51, y - w * .86]);  // wobble across the direction of travel
  }
  CV(pts, { stroke: 'hi', strokeWidth: 2.2, roughness: .6 });
  PL([[160, 98], [180, 118], [154, 120]], { stroke: 'hi', strokeWidth: 2.2, roughness: .6 });
});
sketch('key', 360, 110, ({ g, C, T }) => {
  g();
  [[60, 'lo'], [180, 'ink'], [300, 'hi']].forEach(([x, c]) => C(x, 40, 56, dots(c)));  // as on the globes: amber near landing, white on the way, blue just after takeoff
  g();
  T(60, 100, 'landing soon', 20, 'c-ink'); T(180, 100, 'on its way', 20, 'c-ink'); T(300, 100, 'just took off', 20, 'c-ink');
});

// for the Dashboard: a swimming pool, the four "what if" ideas, and four aircraft seen from above, drawn to one scale
sketch('pool', 200, 140, ({ g, P, CV, L }) => {
  g();
  P('M44 36 L156 36 L188 116 L12 116 Z');
  P('M52 46 L148 46 L172 106 L28 106 Z', { stroke: 'faint', strokeWidth: 1.6 });
  L(76, 46, 64, 106, { stroke: 'faint', strokeWidth: 1.4 }); L(100, 46, 100, 106, { stroke: 'faint', strokeWidth: 1.4 }); L(124, 46, 136, 106, { stroke: 'faint', strokeWidth: 1.4 });
  g('waves');
  for (const [y, a, b] of [[60, 54, 146], [76, 48, 152], [93, 42, 158]]) CV([0, 1, 2, 3, 4, 5, 6].map(i => [a + (b - a) * i / 6, y + (i % 2 ? -4 : 2)]), { stroke: 'mid', strokeWidth: 2, roughness: .6 });
});
sketch('leaf', 200, 140, ({ g, P, L, CV }) => {
  g();
  P('M100 14 C100 14 62 62 62 90 C62 112 79 128 100 128 C121 128 138 112 138 90 C138 62 100 14 100 14 Z');
  g();
  P('M82 104 C80 82 94 72 120 72 C120 96 106 108 82 104 Z', { stroke: 'hi' });
  CV([[78, 112], [92, 96], [110, 82]], { stroke: 'hi', strokeWidth: 1.8 });
});
sketch('battery', 200, 140, ({ g, R, P }) => {
  g();
  R(30, 42, 128, 60); R(158, 60, 12, 24);
  g();
  R(38, 50, 30, 44, hatch('hi')); R(74, 50, 30, 44, hatch('hi'));
  g();
  P('M128 48 L114 74 L126 74 L120 96 L140 68 L128 68 L136 48 Z', { stroke: 'mid', strokeWidth: 2 });
});
sketch('prop', 200, 140, ({ g, C, L, E, P }) => {
  g();
  C(100, 76, 44); L(8, 62, 79, 70); L(192, 62, 121, 70); L(8, 62, 78, 78); L(192, 62, 122, 78);
  L(100, 54, 100, 24); L(82, 25, 118, 25);
  P('M88 70 L96 66 M112 70 L104 66', { roughness: .5 });
  L(88, 97, 84, 112); L(112, 97, 116, 112); C(84, 116, 8); C(116, 116, 8);
  g('waves');
  E(48, 69, 12, 58, { stroke: 'hi' }); E(152, 69, 12, 58, { stroke: 'hi' });
  g();
  C(48, 69, 9, dots('ink')); C(152, 69, 9, dots('ink'));
});
sketch('hydrogen', 200, 140, ({ g, R, L, A, T }) => {
  g();
  L(54, 32, 146, 32); L(54, 108, 146, 108);
  A(54, 70, 60, 76, .5 * PI, 1.5 * PI); A(146, 70, 60, 76, 1.5 * PI, 2.5 * PI);
  L(66, 109, 60, 126); L(134, 109, 140, 126); R(92, 20, 16, 12);
  g();
  T(100, 84, 'H₂', 40, 'c-hi');
});
// nose up, wings swept: fuselage length and wingspan in metres, engines on each side
function fromAbove(name, len, span, engines, straight = false) {
  sketch(name, 200, 200, ({ g, P, R }) => {
    const k = 2.5, L = len * k, S = span * k / 2, w = Math.max(5, L * .042), top = 100 - L / 2, bot = 100 + L / 2, x = 100;
    const root = top + L * .38, sweep = straight ? L * .02 : L * .24, chord = L * (straight ? .09 : .17), tip = L * .04;
    g();
    P(`M${x} ${top} C${x + w} ${top + 3} ${x + w} ${top + L * .1} ${x + w} ${top + L * .16} L${x + w} ${bot - L * .18} L${x} ${bot} L${x - w} ${bot - L * .18} L${x - w} ${top + L * .16} C${x - w} ${top + L * .1} ${x - w} ${top + 3} ${x} ${top}`, { roughness: .7 });
    for (const s of [-1, 1]) {
      P(`M${x + s * w} ${root} L${x + s * S} ${root + sweep} L${x + s * S} ${root + sweep + tip} L${x + s * w} ${root + chord}`, { roughness: .8 });
      P(`M${x + s * w * .7} ${bot - L * .14} L${x + s * S * .36} ${bot - L * .05} L${x + s * S * .36} ${bot - L * .02} L${x + s * w * .3} ${bot - L * .05}`, { roughness: .7 });
    }
    g();
    for (const s of [-1, 1]) for (let e = 0; e < engines; e++) {
      const f = engines === 2 ? .36 + e * .28 : .34, ex = x + s * S * f, ey = root + sweep * f - L * .055;
      R(ex - w * .42, ey, w * .84, L * .08, { stroke: 'mid', roughness: .6, strokeWidth: 1.8 });
    }
  });
}
fromAbove('from-above-heavy', 73, 65, 1);      // Boeing 777-300ER
fromAbove('from-above-wide', 63, 60, 1);       // Boeing 787-9
fromAbove('from-above-narrow', 39.5, 35.8, 1); // Boeing 737-800
fromAbove('from-above-regional', 31.7, 26, 1); // Embraer 175
fromAbove('from-above-turboprop', 27.2, 27, 1, true); // ATR 72

// arrows between steps: across (left to right) and down (for narrow screens)
sketch('arrow', 100, 50, ({ g, CV, PL }) => {
  g('arw');
  CV([[8, 30], [40, 20], [70, 22], [90, 28]], { strokeWidth: 2 });
  PL([[78, 18], [91, 28], [77, 36]], { strokeWidth: 2, roughness: .6 });
});
sketch('arrow-down', 50, 60, ({ g, CV, PL }) => {
  g('arw');
  CV([[24, 6], [30, 24], [26, 40], [24, 52]], { strokeWidth: 2 });
  PL([[14, 42], [24, 54], [34, 42]], { strokeWidth: 2, roughness: .6 });
});
// a scribbled underline for a headline's key words
sketch('underline', 300, 24, ({ g, CV }) => {
  g('ul');
  CV([[4, 14], [80, 9], [170, 12], [296, 7]], { strokeWidth: 3, roughness: .8, stroke: 'hi' });
  CV([[30, 19], [140, 14], [260, 15]], { strokeWidth: 2.4, roughness: .8, stroke: 'hi' });
}, ' preserveAspectRatio="none"');  // stretched to the words' width

fs.writeFileSync(OUT, JSON.stringify(sketches, null, 1) + '\n');
console.log(`${Object.keys(sketches).length} sketches, ${(fs.statSync(OUT).size / 1e3).toFixed(0)} kB → ${OUT}`);
