# imacpp

A C++ library and command-line tool for **Inner Metric Analysis** (IMA) [1, 2] of a
series of note onsets. It computes **metric weights** and **spectral weights**.

Originally coded in Java by Chris Dyer, ported to C++ by Peter van Kranenburg.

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

You need a C++11 compiler and `make`.

- **macOS:** `xcode-select --install` (installs clang and make)
- **Linux (Debian/Ubuntu):** `sudo apt install build-essential`
- **Windows:** use WSL (then follow the Linux instructions), or MSYS2/MinGW with `make`

Then, in this directory:

```sh
make          # builds libIMACPP.a and onsets2ima
make test     # checks the result against examples/onsets.json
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
| `infile` | text file with one series of onsets per line, separated by spaces. Empty lines and text after `#` are ignored. |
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
| `example.cpp` | minimal library example |

## License

GNU General Public License v3 or later. See the headers of the source files.

## References

[1] Nestke, A. and Noll, T. (2001). Inner Metric Analysis. In Haluska, J. (ed.),
*Music and Mathematics*, pp. 91–111. Bratislava: Tatra Mountains Publications.

[2] Volk, A. (2008). The Study of Syncopation Using Inner Metric Analysis: Linking
Theoretical and Experimental Analysis of Metre in Music. *Journal of New Music
Research*, 37(4), 259–273.
