/**
 * Page behaviour that isn't the lighting (js/room.js): footage, and what every design
 * shares (../js/shared.js): the MobileSpec race, the copy button and the case studies.
 */
(function () {
  'use strict';

  const { $, $$, reducedMotion, playInView, race, copyButtons, caseStudies } = window.Portfolio;

  // The phone in the hand carries a reel of everything; docked, it shows the Ourora film.
  function initHand() {
    const hand = $('#hand'), film = $('[data-film]', hand), montage = $('[data-montage]', hand);
    let handSeen = true;
    if (reducedMotion) montage.currentTime = 3.4; // its brightest scene
    const swap = () => {
      const reel = hand.dataset.reel === 'on';
      montage.style.opacity = reel ? '1' : '0';
      [[montage, reel], [film, !reel]].forEach(([video, on]) => {
        if (!on || !handSeen || reducedMotion) video.pause();
        else if (video.paused) {
          if (video === film) film.currentTime = 0;
          video.play().catch(() => {});
        }
      });
    };
    new MutationObserver(swap).observe(hand, { attributes: true, attributeFilter: ['data-reel'] });
    new IntersectionObserver(([entry]) => { handSeen = entry.isIntersecting; swap(); }).observe(hand);
    swap();
  }

  playInView($$('[data-inview-play]'), { rootMargin: '20% 0px' });
  initHand();
  race({
    // js/room.js: a lane shines as its answer grows.
    onProgress: (shares, lanes) => lanes.forEach((lane, i) => {
      lane.dataset.progress = shares[i].toFixed(3);
      lane.style.setProperty('--progress', lane.dataset.progress);
    })
  });
  copyButtons();
  caseStudies();
})();
