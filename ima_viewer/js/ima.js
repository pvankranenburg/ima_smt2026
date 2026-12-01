/*
 * ima.js - Inner Metric Analysis in JavaScript.
 *
 * A port of MetroWeights_Mazzola.cpp (the C++ implementation is the
 * reference; 'make test-viewer' checks that both give identical results).
 * See the comment at the top of MetroWeights_Mazzola.cpp for an explanation
 * of the algorithm.
 *
 * Part of IMACPP, GNU General Public License v3 or later.
 */
(function (root) {
  "use strict";

  // Smallest-prime-factor table for 0..n.
  function smallestPrimeFactors(n) {
    const spf = new Int32Array(Math.max(n + 1, 2));
    for (let i = 2; i <= n; i++) {
      if (spf[i] === 0) for (let j = i; j <= n; j += i) if (spf[j] === 0) spf[j] = i;
    }
    return spf;
  }

  function distinctPrimeFactors(x, spf) {
    const primes = [];
    while (x > 1) {
      const q = spf[x];
      primes.push(q);
      while (x % q === 0) x /= q;
    }
    return primes;
  }

  function power(base, exp) {
    let r = 1.0;
    for (let i = 0; i < exp; i++) r *= base;
    return r;
  }

  // Walking check of step 3 (see MetroWeights_Mazzola.cpp).
  function containedByWalking(x, period, L, primes, isOnset, work) {
    for (let k = 0; k < primes.length; k++) {
      const q = primes[k], step = period / q;
      let all = true, j = 1;
      for (; j <= L * q && all; j++)
        if (j % q !== 0 && !isOnset[x + j * step]) all = false;
      work.n += j;
      if (all) return true;
    }
    return false;
  }

  // Run table for step 3.
  function computeRuns(step, t, isOnset, runs) {
    const T = isOnset.length - 1;
    for (let i = t.length - 1; i >= 0; i--) {
      const y = t[i], next = y + step;
      runs[y] = (next <= T && isOnset[next]) ? runs[next] + 1 : 0;
    }
  }

  /**
   * Inner Metric Analysis of integer onsets.
   * Returns {onsets, metricWeights, gridOnsets, spectralWeights, meters}
   * with raw (not normalized) weights; onsets sorted, without duplicates.
   * meters: list of [period, onset, length] (the maximal local meters).
   */
  function getWeights(onsetsIn, minLength = 2, p = 2) {
    if (!(minLength >= 1)) throw new Error("l (minimal length) must be >= 1");
    if (!(p >= 0)) throw new Error("p (exponent) must be >= 0");
    for (const o of onsetsIn) if (!Number.isInteger(o)) throw new Error("onsets must be integers");
    const onsets = Array.from(new Set(onsetsIn)).sort((a, b) => a - b);
    const result = { onsets, metricWeights: [], gridOnsets: [], spectralWeights: [], meters: [] };
    if (onsets.length === 0) return result;

    const first = onsets[0], T = onsets[onsets.length - 1] - first, N = onsets.length;
    const t = new Int32Array(N), isOnset = new Uint8Array(T + 1);
    for (let i = 0; i < N; i++) { t[i] = onsets[i] - first; isOnset[t[i]] = 1; }

    const maxPeriod = Math.floor(T / minLength);
    const spf = smallestPrimeFactors(maxPeriod);
    const metricGrid = new Float64Array(T + 1), spectral = new Float64Array(T + 1);
    const phaseWeight = new Float64Array(maxPeriod + 1);
    const usedPhases = [];
    const runTables = [];
    const walkBudget = 4 * N + 64;

    for (let period = 1; period <= maxPeriod; period++) {
      const primes = distinctPrimeFactors(period, spf);
      const work = { n: 0 };
      let useRunTables = false;

      for (let i = 0; i < N; i++) {
        const x = t[i];
        if (x >= period && isOnset[x - period]) continue;          // not the start
        let L = 0;
        for (let y = x + period; y <= T && isOnset[y]; y += period) L++;
        if (L < minLength) continue;                                 // too short

        let contained;
        if (!useRunTables) {
          contained = containedByWalking(x, period, L, primes, isOnset, work);
          if (work.n > walkBudget) {
            for (let k = 0; k < primes.length; k++) {
              if (!runTables[k]) runTables[k] = new Int32Array(T + 1);
              computeRuns(period / primes[k], t, isOnset, runTables[k]);
            }
            useRunTables = true;
          }
        } else {
          contained = false;
          for (let k = 0; k < primes.length && !contained; k++)
            contained = runTables[k][x] >= L * primes[k];
        }
        if (contained) continue;                                     // not maximal

        const w = power(L, p);
        result.meters.push([period, x + first, L]);
        for (let j = 0; j <= L; j++) metricGrid[x + j * period] += w;
        const phase = x % period;
        if (phaseWeight[phase] === 0) usedPhases.push(phase);
        phaseWeight[phase] += w;
      }

      for (const phase of usedPhases) {
        for (let y = phase; y <= T; y += period) spectral[y] += phaseWeight[phase];
        phaseWeight[phase] = 0;
      }
      usedPhases.length = 0;
    }

    result.metricWeights = Array.from(t, (x) => metricGrid[x]);
    result.gridOnsets = Array.from({ length: T + 1 }, (_, y) => first + y);
    result.spectralWeights = Array.from(spectral);
    return result;
  }

  // x (>= 0) rounded to 'digits' significant digits like C's printf("%g"):
  // exact halves are rounded to even (toPrecision would round them up).
  function roundSignificant(x, digits) {
    if (x === 0) return 0;
    const decimals = digits - 1 - Math.floor(Math.log10(x));
    if (decimals >= 0 && decimals <= 20) {
      const m = Math.pow(10, decimals), y = x * m, fl = Math.floor(y);
      // a real (exactly representable) tie needs 5^decimals to divide 2*fl+1
      if (y - fl === 0.5 && (2 * fl + 1) % Math.pow(5, decimals) === 0 && (fl + 0.5) / m === x)
        return (fl % 2 === 0 ? fl : fl + 1) / m;
    }
    return Number(x.toPrecision(digits));
  }

  // Raw weights divided by their maximum, with 6 significant digits (as onsets2ima).
  function normalize(raw) {
    let m = 0;
    for (const v of raw) if (v > m) m = v;
    return raw.map((v) => (m > 0 ? roundSignificant(v / m, 6) : 0));
  }

  // The "metricWeights" / "spectralWeights" objects of the onsets2ima JSON output.
  function analyse(onsets, minLength = 2, p = 2) {
    const w = getWeights(onsets, minLength, p);
    return {
      metricWeights: { onsets: w.onsets, weights: normalize(w.metricWeights), rawWeights: w.metricWeights },
      spectralWeights: { onsets: w.gridOnsets, weights: normalize(w.spectralWeights), rawWeights: w.spectralWeights },
    };
  }

  // JSON text with arrays of numbers and small objects on one line (as midi2ima.py).
  function toJSON(value, indent = 0) {
    const pad = "  ".repeat(indent);
    const scalar = (v) => v === null || typeof v !== "object";
    if (Array.isArray(value)) {
      if (value.every(scalar) || value.every((v) => Array.isArray(v) && v.every(scalar)))
        return "[" + value.map((v) => (Array.isArray(v) ? "[" + v.map((x) => JSON.stringify(x)).join(", ") + "]" : JSON.stringify(v))).join(", ") + "]";
      return "[\n" + value.map((v) => pad + "  " + toJSON(v, indent + 1)).join(",\n") + "\n" + pad + "]";
    }
    if (value && typeof value === "object") {
      const keys = Object.keys(value);
      if (!keys.length) return "{}";
      if (keys.every((k) => scalar(value[k])))
        return "{" + keys.map((k) => JSON.stringify(k) + ": " + JSON.stringify(value[k])).join(", ") + "}";
      return "{\n" + keys.map((k) => pad + "  " + JSON.stringify(k) + ": " + toJSON(value[k], indent + 1)).join(",\n") + "\n" + pad + "}";
    }
    return JSON.stringify(value);
  }

  const IMA = { getWeights, normalize, analyse, toJSON };
  if (typeof module !== "undefined" && module.exports) module.exports = IMA;
  else root.IMA = IMA;
})(this);
