/**
 * Dark by default, light if the visitor chose it. Runs in the head so the first paint is
 * already right, then connects the [data-theme-toggle] button. Also used by ../projects/.
 */
(function () {
  'use strict';

  const KEY = 'site-theme';
  const root = document.documentElement;
  const ICONS = {
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2m0 15v2M2.5 12h2m15 0h2M5.3 5.3l1.4 1.4m10.6 10.6 1.4 1.4m0-13.4-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
    dark: '<path d="M20 14.6A8.5 8.5 0 0 1 9.4 4a8.5 8.5 0 1 0 10.6 10.6Z"/>'
  };

  const saved = () => {
    try {
      return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
    } catch (error) { // storage blocked: the choice lasts for this page
      return root.dataset.theme;
    }
  };

  function apply(theme) {
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#000000' : '#ffffff';
    const button = document.querySelector('[data-theme-toggle]');
    if (!button) return;
    const other = theme === 'dark' ? 'light' : 'dark';
    button.title = `Switch to ${other} mode`;
    button.setAttribute('aria-label', button.title);
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[other]}</svg>`;
    button.hidden = false;
  }

  function toggle() {
    const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, theme);
    } catch (error) { /* see saved() */ }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !still) document.startViewTransition(() => apply(theme)).ready.catch(() => {}); // cut short by a second press
    else apply(theme);
  }

  apply(saved());
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.theme);
    document.querySelector('[data-theme-toggle]').addEventListener('click', toggle);
  });
  // Changed in another tab, or on a page this one was left for.
  window.addEventListener('storage', () => apply(saved()));
  window.addEventListener('pageshow', (event) => { if (event.persisted) apply(saved()); });
})();
