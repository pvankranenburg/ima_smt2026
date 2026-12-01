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

#ifndef METRUM_H_
#define METRUM_H_

#include <string>
#include <vector>

/**
 * A local meter: the equally spaced onsets
 *
 *     onset, onset + period, onset + 2*period, ..., onset + length*period
 *
 * Note that 'length' counts the number of steps (periods), so a local meter
 * of length l consists of l+1 onsets.
 */
class Metrum {
public:
    int period;
    int onset;          // first onset of the local meter
    int length;         // number of periods spanned
    double meterWeight; // contribution of this local meter: length^p
    int phase;          // onset modulo period

    Metrum(int period, int onset, int length, double meterWeight)
        : period(period), onset(onset), length(length),
          meterWeight(meterWeight), phase(((onset % period) + period) % period) {}

    /** All onsets of this local meter. */
    std::vector<int> getOnsets() const;

    /** Human readable description, e.g. "(o=0, period=2, phase=0, l=4)". */
    std::string toString() const;
};

#endif /* METRUM_H_ */
