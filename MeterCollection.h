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

#ifndef METERCOLLECTION_H_
#define METERCOLLECTION_H_

#include "Metrum.h"
#include <vector>

/**
 * The set of maximal local meters found by the analysis, grouped by period.
 * meters[p] holds all maximal local meters with period p.
 */
class MeterCollection {
public:
    std::vector< std::vector<Metrum> > meters;

    /** Create an empty collection for periods 0..maxPeriod. */
    explicit MeterCollection(int maxPeriod = 0) : meters(maxPeriod + 1) {}

    /** Add local meter (period, onset, length) with the given weight. */
    void add(int period, int onset, int length, double meterWeight) {
        meters[period].push_back(Metrum(period, onset, length, meterWeight));
    }

    /** Number of maximal local meters with period p. */
    int count(int p) const { return (int)meters[p].size(); }

    /** Total number of maximal local meters. */
    int size() const;

    /** Print all local meters to stdout, one line per period. */
    void printAll() const;
};

#endif /* METERCOLLECTION_H_ */
