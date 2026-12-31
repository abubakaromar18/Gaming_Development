#include "core/Physics.hpp"

#include <algorithm>
#include <cmath>

#include "core/Collision.hpp"

namespace terrain {

namespace {

constexpr int kMaxSubsteps = 4096;   // guards against absurd velocities
constexpr float kPushStep = 0.25f;   // pixels per push-out iteration

} // namespace

Contact stepBallistic(Body& body, const TerrainMask& mask, float dt, Vec2 accel, const BallisticParams& params) {
    body.vel += accel * dt;
    const Vec2 move = body.vel * dt;
    const float maxSub = std::min(0.5f, std::max(body.radius, 1.0f) * 0.25f);
    const int n = std::clamp(static_cast<int>(std::ceil(length(move) / maxSub)), 1, kMaxSubsteps);
    const Vec2 step = move * (1.0f / static_cast<float>(n));

    for (int i = 0; i < n; ++i) {
        const Vec2 previous = body.pos;
        body.pos += step;
        if (!circleOverlaps(mask, body.pos, body.radius)) continue;

        Vec2 normal = surfaceNormal(mask, body.pos, body.radius + 1.5f);
        if (lengthSq(normal) == 0.0f) normal = normalized(-body.vel);
        if (lengthSq(normal) == 0.0f) normal = {0.0f, -1.0f};

        if (!circleOverlaps(mask, previous, body.radius)) {
            // The usual case: the last sub-step was clear, so stop there.
            body.pos = previous;
        } else {
            // Started this step buried (the terrain changed under the body):
            // walk out along the normal.
            const int maxPush = static_cast<int>(std::ceil(body.radius * 2.0f / kPushStep)) + 8;
            for (int k = 0; k < maxPush && circleOverlaps(mask, body.pos, body.radius); ++k) {
                body.pos += normal * kPushStep;
            }
        }

        Contact contact{true, normal, 0.0f};
        const float vn = dot(body.vel, normal);
        if (vn < 0.0f) {
            contact.impactSpeed = -vn;
            const Vec2 normalPart = normal * vn;
            const Vec2 tangentPart = body.vel - normalPart;
            body.vel = tangentPart * (1.0f - params.friction) - normalPart * params.restitution;
        }
        return contact;
    }
    return {};
}

void stepWalking(Body& body, const TerrainMask& mask, float dt, int moveDir, const WalkParams& params) {
    moveDir = std::clamp(moveDir, -1, 1);
    if (moveDir == 0) {
        body.walkRemainder = 0.0f;
    } else {
        body.walkRemainder += static_cast<float>(moveDir) * params.speed * dt;
        const int steps = static_cast<int>(std::trunc(body.walkRemainder));
        body.walkRemainder -= static_cast<float>(steps);
        for (int s = 0; s < std::abs(steps); ++s) {
            bool moved = false;
            for (int up = 0; up <= params.maxStepUp; ++up) {
                const Vec2 candidate = body.pos + Vec2{static_cast<float>(moveDir), static_cast<float>(-up)};
                if (!circleOverlaps(mask, candidate, body.radius)) {
                    body.pos = candidate;
                    moved = true;
                    break;
                }
            }
            if (!moved) {  // a wall taller than a step
                body.walkRemainder = 0.0f;
                break;
            }
        }
    }

    body.vel = {static_cast<float>(moveDir) * params.speed, 0.0f};
    if (circleOverlaps(mask, body.pos + Vec2{0.0f, 1.0f}, body.radius)) return;  // still standing

    // Follow the slope down, or leave the ground.
    for (int d = 1; d <= params.maxStepDown; ++d) {
        if (circleOverlaps(mask, body.pos + Vec2{0.0f, static_cast<float>(d + 1)}, body.radius)) {
            body.pos.y += static_cast<float>(d);
            return;
        }
    }
    body.grounded = false;
}

bool liftOutOfTerrain(Body& body, const TerrainMask& mask, int maxLift) {
    for (int k = 0; k <= maxLift; ++k) {
        const Vec2 candidate = body.pos - Vec2{0.0f, static_cast<float>(k)};
        if (!circleOverlaps(mask, candidate, body.radius)) {
            body.pos = candidate;
            return true;
        }
    }
    return false;
}

} // namespace terrain
