/**
 * The small dice faces in the nav of every design: each opens the site in another design,
 * keeping the case study you have open. The face you are on rolls the die again.
 * The new design opens as a pip growing out of the face you pressed (switch.css).
 * On a phone one die shows, and pressing it brings out all of them.
 *
 * Coming in through the die (roll.js), the picture the camera ended on stays up until the
 * design underneath has reached the same moment, so there is no black gap while it starts.
 * The pictures have no text in them: the real text fades in as they go.
 */
(function () {
  'use strict';

  const STYLES = window.SITE_STYLES;
  const here = window.location.pathname.split('/').filter((part) => part && part !== 'index.html').pop();
  const SPOTS = { a: [7, 7], b: [17, 17], c: [17, 7], d: [7, 17], m: [12, 12], l: [7, 12], r: [17, 12] };
  const FACES = { 1: 'm', 2: 'ab', 3: 'amb', 4: 'abcd', 5: 'abcdm', 6: 'abcdlr' };
  const KEY = 'site-switch';
  document.documentElement.dataset.face = (STYLES.find(({ id }) => id === here) || STYLES[0]).pips; // the scrollbar's pips

  const face = (pips) => `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="6"/>${
    Array.from(FACES[pips], (spot) => `<circle cx="${SPOTS[spot][0]}" cy="${SPOTS[spot][1]}" r="2.3"/>`).join('')}</svg>`;

  function build() {
    const slot = document.querySelector('[data-style-switch]');
    slot.classList.add('style-switch');
    const faces = document.createElement('div');
    faces.className = 'style-faces';
    faces.id = 'style-faces';
    faces.setAttribute('role', 'group');
    faces.setAttribute('aria-label', 'Design of this site');
    STYLES.forEach(({ id, name, pips }) => {
      const link = document.createElement('a');
      const current = id === here;
      link.href = current ? '../' : `../${id}/`;
      link.innerHTML = `${face(pips)}<span>${current ? 'Roll again' : name}</span>`;
      link.title = current ? 'Roll again' : name;
      link.setAttribute('aria-label', current ? `${name}, showing now. Roll again` : `Show the ${name} design`);
      if (current) link.setAttribute('aria-current', 'true');
      link.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        const box = link.firstElementChild.getBoundingClientRect();
        try {
          localStorage.setItem('site-style', id);
          if (!current) sessionStorage.setItem(KEY, `${box.left + box.width / 2}px ${box.top + box.height / 2}px`);
        } catch (error) { /* private mode: no growing pip */ }
        window.location.href = link.href + (current ? '' : window.location.hash);
      });
      faces.append(link);
    });

    const opener = document.createElement('button');
    opener.type = 'button';
    opener.className = 'style-opener';
    opener.innerHTML = face((STYLES.find(({ id }) => id === here) || STYLES[0]).pips);
    opener.setAttribute('aria-label', 'Change the design of this site');
    opener.setAttribute('aria-controls', faces.id);
    const open = (on) => {
      slot.classList.toggle('is-open', on);
      opener.setAttribute('aria-expanded', String(on));
    };
    open(false);
    opener.addEventListener('click', () => open(!slot.classList.contains('is-open')));
    document.addEventListener('pointerdown', (event) => { if (!slot.contains(event.target)) open(false); });
    slot.addEventListener('focusout', (event) => { if (event.relatedTarget && !slot.contains(event.relatedTarget)) open(false); });
    slot.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !slot.classList.contains('is-open')) return;
      open(false);
      opener.focus();
    });
    slot.append(opener, faces);
  }

  // Arriving from another design: grow from where it was pressed.
  window.addEventListener('pagereveal', (event) => {
    let from = null;
    try {
      from = sessionStorage.getItem(KEY);
      sessionStorage.removeItem(KEY);
    } catch (error) { /* private mode */ }
    if (!event.viewTransition || !from) return;
    document.documentElement.style.setProperty('--switch-from', from);
    document.documentElement.classList.add('is-switching');
    event.viewTransition.finished.catch(() => {}).then(() => document.documentElement.classList.remove('is-switching'));
  });

  function coverOpening() {
    const root = new URL('../', window.location.href).href;
    const [visit] = performance.getEntriesByType('navigation');
    if (document.referrer.split(/[?#]/)[0] !== root || window.location.hash || (visit && visit.type !== 'navigate')
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.documentElement.classList.add('from-die'); // Shoal and Night then start at the moment in their picture
    const style = STYLES.find(({ id }) => id === here);
    const cover = new Image();
    cover.className = 'style-opening';
    cover.alt = '';
    cover.src = `../dice/${here}-${window.innerWidth > window.innerHeight ? 'wide' : 'tall'}.webp`;
    document.documentElement.append(cover);
    // The page's own scripts have run by now; it need not wait for videos or libraries.
    const ready = new Promise((resolve) => document.addEventListener('readystatechange', resolve, { once: true }));
    // A page the browser prepared ahead of time only starts moving once it is shown.
    const shown = new Promise((resolve) => {
      if (document.prerendering) document.addEventListener('prerenderingchange', resolve, { once: true });
      else resolve();
    });
    const awake = () => new Promise((resolve) => {
      const page = document.documentElement;
      const watcher = new MutationObserver(check);
      function check() {
        if (page.classList.contains('waking')) return;
        watcher.disconnect();
        resolve();
      }
      watcher.observe(page, { attributes: true, attributeFilter: ['class'] });
      setTimeout(resolve, 4000); // whatever went wrong, show the page
      check();
    });
    Promise.all([ready, shown]).then(awake).then(() => setTimeout(() => {
      cover.classList.add('is-done');
      setTimeout(() => cover.remove(), 600);
    }, style.opening));
  }

  coverOpening();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
