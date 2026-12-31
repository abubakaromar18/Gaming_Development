#include "core/TerrainGen.hpp"

#include <cmath>
#include <numbers>
#include <stdexcept>
#include <string>
#include <vector>

#include "core/Islands.hpp"

namespace terrain {

namespace {

void require(bool ok, const char* message) {
    if (!ok) throw std::invalid_argument(std::string("GenParams: ") + message);
}

// One octave of 1D value noise: random values on a lattice, smoothly
// interpolated. Summing octaves of halving wavelength and amplitude gives
// broad hills with smaller bumps on them (fractal Brownian motion).
class ValueNoise1D {
public:
    ValueNoise1D(float wavelength, int width, Rng& rng) : wavelength_(wavelength) {
        const int points = static_cast<int>(static_cast<float>(width) / wavelength) + 3;
        values_.reserve(static_cast<std::size_t>(points));
        for (int i = 0; i < points; ++i) values_.push_back(rng.uniform(-1.0f, 1.0f));
    }

    float sample(float x) const {
        const float u = x / wavelength_;
        const auto i = static_cast<std::size_t>(u);
        const float f = u - std::floor(u);
        const float s = f * f * (3.0f - 2.0f * f);  // smoothstep: no kinks at lattice points
        return values_[i] + (values_[i + 1] - values_[i]) * s;
    }

private:
    float wavelength_;
    std::vector<float> values_;
};

} // namespace

void GenParams::validate() const {
    require(width >= 16 && width <= TerrainMask::kMaxDimension, "width must be 16..16384");
    require(height >= 16 && height <= TerrainMask::kMaxDimension, "height must be 16..16384");
    require(groundLevel > 0.0f && groundLevel < 1.0f, "groundLevel must be in (0, 1)");
    require(hillAmplitude >= 0.0f && hillAmplitude < 1.0f, "hillAmplitude must be in [0, 1)");
    require(baseWavelength >= 4.0f, "baseWavelength must be >= 4");
    require(octaves >= 1 && octaves <= 8, "octaves must be 1..8");
    require(caveCount >= 0, "caveCount must be >= 0");
    require(caveLength >= 1, "caveLength must be >= 1");
    require(caveRadiusMin > 0.0f && caveRadiusMax >= caveRadiusMin, "need 0 < caveRadiusMin <= caveRadiusMax");
    require(bedrockDepth >= 1 && bedrockDepth < height / 2, "bedrockDepth must be 1..height/2");
}

TerrainMask generateTerrain(const GenParams& params, Rng& rng, int dirtyMargin) {
    params.validate();
    const int w = params.width;
    const int h = params.height;
    const float hf = static_cast<float>(h);
    TerrainMask mask(w, h, dirtyMargin);

    std::vector<ValueNoise1D> octaves;
    float wavelength = params.baseWavelength;
    for (int o = 0; o < params.octaves; ++o) {
        octaves.emplace_back(std::max(wavelength, 2.0f), w, rng);
        wavelength *= 0.5f;
    }
    ValueNoise1D bedrockNoise(24.0f, w, rng);

    const float taperWidth = 0.08f * static_cast<float>(w);
    for (int x = 0; x < w; ++x) {
        const float fx = static_cast<float>(x) + 0.5f;
        float offset = 0.0f;
        float amplitude = params.hillAmplitude * hf * 0.5f;
        for (const ValueNoise1D& n : octaves) {
            offset += n.sample(fx) * amplitude;
            amplitude *= 0.5f;
        }
        float surface = params.groundLevel * hf - offset;
        // Slope the coast down towards the left and right edges, so the map
        // is an island and there is somewhere to fall into the sea.
        const float edge = std::min(fx, static_cast<float>(w) - fx) / taperWidth;
        if (edge < 1.0f) surface += (1.0f - edge) * (1.0f - edge) * 0.4f * hf;

        const int top = std::clamp(static_cast<int>(surface), 1, h);
        for (int y = top; y < h; ++y) mask.setSolid(x, y, true);

        const float rockTop = static_cast<float>(h - params.bedrockDepth) + bedrockNoise.sample(fx) * 2.5f;
        for (int y = std::clamp(static_cast<int>(rockTop), 0, h - 1); y < h; ++y) mask.setFixed(x, y);
    }

    // Caves: a random walk with slowly turning heading, carving a circle per
    // step. They start below the shallowest surface so they stay underground
    // at the entrance, though they may break through a hillside.
    for (int c = 0; c < params.caveCount; ++c) {
        Vec2 p{rng.uniform(0.15f, 0.85f) * static_cast<float>(w),
               rng.uniform(params.groundLevel + 0.08f, 0.88f) * hf};
        float heading = rng.uniform(0.0f, 2.0f * std::numbers::pi_v<float>);
        float radius = rng.uniform(params.caveRadiusMin, params.caveRadiusMax);
        for (int s = 0; s < params.caveLength; ++s) {
            mask.carveCircle(p, radius);
            heading += rng.uniform(-0.45f, 0.45f);
            radius = std::clamp(radius + rng.uniform(-1.0f, 1.0f), params.caveRadiusMin, params.caveRadiusMax);
            p += Vec2{std::cos(heading), std::sin(heading) * 0.6f} * (radius * 0.5f);
        }
    }

    IslandFinder finder;
    removeIslands(mask, finder.findAllFloating(mask));
    mask.takeDirtyRegions();
    mask.markAllDirty();
    return mask;
}

} // namespace terrain
