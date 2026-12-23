/**
 * Page behaviour that isn't the sea or the shoal: footage, and what every design shares
 * (../js/shared.js): the MobileSpec race, the copy button and the case studies.
 *
 * A stage hides its footage until the shoal parts (js/shoal.js), so a clip or the race
 * waits for that and starts from its beginning.
 */
(function () {
  'use strict';

  const { $, $$, playInView, race, copyButtons, caseStudies } = window.Portfolio;
  const covered = (stage) => !stage.classList.contains('is-open') && !document.documentElement.classList.contains('no-shoal');

  function initFootage() {
    const videos = $$('[data-inview-play]');
    const update = playInView(videos, { threshold: 0.25, allowed: (video) => !covered(video.closest('.stage')) });
    videos.forEach((video) => video.closest('.stage').addEventListener('shoalopen', update));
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

  // The sea behind is scenery, and its engine is the heaviest thing here. It arrives once
  // the shoal has spelt the name, so nothing competes with that.
  function bringSea() {
    setTimeout(() => import('../../js/sea.js').catch(() => {}), 2600);
  }

  if (document.prerendering) document.addEventListener('prerenderingchange', bringSea, { once: true });
  else bringSea();
  initFootage();
  race({ when: whenRaceIsOpen });
  copyButtons();
  caseStudies();
})();
