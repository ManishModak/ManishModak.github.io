/**
 * Page behaviour that isn't the sea or the shoal: footage, and what every design shares
 * (../js/shared.js): the MobileSpec race, the copy button and the case studies.
 *
 * A stage hides its footage until the shoal parts (js/shoal.js), so a clip or the race
 * waits for that and starts from its beginning.
 */
(function () {
  'use strict';

  const { $, $$, reducedMotion, race, copyButtons, caseStudies } = window.Portfolio;
  const covered = (stage) => !stage.classList.contains('is-open') && !document.documentElement.classList.contains('no-shoal');

  function initFootage() {
    const videos = $$('[data-inview-play]');
    if (reducedMotion) {
      videos.forEach((video) => { video.controls = true; });
      return;
    }
    const observer = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
      target.onScreen = isIntersecting;
      if (!isIntersecting) target.pause();
      else if (!covered(target.closest('.stage'))) target.play().catch(() => {});
    }), { threshold: 0.25 });
    videos.forEach((video) => {
      observer.observe(video);
      video.closest('.stage').addEventListener('shoalopen', () => {
        if (video.onScreen) video.play().catch(() => {});
      });
    });
  }

  // Starts once: when it is on screen and the shoal has parted (or there is no shoal).
  function whenRaceIsOpen(run) {
    const stage = $('#race').parentElement;
    let onScreen = false;
    const startWhenSeen = () => {
      if (!onScreen || covered(stage)) return;
      visible.disconnect();
      stage.removeEventListener('shoalopen', startWhenSeen);
      run();
    };
    const visible = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; startWhenSeen(); }, { threshold: 0.4 });
    visible.observe($('#race'));
    stage.addEventListener('shoalopen', startWhenSeen);
  }

  initFootage();
  race({ when: whenRaceIsOpen });
  copyButtons();
  caseStudies();
})();
