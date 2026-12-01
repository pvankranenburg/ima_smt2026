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

#ifndef WEIGHTSET_H_
#define WEIGHTSET_H_

#include "MeterCollection.h"
#include <vector>

/**
 * Result of an Inner Metric Analysis.
 *
 * Metric weights are defined for the onsets of the piece only.
 * Spectral weights are defined for every point of the time grid between the
 * first and the last onset (step 1), also where there is no onset.
 *
 * All weights are raw (not normalized): sums of length^p over local meters.
 */
class WeightSet {
public:
    /** The onsets of the piece: sorted, without duplicates. */
    std::vector<int> onsets;

    /** One metric weight per element of 'onsets'. */
    std::vector<double> metricWeights;

    /** The time grid: firstOnset, firstOnset+1, ..., lastOnset. */
    std::vector<int> gridOnsets;

    /** One spectral weight per element of 'gridOnsets'. */
    std::vector<double> spectralWeights;

    /** The maximal local meters found by the analysis. */
    MeterCollection meterCollection;
};

#endif /* WEIGHTSET_H_ */
