#pragma once

#include "core/Rng.hpp"
#include "core/TerrainMask.hpp"

namespace terrain {

struct GenParams {
    int width = 640;
    int height = 360;
    float groundLevel = 0.55f;     // average surface height, as a fraction from the top
    float hillAmplitude = 0.22f;   // peak hill height, as a fraction of the map height
    float baseWavelength = 260.0f; // pixels between the largest hills
    int octaves = 4;               // each octave halves the wavelength and amplitude
    int caveCount = 6;
    int caveLength = 45;           // random-walk steps per cave
    float caveRadiusMin = 5.0f;
    float caveRadiusMax = 12.0f;
    int bedrockDepth = 8;          // indestructible rows at the bottom (wavy top)

    // Throws std::invalid_argument naming the first bad field.
    void validate() const;
};

// Builds a Worms-style island: fractal value-noise hills over a bedrock floor,
// tunnelled by random-walk caves. Ground the caves cut loose is removed, so
// the generated map starts with every pixel anchored. Same params + same RNG
// state give the same map, bit for bit.
TerrainMask generateTerrain(const GenParams& params, Rng& rng, int dirtyMargin = 0);

} // namespace terrain
