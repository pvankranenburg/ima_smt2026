/*
Copyright 2011 Chris Dyer
Ported from java to c++ by Peter van Kranenburg (peter.van.kranenburg@meertens.knaw.nl)

This file is part of IMACPP.

IMACPP is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

IMACPP is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with IMACPP.  If not, see <http://www.gnu.org/licenses/>.
*/

/*
 * Algorithm overview
 * ------------------
 * Onsets are shifted so that the first onset is at time 0 and the last at T.
 * For every period d = 1 .. T/l:
 *
 *   1. Onset x starts a local meter of period d if there is no onset at x-d
 *      (otherwise the meter could be extended to the left).
 *
 *   2. Its length L is the number of steps of size d, starting at x, that
 *      land on onsets. It is a local meter if L >= l. (Each onset is visited
 *      at most once per period, so steps 1 and 2 cost O(N) per period.)
 *
 *   3. That local meter is MAXIMAL unless it is contained in a local meter
 *      with a smaller period e that divides d. It suffices to check
 *      e = d/q for every prime q dividing d: the meter is contained in such
 *      a meter exactly when the onsets x, x+e, x+2e, ..., x+L*d are all
 *      present. Two ways to check this give the same answer:
 *        - walking: step through x+e, x+2e, ... and stop at the first missing
 *          onset. Usually very fast, but slow for very regular onset patterns
 *          (long walks for many candidates).
 *        - run table: runs_e[y] = number of consecutive steps of size e from
 *          onset y that land on onsets, computed for all onsets in O(N); then
 *          the check is runs_e[x] >= L*q, in O(1).
 *      We walk first and switch to run tables for the rest of the period once
 *      walking has cost more than a few times N steps.
 *
 *   4. A maximal local meter of length L adds L^p to
 *        - the metric weight of each of its own onsets, and
 *        - the spectral weight of every grid point y in [0, T] with
 *          y = x (mod d), i.e. the meter extended over the whole piece.
 *      Spectral contributions are first summed per phase (x mod d) and then
 *      spread over the grid once per phase.
 *
 * Cost: at most O(T/l * N * w) to find the meters (N = number of onsets, w =
 * number of distinct prime factors of a period, at most 9), plus the work to
 * spread their weights, which is at most O(T^2/l). The original
 * implementation searched all stored meters for every candidate: O(T^3).
 */

#include "MetroWeights_Mazzola.h"
#include "MeterCollection.h"
#include "MetroMath.h"

#include <algorithm>
#include <climits>
#include <stdexcept>
#include <vector>

namespace {

// Walking check of step 3: is the local meter (x, period, L) contained in a
// local meter with period period/q, for some prime q dividing period? That is
// the case exactly when all points x + j*(period/q), j = 0 .. L*q, are onsets.
// Points with j a multiple of q belong to the meter itself and are skipped.
// The number of steps taken is added to 'work'.
bool containedByWalking(int x, int period, int L, const std::vector<int>& primes,
                        const std::vector<char>& isOnset, long long& work) {
    for (size_t k = 0; k < primes.size(); k++) {
        const int q = primes[k];
        const int step = period / q;
        bool all = true;
        int j = 1;
        for (; j <= L * q && all; j++)
            if (j % q != 0 && !isOnset[x + j * step]) all = false;
        work += j;
        if (all) return true;
    }
    return false;
}

// Run table for step 3: runs[y] = number of consecutive steps of size 'step',
// starting at onset y, that land on onsets. Computed right-to-left in O(N);
// only entries at onset positions are written and read.
void computeRuns(int step, const std::vector<int>& t,
                 const std::vector<char>& isOnset, std::vector<int>& runs) {
    const int T = (int)isOnset.size() - 1;
    for (int i = (int)t.size() - 1; i >= 0; i--) {
        const int y = t[i];
        const long long next = (long long)y + step;
        runs[y] = (next <= T && isOnset[next]) ? runs[next] + 1 : 0;
    }
}

} // namespace

