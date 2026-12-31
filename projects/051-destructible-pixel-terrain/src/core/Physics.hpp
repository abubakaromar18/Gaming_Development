#pragma once

#include "core/Math.hpp"
#include "core/TerrainMask.hpp"

namespace terrain {

// A circular body moving through pixel terrain: worms and projectiles.
struct Body {
    Vec2 pos;
    Vec2 vel;
    float radius = 4.0f;
    bool grounded = false;
    float walkRemainder = 0.0f;  // sub-pixel walking progress
};

struct BallisticParams {
    float restitution = 0.3f;  // fraction of normal speed kept on a bounce
    float friction = 0.2f;     // fraction of tangential speed lost on a bounce
};

struct Contact {
    bool hit = false;
    Vec2 normal;               // outward terrain normal at the contact
    float impactSpeed = 0.0f;  // speed into the surface just before the hit
};

// Free flight under `accel` for dt seconds.
//
// The motion is split into sub-steps of at most half a pixel (and at most a
// quarter of the radius), so a fast rocket can't pass through a thin wall
// between frames (tunnelling). On the first sub-step that overlaps terrain,
// the body is pushed out along the surface normal, its velocity is reflected
// with restitution and friction, and the contact is returned. The rest of
// that step's motion is dropped, which is invisible at simulation rates.
Contact stepBallistic(Body& body, const TerrainMask& mask, float dt, Vec2 accel, const BallisticParams& params);

struct WalkParams {
    float speed = 40.0f;  // pixels per second
    int maxStepUp = 4;    // tallest ledge climbed without jumping
    int maxStepDown = 4;  // deepest drop followed without leaving the ground
};

// Grounded movement, Worms-style: walk pixel by pixel, climbing ledges up to
// maxStepUp, hugging the slope down up to maxStepDown, and stopping at walls.
// If the ground has gone (an explosion, or walking off a cliff) the body
// becomes airborne carrying its walking speed. Requires body.grounded.
void stepWalking(Body& body, const TerrainMask& mask, float dt, int moveDir, const WalkParams& params);

// Pushes a body that ended up inside terrain (e.g. ground was painted over it)
// straight up, at most maxLift pixels. Returns false if it's still buried.
bool liftOutOfTerrain(Body& body, const TerrainMask& mask, int maxLift);

} // namespace terrain
