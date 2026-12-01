#!/usr/bin/env python3
"""
midi2ima.py - Inner Metric Analysis of MIDI files.

Extracts the note onsets from one or more Standard MIDI Files, computes metric
weights and spectral weights with onsets2ima, and writes a JSON file that also
contains the timing information of the MIDI file (ticks per quarter note,
time signatures, tempo) and the pitches at each onset. Load the result in
ima_viewer/ima_viewer.html.

Only the Python standard library is used (Python 3.7 or newer).

Examples:
    python3 midi2ima.py song.mid                  # writes song.json
    python3 midi2ima.py song.mid -o result.json
    python3 midi2ima.py --list song.mid           # show the tracks
    python3 midi2ima.py --per-track song.mid      # one series per track
    python3 midi2ima.py --quantize 16 played.mid  # snap onsets to 16th notes
    python3 midi2ima.py --play-drums song.mid     # hear the drums, analyse the rest

This file is part of IMACPP (GNU General Public License v3 or later).
"""

import argparse
import json
import math
import os
import shutil
import struct
import subprocess
import sys
from functools import reduce

DRUM_CHANNEL = 9          # MIDI channel 10 (channels are numbered 0-15 in the file)
FINE_GRID_WARNING = 16    # warn if there are more grid units per quarter note


class MidiError(Exception):
    pass


# ---------------------------------------------------------------------------
# Reading a Standard MIDI File
# ---------------------------------------------------------------------------

def read_varlen(data, pos):
    """Read a variable-length quantity. Returns (value, new position)."""
    value = 0
    while True:
        if pos >= len(data):
            raise MidiError("unexpected end of track data")
        byte = data[pos]
        pos += 1
        value = (value << 7) | (byte & 0x7F)
        if not byte & 0x80:
            return value, pos


def parse_track(data):
    """Parse one MTrk chunk. Times are absolute, in ticks.
    Each note is [onset, pitch, channel, velocity, duration] (duration None if
    the note is never switched off)."""
    track = {"name": None, "notes": [], "timeSignatures": [], "tempos": []}
    sounding = {}          # (channel, pitch) -> indices of notes that are still on
    pos, tick, status = 0, 0, None
    while pos < len(data):
        delta, pos = read_varlen(data, pos)
        tick += delta
        if pos >= len(data):
            break
        byte = data[pos]

        if byte == 0xFF:                                   # meta event
            if pos + 1 >= len(data):
                break
            meta_type = data[pos + 1]
            length, pos = read_varlen(data, pos + 2)
            payload = data[pos:pos + length]
            pos += length
            if meta_type == 0x2F:                          # end of track
                break
            elif meta_type == 0x03 and track["name"] is None:
                track["name"] = payload.decode("latin-1").strip() or None
            elif meta_type == 0x58 and length >= 2:        # time signature
                track["timeSignatures"].append((tick, payload[0], 2 ** payload[1]))
            elif meta_type == 0x51 and length == 3:        # tempo (microseconds per quarter)
                track["tempos"].append((tick, int.from_bytes(payload, "big")))
            continue

        if byte in (0xF0, 0xF7):                           # system exclusive
            length, pos = read_varlen(data, pos + 1)
            pos += length
            continue

        if byte & 0x80:                                    # new status byte
            if byte > 0xF0:                                # system common/real time: no data here
                pos += 1
                continue
            status = byte
            pos += 1
        elif status is None:
            raise MidiError("invalid track data (data byte without status)")

        kind, channel = status & 0xF0, status & 0x0F
        size = 1 if kind in (0xC0, 0xD0) else 2
        if pos + size > len(data):
            break
        if kind == 0x90 and data[pos + 1] > 0:             # note on
            track["notes"].append([tick, data[pos], channel, data[pos + 1], None])
            sounding.setdefault((channel, data[pos]), []).append(len(track["notes"]) - 1)
        elif kind == 0x80 or kind == 0x90:                 # note off (or note on with velocity 0)
            waiting = sounding.get((channel, data[pos]))
            if waiting:
                note = track["notes"][waiting.pop(0)]
                note[4] = tick - note[0]
        pos += size
    for waiting in sounding.values():                      # notes never switched off:
        for i in waiting:                                  # they last until the end of the track
            note = track["notes"][i]
            note[4] = (tick - note[0]) or None
    return track


