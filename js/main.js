/**
 * Main portfolio interactions.
 *
 * Responsibilities:
 * - Render the work grid, timeline and lists from js/project-details.js.
 * - Play loop videos and visuals only while visible; copy email.
 * - Manage active navigation and smooth scrolling.
 * - Render the full-screen detail view without injecting untrusted text as HTML.
 * - Manage case study focus restoration, keyboard access, and history state.
 */
(function () {
  'use strict';

  const ICONS = {
    github: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/></svg>',
    demo: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0C.488 3.45.029 5.804 0 12c.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0C23.512 20.55 23.971 18.196 24 12c-.029-6.185-.484-8.549-4.385-8.816zM9 16V8l8 4-8 4z"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><polygon points="8.5 7.5 17.5 12 8.5 16.5 8.5 7.5"/></svg>',
    apple: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 4.17c.66-.81 1.11-1.93.99-3.06-.96.04-2.13.64-2.82 1.45-.6.69-1.12 1.84-.98 2.94.1.08.21.12.31.12.87 0 1.98-.6 2.5-1.45z"/></svg>',
    twitter: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>',
    details: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>'
  };

  const SELECTOR_FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'textarea:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'summary',
    'video[controls]',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  const TRUE_VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov'];

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $$(selector, root) {
    return Array.from((root || document).querySelectorAll(selector));
  }

  function createElement(tagName, options, children) {
    const element = document.createElement(tagName);
    const opts = options || {};

    if (opts.className) element.className = opts.className;
    if (opts.text != null) element.textContent = String(opts.text);
    if (opts.html != null) element.innerHTML = opts.html;

    if (opts.attrs) {
      Object.entries(opts.attrs).forEach(([key, value]) => {
        if (value == null || value === false) return;
        element.setAttribute(key, value === true ? '' : String(value));
      });
    }

    if (opts.dataset) {
      Object.entries(opts.dataset).forEach(([key, value]) => {
        if (value != null) element.dataset[key] = String(value);
      });
    }

    (children || []).forEach((child) => {
      if (child == null) return;
      element.append(child.nodeType ? child : document.createTextNode(String(child)));
    });

    return element;
  }

  function appendIcon(parent, iconName) {
    const icon = createElement('span', {
      className: 'inline-icon',
      html: ICONS[iconName] || ICONS.external,
      attrs: { 'aria-hidden': 'true' }
    });
    parent.append(icon);
  }

  function getSafeHref(url) {
    if (!url) return '#';

    try {
      const parsed = new URL(url, window.location.href);
      const allowed = ['http:', 'https:', 'mailto:'];
      if (allowed.includes(parsed.protocol)) return url;
    } catch (error) {
      return '#';
    }

    return '#';
  }

  function isTrueVideo(url) {
    const lower = String(url || '').toLowerCase().split(/[?#]/)[0];
    return TRUE_VIDEO_EXTENSIONS.some((extension) => lower.endsWith(extension));
  }

  function getDetail(id) {
    const details = window.PROJECT_DETAILS;
    return details && Object.hasOwn(details, id) ? details[id] : null;
  }

  function getDetailHashId() {
    const hash = window.location.hash;
    if (!hash.startsWith('#detail/')) return '';
    try {
      const id = decodeURIComponent(hash.slice('#detail/'.length));
      return getDetail(id) ? id : '';
    } catch {
      return '';
    }
  }

  function getCategoryLabel(category) {
    return category === 'experience' ? 'Experience' : 'Work';
  }

  function getCategoryAnchor(category) {
    return category === 'experience' ? '#experience' : '#work';
  }

  function createTextWithBreaks(text, className) {
    const fragment = document.createDocumentFragment();
    const paragraphs = String(text || '').split(/\n{2,}/).filter(Boolean);

    paragraphs.forEach((paragraph, paragraphIndex) => {
      const p = createElement('p', { className: className || 'detail-desc-text' });
      paragraph.split('\n').forEach((line, lineIndex) => {
        if (lineIndex > 0) p.append(createElement('br'));
        p.append(document.createTextNode(line));
      });
      fragment.append(p);
      if (paragraphIndex < paragraphs.length - 1) {
        fragment.append(createElement('span', { className: 'text-block-spacer', attrs: { 'aria-hidden': 'true' } }));
      }
    });

    return fragment;
  }

  function getFocusableElements(container) {
    return $$(SELECTOR_FOCUSABLE, container).filter((element) => {
      return !element.hasAttribute('disabled') && element.getClientRects().length > 0;
    });
  }

  function trapFocus(event, container) {
    if (event.key !== 'Tab') return;

    const focusable = getFocusableElements(container);
    if (!focusable.length) {
      event.preventDefault();
      container.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (!container.contains(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function renderLinks(links, className) {
    const container = createElement('div', { className: className || 'tile-links' });
    (links || []).forEach((link) => {
      const anchor = createElement('a', {
        className: 'tile-link',
        attrs: { href: getSafeHref(link.url), target: '_blank', rel: 'noopener' }
      });
      appendIcon(anchor, link.icon || 'external');
      anchor.append(document.createTextNode(link.label));
      container.append(anchor);
    });
    return container;
  }

  function createDetailLink(id, label) {
    const detail = getDetail(id);
    const link = createElement('a', {
      className: 'tile-link tile-link--primary',
      attrs: {
        href: 'projects/' + encodeURIComponent(id) + '/',
        'data-detail-open': id,
        'aria-label': 'Open case study for ' + (detail ? detail.title : id)
      }
    });
    link.append(document.createTextNode(label));
    appendIcon(link, 'details');
    return link;
  }

  function createLoopVideo(src, poster, fit, title) {
    const media = createElement('div', { className: 'tile-media' });
    const video = createElement('video', {
      className: 'tile-video tile-video--' + (fit || 'cover'),
      attrs: { poster, loop: true, muted: true, playsinline: true, preload: 'none',
        'data-src': src, 'aria-hidden': 'true' }
    });
    const button = createElement('button', {
      className: 'media-toggle',
      text: 'Play preview',
      attrs: { type: 'button' }
    });
    media.append(video, button);
    bindPreview(video, button, 'preview', title);
    return media;
  }

  function pauseVideos(root = document, except = null) {
    $$('video', root).forEach((video) => {
      if (video !== except) video.pause();
    });
  }

  function bindPreview(video, button, label, title) {
    if (!video || !button) return;

    const status = createElement('span', { className: 'media-status sr-only', attrs: { role: 'status' } });
    video.autoplay = false;
    video.muted = true;
    video.preload = 'none';
    button.after(status);
    let version = 0;
    let failed = false;

    function renderButton() {
      const action = failed ? 'Retry' : video.paused ? 'Play' : 'Pause';
      button.textContent = action + ' ' + label;
      const name = action + ' ' + label + (title ? ' for ' + title : '');
      button.setAttribute('aria-label', name);
      video.parentElement?.classList.toggle('is-playing', !video.paused);
    }

    function reportError() {
      failed = true;
      status.textContent = 'The ' + label + ' could not play. You can try again or open the case study.';
      renderButton();
    }

    function isOnscreen() {
      const bounds = video.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0
        && bounds.top < window.innerHeight && bounds.right > 0 && bounds.left < window.innerWidth;
    }

    function pauseOffscreen() {
      if (!isOnscreen()) video.pause();
    }

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(pauseOffscreen);
      observer.observe(video);
    } else {
      window.addEventListener('scroll', pauseOffscreen, { passive: true });
      window.addEventListener('resize', pauseOffscreen, { passive: true });
      pauseOffscreen();
    }

    button.addEventListener('click', async () => {
      if (!video.paused) {
        version++;
        video.pause();
        return;
      }
      if (document.hidden || video.closest('[inert]') || !isOnscreen()) return;
      const thisRequest = ++version;
      pauseVideos(document, video);
      if (video.dataset.src && !video.hasAttribute('src')) video.src = video.dataset.src;
      else if (failed) video.load();
      failed = false;
      status.textContent = '';
      try {
        const playback = video.play();
        renderButton();
        await playback;
        if (thisRequest !== version || document.hidden || video.closest('[inert]') || !isOnscreen()) video.pause();
      } catch (error) {
        if (thisRequest === version && error.name !== 'AbortError') reportError();
      }
      renderButton();
    });
    ['play', 'pause', 'ended'].forEach((event) => video.addEventListener(event, renderButton));
    video.addEventListener('error', reportError);
    renderButton();
  }

  function initPreviewControls() {
    bindPreview($('#hero-film'), $('#hero-play'), 'film', 'Ourora');
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pauseVideos();
    });
  }

  function createBenchmarkVisual(visual) {
    const label = visual.context + ': ' + visual.rows.map(row => row.label + ' ' + row.value + ' ' + visual.unit).join(', ') + '. ' + visual.note + '.';
    const benchmark = createElement('div', { className: 'benchmark', attrs: { role: 'img', 'aria-label': label } });
    benchmark.append(
      createElement('p', { className: 'benchmark-kicker', text: visual.context }),
      createElement('div', { className: 'benchmark-head' }, [
        createElement('span', { className: 'benchmark-value', text: visual.result }),
        createElement('span', { className: 'benchmark-unit', text: visual.metric })
      ])
    );
    const bars = createElement('div', { className: 'benchmark-bars' });
    const max = Math.max(...visual.rows.map(row => row.value));
    visual.rows.forEach(row => {
      const bar = createElement('span', { className: 'benchmark-bar' });
      bar.style.setProperty('--bar', row.value / max * 100 + '%');
      bars.append(createElement('div', { className: 'benchmark-row' }, [
        createElement('span', { text: row.label }),
        createElement('span', { className: 'benchmark-track' }, [bar]),
        createElement('span', { className: 'benchmark-number', text: String(row.value) })
      ]));
    });
    benchmark.append(bars, createElement('p', { className: 'benchmark-note', text: visual.unit + ' · ' + visual.note }));
    return benchmark;
  }

  function createTileVisual(visual, item) {
    const holder = createElement('div', { className: 'tile-visual tile-visual--' + (visual ? visual.type : 'none') });
    if (!visual) return holder;

    if (visual.type === 'benchmark') {
      holder.append(createBenchmarkVisual(visual));
    } else if (visual.type === 'video') {
      holder.append(createLoopVideo(visual.src, visual.poster, visual.fit, item.title));
    } else if (visual.type === 'youtube' || visual.type === 'image') {
      const src = visual.type === 'image' ? visual.src : 'https://i.ytimg.com/vi/' + visual.id + '/hqdefault.jpg';
      const image = createElement('img', {
        className: 'tile-thumb',
        attrs: { src, alt: visual.alt || item.title + ' preview', loading: 'lazy', decoding: 'async' }
      });
      image.addEventListener('error', () => {
        image.replaceWith(createElement('p', { className: 'media-error', text: 'Preview unavailable' }));
      }, { once: true });
      holder.append(image);
    }
    if (visual.caption) holder.append(createElement('span', { className: 'tile-media-caption', text: visual.caption }));
    return holder;
  }

  function initFeaturedProjects() {
    const stage = $('#feature-stage');
    const picker = $('.feature-picker');
    if (!stage || !picker) return;

    const captions = {
      'ourora-connect': 'Production app · 5K+ Play downloads',
      'mobilespec': 'Measured on Redmi Note 14 5G',
      'black-box': 'Public aviation data · human review'
    };
    const panels = new Map([['ourora-connect', $('[data-feature-panel]', stage)]]);
    let active = 'ourora-connect';

    function select(id) {
      if (active === id || !Object.hasOwn(captions, id)) return;
      const item = window.PORTFOLIO_DATA.projects.find(project => project.id === id);
      if (!item) return;
      const previous = panels.get(active);
      pauseVideos(previous);
      previous.hidden = true;

      let panel = panels.get(id);
      if (!panel) {
        panel = createElement('div', { className: 'hero-media', dataset: { featurePanel: id } });
        if (item.visual.type === 'benchmark') {
          panel.classList.add('hero-media--chart');
          panel.append(createBenchmarkVisual(item.visual));
        } else {
          const media = createLoopVideo(item.visual.src, item.visual.poster, item.visual.fit, item.title);
          panel.append(media);
        }
        panels.set(id, panel);
        stage.append(panel);
      }
      panel.hidden = false;
      active = id;

      $$('button[data-feature]', picker).forEach(button => button.setAttribute('aria-pressed', String(button.dataset.feature === id)));
      $('.feature-title').textContent = item.title;
      $('.feature-sub').textContent = captions[id];
      const link = $('.feature-arrow');
      link.href = 'projects/' + encodeURIComponent(id) + '/';
      link.dataset.detailOpen = id;
      link.setAttribute('aria-label', 'Open ' + item.title + ' case study');
    }

    $$('button[data-feature]', picker).forEach(button => button.addEventListener('click', () => select(button.dataset.feature)));
  }

  function renderWorkTile(item, index) {
    const hasDetail = Boolean(getDetail(item.id));
    const tile = createElement('article', {
      className: 'tile tile--' + (item.size || 'sm'),
      attrs: { 'data-id': item.id }
    });

    tile.append(createTileVisual(item.visual, item));

    const body = createElement('div', { className: 'tile-body' });
    body.append(createElement('span', {
      className: 'tile-index',
      text: String(index + 1).padStart(2, '0') + (item.category ? ' / ' + item.category : ''),
      attrs: { 'aria-hidden': 'true' }
    }));
    body.append(createElement('h3', { className: 'tile-title', text: item.title }));
    if (item.context) body.append(createElement('p', { className: 'tile-context', text: item.context }));
    if (item.metric) {
      body.append(createElement('p', { className: 'tile-metric' }, [
        createElement('strong', { text: item.metric.value }),
        ' ' + item.metric.label
      ]));
    }
    body.append(createElement('p', { className: 'tile-desc', text: item.summary }));

    const links = renderLinks(item.links);
    if (hasDetail) {
      const detailLink = createDetailLink(item.id, 'Case study');
      links.prepend(detailLink);
      tile.classList.add('tile--clickable');
      tile.addEventListener('click', (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (event.target.closest('a,button,video,input,select,textarea,label,summary,[contenteditable]')) return;
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && (tile.contains(selection.anchorNode) || tile.contains(selection.focusNode))) return;
        detailLink.focus({ preventScroll: true });
        detailLink.click();
      });
    }
    body.append(links);

    tile.append(body);
    return tile;
  }

  // One editorial row per role: dates on the left, role, points and stack on the right.
  function renderRole(meta, title, org, orgUrl, points, stack, current, impact) {
    const row = createElement('li', { className: 'role' + (current ? ' role--current' : '') });
    row.append(createElement('span', { className: 'role-date', text: meta }));

    const main = createElement('div', { className: 'role-main' });
    const heading = createElement('h3', { className: 'role-title', text: title });
    const orgEl = orgUrl
      ? createElement('a', { className: 'role-org', text: org, attrs: { href: getSafeHref(orgUrl), target: '_blank', rel: 'noopener' } })
      : createElement('span', { className: 'role-org', text: org });
    main.append(heading, orgEl);
    if (impact) main.append(createElement('p', { className: 'role-impact', text: impact }));

    if (points?.length || stack?.length) {
      const disclosure = createElement('details', { className: 'role-disclosure' });
      disclosure.append(createElement('summary', { className: 'role-summary', text: 'Details', attrs: { 'aria-label': 'Details: ' + org } }));
      if (points?.length) {
        const list = createElement('ul', { className: 'role-points' });
        points.forEach((point) => list.append(createElement('li', { text: point })));
        disclosure.append(list);
      }
      if (stack?.length) disclosure.append(createElement('p', { className: 'role-stack', text: stack.join(', ') }));
      main.append(disclosure);
    }
    row.append(main);
    return row;
  }

  function renderTimelineItem(item) {
    return renderRole(item.duration, item.role, item.organization, item.organizationUrl, item.points, item.tags, item.current, item.impact);
  }

  function renderEducation(edu) {
    return renderRole(edu.duration, edu.degree, edu.school + ', ' + edu.note, null, null, null, false);
  }

  function renderMoreBuild(item) {
    const anchor = createElement('a', {
      className: 'more-item',
      attrs: { href: getSafeHref(item.url), target: '_blank', rel: 'noopener' }
    });
    const text = createElement('div');
    text.append(createElement('span', { className: 'more-name', text: item.title }));
    text.append(createElement('span', { className: 'more-desc', text: item.description }));
    const label = createElement('span', { className: 'more-label', text: item.label });
    appendIcon(label, 'external');
    anchor.append(text, label);
    return anchor;
  }

  function renderDataDrivenContent() {
    const data = window.PORTFOLIO_DATA;
    if (!data) return;

    const grid = $('#work-grid');
    const timeline = $('#timeline');
    const more = $('#more-builds');

    if (grid) grid.replaceChildren(...data.projects.map(renderWorkTile));
    if (timeline) {
      timeline.replaceChildren(...data.experience.map(renderTimelineItem));
      if (data.education) timeline.append(renderEducation(data.education));
    }
    if (more) more.replaceChildren(...data.moreBuilds.map(renderMoreBuild));
  }
  // Native anchors preserve browser history and keyboard navigation.

  function initNavScroll() {
    const nav = $('.nav');
    if (!nav) return;

    let ticking = false;

    function updateNav() {
      nav.classList.toggle('nav--scrolled', window.scrollY > 80);
      ticking = false;
    }

    updateNav();
    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(updateNav);
    }, { passive: true });
  }

  function initCopyEmail() {
    $$('[data-copy]').forEach((button) => {
      const status = createElement('span', { className: 'copy-status sr-only', attrs: { role: 'status' } });
      (button.closest('.contact-email') || button).after(status);
      let reset;
      button.addEventListener('click', async () => {
        try {
          if (!navigator.clipboard) throw new Error('Clipboard unavailable');
          await navigator.clipboard.writeText(button.dataset.copy);
          button.classList.add('copied');
          status.classList.add('sr-only');
          status.textContent = 'Email address copied.';
          clearTimeout(reset);
          reset = window.setTimeout(() => {
            button.classList.remove('copied');
            status.textContent = '';
          }, 1600);
        } catch {
          button.classList.remove('copied');
          clearTimeout(reset);
          status.classList.remove('sr-only');
          status.textContent = 'Could not copy. Select and copy the email address instead.';
        }
      });
    });
  }

  function initActiveNav() {
    const navLinks = $$('.nav-link');
    const entries = navLinks.map((link) => ({
      link, section: document.getElementById(link.getAttribute('href')?.slice(1))
    })).filter((entry) => entry.section);
    if (!entries.length) return;
    let ticking = false;

    function update() {
      if (document.body.classList.contains('detail-open')) {
        ticking = false;
        return;
      }
      const line = Math.min(180, window.innerHeight * 0.35);
      const scroller = document.scrollingElement;
      const atBottom = scroller && scroller.scrollHeight > scroller.clientHeight
        && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const visible = atBottom ? entries.at(-1) : entries.filter(({ section }) => section.getBoundingClientRect().top <= line).at(-1);
      entries.forEach(({ link }) => {
        const active = link === visible?.link;
        link.classList.toggle('nav-link--active', active);
        if (active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
      ticking = false;
    }

    function queueUpdate() {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }

    update();
    window.addEventListener('scroll', queueUpdate, { passive: true });
    window.addEventListener('resize', queueUpdate, { passive: true });
    window.addEventListener('hashchange', queueUpdate);
  }

  function initDetailPage() {
    const detailPage = $('#detail-page');
    const detailBody = $('#detail-body');
    const detailBack = $('#detail-back');
    const breadcrumbs = $('#detail-breadcrumbs');
    const contentWrapper = $('.content-wrapper');

    if (!detailPage || !detailBody || !detailBack || !breadcrumbs) return;

    let currentDetailId = '';
    let savedScrollY = 0;
    let savedHash = '';
    let previouslyFocused = null;
    let pendingCloseTarget = null;
    let waitingForBack = false;
    let restoreViaCard = false;
    detailPage.inert = true;

    function renderBreadcrumbs(detail) {
      const categoryLabel = getCategoryLabel(detail.category);
      const categoryAnchor = getCategoryAnchor(detail.category);

      const home = createElement('a', { text: 'Portfolio', attrs: { href: '#' } });
      const category = createElement('a', { text: categoryLabel, attrs: { href: categoryAnchor } });
      const current = createElement('span', { className: 'breadcrumb-current', text: detail.title });

      const homeWrapper = createElement('span', { className: 'breadcrumb-item' }, [home]);
      const categoryWrapper = createElement('span', { className: 'breadcrumb-item' }, [category]);
      const separatorA = createElement('span', { className: 'breadcrumb-separator', text: '\u203a', attrs: { 'aria-hidden': 'true' } });
      const separatorB = createElement('span', { className: 'breadcrumb-separator', text: '\u203a', attrs: { 'aria-hidden': 'true' } });

      breadcrumbs.replaceChildren(homeWrapper, separatorA, categoryWrapper, separatorB, current);

      home.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        requestClose('#hero');
      });

      category.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        requestClose(categoryAnchor);
      });
    }

    // Case study layout: header + meta, key numbers, media stage, split sections, next link.
    function renderMeta(detail) {
      const meta = createElement('dl', { className: 'cs-meta' });
      const add = (label, value) => {
        if (!value) return;
        const cell = createElement('div', { className: 'cs-meta-item' });
        cell.append(createElement('dt', { text: label }));
        const dd = createElement('dd');
        dd.append(value.nodeType ? value : document.createTextNode(value));
        cell.append(dd);
        meta.append(cell);
      };

      add('Timeline', detail.duration);
      add('Stack', (detail.tags || []).join(', '));
      if (detail.links && detail.links.length) {
        const links = createElement('span', { className: 'cs-meta-links' });
        detail.links.forEach((link) => {
          const anchor = createElement('a', {
            attrs: { href: getSafeHref(link.url), target: '_blank', rel: 'noopener' }
          });
          anchor.append(document.createTextNode(link.label));
          appendIcon(anchor, 'external');
          links.append(anchor);
        });
        const pageLink = createElement('a', {
          attrs: { href: 'projects/' + encodeURIComponent(detail.id) + '/', target: '_blank', rel: 'noopener' },
          text: 'Project page'
        });
        appendIcon(pageLink, 'external');
        links.append(pageLink);
        add('Links', links);
      }
      return meta;
    }

    function renderHighlights(highlights) {
      const row = createElement('dl', { className: 'cs-highlights' });
      highlights.forEach((item) => {
        const cell = createElement('div', { className: 'cs-highlight' });
        cell.append(createElement('dd', { text: item.value }), createElement('dt', { text: item.label }));
        row.append(cell);
      });
      return row;
    }

    function createStageMedia(item, onSize, onError) {
      if (isTrueVideo(item.url)) {
        const video = createElement('video', {
          attrs: { src: item.url, poster: item.poster, controls: true, playsinline: true, preload: 'none',
            'aria-label': item.caption || 'Project video' }
        });
        video.addEventListener('loadedmetadata', () => onSize(video.videoWidth, video.videoHeight), { once: true });
        if (item.poster && !(item.width && item.height)) {
          const poster = new Image();
          poster.onload = () => {
            if (!video.videoWidth) onSize(poster.naturalWidth, poster.naturalHeight);
          };
          poster.src = item.poster;
        }
        video.addEventListener('error', onError, { once: true });
        video.addEventListener('play', () => pauseVideos(document, video));
        return video;
      }
      const img = createElement('img', { attrs: { alt: item.caption || '', decoding: 'async' } });
      img.addEventListener('load', () => onSize(img.naturalWidth, img.naturalHeight), { once: true });
      img.addEventListener('error', onError, { once: true });
      img.src = item.url;
      return img;
    }

    function renderStage(media) {
      const wrapper = createElement('section', { className: 'cs-stage', attrs: { 'aria-label': 'Demos and media' } });
      const screen = createElement('div', { className: 'cs-stage-screen' });
      const caption = createElement('p', { className: 'cs-stage-caption', attrs: { 'aria-live': 'polite' } });
      wrapper.append(screen, caption);

      const thumbs = media.length > 1 ? createElement('div', { className: 'cs-thumbs', attrs: { role: 'group', 'aria-label': 'Select a preview' } }) : null;
      let selected = -1;
      let failed = false;

      function show(index) {
        if (index === selected && !failed) return;
        selected = index;
        failed = false;
        const item = media[index];
        pauseVideos(screen);
        screen.classList.remove('sized');
        screen.style.removeProperty('--ar');
        if (item.width && item.height) {
          screen.style.setProperty('--ar', String(item.width / item.height));
          screen.classList.add('sized');
        }
        const stageMedia = createStageMedia(item, (w, h) => {
          if (!w || !h || !stageMedia.isConnected || !screen.contains(stageMedia)) return;
          screen.style.setProperty('--ar', String(w / h));
          screen.classList.add('sized');
        }, () => {
          if (screen.contains(stageMedia)) {
            failed = true;
            const error = createElement('p', { className: 'cs-media-error', text: 'This preview could not load.', attrs: { role: 'status' } });
            const retry = createElement('button', { className: 'cs-media-retry', text: 'Try again', attrs: { type: 'button' } });
            const restoreFocus = document.activeElement === stageMedia;
            retry.addEventListener('click', () => {
              show(index);
              const target = $('video', screen) || thumbs?.children[index] || detailBack;
              target.focus({ preventScroll: true });
            });
            screen.replaceChildren(createElement('div', { className: 'cs-media-fallback' }, [error, retry]));
            if (restoreFocus) retry.focus({ preventScroll: true });
          }
        });
        screen.replaceChildren(stageMedia);
        caption.textContent = item.caption || '';
        if (!thumbs) return;
        Array.from(thumbs.children).forEach((thumb, i) => {
          thumb.classList.toggle('active', i === index);
          thumb.setAttribute('aria-pressed', i === index ? 'true' : 'false');
        });
      }

      if (thumbs) {
        media.forEach((item, index) => {
          const thumb = createElement('button', {
            className: 'cs-thumb',
            attrs: { type: 'button', 'aria-label': 'Show: ' + (item.caption || 'media ' + (index + 1)) }
          });
          const poster = item.poster || (!isTrueVideo(item.url) && item.url);
          if (poster) {
            const thumbnail = createElement('img', { attrs: { src: poster, alt: '', loading: 'lazy', decoding: 'async' } });
            thumbnail.addEventListener('error', () => {
              thumbnail.remove();
              if (isTrueVideo(item.url)) appendIcon(thumb, 'video');
            }, { once: true });
            thumb.append(thumbnail);
          } else {
            appendIcon(thumb, 'video');
          }
          thumb.append(createElement('span', { text: item.caption || 'View media' }));
          thumb.addEventListener('click', () => show(index));
          thumbs.append(thumb);
        });
        wrapper.append(thumbs);
      }

      show(0);
      return wrapper;
    }

    function renderDetailSection(section) {
      const wrapper = createElement('section', { className: 'cs-section' });
      wrapper.append(createElement('h2', { className: 'cs-section-title', text: section.title }));
      const body = createElement('div', { className: 'cs-section-body' });

      if (Array.isArray(section.items) && section.items.length) {
        const list = createElement('ul', { className: 'cs-list' });
        section.items.forEach((item) => list.append(createElement('li', { text: item })));
        body.append(list);
      }
      if (section.body) {
        body.append(createTextWithBreaks(section.body, 'cs-text'));
      }
      wrapper.append(body);
      return wrapper;
    }

    // Case studies in the order they appear in the work grid.
    function getNextDetail(id) {
      const ids = window.PORTFOLIO_DATA.projects.map((item) => item.id).filter((itemId) => getDetail(itemId));
      const next = ids[(ids.indexOf(id) + 1) % ids.length];
      return next && next !== id ? getDetail(next) : null;
    }

    function renderNext(detail) {
      const next = getNextDetail(detail.id);
      if (!next) return null;
      const button = createElement('a', {
        className: 'cs-next',
        attrs: { href: 'projects/' + encodeURIComponent(next.id) + '/', 'data-detail-open': next.id }
      });
      button.append(
        createElement('span', { className: 'cs-next-label', text: 'Next case study' }),
        createElement('span', { className: 'cs-next-title', text: next.title }),
        createElement('span', { className: 'cs-next-sub', text: next.subtitle })
      );
      appendIcon(button, 'details');
      return button;
    }

    function renderDetailContent(detail) {
      const content = createElement('article', { className: 'cs' });

      const header = createElement('header', { className: 'cs-header' });
      if (detail.subtitle) header.append(createElement('p', { className: 'cs-kicker', text: detail.subtitle }));
      header.append(createElement('h1', { className: 'cs-title', text: detail.title, attrs: { id: 'detail-title' } }));
      if (detail.description) header.append(createElement('p', { className: 'cs-lead', text: detail.description }));
      header.append(renderMeta(detail));
      content.append(header);

      if (Array.isArray(detail.highlights) && detail.highlights.length) {
        content.append(renderHighlights(detail.highlights));
      }
      if (detail.media && detail.media.length) {
        content.append(renderStage(detail.media));
      }

      (detail.sections || []).forEach((section) => content.append(renderDetailSection(section)));

      const next = renderNext(detail);
      if (next) {
        content.append(next);
      }
      return content;
    }

    function openDetail(id, options = {}) {
      const detail = getDetail(id);
      if (!detail || currentDetailId === id) return;
      const wasOpen = Boolean(currentDetailId);

      if (!wasOpen) {
        savedScrollY = window.scrollY;
        previouslyFocused = options.trigger || document.activeElement;
        restoreViaCard = !options.trigger && !history.state?.portfolioDetail;
        if (options.updateHistory) {
          savedHash = window.location.hash || '';
        } else {
          savedHash = history.state?.returnHash || getCategoryAnchor(detail.category);
          if (history.state?.portfolioDetail && Number.isFinite(history.state.returnScrollY)) {
            savedScrollY = history.state.returnScrollY;
          }
        }
      }

      pauseVideos();
      currentDetailId = id;
      renderBreadcrumbs(detail);
      detailBody.replaceChildren(renderDetailContent(detail));
      detailBody.scrollTop = 0;

      document.body.classList.add('detail-open');
      detailPage.classList.add('detail--active');
      detailPage.inert = false;
      detailPage.setAttribute('aria-hidden', 'false');
      if (contentWrapper) contentWrapper.inert = true;

      if (options.updateHistory) {
        const method = wasOpen ? 'replaceState' : 'pushState';
        const hasReturnEntry = !wasOpen || history.state?.portfolioDetail;
        const state = hasReturnEntry ? { portfolioDetail: true, returnHash: savedHash, returnScrollY: savedScrollY } : null;
        history[method](state, '', '#detail/' + encodeURIComponent(id));
      }

      requestAnimationFrame(() => {
        if (currentDetailId === id) detailBack.focus({ preventScroll: true });
      });
    }

    function getCardLink(id) {
      return $$('.tile-link--primary').find((link) => link.dataset.detailOpen === id);
    }

    function closeDetail(target = '') {
      if (!currentDetailId) return;
      const previousId = currentDetailId;
      const focusTarget = previouslyFocused?.matches('a,button,summary,[tabindex]') ? previouslyFocused : getCardLink(previousId);
      currentDetailId = '';
      pauseVideos(detailBody);
      if (detailPage.contains(document.activeElement)) document.activeElement.blur();
      detailPage.classList.remove('detail--active');
      detailPage.setAttribute('aria-hidden', 'true');
      detailPage.inert = true;
      document.body.classList.remove('detail-open');
      if (contentWrapper) contentWrapper.inert = false;
      detailBody.replaceChildren();

      if (target) {
        const element = document.getElementById(target.slice(1));
        if (element) {
          element.scrollIntoView({ behavior: 'instant', block: 'start' });
          const focusElement = $('h1,h2', element) || element;
          if (!focusElement.hasAttribute('tabindex')) focusElement.setAttribute('tabindex', '-1');
          focusElement.focus({ preventScroll: true });
          return;
        }
      }

      const useCard = restoreViaCard;
      requestAnimationFrame(() => {
        if (currentDetailId) return;
        if (useCard && focusTarget) focusTarget.scrollIntoView({ behavior: 'instant', block: 'center' });
        else window.scrollTo({ top: savedScrollY, behavior: 'instant' });
        focusTarget?.focus({ preventScroll: true });
      });
    }

    function requestClose(target = '') {
      if (!currentDetailId || waitingForBack) return;
      if (history.state?.portfolioDetail) {
        pendingCloseTarget = target;
        waitingForBack = true;
        history.back();
      } else {
        history.replaceState(null, '', window.location.pathname + window.location.search + (target || savedHash));
        closeDetail(target);
      }
    }

    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-detail-open]');
      if (!trigger || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const id = trigger.getAttribute('data-detail-open');
      if (!getDetail(id)) return;
      event.preventDefault();
      openDetail(id, { updateHistory: true, trigger });
    });

    detailBack.addEventListener('click', () => requestClose());

    window.addEventListener('keydown', (event) => {
      if (!currentDetailId) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
      } else {
        trapFocus(event, detailPage);
      }
    });

    function syncHistory() {
      const id = getDetailHashId();
      if (id) {
        waitingForBack = false;
        pendingCloseTarget = null;
        openDetail(id);
      } else if (currentDetailId) {
        const preferred = pendingCloseTarget;
        const hash = window.location.hash;
        const target = preferred || (hash !== savedHash && document.getElementById(hash.slice(1)) ? hash : '');
        pendingCloseTarget = null;
        waitingForBack = false;
        if (preferred) history.replaceState(null, '', window.location.pathname + window.location.search + preferred);
        closeDetail(target);
      }
    }

    window.addEventListener('popstate', syncHistory);
    window.addEventListener('hashchange', syncHistory);
    // A detail video must be visible within this scroll container to keep playing.
    detailBody.addEventListener('scroll', () => {
      const frame = detailBody.getBoundingClientRect();
      $$('video', detailBody).forEach((video) => {
        const rect = video.getBoundingClientRect();
        if (rect.bottom <= frame.top || rect.top >= frame.bottom) video.pause();
      });
    }, { passive: true });

    syncHistory();
  }

  function init() {
    renderDataDrivenContent();
    initNavScroll();
    initPreviewControls();
    initFeaturedProjects();
    initCopyEmail();
    initActiveNav();
    initDetailPage();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
