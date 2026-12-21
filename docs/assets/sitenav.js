// The site header's Menu button. The header itself (wordmark, tabs, the menu's links) is written into every page by
// site-src/build_site.py from its SECTIONS list, and styled in site.css; this file only opens and closes the menu,
// which takes the place of the tabs on narrow screens. Without scripts the tabs simply stay.
(() => {
  const head = document.querySelector('[data-sh]');
  if (!head) return;
  const btn = head.querySelector('.sh-menu'), panel = head.querySelector('.sh-panel');
  if (!btn || !panel) return;

  const isOpen = () => !panel.hidden;
  const setOpen = (open, { focus = false, restore = false } = {}) => {
    if (open === isOpen()) return;
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open && focus) (panel.querySelector('[aria-current="page"]') || panel.querySelector('a')).focus({ preventScroll: true });
    if (!open && restore) btn.focus({ preventScroll: true });
  };

  // a click or Enter/Space toggles it; opened from the keyboard, focus moves into the menu
  btn.addEventListener('click', e => setOpen(!isOpen(), { focus: e.detail === 0 }));
  // arrow keys on the button open it too, as menus usually do
  btn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true, { focus: true }); }
  });
  // inside the menu: arrows move between links, Home/End jump, Escape closes and hands focus back to the button
  panel.addEventListener('keydown', e => {
    const links = [...panel.querySelectorAll('a')], i = links.indexOf(document.activeElement);
    const go = n => { e.preventDefault(); links[(n + links.length) % links.length].focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(links.length - 1);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) setOpen(false, { restore: true }); });
  // it closes when you click or tab anywhere else, or the window grows wide enough for the tabs
  document.addEventListener('pointerdown', e => { if (!head.contains(e.target)) setOpen(false); });
  head.addEventListener('focusout', e => { if (e.relatedTarget && !head.contains(e.relatedTarget)) setOpen(false); });
  const narrow = matchMedia('(max-width: 760px)');
  narrow.addEventListener('change', () => { if (!narrow.matches) setOpen(false); });
  // coming back to a page from the browser's history shows it as it was left: start closed
  addEventListener('pageshow', () => setOpen(false));
})();
