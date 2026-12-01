# IMACPP - Inner Metric Analysis
#
#   make          build the library and the onsets2ima tool
#   make example  build the example program (example.cpp)
#   make test     build and check onsets2ima and midi2ima.py against the reference output
#   make test-viewer  check the JavaScript port in ima_viewer/js against onsets2ima
#                 and midi2ima.py (needs Node.js)
#   make clean    remove all build products
#
# Use another compiler with e.g.:  make CXX=clang++

CXXFLAGS ?= -std=c++11 -O2 -Wall -Wextra

LIB_OBJS = Metrum.o MeterCollection.o MetroWeights_Mazzola.o

.DEFAULT_GOAL := all
.PHONY: all test test-viewer clean

all: onsets2ima

libIMACPP.a: $(LIB_OBJS)
	$(AR) rcs $@ $^

Metrum.o: Metrum.cpp Metrum.h
MeterCollection.o: MeterCollection.cpp MeterCollection.h Metrum.h
MetroWeights_Mazzola.o: MetroWeights_Mazzola.cpp MetroWeights_Mazzola.h WeightSet.h \
                        MeterCollection.h Metrum.h MetroMath.h

%.o: %.cpp
	$(CXX) $(CXXFLAGS) -c -o $@ $<

onsets2ima: onsets2ima.cpp MetroWeights_Mazzola.h WeightSet.h MeterCollection.h Metrum.h libIMACPP.a
	$(CXX) $(CXXFLAGS) -o $@ onsets2ima.cpp -L. -lIMACPP

example: example.cpp MetroWeights_Mazzola.h WeightSet.h MeterCollection.h Metrum.h libIMACPP.a
	$(CXX) $(CXXFLAGS) -o $@ example.cpp -L. -lIMACPP

test: onsets2ima
	./onsets2ima examples/onsets.txt test_output.json
	diff test_output.json examples/onsets.json && rm -f test_output.json && echo "onsets2ima test passed"
	python3 midi2ima.py examples/example.mid -o test_output.json
	diff test_output.json examples/example.json && rm -f test_output.json && echo "midi2ima.py test passed"

test-viewer: onsets2ima
	node tests/viewer_parity.js

clean:
	rm -f *.o libIMACPP.a onsets2ima example test_output.json
