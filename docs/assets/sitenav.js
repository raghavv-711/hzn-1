// One navigation for every page: Globe · Chip · Data · About. The Fuel Horizon wordmark on each page goes home.
// Put <div data-sitenav data-page="globe"></div> anywhere on the page: it's docked top right, in the same spot on every
// page, so switching pages never moves it. Add data-inline to keep it where it is instead (the home page's header).
// Pages with two parts (Chip: Concept · Built in silicon; Data: Dashboard · Accuracy; About: The project · Other ideas)
// get a section switch in any <nav data-subnav> on the page. Below COLLAPSE pixels the links fold into one Menu button.
(() => {
  const base = new URL('../', document.currentScript.src);
  const COLLAPSE = 600;
  const GROUPS = [
    { id: 'globe', label: 'Globe', pages: [{ id: 'globe', href: 'globe/', label: 'Globe', desc: 'Every flight at the last snapshot, with fuel left' }] },
    { id: 'chip', label: 'Chip', pages: [
      { id: 'chip', href: 'chip/', label: 'Concept', desc: 'HZN-1, a chip design that would do this on board' },
      { id: 'silicon', href: 'silicon/', label: 'Built in silicon', desc: 'One block of it, laid out as a real chip' }] },
    { id: 'data', label: 'Data', pages: [
      { id: 'stats', href: 'stats/', label: 'Dashboard', desc: 'Fuel and CO₂ at the latest snapshot' },
      { id: 'model', href: 'model/', label: 'Accuracy', desc: 'How close the fuel estimates are to published figures' }] },
    { id: 'about', label: 'About', pages: [
      { id: 'about', href: 'about/', label: 'The project', desc: 'What runs, what is built, what is a concept' },
      { id: 'drivers', href: 'drivers/', label: 'Other ideas', desc: 'The same estimate for ride-hail drivers' }] },
  ];
  const groupOf = id => GROUPS.find(g => g.pages.some(p => p.id === id));
  const url = p => new URL(p.href, base).href;

  const css = document.createElement('style');
  css.textContent = `
.sn{position:relative;display:flex;align-items:center;font:500 16px/1 var(--f-sans,Barlow,ui-sans-serif,system-ui,sans-serif);pointer-events:auto}
.sn-dock{position:fixed;top:calc(10px + env(safe-area-inset-top,0px));right:calc(12px + env(safe-area-inset-right,0px));z-index:900;
  background:var(--ground,#0b0d10);border:1px solid var(--rule,#262c33);border-radius:6px;padding:0 6px}
.sn-links{display:flex;align-items:center}
.sn-link{display:flex;align-items:center;height:44px;padding:0 12px;color:var(--ink-2,#a7afb8);text-decoration:none;white-space:nowrap;transition:color .15s}
.sn-link span{padding:4px 0;border-bottom:1px solid transparent}
.sn-link:hover{color:var(--ink,#eceef1)}
.sn-link[aria-current="page"]{color:var(--ink,#eceef1)}
.sn-link[aria-current="page"] span{border-bottom-color:var(--ink,#eceef1)}
.sn-btn{all:unset;cursor:pointer;display:none;align-items:center;gap:9px;height:44px;padding:0 10px;color:var(--ink,#eceef1);white-space:nowrap}
.sn-btn svg{width:18px;height:18px}
.sn-btn:focus-visible,.sn-link:focus-visible,.sn-item:focus-visible{outline:2px solid var(--ink,#eceef1);outline-offset:-2px;border-radius:4px}
.sn.compact .sn-links{display:none}
.sn.compact .sn-btn{display:inline-flex}
.sn-pop{position:absolute;top:calc(100% + 8px);right:0;z-index:60;width:min(320px,calc(100vw - 24px));padding:8px 0;border-radius:6px;
  background:var(--surface,#111419);border:1px solid var(--rule,#262c33);box-shadow:0 18px 40px rgba(0,0,0,.5);display:flex;flex-direction:column}
.sn-pop[hidden]{display:none}
.sn-pop h3{margin:10px 16px 4px;font:600 13px/1.2 var(--f-sans,Barlow,sans-serif);color:var(--ink-3,#8a939d)}
.sn-pop h3:first-child{margin-top:4px}
.sn-item{display:flex;flex-direction:column;gap:3px;padding:9px 16px;text-decoration:none;color:var(--ink,#eceef1)}
.sn-item:hover{background:var(--raise,#161a20)}
.sn-item b{font-weight:500;font-size:16px}
.sn-item small{font-size:14px;color:var(--ink-3,#8a939d);line-height:1.3}
.sn-item[aria-current="page"] b::after{content:" · this page";font-weight:400;color:var(--ink-3,#8a939d)}
.sn-home{color:var(--ink,#eceef1);text-decoration:none;font-weight:600}`;
  document.head.appendChild(css);

  document.querySelectorAll('[data-sitenav]').forEach(nav => {
    const here = nav.dataset.page, cur = groupOf(here);
    const inline = nav.hasAttribute('data-inline');
    if (!inline) { document.body.appendChild(nav); nav.classList.add('sn-dock'); }  // the same spot on every page
    nav.classList.add('sn');
    nav.setAttribute('aria-label', 'Site');
    if (nav.tagName !== 'NAV') nav.setAttribute('role', 'navigation');
    const mark = p => (p.id === here ? ' aria-current="page"' : '');
    nav.innerHTML =
      '<div class="sn-links">' + GROUPS.map(g => '<a class="sn-link" href="' + url(g.pages[0]) + '"' + (g === cur ? ' aria-current="page"' : '') + '><span>' + g.label + '</span></a>').join('') + '</div>' +
      '<button class="sn-btn" type="button" aria-expanded="false" aria-haspopup="true">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Menu</span></button>' +
      '<div class="sn-pop" hidden>' + (here !== 'home' ? '<a class="sn-item" href="' + base.href + '"><b>Home</b><small>The horizon, and what this project is</small></a>' : '') +
        GROUPS.map(g => (g.pages.length > 1 ? '<h3>' + g.label + '</h3>' : '') + g.pages.map(p => '<a class="sn-item" href="' + url(p) + '"' + mark(p) + '><b>' + p.label + '</b><small>' + p.desc + '</small></a>').join('')).join('') + '</div>';
    const btn = nav.querySelector('.sn-btn'), pop = nav.querySelector('.sn-pop');
    const setOpen = open => { pop.hidden = !open; btn.setAttribute('aria-expanded', String(open));
      if (open) pop.querySelector('.sn-item').focus({ preventScroll: true }); };
    btn.addEventListener('click', e => { e.stopPropagation(); setOpen(pop.hidden); });
    document.addEventListener('click', e => { if (!nav.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { setOpen(false); btn.focus(); } });
    const fit = () => { const compact = innerWidth < COLLAPSE; nav.classList.toggle('compact', compact); if (!compact) setOpen(false); };
    addEventListener('resize', fit); fit();
  });

  // the section switch: Concept · Built in silicon, and so on
  const g = groupOf(document.querySelector('[data-sitenav]')?.dataset.page);
  document.querySelectorAll('[data-subnav]').forEach(el => {
    if (!g || g.pages.length < 2) { el.remove(); return; }
    const here = document.querySelector('[data-sitenav]').dataset.page;
    el.innerHTML = g.pages.map(p => '<a href="' + url(p) + '"' + (p.id === here ? ' aria-current="page"' : '') + '>' + p.label + '</a>').join('');
  });
})();
