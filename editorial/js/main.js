/**
 * The featured panel: its film and the App, Inference and Data buttons. The race, the copy
 * button and the case studies are shared by every design (../js/shared.js).
 */
(function () {
  'use strict';

  const { $, $$, reducedMotion, playInView, race, copyButtons, caseStudies } = window.Portfolio;

  // Plays while it can be seen, until the visitor pauses it. It starts after everything else
  // has loaded, so it never competes with the page itself for bandwidth.
  // Returns cover(on): tells the film that a case study lies over it.
  function initFilm() {
    const film = $('#film'), button = $('.film-toggle');
    if (reducedMotion) {
      playInView([film]);
      return () => {};
    }
    const saveData = navigator.connection && navigator.connection.saveData;
    let wanted = !saveData, onScreen = false, covered = false;
    const update = () => {
      if (wanted && onScreen && !covered && !document.hidden) film.play().catch(() => {});
      else film.pause();
    };
    const label = () => {
      button.classList.toggle('is-paused', film.paused);
      button.setAttribute('aria-label', film.paused ? 'Play the film' : 'Pause the film');
    };
    ['play', 'pause'].forEach((type) => film.addEventListener(type, label));
    button.addEventListener('click', () => {
      wanted = film.paused;
      update();
    });
    document.addEventListener('visibilitychange', update);
    label();
    button.hidden = false;

    const watch = () => new IntersectionObserver((entries) => {
      onScreen = entries.at(-1).isIntersecting;
      update();
    }, { threshold: 0.25 }).observe(film);
    if (document.readyState === 'complete') watch();
    else window.addEventListener('load', watch, { once: true });

    return (on) => {
      covered = on;
      update();
    };
  }

  function initPicker() {
    let startRace = () => {}; // with reduced motion the race is already written out
    race({ when: (run) => { startRace = run; } });
    const buttons = $$('[data-feature]'), link = $('#feature-link');
    buttons.forEach((button) => button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      const id = button.dataset.feature;
      buttons.forEach((other) => {
        other.setAttribute('aria-pressed', String(other === button));
        $('#feature-' + other.dataset.feature).hidden = other !== button;
      });
      const panel = $('#feature-' + id);
      $('figcaption', panel).append(link.parentElement);
      link.href = '#detail/' + id;
      link.dataset.detailOpen = id;
      link.setAttribute('aria-label', $('span', button).textContent + ' case study');
      panel.scrollIntoView({ block: 'nearest' });
      if (id === 'mobilespec') startRace();
    }));
  }

  const cover = initFilm();
  initPicker();
  copyButtons();
  caseStudies({ onOpen: () => cover(true), onClose: () => cover(false) });
})();
