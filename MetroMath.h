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

#ifndef METROMATH_H_
#define METROMATH_H_

#include <vector>

/**
 * Small number-theory helpers used by the analysis.
 */
namespace MetroMath {

    /**
     * Smallest-prime-factor table for 0..n (spf[k] = smallest prime dividing k,
     * spf[0] = spf[1] = 0). Built with a simple sieve in O(n log log n).
     */
    inline std::vector<int> smallestPrimeFactors(int n) {
        std::vector<int> spf(n + 1 > 2 ? n + 1 : 2, 0);
        for (int i = 2; i <= n; i++) {
            if (spf[i] == 0) {                       // i is prime
                for (long long j = i; j <= n; j += i)
                    if (spf[j] == 0) spf[j] = i;
            }
        }
        return spf;
    }

    /**
     * The distinct prime factors of x (x >= 1), given a smallest-prime-factor
     * table that covers x.
     */
    inline std::vector<int> distinctPrimeFactors(int x, const std::vector<int>& spf) {
        std::vector<int> primes;
        while (x > 1) {
            int q = spf[x];
            primes.push_back(q);
            while (x % q == 0) x /= q;
        }
        return primes;
    }

    /**
     * Integer power base^exp as a double (exp >= 0; base^0 = 1).
     */
    inline double power(int base, int exp) {
        double result = 1.0;
        for (int i = 0; i < exp; i++) result *= base;
        return result;
    }
}

#endif /* METROMATH_H_ */