def parse_midi(path):
    with open(path, "rb") as f:
        data = f.read()
    if data[:4] != b"MThd" or len(data) < 14:
        raise MidiError("not a Standard MIDI File")
    header_length = int.from_bytes(data[4:8], "big")
    fmt, ntracks, division = struct.unpack(">HHH", data[8:14])
    if division & 0x8000:
        raise MidiError("SMPTE time division is not supported (the file has no beat grid)")
    if fmt == 2:
        print("warning: %s is a format 2 MIDI file; its tracks are treated as "
              "simultaneous" % path, file=sys.stderr)
    pos = 8 + header_length
    tracks = []
    while pos + 8 <= len(data) and len(tracks) < ntracks:
        chunk_type = data[pos:pos + 4]
        chunk_length = int.from_bytes(data[pos + 4:pos + 8], "big")
        chunk = data[pos + 8:pos + 8 + chunk_length]
        pos += 8 + chunk_length
        if chunk_type == b"MTrk":
            tracks.append(parse_track(chunk))
    return {"ticksPerQuarter": division, "tracks": tracks}


# ---------------------------------------------------------------------------
# From MIDI events to series of onsets
# ---------------------------------------------------------------------------

def note_name(pitch):
    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    return names[pitch % 12] + str(pitch // 12 - 1)          # 60 = C4


# General MIDI percussion (channel 10): note number -> instrument
GM_DRUMS = {
    35: "Acoustic Bass Drum", 36: "Bass Drum", 37: "Side Stick", 38: "Snare", 39: "Hand Clap",
    40: "Electric Snare", 41: "Low Floor Tom", 42: "Closed Hi-Hat", 43: "High Floor Tom",
    44: "Pedal Hi-Hat", 45: "Low Tom", 46: "Open Hi-Hat", 47: "Low-Mid Tom", 48: "High-Mid Tom",
    49: "Crash Cymbal", 50: "High Tom", 51: "Ride Cymbal", 52: "Chinese Cymbal", 53: "Ride Bell",
    54: "Tambourine", 55: "Splash Cymbal", 56: "Cowbell", 57: "Crash Cymbal 2", 58: "Vibraslap",
    59: "Ride Cymbal 2", 60: "High Bongo", 61: "Low Bongo", 62: "Mute High Conga",
    63: "Open High Conga", 64: "Low Conga", 65: "High Timbale", 66: "Low Timbale",
    67: "High Agogo", 68: "Low Agogo", 69: "Cabasa", 70: "Maracas", 71: "Short Whistle",
    72: "Long Whistle", 73: "Short Guiro", 74: "Long Guiro", 75: "Claves", 76: "High Wood Block",
    77: "Low Wood Block", 78: "Mute Cuica", 79: "Open Cuica", 80: "Mute Triangle", 81: "Open Triangle",
}


def drum_name(pitch):
    return GM_DRUMS.get(pitch, "Drum %d" % pitch)


def selected_notes(track, include_drums):
    return [n for n in track["notes"] if include_drums or n[2] != DRUM_CHANNEL]


def list_tracks(path, midi):
    print("%s: %d ticks per quarter note, %d tracks" % (path, midi["ticksPerQuarter"], len(midi["tracks"])))
    for i, t in enumerate(midi["tracks"], start=1):
        channels = sorted({n[2] + 1 for n in t["notes"]})
        drums = " (drums)" if channels == [DRUM_CHANNEL + 1] else ""
        print("  track %2d: %-24s %5d notes, channels %s%s" % (
            i, repr(t["name"]) if t["name"] else "-", len(t["notes"]),
            ",".join(map(str, channels)) or "-", drums))


def merge_events(tracks, key):
    """Time signatures or tempos from all tracks: sorted, one per tick."""
    events = {}
    for t in tracks:
        for e in t[key]:
            events[e[0]] = e                                 # last one at a tick wins
    result = []
    for tick in sorted(events):
        e = events[tick]
        if not result or result[-1][1:] != e[1:]:            # drop repeats
            result.append(e)
    return result


def as_number(x):
    return int(x) if float(x).is_integer() else x


def analyse_file(path, args):
    """Return a list of series (without weights) for one MIDI file."""
    midi = parse_midi(path)
    tpq = midi["ticksPerQuarter"]
    tracks = midi["tracks"]
    if args.list:
        list_tracks(path, midi)
        return []

    # Which tracks?
    numbers = list(range(1, len(tracks) + 1))
    if args.tracks:
        for n in args.tracks:
            if not 1 <= n <= len(tracks):
                raise MidiError("there is no track %d (the file has %d tracks)" % (n, len(tracks)))
        numbers = args.tracks
    numbers = [n for n in numbers if selected_notes(tracks[n - 1], args.include_drums)]
    if not numbers:
        raise MidiError("no notes found" + ("" if args.include_drums else
                        " (drums on channel 10 are left out; use --include-drums)"))
    groups = [[n] for n in numbers] if args.per_track else [numbers]

    # Quantization (optional)
    if args.quantize:
        q = tpq * 4.0 / args.quantize
        quant = lambda t: int(round(round(t / q) * q))
    else:
        quant = lambda t: t

    time_sigs = [(quant(t), n, d) for (t, n, d) in merge_events(tracks, "timeSignatures")]
    tempos = [(quant(t), us) for (t, us) in merge_events(tracks, "tempos")]
    # per track: (onset, pitch, velocity, duration, channel), onset quantized
    notes = {n: [(quant(t), p, v, d if d else tpq // 2, c)
                 for (t, p, c, v, d) in selected_notes(tracks[n - 1], args.include_drums)]
             for n in numbers}

    # Grid: the largest number of ticks that divides all note onsets and time
    # signature positions. Onsets are measured from the start of the file.
    ticks = [t for n in numbers for (t, *rest) in notes[n]] + [t for (t, n_, d) in time_sigs]
    ticks_per_unit = reduce(math.gcd, ticks, 0) or tpq
    units_per_quarter = tpq / ticks_per_unit
    if units_per_quarter > FINE_GRID_WARNING and not args.quantize:
        print("warning: %s: very fine time grid (%s units per quarter note, finer than a "
              "64th note).\n         If this is a performed (not notated) MIDI file, use "
              "--quantize 16." % (path, as_number(round(units_per_quarter, 3))), file=sys.stderr)

    meter_assumed = not time_sigs
    ts_list = [{"onset": t // ticks_per_unit, "numerator": n, "denominator": d} for (t, n, d) in time_sigs]
    if not ts_list or ts_list[0]["onset"] > 0:
        ts_list.insert(0, {"onset": 0, "numerator": 4, "denominator": 4, "assumed": True})
    timing = {
        "ticksPerQuarter": tpq,
        "ticksPerUnit": ticks_per_unit,
        "unitsPerQuarter": as_number(units_per_quarter),
        "timeSignatures": ts_list,
    }
    if meter_assumed:
        timing["meterAssumed"] = True
    if tempos:
        timing["tempos"] = [{"onset": as_number(t / ticks_per_unit), "bpm": as_number(round(60e6 / us, 3))}
                            for (t, us) in tempos]
    if args.quantize:
        timing["quantizedTo"] = args.quantize

    base = os.path.basename(path)
    # --play-drums: drum notes of all tracks, for playback only. They are not
    # analysed and do not influence the grid, so their onsets may fall between
    # grid points (then they are fractional).
    extra_drums = []
    if args.play_drums and not args.include_drums:
        for t in tracks:
            for (tick, p, c, v, d) in t["notes"]:
                if c == DRUM_CHANNEL:
                    extra_drums.append([as_number(round(quant(tick) / ticks_per_unit, 3)),
                                        as_number(round((d or tpq // 2) / ticks_per_unit, 3)), p, v, c])
        if not extra_drums:
            print("warning: %s: --play-drums: no drum notes (channel 10) found" % path, file=sys.stderr)

    series = []
    for group in groups:
        pitched, drums = {}, {}           # onset -> set of note numbers
        playback = []
        for n in group:
            for (t, p, v, d, c) in notes[n]:
                o = t // ticks_per_unit
                (drums if c == DRUM_CHANNEL else pitched).setdefault(o, set()).add(p)
                playback.append([o, as_number(round(d / ticks_per_unit, 3)), p, v, c])
        playback.extend(extra_drums)
        playback.sort()
        onsets = sorted(set(pitched) | set(drums))
        names = [tracks[n - 1]["name"] for n in group]
        if args.per_track:
            label = "%s · track %d" % (base, group[0]) + (" (%s)" % names[0] if names[0] else "")
        else:
            label = base
        series.append({
            "source": {"file": base, "label": label, "tracks": group, "trackNames": names},
            "timing": timing,
            "onsets": onsets,
            "pitches": [sorted(pitched.get(o, ())) for o in onsets],
            "drums": [sorted(drums.get(o, ())) for o in onsets] if drums else None,
            "playback": playback,
            "playbackDrums": bool(extra_drums),
        })
    return series


# ---------------------------------------------------------------------------
# Running onsets2ima
# ---------------------------------------------------------------------------

def find_onsets2ima(explicit):
    if explicit:
        return explicit
    here = os.path.dirname(os.path.abspath(__file__))
    for name in ("onsets2ima", "onsets2ima.exe"):
        candidate = os.path.join(here, name)
        if os.path.isfile(candidate):
            return candidate
    found = shutil.which("onsets2ima")
    if found:
        return found
    sys.exit("midi2ima: onsets2ima not found. Build it with 'make' in the IMACPP directory, "
             "or give its location with --onsets2ima.")


def run_onsets2ima(exe, series, l, p):
    text = "".join(" ".join(map(str, s["onsets"])) + "\n" for s in series)
    try:
        result = subprocess.run([exe, "-l", str(l), "-p", str(p), "-", "-"], input=text,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                universal_newlines=True)
    except OSError as e:
        sys.exit("midi2ima: cannot run %s: %s" % (exe, e))
    if result.returncode != 0:
        sys.exit("midi2ima: onsets2ima failed:\n" + result.stderr)
    data = json.loads(result.stdout)
    if len(data["series"]) != len(series):
        sys.exit("midi2ima: unexpected output from onsets2ima")
    return data


# ---------------------------------------------------------------------------
# JSON output: arrays of numbers and small objects on one line (like onsets2ima)
# ---------------------------------------------------------------------------

def is_scalar(v):
    return not isinstance(v, (dict, list))


def to_json(value, indent=0):
    pad = "  " * indent
    if isinstance(value, dict):
        if not value:
            return "{}"
        if all(is_scalar(v) for v in value.values()):
            return json.dumps(value, separators=(", ", ": "))
        items = ["%s  %s: %s" % (pad, json.dumps(k), to_json(v, indent + 1)) for k, v in value.items()]
        return "{\n" + ",\n".join(items) + "\n" + pad + "}"
    if isinstance(value, list):
        if all(is_scalar(v) for v in value) or \
           all(isinstance(v, list) and all(is_scalar(x) for x in v) for v in value):
            return "[" + ", ".join(json.dumps(v, separators=(", ", ": ")) for v in value) + "]"
        return "[\n" + ",\n".join(pad + "  " + to_json(v, indent + 1) for v in value) + "\n" + pad + "]"
    return json.dumps(value)


# ---------------------------------------------------------------------------

def track_list(text):
    try:
        return [int(x) for x in text.split(",") if x.strip()]
    except ValueError:
        raise argparse.ArgumentTypeError("expected track numbers like 1,3")


def main():
    ap = argparse.ArgumentParser(
        description="Inner Metric Analysis of MIDI files: writes metric weights, spectral "
                    "weights, timing information and pitches as JSON (for ima_viewer/ima_viewer.html).")
    ap.add_argument("midi", nargs="+", help="MIDI file(s); all series are written to one JSON file")
    ap.add_argument("-o", "--output", help="output JSON file ('-' = stdout). "
                    "Default: name of the first MIDI file with .json")
    ap.add_argument("-l", type=int, default=2, help="minimal length of a local meter (default 2)")
    ap.add_argument("-p", type=int, default=2, help="exponent for the weight of a local meter (default 2)")
    ap.add_argument("--tracks", type=track_list, help="use only these tracks, e.g. 1,3 (see --list)")
    ap.add_argument("--per-track", action="store_true", help="one series per track (default: all tracks merged)")
    ap.add_argument("--include-drums", action="store_true",
                    help="also analyse notes on channel 10 (drums)")
    ap.add_argument("--play-drums", action="store_true",
                    help="add the drums (channel 10, all tracks) to the playback only; "
                         "they are not analysed")
    ap.add_argument("--quantize", type=int, metavar="N",
                    help="snap onsets to a grid of 1/N notes, e.g. 16 for sixteenth notes, "
                         "12 for eighth-note triplets (for performed MIDI files)")
    ap.add_argument("--list", action="store_true", help="only list the tracks of the MIDI file(s)")
    ap.add_argument("--onsets2ima", help="location of the onsets2ima program")
    args = ap.parse_args()
    if args.l < 1 or args.p < 0:
        ap.error("-l must be >= 1 and -p >= 0")
    if args.quantize is not None and args.quantize < 1:
        ap.error("--quantize must be >= 1")

    series = []
    for path in args.midi:
        try:
            series.extend(analyse_file(path, args))
        except (OSError, MidiError) as e:
            sys.exit("midi2ima: %s: %s" % (path, e))
    if args.list:
        return

    data = run_onsets2ima(find_onsets2ima(args.onsets2ima), series, args.l, args.p)

    out_series = []
    for s, w in zip(series, data["series"]):
        if w["metricWeights"]["onsets"] != s["onsets"]:
            sys.exit("midi2ima: internal error: onsets do not match")
        notes_info = {"pitches": s["pitches"]}
        if s["drums"] is not None:
            notes_info["drums"] = s["drums"]
        drum_lists = s["drums"] or [[] for _ in s["pitches"]]
        notes_info["names"] = [" ".join([note_name(p) for p in ps] + [drum_name(p) for p in ds])
                               for ps, ds in zip(s["pitches"], drum_lists)]
        source = dict(s["source"])
        if s["playbackDrums"]:
            source["playbackDrums"] = True
        out_series.append({
            "source": source,
            "timing": s["timing"],
            "metricWeights": w["metricWeights"],
            "spectralWeights": w["spectralWeights"],
            "notes": notes_info,
            # every note, for playback: [onset, duration, pitch, velocity, channel]
            # (onset and duration in grid units; channel 9 = drums)
            "playback": {"notes": s["playback"]},
        })
    text = to_json({"parameters": data["parameters"], "series": out_series}) + "\n"

    output = args.output or os.path.splitext(args.midi[0])[0] + ".json"
    if output == "-":
        sys.stdout.write(text)
    else:
        with open(output, "w") as f:
            f.write(text)
        print("wrote %s (%d series)" % (output, len(out_series)), file=sys.stderr)


if __name__ == "__main__":
    main()
