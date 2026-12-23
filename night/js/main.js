/**
 * Page behaviour that isn't the city (js/night/city.js): starting it, the plain page for where
 * it can't run, and what every design shares (../js/shared.js): the MobileSpec race, whose
 * progress also lights that tower, the copy button and the case studies.
 */
(function () {
  'use strict';

  const { $, $$, reducedMotion, playInView, race, onceSeen, copyButtons, caseStudies } = window.Portfolio;

  // The city plays the footage on its towers. Without the walk it plays in the page.
  function footageInPage() {
    const clips = $$('.facade video');
    clips.forEach((video) => { video.preload = 'metadata'; });
    playInView(clips, { threshold: 0.25 });
  }

  function initCity() {
    import('./night/city.js').then(({ started }) => started).catch((error) => {
      console.warn('The city stayed dark:', error);
      document.documentElement.classList.remove('waking', 'has-city');
      if (!reducedMotion) footageInPage();
    });
  }

  // The nav gets a dark ground once towers pass behind it.
  function initNav() {
    new IntersectionObserver(([entry]) => $('.nav').classList.toggle('is-past-hero', !entry.isIntersecting))
      .observe($('.hero-name'));
  }

  initNav();
  if (reducedMotion) footageInPage();
  race({
    when: (run) => onceSeen($('#race .race-lane'), 0.9, run),
    onProgress: ([stock, spec]) => window.dispatchEvent(new CustomEvent('racetick', { detail: { stock, spec } }))
  });
  copyButtons();
  caseStudies();
  initCity();
})();
