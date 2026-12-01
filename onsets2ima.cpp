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
 * onsets2ima: compute metric weights and spectral weights (Inner Metric
 * Analysis) for series of integer onsets and write them as JSON.
 */

#include "MetroWeights_Mazzola.h"

#include <cerrno>
#include <climits>
#include <cstdlib>
#include <exception>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace {

struct Series {
    int line;                 // line number in the input file (0 = command line)
    std::vector<int> onsets;
};

void printHelp(std::ostream& out) {
    out <<
        "Usage:\n"
        "  onsets2ima [-l L] [-p P] <infile> <outfile.json>\n"
        "  onsets2ima [-l L] [-p P] -onsets onset1 onset2 ... onsetN\n"
        "\n"
        "Computes metric weights and spectral weights (Inner Metric Analysis)\n"
        "for series of integer onsets.\n"
        "\n"
        "  infile        text file with one series of onsets per line, separated\n"
        "                by spaces. Empty lines and text after '#' are ignored.\n"
        "                '-' reads from stdin.\n"
        "  outfile.json  output file ('-' writes to stdout).\n"
        "  -onsets ...   analyse the onsets given on the command line and write\n"
        "                the result to stdout. Must be the last option.\n"
        "  -l L          minimal length of a local meter, counted in periods\n"
        "                (a meter of length L has L+1 onsets). Default 2, L >= 1.\n"
        "  -p P          exponent: a local meter of length L contributes L^P.\n"
        "                Default 2, P >= 0.\n"
        "  -h            show this help.\n"
        "\n"
        "Onsets are sorted and duplicates are removed before the analysis.\n"
        "\n"
        "Output (JSON):\n"
        "  { \"parameters\": {\"l\": L, \"p\": P},\n"
        "    \"series\": [ {\n"
        "        \"line\": n,\n"
        "        \"metricWeights\":   {\"onsets\": [...], \"weights\": [...], \"rawWeights\": [...]},\n"
        "        \"spectralWeights\": {\"onsets\": [...], \"weights\": [...], \"rawWeights\": [...]}\n"
        "    }, ... ] }\n"
        "  metricWeights.onsets   are the (sorted) input onsets.\n"
        "  spectralWeights.onsets are all grid points from the first to the last onset.\n"
        "  weights are rawWeights divided by their maximum (all 0 if there are no\n"
        "  local meters).\n";
}

[[noreturn]] void fail(const std::string& message) {
    std::cerr << "onsets2ima: " << message << "\n"
              << "Run 'onsets2ima -h' for help.\n";
    std::exit(1);
}

// Parse a complete string as an int. Returns false if it is not an integer.
bool parseInt(const std::string& s, int& value) {
    if (s.empty()) return false;
    errno = 0;
    char* end = 0;
    long v = std::strtol(s.c_str(), &end, 10);
    if (*end != '\0' || errno == ERANGE || v < INT_MIN || v > INT_MAX) return false;
    value = (int)v;
    return true;
}

int parseOption(const std::string& name, int argc, const char* argv[], int& i, int minimum) {
    if (i + 1 >= argc) fail("option " + name + " needs a value");
    int value;
    if (!parseInt(argv[i + 1], value) || value < minimum) {
        std::ostringstream msg;
        msg << "value for " << name << " must be an integer >= " << minimum
            << " (got '" << argv[i + 1] << "')";
        fail(msg.str());
    }
    i++;
    return value;
}

// Read all series from a file ('-' = stdin). Stops with an error message on
// invalid input.
std::vector<Series> readSeries(const std::string& filename) {
    std::ifstream file;
    if (filename != "-") {
        file.open(filename.c_str());
        if (!file) fail("cannot open input file '" + filename + "'");
    }
    std::istream& in = (filename == "-") ? std::cin : file;

    std::vector<Series> result;
    std::string line;
    int lineNumber = 0;
    while (std::getline(in, line)) {
        lineNumber++;
        const size_t comment = line.find('#');
        if (comment != std::string::npos) line.erase(comment);

        Series s;
        s.line = lineNumber;
        std::istringstream tokens(line);
        std::string token;
        while (tokens >> token) {
            int onset;
            if (!parseInt(token, onset)) {
                std::ostringstream msg;
                msg << filename << ", line " << lineNumber << ": '" << token
                    << "' is not an integer onset";
                fail(msg.str());
            }
            s.onsets.push_back(onset);
        }
        if (!s.onsets.empty()) result.push_back(s);   // skip empty lines
    }
    return result;
}

// ---- JSON output ---------------------------------------------------------

