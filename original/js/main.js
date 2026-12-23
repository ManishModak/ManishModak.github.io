/**
 * Page behaviour that isn't the sea (../js/sea.js): the phone turns towards the pointer,
 * tiles light up at the edge, and two tiles act out their project when they come into view.
 * The rest is shared by every design (../js/shared.js).
 */
(function () {
  'use strict';

  const { $, $$, reducedMotion, playInView, onceSeen, copyButtons, caseStudies } = window.Portfolio;

  function turnPhone() {
    const { style } = $('#phone');
    window.addEventListener('pointermove', ({ clientX, clientY, pointerType }) => {
      if (pointerType !== 'mouse' || window.scrollY > window.innerHeight) return;
      style.setProperty('--turn', (clientX / window.innerWidth * 2 - 1).toFixed(3));
      style.setProperty('--tip', (clientY / window.innerHeight * 2 - 1).toFixed(3));
    }, { passive: true });
  }

  function lightEdges() {
    $('.work').addEventListener('pointermove', (event) => {
      const tile = event.target.closest('.tile');
      if (!tile || event.pointerType !== 'mouse') return;
      const box = tile.getBoundingClientRect();
      tile.style.setProperty('--x', event.clientX - box.left + 'px');
      tile.style.setProperty('--y', event.clientY - box.top + 'px');
    }, { passive: true });
  }

  function actOut() {
    document.documentElement.classList.add('can-run');
    $$('.build li, .build-total').forEach((row, i) => row.style.setProperty('--n', i));
    $$('[data-inview-run]').forEach((visual) => onceSeen(visual, 0.5, () => visual.classList.add('is-run')));
  }

  if (!reducedMotion) {
    turnPhone();
    lightEdges();
    actOut();
  }
  playInView($$('[data-inview-play]'), { threshold: 0.25 });
  copyButtons();
  caseStudies();
})();
