/*
 * midi.js - MIDI file -> series of onsets with timing, notes and IMA weights.
 *
 * A port of midi2ima.py (which is the reference; 'make test-viewer' checks
 * that both give identical results). Produces the same JSON structure.
 * Requires ima.js.
 *
 * Part of IMACPP, GNU General Public License v3 or later.
 */
(function (root) {
  "use strict";
  const IMA = root.IMA || (typeof require !== "undefined" ? require("./ima.js") : null);

  const DRUM_CHANNEL = 9;          // MIDI channel 10
  const FINE_GRID_WARNING = 16;

  // ---------------------------------------------------------------------------
  // Helpers that behave like their Python counterparts
  // ---------------------------------------------------------------------------

  // Python's round(x, nd): round to nearest, exact halves to even. A decimal
  // half (2k+1)/(2*10^nd) can only be an exact binary number if 5^nd divides
  // 2k+1; otherwise x is not really a tie and toFixed (which uses the exact
  // binary value) rounds it correctly.
  function pyRound(x, nd = 0) {
    const m = Math.pow(10, nd), y = x * m, fl = Math.floor(y);
    if (y - fl === 0.5 && (2 * fl + 1) % Math.pow(5, nd) === 0 && (fl + 0.5) / m === x)
      return (fl % 2 === 0 ? fl : fl + 1) / m;
    return nd === 0 ? Math.round(y) : Number(x.toFixed(nd));
  }
  function gcd(a, b) { while (b) [a, b] = [b, a % b]; return Math.abs(a); }
  function cmpLists(a, b) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    return a.length - b.length;
  }

  // ---------------------------------------------------------------------------
  // Reading a Standard MIDI File
  // ---------------------------------------------------------------------------

  function readVarlen(d, pos) {
    let value = 0;
    for (;;) {
      if (pos >= d.length) throw new Error("unexpected end of track data");
      const b = d[pos++];
      value = (value << 7) | (b & 0x7f);
      if (!(b & 0x80)) return [value, pos];
    }
  }

  function parseTrack(d) {
    const track = { name: null, notes: [], timeSignatures: [], tempos: [] };
    const sounding = new Map();
    let pos = 0, tick = 0, status = null;
    while (pos < d.length) {
      let delta;
      [delta, pos] = readVarlen(d, pos);
      tick += delta;
      if (pos >= d.length) break;
      const b = d[pos];
      if (b === 0xff) {                                      // meta event
        if (pos + 1 >= d.length) break;
        const type = d[pos + 1];
        let length;
        [length, pos] = readVarlen(d, pos + 2);
        const payload = d.subarray(pos, pos + length);
        pos += length;
        if (type === 0x2f) break;
        else if (type === 0x03 && track.name === null) {
          const name = String.fromCharCode(...payload).trim();  // latin-1
          track.name = name || null;
        } else if (type === 0x58 && length >= 2) track.timeSignatures.push([tick, payload[0], Math.pow(2, payload[1])]);
        else if (type === 0x51 && length === 3) track.tempos.push([tick, (payload[0] << 16) | (payload[1] << 8) | payload[2]]);
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {                        // system exclusive
        let length;
        [length, pos] = readVarlen(d, pos + 1);
        pos += length;
        continue;
      }
      if (b & 0x80) {
        if (b > 0xf0) { pos++; continue; }
        status = b;
        pos++;
      } else if (status === null) throw new Error("invalid track data (data byte without status)");
      const kind = status & 0xf0, channel = status & 0x0f;
      const size = (kind === 0xc0 || kind === 0xd0) ? 1 : 2;
      if (pos + size > d.length) break;
      if (kind === 0x90 && d[pos + 1] > 0) {                 // note on
        track.notes.push([tick, d[pos], channel, d[pos + 1], null]);
        const key = channel * 128 + d[pos];
        if (!sounding.has(key)) sounding.set(key, []);
        sounding.get(key).push(track.notes.length - 1);
      } else if (kind === 0x80 || kind === 0x90) {           // note off
        const waiting = sounding.get(channel * 128 + d[pos]);
        if (waiting && waiting.length) {
          const note = track.notes[waiting.shift()];
          note[4] = tick - note[0];
        }
      }
      pos += size;
    }
    for (const waiting of sounding.values())
      for (const i of waiting) { const note = track.notes[i]; note[4] = (tick - note[0]) || null; }
    return track;
  }

  function parse(buffer) {
    const d = new Uint8Array(buffer);
    const tag = String.fromCharCode(...d.subarray(0, 4));
    if (tag !== "MThd" || d.length < 14) throw new Error("not a Standard MIDI File");
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const headerLength = dv.getUint32(4), format = dv.getUint16(8), ntracks = dv.getUint16(10), division = dv.getUint16(12);
    if (division & 0x8000) throw new Error("SMPTE time division is not supported (the file has no beat grid)");
    const warnings = [];
    if (format === 2) warnings.push("format 2 MIDI file; its tracks are treated as simultaneous");
    let pos = 8 + headerLength;
    const tracks = [];
    while (pos + 8 <= d.length && tracks.length < ntracks) {
      const type = String.fromCharCode(...d.subarray(pos, pos + 4));
      const length = dv.getUint32(pos + 4);
      const chunk = d.subarray(pos + 8, pos + 8 + length);
      pos += 8 + length;
      if (type === "MTrk") tracks.push(parseTrack(chunk));
    }
    return { ticksPerQuarter: division, tracks, format, warnings };
  }

  // ---------------------------------------------------------------------------
  // Notes and names
  // ---------------------------------------------------------------------------
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  function noteName(p) { return NAMES[p % 12] + (Math.floor(p / 12) - 1); }

  const GM_DRUMS = {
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
  };
  function drumName(p) { return GM_DRUMS[p] || "Drum " + p; }

  function selectedNotes(track, includeDrums) {
    return track.notes.filter((n) => includeDrums || n[2] !== DRUM_CHANNEL);
  }

  /** Track overview for a selection list: [{number, name, notes, channels, drums}] */
  function trackInfo(midi) {
    return midi.tracks.map((t, i) => {
      const channels = Array.from(new Set(t.notes.map((n) => n[2] + 1))).sort((a, b) => a - b);
      return { number: i + 1, name: t.name, notes: t.notes.length, channels,
               drums: channels.length === 1 && channels[0] === DRUM_CHANNEL + 1 };
    });
  }

  function mergeEvents(tracks, key) {
    const events = new Map();
    for (const t of tracks) for (const e of t[key]) events.set(e[0], e);
    const result = [];
    for (const tick of Array.from(events.keys()).sort((a, b) => a - b)) {
      const e = events.get(tick);
      if (!result.length || cmpLists(result[result.length - 1].slice(1), e.slice(1)) !== 0) result.push(e);
    }
    return result;
  }

  // ---------------------------------------------------------------------------
  // Conversion (same steps as analyse_file in midi2ima.py)
  // ---------------------------------------------------------------------------

  /**
   * opts: {l, p, tracks (array of track numbers or null), perTrack, includeDrums,
   *        playDrums, quantize (N or 0/null)}
   * Returns {parameters, series, warnings}: the JSON structure of midi2ima.py.
   */
  function convert(midi, fileName, opts = {}) {
    const o = Object.assign({ l: 2, p: 2, tracks: null, perTrack: false, includeDrums: false,
                              playDrums: false, quantize: 0 }, opts);
    const warnings = midi.warnings.slice();
    const tpq = midi.ticksPerQuarter, tracks = midi.tracks;

    let numbers = tracks.map((_, i) => i + 1);
    if (o.tracks && o.tracks.length) {
      for (const n of o.tracks)
        if (!(n >= 1 && n <= tracks.length)) throw new Error("there is no track " + n + " (the file has " + tracks.length + " tracks)");
      numbers = o.tracks.slice();
    }
    numbers = numbers.filter((n) => selectedNotes(tracks[n - 1], o.includeDrums).length);
    if (!numbers.length)
      throw new Error("no notes found" + (o.includeDrums ? "" : " (drums on channel 10 are left out)"));
    const groups = o.perTrack ? numbers.map((n) => [n]) : [numbers];

    let quant = (t) => t;
    if (o.quantize) {
      const q = tpq * 4.0 / o.quantize;
      quant = (t) => Math.trunc(pyRound(pyRound(t / q) * q));
    }

    const timeSigs = mergeEvents(tracks, "timeSignatures").map(([t, n, d]) => [quant(t), n, d]);
    const tempos = mergeEvents(tracks, "tempos").map(([t, us]) => [quant(t), us]);
    const notes = new Map();
    for (const n of numbers)
      notes.set(n, selectedNotes(tracks[n - 1], o.includeDrums)
        .map(([t, p, c, v, d]) => [quant(t), p, v, d ? d : Math.floor(tpq / 2), c]));

    let tpu = 0;
    for (const n of numbers) for (const nt of notes.get(n)) tpu = gcd(tpu, nt[0]);
    for (const ts of timeSigs) tpu = gcd(tpu, ts[0]);
    tpu = tpu || tpq;
    const upq = tpq / tpu;
    if (upq > FINE_GRID_WARNING && !o.quantize)
      warnings.push("very fine time grid (" + pyRound(upq, 3) + " units per quarter note, finer than a 64th note). " +
                    "If this is a performed (not notated) MIDI file, use quantization (e.g. 1/16).");

    const tsList = timeSigs.map(([t, n, d]) => ({ onset: Math.floor(t / tpu), numerator: n, denominator: d }));
    if (!tsList.length || tsList[0].onset > 0) tsList.unshift({ onset: 0, numerator: 4, denominator: 4, assumed: true });
    const timing = { ticksPerQuarter: tpq, ticksPerUnit: tpu, unitsPerQuarter: upq, timeSignatures: tsList };
    if (!timeSigs.length) timing.meterAssumed = true;
    if (tempos.length) timing.tempos = tempos.map(([t, us]) => ({ onset: t / tpu, bpm: pyRound(60e6 / us, 3) }));
    if (o.quantize) timing.quantizedTo = o.quantize;

    const extraDrums = [];
    if (o.playDrums && !o.includeDrums) {
      for (const t of tracks)
        for (const [tick, p, c, v, d] of t.notes)
          if (c === DRUM_CHANNEL)
            extraDrums.push([pyRound(quant(tick) / tpu, 3), pyRound((d || Math.floor(tpq / 2)) / tpu, 3), p, v, c]);
      if (!extraDrums.length) warnings.push("no drum notes (channel 10) found to play");
    }

    const series = [];
    for (const group of groups) {
      const pitched = new Map(), drums = new Map();
      let playback = [];
      for (const n of group) {
        for (const [t, p, v, d, c] of notes.get(n)) {
          const on = Math.floor(t / tpu);
          const target = c === DRUM_CHANNEL ? drums : pitched;
          if (!target.has(on)) target.set(on, new Set());
          target.get(on).add(p);
          playback.push([on, pyRound(d / tpu, 3), p, v, c]);
        }
      }
      playback = playback.concat(extraDrums).sort(cmpLists);
      const onsets = Array.from(new Set([...pitched.keys(), ...drums.keys()])).sort((a, b) => a - b);
      const sorted = (m, k) => (m.has(k) ? Array.from(m.get(k)).sort((a, b) => a - b) : []);
      const names = group.map((n) => tracks[n - 1].name);
      const label = o.perTrack ? fileName + " · track " + group[0] + (names[0] ? " (" + names[0] + ")" : "") : fileName;
      const pitches = onsets.map((on) => sorted(pitched, on));
      const drumLists = drums.size ? onsets.map((on) => sorted(drums, on)) : null;
      const notesInfo = { pitches };
      if (drumLists) notesInfo.drums = drumLists;
      notesInfo.names = onsets.map((_, i) =>
        pitches[i].map(noteName).concat(drumLists ? drumLists[i].map(drumName) : []).join(" "));
      const source = { file: fileName, label, tracks: group, trackNames: names };
      if (extraDrums.length) source.playbackDrums = true;
      const w = IMA.analyse(onsets, o.l, o.p);
      series.push({
        source, timing,
        metricWeights: w.metricWeights,
        spectralWeights: w.spectralWeights,
        notes: notesInfo,
        playback: { notes: playback },
      });
    }
    return { parameters: { l: o.l, p: o.p }, series, warnings };
  }

  const MidiConv = { parse, trackInfo, convert, noteName, drumName, pyRound, DRUM_CHANNEL };
  if (typeof module !== "undefined" && module.exports) module.exports = MidiConv;
  else root.MidiConv = MidiConv;
})(this);
