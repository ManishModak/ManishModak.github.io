/**
 * Generate the no-JavaScript, shareable case studies served by GitHub Pages.
 * The portfolio data remains the only source for project copy and media.
 * Run: node scripts/build-case-pages.mjs
 * Check generated pages: node scripts/build-case-pages.mjs --check
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = 'https://manishmodak.github.io/';
const check = process.argv.includes('--check');
const sandbox = { window: {} };
runInNewContext(readFileSync(resolve(root, 'js/project-details.js'), 'utf8'), sandbox);
const { PORTFOLIO_DATA, PROJECT_DETAILS } = sandbox.window;
const projects = PORTFOLIO_DATA.projects.filter(project => PROJECT_DETAILS[project.id]);

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const isVideo = url => ['.mp4', '.webm', '.mov'].includes(extname(url).toLowerCase());
const route = id => 'projects/' + encodeURIComponent(id) + '/';

function localAsset(path) {
  if (typeof path !== 'string' || !/^images\/[a-zA-Z0-9_./-]+$/.test(path) ||
      path.split('/').includes('..') || !existsSync(resolve(root, path))) {
    throw new Error('Invalid or missing project asset: ' + path);
  }
  return path;
}

const relativeAsset = path => '../../' + localAsset(path);
const absoluteAsset = path => site + localAsset(path);

function imageDimensions(path) {
  const b = readFileSync(resolve(root, localAsset(path)));
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') {
    let offset = 12;
    while (offset + 8 <= b.length) {
      const type = b.subarray(offset, offset + 4).toString();
      const size = b.readUInt32LE(offset + 4);
      const i = offset + 8;
      if (type === 'VP8X' && size >= 10) return [1 + b.readUIntLE(i + 4, 3), 1 + b.readUIntLE(i + 7, 3)];
      if (type === 'VP8L' && size >= 5) {
        const bits = b.readUInt32LE(i + 1);
        return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
      }
      if (type === 'VP8 ' && size >= 10) return [b.readUInt16LE(i + 6) & 0x3fff, b.readUInt16LE(i + 8) & 0x3fff];
      offset = i + size + (size & 1);
    }
  }
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  }
  throw new Error('Unsupported project image dimensions: ' + path);
}

function posterOf(item) {
  if (isVideo(item.url)) {
    if (!item.poster) throw new Error('Missing video poster: ' + item.url);
    return localAsset(item.poster);
  }
  return localAsset(item.url);
}

function thumbnail(item) {
  const poster = posterOf(item);
  const [width, height] = imageDimensions(poster);
  return `<img src="${escape(relativeAsset(poster))}" width="${width}" height="${height}" alt="" loading="lazy" decoding="async">`;
}

function arrow(direction = 'external') {
  const paths = direction === 'right' ? '<path d="M5 12h14M12 5l7 7-7 7"/>' :
    direction === 'left' ? '<path d="M19 12H5m7 7-7-7 7-7"/>' :
      '<path d="M6 18 18 6M7 6h11v11"/>';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

function links(items) {
  return items.map(item => {
    const url = new URL(item.url);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid case study link: ' + item.url);
    return `<a href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">${escape(item.label)} <span class="inline-icon">${arrow()}</span></a>`;
  }).join('');
}

function meta(detail) {
  const cell = (label, value) => value ? `<div class="cs-meta-item"><dt>${escape(label)}</dt><dd>${value}</dd></div>` : '';
  return `<dl class="cs-meta">
    ${cell('Timeline', escape(detail.duration))}
    ${cell('Stack', escape((detail.tags || []).join(', ')))}
    ${cell('Links', (detail.links || []).length ? `<span class="cs-meta-links">${links(detail.links)}</span>` : '')}
  </dl>`;
}

function highlights(detail) {
  if (!detail.highlights?.length) return '';
  return `<dl class="cs-highlights" aria-label="Project highlights">
    ${detail.highlights.map(item => `<div class="cs-highlight"><dt>${escape(item.label)}</dt><dd>${escape(item.value)}</dd></div>`).join('\n    ')}
  </dl>`;
}

function media(item, index, total) {
  const video = isVideo(item.url);
  const poster = posterOf(item);
  const [width, height] = item.width && item.height ? [item.width, item.height] : imageDimensions(poster);
  const label = escape(item.caption || 'Project media');
  const src = escape(relativeAsset(item.url));
  const original = video ? 'Open original video' : 'Open full-size image';
  const ordinal = String(index + 1).padStart(2, '0') + ' / ' + String(total).padStart(2, '0');
  const element = video ?
    `<video src="${src}" poster="${escape(relativeAsset(poster))}" width="${width}" height="${height}" controls playsinline preload="none" aria-label="${label}"><a href="${src}">Open video</a></video>` :
    `<a class="case-artifact-image-link" href="${src}" target="_blank" rel="noopener" aria-label="Open full-size image: ${label}"><img src="${src}" width="${width}" height="${height}" alt="${label}" decoding="async"${index ? ' loading="lazy"' : ' fetchpriority="high"'}></a>`;
  return `<figure class="case-artifact">
    <div class="cs-stage-screen" style="--ar:${(width / height).toFixed(6)}">${element}</div>
    <figcaption class="case-artifact-caption">
      <span class="case-artifact-index">${ordinal} · ${video ? 'Video' : 'Image'}</span>
      <span>${label}</span>
      <a href="${src}" target="_blank" rel="noopener">${original} <span class="inline-icon">${arrow()}</span></a>
    </figcaption>
  </figure>`;
}

function gallery(items) {
  if (!items?.length) return '';
  return `<section class="cs-stage case-stage" aria-labelledby="artifacts-heading">
    <h2 id="artifacts-heading" class="case-stage-title">Project artifacts <span>${String(items.length).padStart(2, '0')}</span></h2>
    ${media(items[0], 0, items.length)}
    ${items.length > 1 ? `<div class="case-gallery">
      ${items.slice(1).map((item, i) => `<details class="case-gallery-item" name="project-artifacts">
        <summary>
          ${thumbnail(item)}
          <span class="case-gallery-copy"><span class="case-gallery-type">${String(i + 2).padStart(2, '0')} · ${isVideo(item.url) ? 'Video' : 'Image'}</span><span>${escape(item.caption || 'Project media')}</span></span>
          <span class="case-disclosure-icon" aria-hidden="true"></span>
        </summary>
        ${media(item, i + 1, items.length)}
      </details>`).join('\n')}
    </div>` : ''}
  </section>`;
}

function paragraphs(body) {
  return String(body).split(/\n+/).filter(Boolean).map(line => `<p class="cs-text">${escape(line)}</p>`).join('\n        ');
}

function sections(detail) {
  return (detail.sections || []).map(section => `<section class="cs-section">
      <h2 class="cs-section-title">${escape(section.title)}</h2>
      <div class="cs-section-body">
        ${section.items?.length ? `<ul class="cs-list">${section.items.map(item => `<li>${escape(item)}</li>`).join('')}</ul>` : ''}
        ${section.body ? paragraphs(section.body) : ''}
      </div>
    </section>`).join('\n    ');
}

function page(project, index) {
  const detail = PROJECT_DETAILS[project.id];
  const next = PROJECT_DETAILS[projects[(index + 1) % projects.length].id];
  const title = `${detail.title} | Manish Modak`;
  const description = project.summary || detail.description;
  const canonical = site + route(project.id);
  const visual = project.visual || {};
  const socialImage = visual.type === 'image' ? localAsset(visual.src) :
    visual.type === 'video' && visual.poster ? localAsset(visual.poster) : posterOf(detail.media[0]);
  const socialAlt = visual.alt || detail.media.find(item => posterOf(item) === socialImage)?.caption || detail.title;
  const [socialWidth, socialHeight] = imageDimensions(socialImage);
  const mime = extname(socialImage) === '.png' ? 'image/png' : 'image/webp';
  return `<!DOCTYPE html>
<!-- Generated by scripts/build-case-pages.mjs from js/project-details.js. -->
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escape(title)}</title>
  <meta name="description" content="${escape(description)}">
  <meta name="author" content="Manish Modak">
  <meta name="theme-color" content="#0d1413">
  <script src="../../js/theme.js"></script>
  <link rel="canonical" href="${escape(canonical)}">
  <link rel="icon" href="../../images/favicon.svg" type="image/svg+xml">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${escape(title)}">
  <meta property="og:description" content="${escape(description)}">
  <meta property="og:url" content="${escape(canonical)}">
  <meta property="og:image" content="${escape(absoluteAsset(socialImage))}">
  <meta property="og:image:type" content="${mime}">
  <meta property="og:image:width" content="${socialWidth}">
  <meta property="og:image:height" content="${socialHeight}">
  <meta property="og:image:alt" content="${escape(socialAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preload" href="../../fonts/space-grotesk-700.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="../../fonts/inter-400.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../../css/style.css">
  <link rel="stylesheet" href="../../css/detail.css">
  <link rel="stylesheet" href="../../css/case-pages.css">
</head>
<body class="case-page">
  <div class="detail-page detail--active case-shell">
    <a class="skip-link case-skip" href="#case-main">Skip to case study</a>
    <header class="detail-topbar case-topbar">
      <a href="../../#work" class="detail-back-btn">${arrow('left')} <span>All work</span></a>
      <nav class="detail-breadcrumbs" aria-label="Breadcrumb">
        <span class="breadcrumb-item"><a href="../../">Manish Modak</a></span>
        <span class="breadcrumb-separator" aria-hidden="true">/</span>
        <span class="breadcrumb-item breadcrumb-current" aria-current="page">${escape(project.title)}</span>
      </nav>
      <button type="button" class="theme-toggle" data-theme-toggle hidden></button>
      <a class="case-home-mark" href="../../" aria-label="Manish Modak, home">mm<span aria-hidden="true">.</span></a>
    </header>
    <main id="case-main" class="detail-content case-content" tabindex="-1">
      <article class="cs">
        <header class="cs-header">
          <p class="cs-kicker">${escape(detail.subtitle)}</p>
          <h1 class="cs-title">${escape(detail.title)}</h1>
          <p class="cs-lead">${escape(detail.description)}</p>
          ${meta(detail)}
        </header>
        ${highlights(detail)}
        ${gallery(detail.media)}
        ${sections(detail)}
        <nav class="case-next-nav" aria-label="More work">
          <a class="cs-next" href="../${escape(encodeURIComponent(next.id))}/">
            <span class="cs-next-label">Next case study</span>
            <span class="cs-next-title">${escape(next.title)}</span>
            <span class="cs-next-sub">${escape(next.subtitle)}</span>
            <span class="inline-icon">${arrow('right')}</span>
          </a>
          <a class="case-back-link" href="../../#work">${arrow('left')} Back to all work</a>
        </nav>
      </article>
    </main>
  </div>
</body>
</html>
`;
}

let differences = 0;
projects.forEach((project, index) => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.id)) throw new Error('Invalid project id: ' + project.id);
  const file = resolve(root, route(project.id), 'index.html');
  const contents = page(project, index).replace(/[ \t]+$/gm, '');
  if (check) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== contents) {
      console.error('Out of date:', route(project.id) + 'index.html');
      differences++;
    }
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
});
if (differences) process.exitCode = 1;
else console.log((check ? 'Verified' : 'Generated') + ' ' + projects.length + ' static case studies.');
