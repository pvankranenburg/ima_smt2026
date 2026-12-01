#!/usr/bin/env node
/*
 * Checks that the JavaScript port in ima_viewer/js gives exactly the same results
 * as the reference implementations:
 *   - ima_viewer/js/ima.js  against onsets2ima (C++)
 *   - ima_viewer/js/midi.js against midi2ima.py
 * Run with:  make test-viewer   (needs Node.js and Python 3)
 */
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const IMA = require(path.join(ROOT, "ima_viewer/js/ima.js"));
const MidiConv = require(path.join(ROOT, "ima_viewer/js/midi.js"));
let failures = 0;

function check(label, a, b) {
  try { assert.deepStrictEqual(a, b); }
  catch (e) { failures++; console.log("MISMATCH: " + label); }
}

// ---- IMA: random onset series, several parameter settings ----------------
function rng(seed) {             // mulberry32: reproducible random numbers
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = rng(42);
const cases = [];
for (let i = 0; i < 400; i++) {
  const T = [10, 30, 60, 120, 400][Math.floor(random() * 5)];
  const density = [0.2, 0.5, 0.8, 1.0][Math.floor(random() * 4)];
  const offset = [0, 0, 7, 100, -20][Math.floor(random() * 5)];
  const step = [1, 1, 1, 3][Math.floor(random() * 4)];       // also very regular patterns
  const onsets = [];
  for (let x = 0; x < T; x++) if (random() < density) onsets.push(offset + x * step);
  if (onsets.length) cases.push(onsets);
}
let imaCount = 0;
for (const [l, p] of [[2, 2], [1, 1], [3, 2], [2, 0], [2, 3], [4, 2]]) {
  const input = cases.map((c) => c.join(" ")).join("\n") + "\n";
  const out = JSON.parse(execFileSync(path.join(ROOT, "onsets2ima"), ["-l", l, "-p", p, "-", "-"].map(String), { input, maxBuffer: 1 << 28 }));
  out.series.forEach((ref, i) => {
    const js = IMA.analyse(cases[i], l, p);
    check("IMA case " + i + " l=" + l + " p=" + p, js, { metricWeights: ref.metricWeights, spectralWeights: ref.spectralWeights });
    imaCount++;
  });
}
console.log("IMA: " + imaCount + " cases compared with onsets2ima");

// ---- MIDI conversion: example files, all option combinations -------------
const midiFiles = [path.join(ROOT, "examples/example.mid"),
                   ...fs.readdirSync(path.join(__dirname, "data")).filter((f) => f.endsWith(".mid")).map((f) => path.join(__dirname, "data", f))];
const optionSets = [
  [[], {}],
  [["--per-track"], { perTrack: true }],
  [["--include-drums"], { includeDrums: true }],
  [["--play-drums"], { playDrums: true }],
  [["--per-track", "--include-drums"], { perTrack: true, includeDrums: true }],
  [["--quantize", "16"], { quantize: 16 }],
  [["--quantize", "24", "--play-drums"], { quantize: 24, playDrums: true }],
  [["-l", "3", "-p", "1"], { l: 3, p: 1 }],
];
let midiCount = 0;
for (const file of midiFiles) {
  const midi = MidiConv.parse(fs.readFileSync(file));
  for (const [args, opts] of optionSets) {
    let ref;
    try {
      ref = JSON.parse(execFileSync("python3", [path.join(ROOT, "midi2ima.py"), ...args, file, "-o", "-"],
                                    { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 }));
    } catch (e) { continue; }                 // option not applicable (e.g. no notes)
    const js = MidiConv.convert(midi, path.basename(file), opts);
    check(path.basename(file) + " " + args.join(" "), { parameters: js.parameters, series: js.series }, ref);
    midiCount++;
  }
}
console.log("MIDI: " + midiCount + " conversions compared with midi2ima.py");

if (failures) { console.log(failures + " mismatches"); process.exit(1); }
console.log("viewer test passed");
