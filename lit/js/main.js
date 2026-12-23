/**
 * Page behaviour that isn't the lighting (js/room.js): footage, and what every design
 * shares (../js/shared.js): the MobileSpec race, the copy button and the case studies.
 */
(function () {
  'use strict';

  const { $, $$, reducedMotion, race, copyButtons, caseStudies } = window.Portfolio;
  const hand = $('#hand'), film = $('[data-film]'), reel = $('[data-reel-clip]');

  /* ---------- Footage ---------- */

  // Clips are fetched shortly before they are needed, and play only while they can be seen.
  const wanted = new Map(); // clip -> whether it is on screen
  let covered = false; // by a case study

  function fetchClip(clip) {
    if (clip.preload !== 'none') return;
    if (clip.dataset.poster) clip.poster = clip.dataset.poster;
    clip.preload = reducedMotion ? 'metadata' : 'auto';
  }

  function playWanted() {
    wanted.forEach((on, clip) => {
      if (!on || covered || reducedMotion) clip.pause();
      else if (clip.paused) clip.play().catch(() => {});
    });
  }

  function watch(targets, rootMargin, then) {
    const observer = new IntersectionObserver((entries) => entries.forEach(then), { rootMargin });
    targets.forEach((target) => observer.observe(target));
  }

  function initClips(clips) {
    if (reducedMotion) clips.forEach((clip) => { clip.controls = true; });
    watch(clips, '60% 0px', ({ target, isIntersecting }) => { if (isIntersecting) fetchClip(target); });
    watch(clips, '20% 0px', ({ target, isIntersecting }) => { wanted.set(target, isIntersecting); playWanted(); });
  }

  // The phone in the hand carries a reel of everything; docked, it shows the Ourora film.
  // js/room.js lights the room from the clip that isn't off.
  function initHand() {
    let handSeen = true;
    const swap = () => {
      const inHand = hand.dataset.reel === 'on';
      const showReel = inHand || film.readyState < 2; // the reel stays until the film is here
      reel.classList.toggle('is-off', !showReel);
      if (!inHand && !wanted.get(film) && film.readyState) film.currentTime = 0;
      wanted.set(reel, handSeen && showReel).set(film, handSeen && !inHand);
      playWanted();
    };
    if (reducedMotion) reel.currentTime = 3.4; // its brightest scene
    fetchClip(reel);
    film.addEventListener('loadeddata', swap);
    watch([$('#dock')], '15% 0px', ({ isIntersecting }) => { if (isIntersecting) fetchClip(film); });
    new MutationObserver(swap).observe(hand, { attributes: true, attributeFilter: ['data-reel'] });
    watch([hand], '0px', ({ isIntersecting }) => { handSeen = isIntersecting; swap(); });
  }

  const inView = $$('main video');
  initClips(inView);
  if (!inView.includes(film)) initHand(); // without the room, the film is already in its place

  race({
    // js/room.js: a lane shines as its answer grows.
    onProgress: (shares, lanes) => lanes.forEach((lane, i) => {
      lane.dataset.progress = shares[i].toFixed(3);
      lane.style.setProperty('--progress', lane.dataset.progress);
    })
  });
  copyButtons();
  const cover = (on) => { covered = on; playWanted(); };
  caseStudies({ onOpen: () => cover(true), onClose: () => cover(false) });
})();
