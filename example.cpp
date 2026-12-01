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
 * Minimal example of using the IMACPP library from your own C++ code.
 * Build with:  make example     Run with:  ./example
 */

#include "MetroWeights_Mazzola.h"
#include <iostream>
#include <vector>

int main() {
    // Onsets in grid units (e.g. sixteenth notes): 0 2 4 6 7 8
    int values[] = {0, 2, 4, 6, 7, 8};
    std::vector<int> onsets(values, values + sizeof(values) / sizeof(values[0]));

    // l = 2 (local meters span at least 2 periods), p = 2 (weight = length^2)
    MetroWeights_Mazzola ima(2, 2);
    WeightSet result = ima.getWeights(onsets);

    std::cout << "Maximal local meters:" << std::endl;
    result.meterCollection.printAll();

    std::cout << std::endl << "Metric weights (onset: weight):" << std::endl;
    for (size_t i = 0; i < result.onsets.size(); i++)
        std::cout << "  " << result.onsets[i] << ": " << result.metricWeights[i] << std::endl;

    std::cout << std::endl << "Spectral weights (grid point: weight):" << std::endl;
    for (size_t i = 0; i < result.gridOnsets.size(); i++)
        std::cout << "  " << result.gridOnsets[i] << ": " << result.spectralWeights[i] << std::endl;

    return 0;
}
