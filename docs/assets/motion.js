// Motion shared by every page, all of it off for visitors who ask for reduced motion:
//  - display headings marked [data-lines] rise into place word by word the first time they scroll into view;
//  - groups marked [data-stagger] come in one item after another, with a slight spring;
//  - the page's own headings and blocks (lead paragraphs, figures, columns, rows, panels) ease up the first time
//    they are scrolled to, the ones that arrive together one after another; nothing needs marking for this;
//  - hand-drawn sketches (<svg class="sk">) draw themselves in, a row of them (.flow) one step after another;
//  - a section marked [data-recede] sinks back a little as the sheet after it slides over it.
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('motion');

  // split a heading into words, keeping inline elements such as <em> (each word stays inside its own element)
  function split(el) {
    el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    let i = 0;
    const walk = node => {
      for (const n of [...node.childNodes]) {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.nodeValue.split(/(\s+)/).forEach(part => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.append(' '); return; }
            const w = document.createElement('span'); w.className = 'w'; w.setAttribute('aria-hidden', 'true');
            const s = document.createElement('span'); s.textContent = part; s.style.setProperty('--i', i++);
            w.append(s); frag.append(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
      }
    };
    walk(el);
  }
  const seen = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in'); seen.unobserve(e.target);
  }), { rootMargin: '0px 0px -12% 0px' });
  // headings on the pages under the home page rise the same way without being marked
  document.querySelectorAll('.hero>.wrap>h1.display, .sec-head h2').forEach(el => el.setAttribute('data-lines', ''));
  document.querySelectorAll('[data-lines]').forEach(el => { split(el); seen.observe(el); });

  // blocks ease up the first time they are scrolled to; a grid's items come in one by one
  const GRID = '.cols, .grid2, .facts, .figures, ol.steps, ul.caveats, .qa, .sources';
  const blocks = new Set();
  const take = el => {
    if (el.matches('[data-lines], [data-stagger], [data-subnav], .foot, .stack>section, script, style') || el.closest('[data-stagger]')) return;
    if (el.matches('.sec-head') || el.matches('.sec-head>div:first-child') || (el.matches(GRID) && el.children.length)) [...el.children].forEach(take);
    else blocks.add(el);
  };
  document.querySelectorAll('.hero>.wrap>*, .stack>section>*, .sheet>.wrap>*').forEach(take);
  const show = (el, delay) => {
    el.style.setProperty('--d', delay + 'ms'); el.classList.add('in');
    setTimeout(() => { el.classList.remove('rv', 'in'); el.style.removeProperty('--d'); }, delay + 1000);  // hand the element back to its own styles
  };
  const rise = new IntersectionObserver(es => {
    let n = 0;
    es.forEach(e => {
      if (e.isIntersecting) show(e.target, Math.min(n++, 6) * 80);
      else if (e.boundingClientRect.bottom < 0) e.target.classList.remove('rv');  // already scrolled past, as after a reload
      else return;
      rise.unobserve(e.target);
    });
  }, { rootMargin: '0px 0px -8% 0px' });
  blocks.forEach(el => { el.classList.add('rv'); rise.observe(el); });
  document.querySelectorAll('[data-stagger]').forEach(el => { [...el.children].forEach((c, i) => c.style.setProperty('--i', i)); seen.observe(el); });

  // hand-drawn sketches draw themselves in the first time they are scrolled to: a row of steps (.flow) one step after
  // another, a scribbled underline with its heading, anything else on its own (CSS in site.css)
  document.querySelectorAll('.flow').forEach(f => [...f.children].forEach((c, i) => c.style.setProperty('--i', i)));
  const draw = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('drawn'); draw.unobserve(e.target);
  }), { rootMargin: '0px 0px -12% 0px' });
  new Set([...document.querySelectorAll('.sk')].map(sk => sk.closest('.flow, .scrib, [data-draw]') || sk)).forEach(el => draw.observe(el));

  // the section under an arriving sheet sinks back and dims a little
  const recede = [...document.querySelectorAll('[data-recede]')];
  if (!recede.length) return;
  const update = () => {
    const vh = innerHeight;
    for (const el of recede) {
      const next = el.nextElementSibling; if (!next) continue;
      const top = next.getBoundingClientRect().top;
      const p = Math.min(1, Math.max(0, 1 - top / Math.min(vh, top + scrollY)));  // 0 before the page scrolls (even when the sheet starts above the fold), 1 when the sheet reaches the top
      el.style.transform = p ? `translateY(${(p * vh * .35).toFixed(1)}px) scale(${(1 - p * .06).toFixed(4)})` : '';
      el.style.opacity = p ? (1 - p * .55).toFixed(3) : '';
      el.style.setProperty('--p', p.toFixed(3));  // lets parts of the section leave before the sheet reaches them
      next.style.setProperty('--under', p.toFixed(3));  // and lets the arriving sheet soften the edge it slides in over
    }
  };
  addEventListener('scroll', update, { passive: true });  // a few measurements, cheap enough to run on every scroll event
  new ResizeObserver(update).observe(document.body);  // fonts, images and the globe change the page's height after load
  update();
})();

// a scrolling panel marked [data-fade] shows a soft fade at its bottom edge while more of it is hidden below
// (not motion, so it runs for everyone)
(() => {
  const check = el => el.classList.toggle('more-below', el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  const watch = el => {
    if (el._fade) return; el._fade = 1;
    el.addEventListener('scroll', () => check(el), { passive: true });
    new ResizeObserver(() => check(el)).observe(el);
    new MutationObserver(() => check(el)).observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] });
    check(el);
  };
  const start = () => document.querySelectorAll('[data-fade]').forEach(watch);
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();
})();

// with reduced motion the section under an arriving sheet stays put, but its loose parts (the home page's key) still
// fade before the sheet reaches them, and the sheet still softens its edge: opacity only, nothing moves
(() => {
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) return;  // the motion block above does this, with movement
  const recede = [...document.querySelectorAll('[data-recede]')]; if (!recede.length) return;
  const update = () => {
    for (const el of recede) {
      const next = el.nextElementSibling; if (!next) continue;
      const top = next.getBoundingClientRect().top;
      const p = Math.min(1, Math.max(0, 1 - top / Math.min(innerHeight, top + scrollY))).toFixed(3);
      el.style.setProperty('--p', p); next.style.setProperty('--under', p);
    }
  };
  addEventListener('scroll', update, { passive: true }); update();
})();
