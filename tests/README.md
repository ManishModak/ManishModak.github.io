# Portfolio interaction regression checks

Install Python Playwright and its Chromium browser:

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/portfolio-interactions.py
```

For an existing Chromium installation with support for the site's MP4 media,
set `CHROMIUM_EXECUTABLE=/path/to/chromium` before running. Optionally repeat
`--width 390` to choose different viewport widths. The default checks 1440px,
390px, and 320px, including emulated phone touch interactions.

The script serves the checked-out portfolio on an ephemeral loopback port,
blocks third-party HTTPS requests, tests actual local media and controls, and
exits nonzero on a failed assertion. It does not deploy or modify the site.

Check or regenerate the six standalone, shareable case studies (Node.js):

```sh
node scripts/build-case-pages.mjs --check
node scripts/build-case-pages.mjs
python tests/static-case-pages.py
```

The static-route regression runs all six projects at four viewport widths with
JavaScript disabled, tests native gallery disclosures and media playback, and
resolves assets and navigation locally. Set `PORTFOLIO_CASE_PROOF` to a directory
to capture actual browser screenshots. The generator reads `js/project-details.js`;
regenerate after changing case-study content.

The night edition defaults to dark without JavaScript and restores a visitor's
explicit light/dark selection before styles render. To verify both presentations
and persistence across the main site, modal, standalone routes, and tabs:

```sh
python tests/portfolio-interactions.py --theme dark
python tests/portfolio-interactions.py --theme light
python tests/theme-preference.py
```
