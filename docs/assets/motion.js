// Motion shared by every page, all of it off for visitors who ask for reduced motion:
//  - display headings marked [data-lines] rise into place word by word the first time they scroll into view;
//  - groups marked [data-stagger] come in one item after another, with a slight spring;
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
  document.querySelectorAll('[data-lines]').forEach(el => { split(el); seen.observe(el); });
  document.querySelectorAll('[data-stagger]').forEach(el => { [...el.children].forEach((c, i) => c.style.setProperty('--i', i)); seen.observe(el); });

  // the section under an arriving sheet sinks back and dims a little
  const recede = [...document.querySelectorAll('[data-recede]')];
  if (!recede.length) return;
  const update = () => {
    const vh = innerHeight;
    for (const el of recede) {
      const next = el.nextElementSibling; if (!next) continue;
      // 0 while the sheet sits where it starts (its rounded top overlapping this section), 1 when it reaches the top
      const overlap = -parseFloat(getComputedStyle(next).marginTop) || 0;
      const p = Math.min(1, Math.max(0, 1 - (next.getBoundingClientRect().top + overlap) / Math.min(vh, el.offsetHeight)));
      el.style.transform = p ? `translateY(${(p * vh * .35).toFixed(1)}px) scale(${(1 - p * .06).toFixed(4)})` : '';
      el.style.opacity = p ? (1 - p * .55).toFixed(3) : '';
    }
  };
  addEventListener('scroll', update, { passive: true });  // a few measurements, cheap enough to run on every scroll event
  new ResizeObserver(update).observe(document.body);  // fonts, images and the globe change the page's height after load
  update();
})();
