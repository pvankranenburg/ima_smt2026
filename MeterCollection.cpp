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

#include "MeterCollection.h"
#include <iostream>

int MeterCollection::size() const {
    int n = 0;
    for (size_t p = 0; p < meters.size(); p++) n += (int)meters[p].size();
    return n;
}

void MeterCollection::printAll() const {
    for (size_t p = 0; p < meters.size(); p++) {
        if (meters[p].empty()) continue;
        std::cout << "meters (period=" << p << "): ";
        for (size_t j = 0; j < meters[p].size(); j++)
            std::cout << meters[p][j].toString() << " ";
        std::cout << std::endl;
    }
}