void writeArray(std::ostream& out, const std::vector<int>& values) {
    out << "[";
    for (size_t i = 0; i < values.size(); i++) out << (i ? ", " : "") << values[i];
    out << "]";
}

void writeArray(std::ostream& out, const std::vector<double>& values, int precision) {
    std::ostringstream s;
    s.precision(precision);
    s << "[";
    for (size_t i = 0; i < values.size(); i++) s << (i ? ", " : "") << values[i];
    s << "]";
    out << s.str();
}

std::vector<double> normalize(const std::vector<double>& weights) {
    double maxWeight = 0.0;
    for (size_t i = 0; i < weights.size(); i++)
        if (weights[i] > maxWeight) maxWeight = weights[i];
    std::vector<double> result(weights.size(), 0.0);
    if (maxWeight > 0.0)
        for (size_t i = 0; i < weights.size(); i++) result[i] = weights[i] / maxWeight;
    return result;
}

void writeWeights(std::ostream& out, const char* name, const std::vector<int>& onsets,
                  const std::vector<double>& rawWeights, bool last) {
    out << "      \"" << name << "\": {\n";
    out << "        \"onsets\": ";      writeArray(out, onsets);                    out << ",\n";
    out << "        \"weights\": ";     writeArray(out, normalize(rawWeights), 6);  out << ",\n";
    out << "        \"rawWeights\": ";  writeArray(out, rawWeights, 17);            out << "\n";
    out << "      }" << (last ? "" : ",") << "\n";
}

void writeJSON(std::ostream& out, const std::vector<Series>& series,
               const MetroWeights_Mazzola& ima) {
    out << "{\n";
    out << "  \"parameters\": {\"l\": " << ima.minLength << ", \"p\": " << ima.p << "},\n";
    out << "  \"series\": [\n";
    for (size_t i = 0; i < series.size(); i++) {
        const WeightSet w = ima.getWeights(series[i].onsets);
        out << "    {\n";
        if (series[i].line > 0) out << "      \"line\": " << series[i].line << ",\n";
        writeWeights(out, "metricWeights", w.onsets, w.metricWeights, false);
        writeWeights(out, "spectralWeights", w.gridOnsets, w.spectralWeights, true);
        out << "    }" << (i + 1 < series.size() ? "," : "") << "\n";
    }
    out << "  ]\n";
    out << "}\n";
}

} // namespace

int main(int argc, const char* argv[]) {
    int minLength = 2;
    int p = 2;
    bool fromCommandLine = false;
    std::vector<std::string> positional;
    Series commandLineSeries;
    commandLineSeries.line = 0;

    if (argc == 1) {
        printHelp(std::cout);
        return 0;
    }

    for (int i = 1; i < argc; i++) {
        const std::string arg = argv[i];
        if (arg == "-h" || arg == "--help") {
            printHelp(std::cout);
            return 0;
        } else if (arg == "-l") {
            minLength = parseOption("-l", argc, argv, i, 1);
        } else if (arg == "-p") {
            p = parseOption("-p", argc, argv, i, 0);
        } else if (arg == "-onsets") {
            fromCommandLine = true;
            for (i = i + 1; i < argc; i++) {
                int onset;
                if (!parseInt(argv[i], onset))
                    fail(std::string("'") + argv[i] + "' is not an integer onset");
                commandLineSeries.onsets.push_back(onset);
            }
            if (commandLineSeries.onsets.empty()) fail("-onsets needs at least one onset");
        } else if (arg.size() > 1 && arg[0] == '-') {
            fail("unknown option '" + arg + "'");
        } else {
            positional.push_back(arg);
        }
    }

    try {
        const MetroWeights_Mazzola ima(minLength, p);

        if (fromCommandLine) {
            if (!positional.empty()) fail("do not combine -onsets with input/output files");
            writeJSON(std::cout, std::vector<Series>(1, commandLineSeries), ima);
            return 0;
        }

        if (positional.size() != 2) fail("expected an input file and an output file");
        // Read and check all input before creating the output file.
        const std::vector<Series> series = readSeries(positional[0]);

        if (positional[1] == "-") {
            writeJSON(std::cout, series, ima);
        } else {
            std::ofstream out(positional[1].c_str());
            if (!out) fail("cannot open output file '" + positional[1] + "'");
            writeJSON(out, series, ima);
            out.close();
            if (!out) fail("error while writing '" + positional[1] + "'");
        }
    } catch (const std::bad_alloc&) {
        fail("out of memory (the time span between first and last onset is too large)");
    } catch (const std::exception& e) {
        fail(e.what());
    }
    return 0;
}