WeightSet MetroWeights_Mazzola::getWeights(std::vector<int> onsets) const {
    if (minLength < 1) throw std::invalid_argument("l (minimal length) must be >= 1");
    if (p < 0)         throw std::invalid_argument("p (exponent) must be >= 0");

    std::sort(onsets.begin(), onsets.end());
    onsets.erase(std::unique(onsets.begin(), onsets.end()), onsets.end());

    WeightSet result;
    result.onsets = onsets;
    if (onsets.empty()) return result;

    const int first = onsets.front();
    const long long span = (long long)onsets.back() - first;
    if (span >= INT_MAX) throw std::length_error("onsets span too large a time range");
    const int T = (int)span;
    const int N = (int)onsets.size();

    // Shifted onsets and a lookup table: isOnset[x] for x in [0, T].
    std::vector<int> t(N);
    std::vector<char> isOnset(T + 1, 0);
    for (int i = 0; i < N; i++) {
        t[i] = onsets[i] - first;
        isOnset[t[i]] = 1;
    }

    // A local meter of period d and length >= l needs d*l <= T.
    const int maxPeriod = T / minLength;
    const std::vector<int> spf = MetroMath::smallestPrimeFactors(maxPeriod);

    std::vector<double> metricGrid(T + 1, 0.0);  // metric weight per grid point
    std::vector<double> spectral(T + 1, 0.0);    // spectral weight per grid point
    MeterCollection meters(maxPeriod);

    std::vector<double> phaseWeight(maxPeriod + 1, 0.0);
    std::vector<int> usedPhases;
    std::vector< std::vector<int> > runTables;   // one per prime factor
    const long long walkBudget = 4LL * N + 64;

    for (int period = 1; period <= maxPeriod; period++) {
        const std::vector<int> primes = MetroMath::distinctPrimeFactors(period, spf);
        long long walkWork = 0;
        bool useRunTables = false;

        for (int i = 0; i < N; i++) {
            const int x = t[i];
            if (x >= period && isOnset[x - period]) continue;  // not the start

            // Length: how far can we step to the right?
            int L = 0;
            for (long long y = (long long)x + period; y <= T && isOnset[y]; y += period) L++;
            if (L < minLength) continue;                       // too short

            bool contained;
            if (!useRunTables) {
                contained = containedByWalking(x, period, L, primes, isOnset, walkWork);
                if (walkWork > walkBudget) {         // switch strategy (see step 3)
                    if (runTables.size() < primes.size()) runTables.resize(primes.size());
                    for (size_t k = 0; k < primes.size(); k++) {
                        if (runTables[k].empty()) runTables[k].assign(T + 1, 0);
                        computeRuns(period / primes[k], t, isOnset, runTables[k]);
                    }
                    useRunTables = true;
                }
            } else {
                contained = false;
                for (size_t k = 0; k < primes.size() && !contained; k++)
                    contained = runTables[k][x] >= L * primes[k];
            }
            if (contained) continue;                           // not maximal

            // (x, period, L) is a maximal local meter.
            const double w = MetroMath::power(L, p);
            meters.add(period, x + first, L, w);
            for (int j = 0; j <= L; j++) metricGrid[x + j * period] += w;

            const int phase = x % period;
            if (phaseWeight[phase] == 0.0) usedPhases.push_back(phase);
            phaseWeight[phase] += w;
        }

        // Spread the spectral contributions of this period over the grid.
        for (size_t k = 0; k < usedPhases.size(); k++) {
            const int phase = usedPhases[k];
            for (int y = phase; y <= T; y += period) spectral[y] += phaseWeight[phase];
            phaseWeight[phase] = 0.0;
        }
        usedPhases.clear();
    }

    result.metricWeights.resize(N);
    for (int i = 0; i < N; i++) result.metricWeights[i] = metricGrid[t[i]];

    result.gridOnsets.resize(T + 1);
    for (int y = 0; y <= T; y++) result.gridOnsets[y] = first + y;
    result.spectralWeights = spectral;

    result.meterCollection = meters;
    return result;
}
