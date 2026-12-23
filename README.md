# manishmodak.github.io

A die (`index.html`, `dice/`) picks one of six designs of the same portfolio, one folder each:
`lit/`, `through/`, `night/`, `shoal/`, `original/`, `editorial/`. Static files, no build step.

A visitor downloads one design, plus the few files all of them share:

- `js/shared.js`, `css/case-study.css`: the case study page, the MobileSpec race, the copy button.
- `js/sea.js`, `js/sea-gl.js`: the ASCII sea in Shoal and Original, and the little WebGL it needs.
- `dice/`: the die, the dice in the nav, the scrollbar. `dice/styles.js` is the list of designs.
  The die ends on a picture of the design, shown until the real page has caught up with it.

The words live in two places. After editing either, run `node scripts/build.mjs`:

- `scripts/lines.json`: the short lines every design shows (pitch, projects, About).
- `js/project-details.js`: the case studies, which also become plain pages in `projects/<id>/`.

After changing a clip that Lit uses, run `python3 lit/bake-light.py`, which writes the light it gives off.

Case study links (`/#detail/<id>`) are on resumes: never rename an id.

Run it with `python3 -m http.server`.
