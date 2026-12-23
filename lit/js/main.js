/**
 * Page behaviour that isn't the lighting (js/room.js):
 * - plays footage only while it is on screen, and runs the MobileSpec race
 * - copies the email address
 * - opens case studies (#detail/<id>) from js/project-details.js, with focus and history
 */
(function () {
  'use strict';

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  function el(tag, props, children) {
    const { attrs, dataset, ...rest } = props || {};
    const node = Object.assign(document.createElement(tag), rest);
    Object.entries(attrs || {}).forEach(([key, value]) => { if (value != null) node.setAttribute(key, value); });
    Object.assign(node.dataset, dataset);
    node.append(...(children || []).filter((child) => child != null));
    return node;
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Footage ---------- */

  // Clips play only while they are on screen. With reduced motion they wait to be played.
  function initFootage() {
    const videos = $$('[data-inview-play]');
    const observer = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
      if (isIntersecting) target.play().catch(() => {});
      else target.pause();
    }), { rootMargin: '20% 0px' });
    videos.forEach((video) => {
      if (reducedMotion) Object.assign(video, { controls: true, preload: 'auto' });
      else observer.observe(video);
    });

    // The phone in the hand carries a reel of everything; docked, it shows the Ourora film.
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

  /* ---------- MobileSpec race ---------- */

  // Both lanes write why it works, one token at a time, at the measured decode speeds.
  const RACE_TEXT = 'Reading your question is heavy maths, so all eight cores help. Writing the answer isn\u2019t. '
    + 'Each word waits on memory, and two big cores already use all of it. The other six get in the way and heat the phone. '
    + 'So I read with eight and write with two.';

  function initRace() {
    const race = $('#race');
    const lanes = $$('.race-lane', race).map((lane) => {
      const done = el('span'), todo = el('span', { className: 'todo', textContent: RACE_TEXT, attrs: { 'aria-hidden': 'true' } });
      $('p', lane).append(done, todo);
      return { lane, rate: Number(lane.dataset.rate), done, todo };
    });
    // Models write short words whole and long ones in pieces.
    const tokens = RACE_TEXT.match(/\s?[^\s]{1,6}/g);
    let startedAt = 0, rafId = 0;

    function show(count, { lane, done, todo }) {
      const text = tokens.slice(0, count).join('');
      done.textContent = text;
      todo.textContent = RACE_TEXT.slice(text.length);
      const progress = Math.min(1, count / tokens.length).toFixed(3);
      lane.dataset.progress = progress; // js/room.js: a lane shines as its answer grows
      lane.style.setProperty('--progress', progress);
    }
    function tick(now) {
      const seconds = (now - startedAt) / 1000;
      lanes.forEach((lane) => show(Math.floor(seconds * lane.rate), lane));
      rafId = lanes.every((lane) => seconds * lane.rate >= tokens.length) ? 0 : requestAnimationFrame(tick);
    }
    function run() {
      cancelAnimationFrame(rafId);
      startedAt = performance.now();
      rafId = requestAnimationFrame(tick);
    }

    $('.race-again', race).addEventListener('click', run);
    if (reducedMotion) {
      lanes.forEach((lane) => show(tokens.length, lane));
      return;
    }
    // Starts once, when most of it is on screen.
    const visible = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      visible.disconnect();
      run();
    }, { threshold: 0.6 });
    visible.observe(race);
  }

  /* ---------- Email ---------- */

  function initCopy() {
    $$('[data-copy]').forEach((button) => button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
        button.textContent = 'Copied';
      } catch (error) {
        button.textContent = 'Press Ctrl+C';
        window.getSelection().selectAllChildren(button.previousElementSibling);
      }
      setTimeout(() => { button.textContent = 'Copy'; }, 1800);
    }));
  }

  /* ---------- Case studies ---------- */

  const PROJECTS = window.PORTFOLIO_PROJECTS;
  const findProject = (id) => PROJECTS.find((project) => project.id === id);
  const isVideo = (url) => /\.(mp4|webm|mov)$/i.test(url);

  function renderLinks(links) {
    return el('p', { className: 'links' }, links.map(([label, url]) =>
      el('a', { textContent: label, href: url, target: '_blank', rel: 'noopener' })));
  }

  // One large viewer; the thumbnails under it swap what it shows.
  function renderStage(media) {
    const screen = el('div', { className: 'cs-stage-screen' });
    const caption = el('p', { className: 'cs-stage-caption' });
    const thumbs = media.length > 1 ? media.map((item, i) => {
      let preview;
      if (item.poster || !isVideo(item.url)) preview = el('img', { src: item.poster || item.url, alt: '', loading: 'lazy' });
      else preview = el('video', { src: item.url + '#t=1', muted: true, playsInline: true, preload: 'metadata' });
      return el('button', { type: 'button', className: 'cs-thumb', onclick: () => show(i), attrs: { 'aria-label': 'Show: ' + item.caption } }, [preview]);
    }) : [];

    function show(index) {
      const item = media[index];
      const fit = (w, h) => {
        screen.style.setProperty('--ar', String((w || 16) / (h || 9)));
        screen.classList.add('sized');
      };
      screen.classList.remove('sized');
      let view;
      if (isVideo(item.url)) {
        view = el('video', { controls: true, autoplay: true, muted: true, loop: true, playsInline: true, preload: 'metadata' });
        if (item.poster) view.poster = item.poster;
        view.addEventListener('loadedmetadata', () => fit(view.videoWidth, view.videoHeight), { once: true });
      } else {
        view = el('img', { alt: item.caption, decoding: 'async' });
        view.addEventListener('load', () => fit(view.naturalWidth, view.naturalHeight), { once: true });
      }
      view.addEventListener('error', () => fit(), { once: true });
      view.src = item.url;
      screen.replaceChildren(view);
      caption.textContent = item.caption;
      thumbs.forEach((thumb, i) => {
        thumb.classList.toggle('active', i === index);
        thumb.setAttribute('aria-pressed', String(i === index));
      });
    }

    show(0);
    return el('section', { className: 'cs-stage', attrs: { 'aria-label': 'Demos' } }, [
      screen, caption, thumbs.length ? el('div', { className: 'cs-thumbs' }, thumbs) : null
    ]);
  }

  function renderCaseStudy(project) {
    const next = PROJECTS[(PROJECTS.indexOf(project) + 1) % PROJECTS.length];
    return el('article', { className: 'cs' }, [
      el('h1', { className: 'cs-title', id: 'detail-title', textContent: project.title }),
      el('p', { className: 'cs-lead', textContent: project.lead }),
      el('p', { className: 'cs-about', textContent: project.about }),
      renderLinks(project.links),
      project.highlights && el('dl', { className: 'cs-highlights' }, project.highlights.map(([value, label]) =>
        el('div', null, [el('dt', { textContent: label }), el('dd', { textContent: value })]))),
      project.media && renderStage(project.media),
      ...project.sections.map(({ title, items, body }) => el('section', { className: 'cs-section' }, [
        el('h2', { textContent: title }),
        items ? el('ul', null, items.map((text) => el('li', { textContent: text }))) : el('p', { textContent: body })
      ])),
      el('button', { type: 'button', className: 'cs-next', dataset: { detailOpen: next.id } }, ['Next', el('strong', { textContent: next.title })])
    ]);
  }

  function initCaseStudies() {
    const page = $('#detail-page'), body = $('#detail-body'), back = $('#detail-back'), content = $('.content-wrapper');
    const pageTitle = document.title;
    let openId = '', returnFocus = null;

    const hashId = () => {
      const match = window.location.hash.match(/^#detail\/(.+)$/);
      return match && findProject(match[1]) ? match[1] : '';
    };

    function open(id, addHistory) {
      const project = findProject(id);
      if (!project) return;
      const swapping = Boolean(openId);
      if (!swapping) returnFocus = document.activeElement;
      openId = id;
      body.replaceChildren(renderCaseStudy(project));
      body.scrollTop = 0;
      document.title = project.title + ', Manish Modak';
      document.body.classList.add('detail-open');
      page.classList.add('detail--active');
      page.setAttribute('aria-hidden', 'false');
      content.inert = true;
      // Moving between case studies replaces the entry, so Back still returns to the page.
      if (addHistory) history[swapping ? 'replaceState' : 'pushState'](null, '', '#detail/' + id);
      back.focus({ preventScroll: true });
    }

    function close(cleanUrl) {
      if (!openId) return;
      openId = '';
      $$('video', body).forEach((video) => video.pause());
      document.title = pageTitle;
      document.body.classList.remove('detail-open');
      page.classList.remove('detail--active');
      page.setAttribute('aria-hidden', 'true');
      content.inert = false;
      if (cleanUrl) history.replaceState(null, '', window.location.pathname + window.location.search);
      if (returnFocus) returnFocus.focus({ preventScroll: true });
    }

    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-detail-open]');
      if (!trigger || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      open(trigger.dataset.detailOpen, true);
    });
    back.addEventListener('click', () => close(true));
    window.addEventListener('keydown', (event) => {
      if (openId && event.key === 'Escape') close(true);
    });
    window.addEventListener('popstate', () => {
      const id = hashId();
      if (id) open(id, false);
      else close(false);
    });
    if (hashId()) open(hashId(), false);
  }

  initFootage();
  initRace();
  initCopy();
  initCaseStudies();
})();
