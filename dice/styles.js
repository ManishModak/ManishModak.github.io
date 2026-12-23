/**
 * The designs of this site, one per folder. `pips` is the face of the die that gives you
 * that design (1 to 6) and `glow` is the colour of its pips, in linear light.
 * `opening` is how long (ms) after its page is ready the design looks like its picture in this folder.
 */
window.SITE_STYLES = [
  { id: 'lit', name: 'Lit', pips: 1, glow: [1, 0.86, 0.68], opening: 700 },
  { id: 'through', name: 'Through', pips: 2, glow: [0.95, 0.95, 1], opening: 350 },
  { id: 'shoal', name: 'Shoal', pips: 4, glow: [1, 0.2, 0.02], opening: 1050 }
];

// A page transition the browser cuts short (a redirect, a quick second click) is not an error.
['pageswap', 'pagereveal'].forEach((name) => window.addEventListener(name, ({ viewTransition }) => {
  if (!viewTransition) return;
  [viewTransition.ready, viewTransition.finished, viewTransition.updateCallbackDone].forEach((done) => done.catch(() => {}));
}));
