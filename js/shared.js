/**
 * What every design has in common: the MobileSpec race, the copy button and the case
 * studies (#detail/<id>, from js/project-details.js). Each design's main.js calls these
 * and passes in whatever it wants to do at the same moment.
 */
window.Portfolio = (function () {
  'use strict';

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, props, children) {
    const { attrs, dataset, ...rest } = props || {};
    const node = Object.assign(document.createElement(tag), rest);
    Object.entries(attrs || {}).forEach(([key, value]) => { if (value != null) node.setAttribute(key, value); });
    Object.assign(node.dataset, dataset);
    node.append(...(children || []).filter((child) => child != null));
    return node;
  }

  /* ---------- Lost graphics ---------- */

  // A driver reset, or a phone short of memory, can take the page's WebGL away and leave
  // white where the picture was. Start again; if it keeps happening, use the design
  // that needs no WebGL.
  document.addEventListener('webglcontextlost', ({ target }) => {
    target.style.visibility = 'hidden';
    const recover = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', recover);
      let before = 0;
      try {
        before = Number(sessionStorage.getItem('gl-lost'));
        sessionStorage.setItem('gl-lost', Date.now());
      } catch (error) { /* private mode */ }
      if (Date.now() - before > 60000) window.location.reload();
      else window.location.replace('../editorial/' + window.location.hash);
    };
    document.addEventListener('visibilitychange', recover);
    recover();
  }, true);

  /* ---------- Footage ---------- */

  // Clips play only while they can be seen: on screen, with no case study over them, and
  // allowed(video). With reduced motion they wait to be played. Returns a function that
  // looks again, for when what is allowed changes.
  function playInView(videos, { allowed = () => true, ...options } = {}) {
    if (reducedMotion) {
      videos.forEach((video) => {
        video.controls = true;
        if (!video.poster) video.preload = 'metadata'; // something to look at before it is played
      });
      return () => {};
    }
    const onScreen = new Set();
    const update = () => videos.forEach((video) => {
      const seen = onScreen.has(video) && !document.body.classList.contains('detail-open') && allowed(video);
      if (!seen) video.pause();
      else if (video.paused) video.play().catch(() => {});
    });
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        onScreen[isIntersecting ? 'add' : 'delete'](target);
        if (isIntersecting) target.preload = 'auto'; // it may not be allowed to play yet
      });
      update();
    }, options);
    videos.forEach((video) => observer.observe(video));
    document.addEventListener('casestudy', update);
    return update;
  }

  /* ---------- MobileSpec race ---------- */

  // Both lanes write why it works, one token at a time, at the measured decode speeds.
  const RACE_TEXT = 'Reading your question is heavy maths, so all eight cores help. Writing the answer isn\u2019t. '
    + 'Each word waits on memory, and two big cores already use all of it. The other six get in the way and heat the phone. '
    + 'So I read with eight and write with two.';

  // when(run): starts the race; by default once, when most of it is on screen.
  // onProgress(shares, lanes): how far each lane is, from 0 to 1, every frame.
  function race({ when, onProgress } = {}) {
    const box = $('#race');
    const laneEls = $$('.race-lane', box);
    const lanes = laneEls.map((lane) => {
      const done = el('span'), todo = el('span', { className: 'todo', textContent: RACE_TEXT, attrs: { 'aria-hidden': 'true' } });
      $('p', lane).append(done, todo);
      return { rate: Number(lane.dataset.rate), done, todo, count: -1 };
    });
    // Models write short words whole and long ones in pieces.
    const tokens = RACE_TEXT.match(/\s?[^\s]{1,6}/g);
    let startedAt = 0, rafId = 0;

    function show(seconds) {
      const shares = lanes.map((lane) => {
        const count = Math.min(tokens.length, Math.floor(seconds * lane.rate));
        if (count !== lane.count) {
          lane.count = count;
          const text = tokens.slice(0, count).join('');
          lane.done.textContent = text;
          lane.todo.textContent = RACE_TEXT.slice(text.length);
        }
        return Math.min(1, seconds * lane.rate / tokens.length);
      });
      if (onProgress) onProgress(shares, laneEls);
      return shares.every((share) => share === 1);
    }
    function tick(now) {
      rafId = show((now - startedAt) / 1000) ? 0 : requestAnimationFrame(tick);
    }
    function run() {
      cancelAnimationFrame(rafId);
      startedAt = performance.now();
      rafId = requestAnimationFrame(tick);
    }

    $('.race-again', box).addEventListener('click', run);
    if (reducedMotion) show(1e6);
    else if (when) when(run);
    else onceSeen(box, 0.6, run);
  }

  function onceSeen(target, threshold, then) {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      then();
    }, { threshold });
    observer.observe(target);
  }

  /* ---------- Email ---------- */

  function copyButtons() {
    $$('[data-copy]').forEach((button) => {
      const label = button.textContent;
      button.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(button.dataset.copy);
          button.textContent = 'Copied';
        } catch (error) {
          button.textContent = 'Press Ctrl+C';
          window.getSelection().selectAllChildren($(`a[href="mailto:${button.dataset.copy}"]`, button.closest('section')));
        }
        setTimeout(() => { button.textContent = label; }, 1800);
      });
    });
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
    const thumbs = media.length > 1 ? media.map((item, i) =>
      el('button', { type: 'button', className: 'cs-thumb', onclick: () => show(i), attrs: { 'aria-label': 'Show: ' + item.caption } },
        [el('img', { src: item.poster || item.url, alt: '', loading: 'lazy', decoding: 'async' })])) : [];

    function show(index) {
      const item = media[index];
      const fit = (w, h) => {
        screen.style.setProperty('--ar', String((w || 16) / (h || 9)));
        screen.classList.add('sized');
      };
      screen.classList.remove('sized');
      let view;
      if (isVideo(item.url)) {
        view = el('video', { controls: true, autoplay: !reducedMotion, muted: true, loop: true, playsInline: true, preload: 'metadata' });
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
      // js/sea.js swims a creature through this strip, in the designs that have a sea.
      el('div', { className: 'cs-signoff', attrs: { 'aria-hidden': 'true' } }),
      el('button', { type: 'button', className: 'cs-next', dataset: { detailOpen: next.id } }, ['Next', el('strong', { textContent: next.title })])
    ]);
  }

  // onOpen(id, first): first is true unless it came from "Next".
  // onClose(id, moved): moved is true if "Next" was used; may return what to focus.
  function caseStudies({ onOpen, onClose } = {}) {
    const page = $('#detail-page'), body = $('#detail-body'), back = $('#detail-back'), content = $('.content-wrapper');
    const pageTitle = document.title;
    let openId = '', firstId = '', returnFocus = null;

    const hashId = () => {
      const match = window.location.hash.match(/^#detail\/(.+)$/);
      return match && findProject(match[1]) ? match[1] : '';
    };

    function open(id, addHistory) {
      const project = findProject(id);
      if (!project || id === openId) return;
      const first = !openId;
      if (first) {
        firstId = id;
        returnFocus = document.activeElement;
      }
      openId = id;
      body.replaceChildren(renderCaseStudy(project));
      body.scrollTop = 0;
      if (onOpen) onOpen(id, first, page);
      document.title = project.title + ', Manish Modak';
      document.body.classList.add('detail-open');
      page.classList.add('detail--active');
      page.setAttribute('aria-hidden', 'false');
      content.inert = true;
      document.dispatchEvent(new Event('casestudy')); // opened or closed: see playInView
      // Moving between case studies replaces the entry, so Back still returns to the page.
      if (addHistory) history[first ? 'pushState' : 'replaceState'](null, '', '#detail/' + id);
      back.focus({ preventScroll: true });
    }

    function close(cleanUrl) {
      if (!openId) return;
      const id = openId;
      openId = '';
      $$('video', body).forEach((video) => video.pause());
      document.title = pageTitle;
      document.body.classList.remove('detail-open');
      page.classList.remove('detail--active');
      page.setAttribute('aria-hidden', 'true');
      content.inert = false;
      document.dispatchEvent(new Event('casestudy'));
      if (cleanUrl) history.replaceState(null, '', window.location.pathname + window.location.search);
      const focus = (onClose && onClose(id, id !== firstId)) || returnFocus;
      if (focus) focus.focus({ preventScroll: true });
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

  return { $, $$, el, reducedMotion, playInView, race, onceSeen, copyButtons, caseStudies };
})();
