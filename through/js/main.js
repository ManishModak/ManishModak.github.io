/**
 * Page behaviour that isn't the zoom (js/through.js): the jump list, and what every design
 * shares (../js/shared.js): the MobileSpec race, the copy button and the case studies.
 */
(function () {
  'use strict';

  const { $, $$, race, copyButtons, caseStudies } = window.Portfolio;
  const { Through } = window;

  function initNav() {
    const toggle = $('.nav-toggle'), list = $('#nav-list');
    const open = (on) => {
      toggle.setAttribute('aria-expanded', String(on));
      toggle.textContent = on ? 'Close' : 'Jump to';
      document.body.classList.toggle('nav-open', on);
    };
    toggle.addEventListener('click', () => open(toggle.getAttribute('aria-expanded') !== 'true'));
    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !document.body.classList.contains('nav-open')) return;
      open(false);
      toggle.focus();
    });
    $$('a', list).forEach((link) => link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      open(false);
      Through.goTo(link.hash);
      // Carry on from the place you jumped to, for the keyboard and for screen readers.
      $(link.hash).focus({ preventScroll: true });
    }));
    document.addEventListener('focusin', (event) => {
      if (document.body.classList.contains('nav-open') && !list.contains(event.target) && event.target !== toggle) open(false);
    });
  }

  race({ when: Through.whenRaceSeen });
  initNav();
  copyButtons();
  caseStudies({
    onOpen(id, first, page) {
      if (first) {
        // Opens like a doorway, from whatever was pressed. A direct link lands at its project.
        const pressed = document.activeElement;
        const from = pressed && pressed !== document.body ? pressed.getBoundingClientRect() : null;
        page.style.setProperty('--x', (from ? from.left + from.width / 2 : window.innerWidth / 2) + 'px');
        page.style.setProperty('--y', (from ? from.top + from.height / 2 : window.innerHeight / 2) + 'px');
        if (!from) Through.show(id);
      }
      Through.pause(true);
    },
    onClose(id, moved) {
      if (moved) Through.show(id); // come out at the project last read
      Through.pause(false);
      return moved ? $(`.world [data-detail-open="${id}"]`) : null;
    }
  });
})();
