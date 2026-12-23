/**
 * Page behaviour that isn't the city (js/night/city.js): starting it where it can run, and
 * what every design shares (../js/shared.js): the MobileSpec race, whose progress also
 * lights that tower, the copy button and the case studies.
 */
(function () {
  'use strict';

  const { $, $$, reducedMotion, race, onceSeen, copyButtons, caseStudies } = window.Portfolio;
  const hasCity = () => document.documentElement.classList.contains('has-city');

  // The page is complete without the city; it only starts where there is WebGL 2 to draw it.
  function initCity() {
    const showName = () => document.documentElement.classList.remove('waking');
    if (!document.createElement('canvas').getContext('webgl2')) {
      showName();
      return;
    }
    import('./night/city.js').catch((error) => {
      console.warn('The city stayed dark:', error);
      showName();
    });
  }

  // The nav gets a dark ground once towers pass behind it.
  function initNav() {
    new IntersectionObserver(([entry]) => $('.nav').classList.toggle('is-past-hero', !entry.isIntersecting))
      .observe($('.hero-name'));
  }

  // The city plays footage on its towers. Without it, clips play in the page while on screen,
  // and with reduced motion they wait to be played.
  function initFootage() {
    const videos = $$('[data-inview-play]');
    if (reducedMotion) {
      videos.forEach((video) => { video.controls = true; });
      return;
    }
    const observer = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
      if (hasCity()) return;
      if (isIntersecting) target.play().catch(() => {});
      else target.pause();
    }), { threshold: 0.25 });
    videos.forEach((video) => observer.observe(video));
  }

  initNav();
  initFootage();
  race({
    when: (run) => onceSeen($('#race .race-lane'), 0.9, run),
    onProgress: ([stock, spec]) => window.dispatchEvent(new CustomEvent('racetick', { detail: { stock, spec } }))
  });
  copyButtons();
  caseStudies();
  initCity();
})();
