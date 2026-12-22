// Pencil: draws charts in the same hand as the site's sketches (tools/make_sketches.mjs), in the browser, from numbers
// that change with every snapshot. Loaded by the Dashboard, Accuracy and For drivers pages (build_site.py's PENCIL).
//
//   const c = Pencil.on(element, width, height, 'what the chart shows', seed);   // an <svg class="pc"> in the element
//   c.line(x1, y1, x2, y2)  c.path([[x, y], ...])  c.box(x, y, w, h)  c.shade(x, y, w, h)  c.ring(x, y, r)  c.dot(x, y, r)
//   c.text(x, y, 'words', {hand: true})
//   Pencil.track(element, .4, 'mid')   // a shaded bar filling 40% of the element's width
//   Pencil.show(c.svg)      // draws itself in the first time it is scrolled to; Pencil.show(c.svg, false) is simply there
//
// Lines wobble by about a pixel, never enough to misplace a value, and the same seed always gives the same wobble, so a
// chart doesn't shiver when it is redrawn. Colours are classes: hi, mid, lo, faint (default: the text colour).
window.Pencil = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const n1 = v => Math.round(v * 10) / 10;
  function rng(seed) { let s = seed | 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function on(parent, w, h, label, seed = 7) {
    const R = rng(seed), j = a => (R() * 2 - 1) * a;
    const make = (tag, at, to) => { const e = document.createElementNS(NS, tag); for (const k in at) if (at[k] != null) e.setAttribute(k, at[k]); to.appendChild(e); return e; };
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'pc'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
    parent.appendChild(svg);
    // one pencil stroke; o: cls (colour), sw (width), after (seconds before it starts), took (seconds it takes), to (group)
    const put = (d, o = {}) => {
      const p = make('path', { class: 'p' + (o.cls ? ' ' + o.cls : ''), d, pathLength: 1, 'stroke-width': o.sw || 2 }, o.to || svg);
      if (o.after) p.style.setProperty('--w', o.after + 's'); if (o.took) p.style.setProperty('--t', o.took + 's');
      return p;
    };
    // a straight stroke with a slight bow and loose ends
    const stroke = (x1, y1, x2, y2, a) => { const len = Math.hypot(x2 - x1, y2 - y1), b = Math.min(1.6, len / 90) * a, m = .35 + R() * .3;
      return `M${n1(x1 + j(.9 * a))} ${n1(y1 + j(.9 * a))}Q${n1(x1 + (x2 - x1) * m + j(b))} ${n1(y1 + (y2 - y1) * m + j(b))} ${n1(x2 + j(.9 * a))} ${n1(y2 + j(.9 * a))}`; };
    const c = {
      svg, w, h, make, put,
      group: cls => make('g', cls ? { class: cls } : {}, svg),
      line(x1, y1, x2, y2, o = {}) { const a = o.wobble ?? 1; for (let i = 0; i < (o.once ? 1 : 2); i++) put(stroke(x1, y1, x2, y2, a), o); },
      // through every point: twice over, the second pass a hair off, as a pencil goes over a line it means
      path(pts, o = {}) { const a = o.wobble ?? .7; for (let i = 0; i < (o.once ? 1 : 2); i++) put(pts.map((p, k) => (k ? 'L' : 'M') + n1(p[0] + j(a)) + ' ' + n1(p[1] + j(a))).join(''), i ? { ...o, sw: (o.sw || 2) * .7 } : o); },
      box(x, y, bw, bh, o = {}) { const e = .5; for (const s of [[x - e, y, x + bw + e, y], [x + bw, y - e, x + bw, y + bh + e], [x + bw + e, y + bh, x - e, y + bh], [x, y + bh + e, x, y - e]]) put(stroke(...s, o.wobble ?? .7), o); },
      // back-and-forth shading in one unbroken stroke, kept inside the box
      shade(x, y, bw, bh, o = {}) {
        const gap = o.gap || 5, pts = []; let up = true;
        for (let s = gap * .6; s < bw + bh; s += gap) {  // each stroke leans at 45 degrees and is cut off at the box's edges
          const lo = [x + Math.min(s, bw), y + Math.max(0, s - bw)], hi = [x + Math.max(0, s - bh), y + Math.min(s, bh)];
          const a = [Math.min(x + bw, Math.max(x, lo[0] + j(.6))), lo[1]], b = [Math.min(x + bw, Math.max(x, hi[0] + j(.6))), hi[1]];
          pts.push(...(up ? [b, a] : [a, b])); up = !up;
        }
        if (pts.length) put(pts.map((p, k) => (k ? 'L' : 'M') + n1(p[0]) + ' ' + n1(p[1])).join(''), { sw: 1.5, ...o });
      },
      // a bar: its shading, and an outline that starts at the axis
      bar(x, y, bw, bh, o = {}) { if (bw > 3 && bh > 3) c.shade(x, y, bw, bh, o); c.box(x, y, Math.max(bw, .5), Math.max(bh, .5), { ...o, sw: o.edge || 1.7 }); },
      ring(x, y, r, o = {}) { let d = ''; const a0 = R() * 6.28, turn = 2.25 * Math.PI, n = 14;
        for (let i = 0; i <= n; i++) { const a = a0 + turn * i / n, q = r + j(r > 6 ? .8 : .35); d += (i ? 'L' : 'M') + n1(x + Math.cos(a) * q) + ' ' + n1(y + Math.sin(a) * q); } return put(d, o); },
      dot(x, y, r, o = {}) { return make('circle', { class: 'd' + (o.cls ? ' ' + o.cls : ''), cx: n1(x), cy: n1(y), r }, o.to || svg); },
      text(x, y, words, o = {}) { const t = make('text', { x: n1(x), y: n1(y), 'text-anchor': o.anchor, class: (o.hand ? 'hand' : '') + (o.cls ? ' ' + o.cls : '') }, o.to || svg);
        if (o.size) t.style.fontSize = o.size + 'px'; if (o.after) t.style.setProperty('--w', o.after + 's'); t.textContent = words; return t; },
    };
    return c;
  }

  // draw a chart in the first time it is scrolled to, then drop the dashes that do it (so resizing can't show them)
  const seen = !REDUCE && 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; seen.unobserve(e.target); e.target.classList.add('go');
    setTimeout(() => e.target.classList.remove('wait', 'go'), 4200);
  }), { rootMargin: '0px 0px -10% 0px' }) : null;
  const show = (svg, animate = true) => { if (seen && animate) { svg.classList.add('wait'); seen.observe(svg); } };

  // a shaded bar as long as its share of the element's width
  function track(box, share, cls = '', seed = 1, animate = true) {
    const w = Math.max(20, box.clientWidth); box.textContent = '';
    const c = on(box, w, 14, '', seed);
    c.bar(1, 1, Math.max(1.5, Math.min(1, share) * (w - 2)), 12, { cls, gap: 5.5, after: (seed % 9) * .05 });
    show(c.svg, animate);
  }

  return { on, show, track, rng };
})();
