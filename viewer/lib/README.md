# Third-party library: Verovio

`verovio-hum.js` is [Verovio](https://www.verovio.org) 6.4.1, the music notation
engraving library by the RISM Digital Center and contributors. The viewer uses it to
read score files (MEI, MusicXML/MXL, Humdrum, ABC) and to draw the score.

- License: GNU Lesser General Public License v3.0 (`LGPL-3.0.txt`, which supplements
  the GNU General Public License v3.0 in `GPL-3.0.txt`).
- Source code: https://github.com/rism-digital/verovio
- This file is the build with full Humdrum support from the npm package `verovio`
  (`dist/verovio-module-hum.mjs` and `dist/verovio.mjs`), converted into one classic
  script so that the viewer works when opened directly from disk. The conversion only
  replaces the module's `import`/`export` statements; it is made by
  `tools/vendor_verovio.py`:

      python3 tools/vendor_verovio.py      # downloads the package from npm

  To use another Verovio version, change `VERSION` in that script and run it again.
