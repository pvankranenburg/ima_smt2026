/*
 * score.js - score files (MEI, MusicXML/MXL, Humdrum **kern, ABC) -> series
 * of onsets with timing, notes and IMA weights, using Verovio.
 *
 * Produces the same JSON structure as midi2ima.py, with one addition:
 * timing.measures = [{onset, number}] (the bar starts of the score).
 *
 * How the score is read:
 *   - Verovio's timemap gives, per note, its onset and end in quarter notes
 *     (repeats are not expanded: the score is analysed as written);
 *   - the MEI that Verovio produces gives ties, grace notes, staves, part
 *     names, time signatures and bar numbers;
 *   - tied continuations and grace notes are not onsets; a tied note lasts
 *     until the end of the last note of the tie;
 *   - the grid unit is the largest fraction of a quarter note that divides all
 *     onsets and bar starts (e.g. 1/12 for sixteenths plus eighth triplets).
 * Requires ima.js, midi.js (note names) and lib/verovio-hum.js (loaded on
 * first use).
 *
 * Part of IMACPP, GNU General Public License v3 or later.
 */
(function (root) {
  "use strict";

  const EXTENSIONS = { mei: "mei", xml: "musicxml", musicxml: "musicxml", mxl: "mxl", krn: "humdrum", abc: "abc" };
  const MAX_UNITS_PER_QUARTER = 10080;

  // ---------------------------------------------------------------------------
  // Verovio (one toolkit, loaded on first use)
  // ---------------------------------------------------------------------------
  let toolkitPromise = null;
  function scriptBase() {
    const s = document.querySelector('script[src$="js/score.js"]');
    return s ? s.src.replace(/js\/score\.js$/, "") : "";
  }
  function toolkit() {
    if (!toolkitPromise) {
      toolkitPromise = new Promise((resolve, reject) => {
        if (root.createVerovioModule) return resolve();
        const s = document.createElement("script");
        s.charset = "utf-8";                     // the WebAssembly is stored as UTF-8 text
        s.src = scriptBase() + "lib/verovio-hum.js";
        s.onload = resolve;
        s.onerror = () => reject(new Error("could not load lib/verovio-hum.js (Verovio)"));
        document.head.appendChild(s);
      }).then(() => root.createVerovioModule()).then((module) => new root.VerovioToolkit(module));
      toolkitPromise.catch(() => { toolkitPromise = null; });
    }
    return toolkitPromise;
  }

  function formatOf(fileName, bytes) {
    if (bytes && bytes[0] === 0x50 && bytes[1] === 0x4b) return "mxl";       // zip
    const ext = (fileName.match(/\.([^.]+)$/) || [])[1];
    return ext ? EXTENSIONS[ext.toLowerCase()] || null : null;
  }

  // ---------------------------------------------------------------------------
  // Numbers
  // ---------------------------------------------------------------------------
  function gcd(a, b) { while (b) [a, b] = [b, a % b]; return Math.abs(a); }
  function lcm(a, b) { return a / gcd(a, b) * b; }
  // x as a fraction [p, q] with q <= maxDen (continued fractions), or null.
  function toFraction(x, maxDen = 4096) {
    let h0 = 1, h1 = 0, k0 = 0, k1 = 1, y = x;
    for (let i = 0; i < 40; i++) {
      const a = Math.floor(y);
      [h0, h1] = [a * h0 + h1, h0];
      [k0, k1] = [a * k0 + k1, k0];
      if (k0 > maxDen) break;
      if (Math.abs(x - h0 / k0) < 1e-6) return [h0, k0];
      if (y - a < 1e-12) break;
      y = 1 / (y - a);
    }
    return null;
  }
  function round3(x) { return Math.round(x * 1000) / 1000; }
  function meterCount(s) { return String(s || "").split("+").reduce((a, b) => a + (parseInt(b, 10) || 0), 0); }

  // ---------------------------------------------------------------------------
  // Loading: everything the conversion needs, independent of the options
  // ---------------------------------------------------------------------------
  async function load(fileName, data) {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : null;
    const format = formatOf(fileName, bytes);
    if (!format) throw new Error("unknown file type (expected .mei, .musicxml, .xml, .mxl, .krn or .abc)");
    const tk = await toolkit();
    tk.setOptions({ expandNever: true });
    const ok = format === "mxl" ? tk.loadZipDataBuffer(data)
                                : tk.loadData(bytes ? new TextDecoder().decode(bytes) : data);
    if (!ok) throw new Error("Verovio could not read this file");

    const timemap = tk.renderToTimemap({ includeMeasures: true, includeRests: false });
    const meiText = tk.getMEI();
    const doc = new DOMParser().parseFromString(meiText, "application/xml");
    // Does the score give a tempo? (Otherwise Verovio uses 120 quarter notes per minute.)
    const hasTempo = /\s(midi\.bpm|midi\.mspb|mm)="/.test(meiText);
    const xmlId = (el) => el.getAttribute("xml:id");

    // Ties, grace notes, staves of the notes
    const tieNext = new Map(), tieEnd = new Set();
    for (const t of doc.getElementsByTagName("tie")) {
      const a = (t.getAttribute("startid") || "").replace(/^#/, ""), b = (t.getAttribute("endid") || "").replace(/^#/, "");
      if (a && b) { tieNext.set(a, b); tieEnd.add(b); }
    }
    const noteInfo = new Map();
    for (const n of doc.getElementsByTagName("note")) {
      const staff = n.closest("staff");
      const tie = n.getAttribute("tie");
      noteInfo.set(xmlId(n), {
        grace: n.hasAttribute("grace"),
        staff: staff ? +staff.getAttribute("n") : 1,
        continuation: tieEnd.has(xmlId(n)) || tie === "m" || tie === "t",
      });
    }

    // Staves (parts): number, name, percussion?
    const staves = new Map();
    for (const sd of doc.getElementsByTagName("staffDef")) {
      const n = +sd.getAttribute("n");
      if (!n || staves.has(n)) continue;
      const label = sd.getElementsByTagName("label")[0] || sd.parentNode.getElementsByTagName("label")[0];
      const clef = sd.getElementsByTagName("clef")[0];
      const perc = sd.getAttribute("clef.shape") === "perc" || (clef && clef.getAttribute("shape") === "perc");
      staves.set(n, { number: n, name: (label && label.textContent.trim()) || sd.getAttribute("label") || null, drums: !!perc });
    }

    // Measures in document order, with the time signature in effect
    const measures = [];
    let meter = { numerator: 4, denominator: 4, assumed: true };
    for (const el of doc.getElementsByTagName("*")) {
      const name = el.localName;
      if ((name === "scoreDef" || name === "staffDef") && el.hasAttribute("meter.count"))
        meter = { numerator: meterCount(el.getAttribute("meter.count")), denominator: +el.getAttribute("meter.unit") || 4 };
      else if (name === "meterSig" && el.hasAttribute("count"))
        meter = { numerator: meterCount(el.getAttribute("count")), denominator: +el.getAttribute("unit") || 4 };
      else if (name === "measure") measures.push({ id: xmlId(el), n: el.getAttribute("n"), meter });
    }

    // Timemap: onsets, ends, bar starts, tempo
    const onQ = new Map(), offQ = new Map(), measureQ = new Map(), tempos = [];
    for (const e of timemap) {
      for (const id of e.on || []) onQ.set(id, e.qstamp);
      for (const id of e.off || []) offQ.set(id, e.qstamp);
      if (e.measureOn) measureQ.set(e.measureOn, e.qstamp);
      if (e.tempo && (!tempos.length || tempos[tempos.length - 1].bpm !== e.tempo)) tempos.push({ q: e.qstamp, bpm: e.tempo });
    }

    const notes = [];
    for (const [id, q] of onQ) {
      const info = noteInfo.get(id);
      if (!info || info.grace || info.continuation) continue;
      let last = id, guard = 0;
      const chain = [];                          // tied continuations of this note
      while (tieNext.has(last) && guard++ < 1000) { last = tieNext.get(last); chain.push(last); }
      const qEnd = offQ.has(last) ? offQ.get(last) : (offQ.has(id) ? offQ.get(id) : q);
      const v = tk.getMIDIValuesForElement(id);
      const midi = (typeof v === "string" ? JSON.parse(v || "{}") : v) || {};
      notes.push({ id, q, qEnd, pitch: midi.pitch | 0, staff: info.staff, chain });
    }
    notes.sort((a, b) => a.q - b.q || a.pitch - b.pitch);

    const bars = measures.filter((m) => measureQ.has(m.id)).map((m) => ({ q: measureQ.get(m.id), n: m.n, meter: m.meter }));
    for (const n of notes) if (!staves.has(n.staff)) staves.set(n.staff, { number: n.staff, name: null, drums: false });
    return { fileName, format, notes, staves: Array.from(staves.values()).sort((a, b) => a.number - b.number), bars, tempos, hasTempo };
  }

  // The beat of a time signature, in quarter notes: one note of the denominator, or
  // a group of three of them in compound meters (numerator 6, 9, 12, ...):
  // 3/4 -> quarter, 2/2 -> half, 6/8 -> dotted quarter, 6/4 -> dotted half, 3/8 -> eighth.
  const DEFAULT_BEATS_PER_MINUTE = 120;
  function beatInQuarters(ts) {
    const compound = ts.numerator > 3 && ts.numerator % 3 === 0;
    return (4 / ts.denominator) * (compound ? 3 : 1);
  }

  function trackInfo(score) {
    return score.staves.map((s) => ({ number: s.number, name: s.name, drums: s.drums,
                                      notes: score.notes.filter((n) => n.staff === s.number).length }));
  }

  // ---------------------------------------------------------------------------
  // Conversion: options -> {parameters, series, warnings} (as midi.js)
  // opts: {l, p, tracks (staff numbers), perTrack, includeDrums, playDrums}
  // ---------------------------------------------------------------------------
  function convert(score, fileName, opts = {}) {
    const o = Object.assign({ l: 2, p: 2, tracks: null, perTrack: false, includeDrums: false, playDrums: false }, opts);
    const warnings = [];
    if (score.format === "abc")
      warnings.push("Verovio's ABC import is limited (for example chord durations can be wrong); check the result");
    const isDrum = new Map(score.staves.map((s) => [s.number, s.drums]));
    const use = (n) => o.includeDrums || !isDrum.get(n.staff);

    let numbers = score.staves.map((s) => s.number);
    if (o.tracks && o.tracks.length) numbers = o.tracks.slice();
    numbers = numbers.filter((st) => score.notes.some((n) => n.staff === st && use(n)));
    if (!numbers.length) throw new Error("no notes found" + (o.includeDrums ? "" : " (percussion staves are left out)"));
    const groups = o.perTrack ? numbers.map((n) => [n]) : [numbers];

    // Grid: smallest common fraction of a quarter note for onsets and bar starts
    let upq = 1, exact = true;
    const positions = score.notes.filter((n) => numbers.includes(n.staff) && use(n)).map((n) => n.q)
      .concat(score.bars.map((b) => b.q));
    for (const q of positions) {
      const f = toFraction(q);
      if (!f) { exact = false; continue; }
      const next = lcm(upq, f[1]);
      if (next > MAX_UNITS_PER_QUARTER) { exact = false; continue; }
      upq = next;
    }
    if (!exact) warnings.push("some onsets do not fit a fine grid; they were rounded");
    const unit = (q) => Math.round(q * upq);

    // Bars, time signatures (where they change), tempo
    const measures = [], timeSignatures = [];
    let prevNumber = null;
    score.bars.forEach((b, i) => {
      let number = /^\d+$/.test(b.n || "") ? +b.n : null;
      if (number === null) {
        if (i === 0) {
          const length = i + 1 < score.bars.length ? score.bars[i + 1].q - b.q : Infinity;
          number = length < b.meter.numerator * 4 / b.meter.denominator - 1e-9 ? 0 : 1;   // short first bar: upbeat
        } else number = prevNumber + 1;
      }
      prevNumber = number;
      measures.push({ onset: unit(b.q), number });
      const last = timeSignatures[timeSignatures.length - 1];
      if (!last || last.numerator !== b.meter.numerator || last.denominator !== b.meter.denominator) {
        const ts = { onset: unit(b.q), numerator: b.meter.numerator, denominator: b.meter.denominator };
        if (b.meter.assumed) ts.assumed = true;
        timeSignatures.push(ts);
      }
    });
    if (!timeSignatures.length) timeSignatures.push({ onset: 0, numerator: 4, denominator: 4, assumed: true });
    const timing = { unitsPerQuarter: upq, timeSignatures, measures };
    if (timeSignatures.every((t) => t.assumed)) timing.meterAssumed = true;
    if (score.hasTempo && score.tempos.length) timing.tempos = score.tempos.map((t) => ({ onset: unit(t.q), bpm: round3(t.bpm) }));
    else {
      // No tempo in the score: 120 beats per minute, the beat taken from the first time signature.
      const ts = timeSignatures[0];
      timing.tempos = [{ onset: 0, bpm: round3(DEFAULT_BEATS_PER_MINUTE * beatInQuarters(ts)) }];
      timing.tempoAssumed = true;
    }

    const drumNotes = o.playDrums && !o.includeDrums ? score.notes.filter((n) => isDrum.get(n.staff)) : [];
    if (o.playDrums && !o.includeDrums && !drumNotes.length) warnings.push("no percussion staff found to play");
    const playItem = (n) => [round3(n.q * upq), round3((n.qEnd - n.q) * upq), n.pitch, 80, isDrum.get(n.staff) ? 9 : (n.staff - 1) % 9];
    const staffName = (n) => (score.staves.find((s) => s.number === n) || {}).name || null;

    const series = [];
    for (const group of groups) {
      const pitched = new Map(), drums = new Map();
      let playback = [];
      for (const n of score.notes) {
        if (!group.includes(n.staff) || !use(n)) continue;
        const on = unit(n.q), target = isDrum.get(n.staff) ? drums : pitched;
        if (!target.has(on)) target.set(on, new Set());
        target.get(on).add(n.pitch);
        playback.push(playItem(n));
      }
      playback = playback.concat(drumNotes.map(playItem)).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
      const onsets = Array.from(new Set([...pitched.keys(), ...drums.keys()])).sort((a, b) => a - b);
      const sorted = (m, k) => (m.has(k) ? Array.from(m.get(k)).sort((a, b) => a - b) : []);
      const pitches = onsets.map((on) => sorted(pitched, on));
      const drumLists = drums.size ? onsets.map((on) => sorted(drums, on)) : null;
      const notesInfo = { pitches };
      if (drumLists) notesInfo.drums = drumLists;
      notesInfo.names = onsets.map((_, i) => pitches[i].map(root.MidiConv.noteName)
        .concat(drumLists ? drumLists[i].map(root.MidiConv.drumName) : []).join(" "));
      const names = group.map(staffName);
      const label = o.perTrack ? fileName + " · staff " + group[0] + (names[0] ? " (" + names[0] + ")" : "") : fileName;
      const source = { file: fileName, label, format: score.format, staves: group, staffNames: names };
      if (drumNotes.length) source.playbackDrums = true;
      const w = root.IMA.analyse(onsets, o.l, o.p);
      series.push({ source, timing, metricWeights: w.metricWeights, spectralWeights: w.spectralWeights,
                    notes: notesInfo, playback: { notes: playback } });
    }
    return { parameters: { l: o.l, p: o.p }, series, warnings };
  }

  root.ScoreConv = { load, trackInfo, convert, formatOf, toolkit, EXTENSIONS };
})(this);
