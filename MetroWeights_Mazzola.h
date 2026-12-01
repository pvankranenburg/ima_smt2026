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

#ifndef METROWEIGHTS_MAZZOLA_H_
#define METROWEIGHTS_MAZZOLA_H_

#include "WeightSet.h"
#include <vector>

/**
 * Inner Metric Analysis (Nestke & Noll 2001; weights after Mazzola).
 *
 * Parameters:
 *   minLength (l) : a local meter must span at least l periods
 *                   (i.e. contain at least l+1 onsets). Must be >= 1.
 *   p             : each maximal local meter of length L contributes L^p.
 *                   Must be >= 0 (p = 0 simply counts local meters).
 */
class MetroWeights_Mazzola {
public:
    explicit MetroWeights_Mazzola(int minLength = 2, int p = 2)
        : minLength(minLength), p(p) {}

    int minLength;
    int p;

    /**
     * Compute metric weights and spectral weights for a series of integer
     * onsets. The onsets are sorted and duplicates are removed first; negative
     * onsets are allowed. Throws std::invalid_argument if minLength < 1 or
     * p < 0.
     */
    WeightSet getWeights(std::vector<int> onsets) const;
};

#endif /* METROWEIGHTS_MAZZOLA_H_ */
