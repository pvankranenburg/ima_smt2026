# imacpp

A C++ library and command-line tool for **Inner Metric Analysis** (IMA) [1, 2] of a
series of note onsets. It computes **metric weights** and **spectral weights**.
Originally coded in Java by Chris Dyer, ported to C++ by Peter van Kranenburg.

## Getting started

**1. Just try it (nothing to install).** Open the viewer online at
**<https://pvankranenburg.github.io/ima_smt2026/ima_viewer/ima_viewer.html>** and drop
a MIDI file or a score (MusicXML, MEI, Humdrum `**kern`, ABC) on it. The analysis runs
in your browser; your files are not uploaded anywhere.

**2. Get your own copy.** Either clone the repository

```sh
git clone https://github.com/pvankranenburg/ima_smt2026.git
cd ima_smt2026
```

or download it as a ZIP file (green *Code* button on
<https://github.com/pvankranenburg/ima_smt2026> → *Download ZIP*) and unpack it.
The viewer in the copy works offline: double-click `ima_viewer/ima_viewer.html`
(keep the folders `ima_viewer/js` and `ima_viewer/lib` next to it).

**3. Build and use the command-line tools.** Install a C++ compiler, `make` and
Python 3 (see [Building](#building) for your operating system), then:

```sh
make                                   # build onsets2ima (once)
make test                              # check that everything works
python3 midi2ima.py song.mid           # writes song.json
# open ima_viewer/ima_viewer.html in a browser and load song.json
```

## Inner Metric Analysis in brief

The input is a series of note onsets, given as integers on a regular time grid
(for example, in sixteenth notes).

- A **local meter** is a series of at least *l*+1 equally spaced onsets:
  `o, o+d, o+2d, ..., o+L·d` with period *d* and length *L* ≥ *l*.
- A local meter is **maximal** if it is not part of a longer local meter.
  (For example, 0-4-8 is part of 0-2-4-6-8.)
- Every maximal local meter of length *L* contributes *L*<sup>*p*</sup>.

From these contributions IMA computes two kinds of weight:

| | defined for | an onset/grid point receives the contributions of |
|---|---|---|
| **metric weight** | each onset | all maximal local meters that contain the onset |
| **spectral weight** | each point of the time grid, from the first to the last onset | all maximal local meters, extended over the whole piece, that contain the point |

Parameters:

- **l** (default 2): the minimal length of a local meter, counted in periods. With
  *l* = 2 a local meter has at least 3 onsets.
- **p** (default 2): the exponent. Larger values make long local meters count
  more heavily. With *p* = 0 every maximal local meter counts as 1.

## Building

You need a C++11 compiler and `make`, and Python 3.7 or newer for `midi2ima.py`
(only the standard library is used).

- **macOS:** `xcode-select --install` (installs clang and make)
- **Linux (Debian/Ubuntu):** `sudo apt install build-essential`
- **Windows:** use WSL (then follow the Linux instructions), or MSYS2/MinGW with `make`

Then, in this directory:

```sh
make          # builds libIMACPP.a and onsets2ima
make test     # checks onsets2ima and midi2ima.py against the files in examples/
make test-viewer  # checks the JavaScript port in ima_viewer/js against onsets2ima and
              # midi2ima.py (needs Node.js)
make example  # builds the library example (example.cpp)
make clean    # removes all build products
```

To use another compiler, run for example `make CXX=g++-14`.

## Using onsets2ima

```sh
onsets2ima [-l L] [-p P] <infile> <outfile.json>
onsets2ima [-l L] [-p P] -onsets onset1 onset2 ... onsetN
```

| option | meaning |
|---|---|
| `infile` | text file with one series of onsets per line, separated by spaces. Empty lines and text after `#` are ignored. `-` reads from stdin. |
| `outfile.json` | output file; `-` writes to stdout |
| `-onsets ...` | analyse the onsets given on the command line and write the JSON to stdout. Must come last. |
| `-l L` | minimal length of a local meter (default 2, L ≥ 1) |
| `-p P` | exponent (default 2, P ≥ 0) |
| `-h` | help |

Onsets must be integers. They may be given in any order and may be negative.
They are sorted and duplicates are removed before the analysis.

Examples:

```sh
./onsets2ima examples/onsets.txt result.json
./onsets2ima -l 3 -p 1 -onsets 0 2 4 6 7 8
```

### Output format

```json
{
  "parameters": {"l": 2, "p": 2},
  "series": [
    {
      "line": 1,
      "metricWeights": {
        "onsets":     [0, 1, 4, 5, 6, 7, 10, 14, 20],
        "weights":    [0.545455, 0.409091, 0.818182, ...],
        "rawWeights": [12, 9, 18, 13, 13, 22, 21, 8, 4]
      },
      "spectralWeights": {
        "onsets":     [0, 1, 2, 3, 4, 5, ..., 20],
        "weights":    [0.7, 0.6, 0.433333, ...],
        "rawWeights": [21, 18, 13, ...]
      }
    }
  ]
}
```

- `series` contains one entry per input series: one per non-empty line of the input
  file, or a single entry for `-onsets` (that entry has no `line` field).
- `metricWeights.onsets` are the input onsets (sorted, without duplicates).
- `spectralWeights.onsets` are **all grid points** from the first to the last onset,
  including points without an onset.
- `rawWeights` are the sums of *L*<sup>*p*</sup>. `weights` are the raw weights divided
  by their maximum within that series, so they lie between 0 and 1. If there are
  no local meters at all, every weight is 0.

## From a MIDI file: midi2ima.py

`midi2ima.py` extracts the note onsets from a Standard MIDI File, runs `onsets2ima`, and
writes a JSON file that also contains the timing information of the MIDI file and the
pitches at each onset.

```sh
python3 midi2ima.py song.mid                   # writes song.json
python3 midi2ima.py song.mid -o result.json
python3 midi2ima.py --list song.mid            # show the tracks
python3 midi2ima.py --per-track song.mid       # one series per track
python3 midi2ima.py --tracks 2,3 song.mid      # only tracks 2 and 3
python3 midi2ima.py a.mid b.mid -o corpus.json # several files in one JSON file
```

| option | meaning |
|---|---|
| `-o FILE` | output file (`-` = stdout); default: the name of the first MIDI file with `.json` |
| `-l L`, `-p P` | IMA parameters, as for `onsets2ima` |
| `--tracks 1,3` | use only these tracks (numbered from 1, as shown by `--list`) |
| `--per-track` | one series per track (default: all tracks merged into one series) |
| `--include-drums` | also analyse notes on MIDI channel 10 (drums; left out by default) |
| `--play-drums` | add the drums of all tracks to the playback only: you hear them in the viewer, but they are not analysed |
| `--quantize N` | snap onsets to a grid of 1/N notes, e.g. `16` for sixteenth notes, `24` for sixteenths plus eighth-note triplets |
| `--list` | only list the tracks |
| `--onsets2ima PATH` | location of `onsets2ima` (default: next to the script, or on the PATH) |

How the MIDI file is turned into onsets:

- Every note-on is an onset. Notes that start at the same time (chords, several tracks)
  form one onset.
- The **grid unit** is the largest number of ticks that divides all onsets and all time
  signature positions. For example, sixteenth notes and eighth-note triplets at 480 ticks
  per quarter note give a grid unit of 40 ticks (12 units per quarter note).
- Onsets are counted from the start of the MIDI file, so bar lines stay in place.
- **Performed MIDI files** (recorded from a keyboard) have onsets that are not exactly on a
  grid. The grid then becomes very fine and the analysis is not meaningful. `midi2ima.py`
  warns about this; use `--quantize`.
- Files with SMPTE time division (time in seconds rather than beats) are not supported.

The JSON file has the same structure as the output of `onsets2ima`, with four extra
fields per series:

```json
{
  "source": {"file": "song.mid", "label": "song.mid", "tracks": [2, 3], "trackNames": ["Melody", "Bass"]},
  "timing": {
    "ticksPerQuarter": 480,
    "ticksPerUnit": 80,
    "unitsPerQuarter": 6,
    "timeSignatures": [
      {"onset": 0, "numerator": 1, "denominator": 4},
      {"onset": 6, "numerator": 3, "denominator": 4},
      {"onset": 150, "numerator": 2, "denominator": 4}
    ],
    "tempos": [{"onset": 0, "bpm": 96}, {"onset": 150, "bpm": 120}]
  },
  "metricWeights": {...},
  "spectralWeights": {...},
  "notes": {
    "pitches": [[67], [43, 68], [50, 55, 65], ...],
    "names":   ["G4", "G2 G#4", "D3 G3 F4", ...]
  },
  "playback": {
    "notes": [[0, 6, 67, 80, 0], [6, 2, 68, 80, 0], [6, 6, 43, 80, 1], ...]
  }
}
```

- All positions in `timing` are in grid units, like the onsets.
- `timeSignatures` lists every time signature event. A short first bar (upbeat) appears as a
  separate time signature, as above. If the MIDI file has no time signature, 4/4 is
  assumed (`"assumed": true` and `"meterAssumed": true`).
- `notes.pitches` holds the MIDI note numbers at each onset of `metricWeights.onsets`
  (60 = C4); `notes.names` the same as note names. With `--include-drums`, drum notes are
  listed separately in `notes.drums`, and `notes.names` gives their General MIDI names
  (e.g. "Closed Hi-Hat").
- `playback.notes` lists every analysed note as `[onset, duration, pitch, velocity, channel]`
  (onset and duration in grid units; the duration can be fractional; channel 9 = drums).
  The viewer uses it to play the music. With `--play-drums` it also contains the drum
  notes, whose onsets can be fractional, because the drums do not determine the grid.

### Viewing the weights in a browser

Open `ima_viewer/ima_viewer.html` in a web browser. You can double-click it; no web server
or internet connection is needed (keep the files in `ima_viewer/js` and `ima_viewer/lib` next
to it). Load a file with the file picker or by dropping it on the page, or load it from
the web by its address (type or paste it, or drop a link on the page). Downloading only
works from websites that allow it (CORS), such as GitHub; for other websites, download
the file first.

- **MIDI** (`.mid`) and **scores** (`.musicxml`, `.xml`, `.mxl`, `.mei`, `.krn`, `.abc`)
  are analysed in the browser. The *Analysis settings* offer the same choices as
  `midi2ima.py` (l, p, tracks or staves, merged or one series per track/staff, drums,
  quantization) and *Download JSON* saves the result in the same format. With one
  series per track/staff the viewer also shows the merged series (last), for
  comparison; it is included in the downloaded JSON as well.
- **JSON** files from `onsets2ima` or `midi2ima.py` (or pasted JSON text).

The browser uses a JavaScript port of the analysis (`ima_viewer/js/ima.js`) and of
`midi2ima.py` (`ima_viewer/js/midi.js`); `make test-viewer` checks that they give exactly
the same results as the C++ and Python programs. Scores are read with
[Verovio](https://www.verovio.org) (`ima_viewer/lib`, LGPL-3.0, see `ima_viewer/lib/README.md`):

- the score is analysed as written: repeats are not expanded, tied notes count as one
  onset (lasting until the end of the tie), grace notes are left out;
- bar lines, bar numbers (including an upbeat as bar 0) and time signatures come from
  the score;
- Verovio's ABC import is limited (for example, chord durations can be wrong).

For scores, the page also shows the **score**, below the diagrams, with every notehead
coloured by its metric or spectral weight. During playback the sounding notes are
highlighted and the system being played is kept at the top of the (resizable) score
pane; a click on a note sets the playback position.

For each series, the metric weights and the spectral weights are drawn as two bar
charts on the same, horizontally scrollable time axis, with bar lines and beat lines.
For files made with `midi2ima.py` the meter (including meter changes and an upbeat),
the tempo and the pitches come from the file. A score without a tempo indication is
played at 120 beats per minute, the beat taken from the first time signature (a note
of the denominator, or a group of three in compound meters such as 6/8, 9/8, 12/8 and
6/4). For other files, set the time signature,
the number of grid units per quarter note (e.g. 4 for sixteenth-note onsets) and the
onset of the first full bar. Hover over the charts to see the values and notes, open
the *Tables* (below the score, one per series) to see all numbers, or export a chart with *Save PNG* or *Save PDF* (a vector PDF
of the whole series, in light colours, with a tight bounding box, e.g. for LaTeX).

*Play* plays the analysed notes with a simple built-in synthesizer, while a cursor follows
the music in the diagrams. Click in a diagram to start from that point; the space bar
starts and pauses. A metronome (accent on beat 1) and a speed control help to compare
what you hear with the metric weights. Files without note data are played as clicks on
the onsets, at a tempo you set. If the cursor and the red notes run ahead of the sound
(audio devices such as Bluetooth headphones add a delay that browsers often do not
report), delay them with *Sync*; the setting is remembered in the browser.

### Reading the output in Python

```python
import json
import matplotlib.pyplot as plt

with open("result.json") as f:
    data = json.load(f)

series = data["series"][0]
metric = series["metricWeights"]
spectral = series["spectralWeights"]

fig, (ax1, ax2) = plt.subplots(2, 1, sharex=True)
ax1.stem(metric["onsets"], metric["weights"])
ax1.set_ylabel("metric weight")
ax2.stem(spectral["onsets"], spectral["weights"])
ax2.set_ylabel("spectral weight")
ax2.set_xlabel("onset")
plt.show()
```

## Choosing the time grid

Run time and output size depend on the **number of grid points** *T* between the
first and the last onset, more than on the number of onsets. Roughly:

| *T* (grid points) | typical time |
|---|---|
| 1,000 | < 0.1 s |
| 8,000 | ≈ 0.3 s |
| 100,000 (dense onsets) | ≈ 40 s |

Express onsets in the coarsest unit that still represents all of them exactly. For
example, divide MIDI ticks by the greatest common divisor of all onsets (or of the
inter-onset intervals) before running the analysis. This also makes local meters
easier to interpret, because periods are then counted in musical units.

## Using the library from C++

```cpp
#include "MetroWeights_Mazzola.h"

MetroWeights_Mazzola ima(2, 2);              // l = 2, p = 2
WeightSet result = ima.getWeights(onsets);   // std::vector<int> onsets
// result.onsets,     result.metricWeights    (one per onset)
// result.gridOnsets, result.spectralWeights  (one per grid point)
// result.meterCollection                     (the maximal local meters)
```

See `example.cpp`, and link with `-L. -lIMACPP`.

| file | contents |
|---|---|
| `MetroWeights_Mazzola.{h,cpp}` | the analysis (the algorithm is explained at the top of the .cpp) |
| `WeightSet.h` | the result: metric weights, spectral weights, local meters |
| `MeterCollection.{h,cpp}`, `Metrum.{h,cpp}` | maximal local meters |
| `MetroMath.h` | small number-theory helpers |
| `onsets2ima.cpp` | the command-line tool |
| `midi2ima.py` | MIDI file → onsets → `onsets2ima` → JSON with timing and pitches |
| `ima_viewer/ima_viewer.html` | the viewer (stand-alone web page; uses `ima_viewer/js` and `ima_viewer/lib`) |
| `ima_viewer/js/ima.js`, `ima_viewer/js/midi.js` | JavaScript port of the analysis and of `midi2ima.py` |
| `ima_viewer/js/score.js` | score files → analysis, using Verovio |
| `ima_viewer/js/pdf.js` | minimal canvas → vector PDF writer (for *Save PDF*) |
| `ima_viewer/lib/` | Verovio (third party, LGPL-3.0) |
| `tests/` | parity test for the JavaScript port, and test files |
| `tools/vendor_verovio.py` | makes `ima_viewer/lib/verovio-hum.js` from the Verovio npm package |
| `example.cpp` | minimal library example |

## License

GNU General Public License v3 or later; the full text is in [COPYING](COPYING).
Verovio, in `ima_viewer/lib`, is licensed under the LGPL-3.0 (see `ima_viewer/lib/README.md`).

## References

[1] Nestke, A. and Noll, T. (2001). Inner Metric Analysis. In Haluska, J. (ed.),
*Music and Mathematics*, pp. 91–111. Bratislava: Tatra Mountains Publications.

[2] Volk, A. (2008). The Study of Syncopation Using Inner Metric Analysis: Linking
Theoretical and Experimental Analysis of Metre in Music. *Journal of New Music
Research*, 37(4), 259–273.
