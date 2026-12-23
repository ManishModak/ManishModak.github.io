/**
 * Keeps the words of the site in one place. Run it after editing either source:
 *
 *   scripts/lines.json      the short lines every design shows: the pitch, one per project,
 *                           About. "mobilespec (original)" is that design's own version.
 *                           They go into each <p data-line="..."> of the six index.html files.
 *   js/project-details.js   the case studies. They also become projects/<id>/index.html:
 *                           plain pages, in the editorial design's CSS, which work without
 *                           JavaScript and give each project its own link preview.
 *
 *   node scripts/build.mjs           write what changed
 *   node scripts/build.mjs --check   fail if anything is out of date
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const ROOT = new URL('../', import.meta.url);
const SITE = 'https://manishmodak.github.io/';
const check = process.argv.includes('--check');

const sandbox = { window: {} };
runInNewContext(readFileSync(new URL('js/project-details.js', ROOT), 'utf8'), sandbox);
const PROJECTS = sandbox.window.PORTFOLIO_PROJECTS;

// Link previews crop to a wide frame, so projects filmed on a phone need another picture.
const PREVIEWS = {
  'parallax-connect': 'images/parallax-connect/two-screens.webp',
  'necro-pet': 'images/necro-pet/ghost-poster.webp'
};

const escape = (text) => String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
const isVideo = (url) => /\.(mp4|webm|mov)$/i.test(url);
const stillOf = (item) => item.poster || item.url;

// project-details.js gives paths as seen from a design's folder (../images/...).
function asset(path) {
  const file = path.replace(/^\.\.\//, '');
  if (!existsSync(new URL(file, ROOT))) throw new Error('Missing file: ' + file);
  return file;
}

function webpSize(file) {
  const data = readFileSync(new URL(file, ROOT));
  const at = 20, kind = data.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [1 + data.readUIntLE(at + 4, 3), 1 + data.readUIntLE(at + 7, 3)];
  if (kind === 'VP8 ') return [data.readUInt16LE(at + 6) & 0x3fff, data.readUInt16LE(at + 8) & 0x3fff];
  if (kind === 'VP8L') {
    const bits = data.readUInt32LE(at + 1);
    return [1 + (bits & 0x3fff), 1 + (bits >>> 14 & 0x3fff)];
  }
  throw new Error('Not a WebP file: ' + file);
}

// Width and height sit at the end of a track's header, as 16.16 numbers; sound has 0 by 0.
function mp4Size(file) {
  const data = readFileSync(new URL(file, ROOT));
  for (let at = data.indexOf('tkhd'); at > 0; at = data.indexOf('tkhd', at + 4)) {
    const end = at - 4 + data.readUInt32BE(at - 4);
    const size = [data.readUInt32BE(end - 8) >>> 16, data.readUInt32BE(end - 4) >>> 16];
    if (size[0] && size[1]) return size;
  }
  throw new Error('No picture size in ' + file);
}

function figure(item, first) {
  const still = asset(stillOf(item)), [width, height] = isVideo(item.url) ? mp4Size(asset(item.url)) : webpSize(still);
  const size = `width="${width}" height="${height}"`;
  const view = isVideo(item.url)
    ? `<video src="../../${asset(item.url)}" poster="../../${still}" ${size} controls playsinline preload="none" aria-label="${escape(item.caption)}"></video>`
    : `<a href="../../${still}"><img src="../../${still}" ${size} ${first ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" alt="${escape(item.caption)}"></a>`;
  return `
        <figure style="--ar: ${(width / height).toFixed(4)}">
          <div class="cs-stage-screen sized">${view}</div>
          <figcaption class="cs-stage-caption">${escape(item.caption)}</figcaption>
        </figure>`;
}

const highlights = (items) => `
      <dl class="cs-highlights">${items.map(([value, label]) => `
        <div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}
      </dl>`;

const section = ({ title, items, body }) => `
      <section class="cs-section">
        <h2>${escape(title)}</h2>
        ${items ? `<ul>${items.map((text) => `
          <li>${escape(text)}</li>`).join('')}
        </ul>` : `<p>${escape(body)}</p>`}
      </section>`;

function page(project, index) {
  const { id, title, lead, about, links, media = [], sections } = project;
  const next = PROJECTS[(index + 1) % PROJECTS.length];
  const url = `${SITE}projects/${id}/`;
  const preview = asset(PREVIEWS[id] || stillOf(media[0])), [width, height] = webpSize(preview);
  return `<!DOCTYPE html>
<!-- Written by scripts/build.mjs from js/project-details.js. Edit those. -->
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escape(title)}, Manish Modak</title>
  <meta name="description" content="${escape(lead)}">
  <meta name="author" content="Manish Modak">
  <meta name="theme-color" content="#000000">
  <script src="../../editorial/js/theme.js"></script>
  <link rel="icon" href="../../images/favicon.svg" type="image/svg+xml">
  <link rel="canonical" href="${url}">

  <meta property="og:title" content="${escape(title)}, Manish Modak">
  <meta property="og:description" content="${escape(lead)}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${SITE}${preview}">
  <meta property="og:image:width" content="${width}">
  <meta property="og:image:height" content="${height}">
  <meta name="twitter:card" content="summary_large_image">

  <link rel="preload" href="../../fonts/space-grotesk-700.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="../../fonts/onest.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../../css/case-study.css">
  <link rel="stylesheet" href="../../editorial/css/style.css">
  <link rel="stylesheet" href="../../editorial/css/detail.css">
</head>
<body class="case-page">
  <header class="nav">
    <a class="case-home" href="../../editorial/">Manish Modak</a>
    <nav aria-label="Primary">
      <a href="../../editorial/#work">Work</a>
      <a href="../../editorial/#contact">Contact</a>
    </nav>
    <button type="button" class="theme-toggle" data-theme-toggle hidden></button>
  </header>

  <main>
    <article class="cs">
      <h1 class="cs-title">${escape(title)}</h1>
      <p class="cs-lead">${escape(lead)}</p>
      <p class="cs-about">${escape(about)}</p>
      <p class="links">${links.map(([label, href]) => `
        <a href="${escape(href)}" target="_blank" rel="noopener">${escape(label)}</a>`).join('')}
      </p>${project.highlights ? highlights(project.highlights) : ''}
      <div class="cs-stage">${media.map((item, i) => figure(item, i === 0)).join('')}
      </div>${sections.map(section).join('')}
      <a class="cs-next" href="../${next.id}/">Next<strong>${escape(next.title)}</strong></a>
    </article>
  </main>
</body>
</html>
`;
}

const LINES = JSON.parse(readFileSync(new URL('scripts/lines.json', ROOT), 'utf8'));

function withLines(design, html) {
  return html.replace(/(<p\b[^>]* data-line="([^"]+)"[^>]*>)[\s\S]*?<\/p>/g, (match, tag, name) => {
    const line = LINES[`${name} (${design})`] || LINES[name];
    if (!line) throw new Error(`${design}: no line called ${name}`);
    return `${tag}${line}</p>`;
  });
}

const files = [
  ...PROJECTS.map((project, index) => [`projects/${project.id}/index.html`, () => page(project, index)]),
  ...['lit', 'through', 'night', 'shoal', 'original', 'editorial'].map((design) => [`${design}/index.html`, (html) => withLines(design, html)])
];

const stale = files.filter(([name, write]) => {
  const file = new URL(name, ROOT), before = existsSync(file) ? readFileSync(file, 'utf8') : '', after = write(before);
  if (after === before) return false;
  if (!check) {
    mkdirSync(new URL('./', file), { recursive: true });
    writeFileSync(file, after);
  }
  return true;
}).map(([name]) => name);

if (check && stale.length) {
  console.error('Out of date: ' + stale.join(', '));
  process.exitCode = 1;
} else {
  console.log(check ? 'Everything is up to date.' : `Wrote ${stale.length} of ${files.length} files.`);
}
