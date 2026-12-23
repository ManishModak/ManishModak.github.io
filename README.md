# manishmodak.github.io

A die (`index.html`, `dice/`) picks one of six designs of the same portfolio, one folder each:
`lit/`, `through/`, `night/`, `shoal/`, `original/`, `editorial/`. Static files, no build step.

- `js/project-details.js`: the case studies. Edit text, numbers and links here, once for every design.
- `js/shared.js`, `css/case-study.css`: the case study page, the MobileSpec race, the copy button.
- `js/sea.js`: the ASCII sea, used by Shoal and Original.
- `dice/styles.js`: the list of designs. `dice/switch.*`: the dice in the nav and the scrollbar.
- Each design's `index.html` holds its own short project lines.

Case study links (`/#detail/<id>`) are on resumes: never rename an id.

Run it with `python3 -m http.server`.
