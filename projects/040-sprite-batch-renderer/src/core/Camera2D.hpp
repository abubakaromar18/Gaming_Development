#pragma once

#include "core/Math.hpp"

namespace sb {

// A pan-and-zoom 2D camera. World and screen both use y-down coordinates;
// the camera's center maps to the middle of the viewport.
//
// The batcher bakes this transform into vertex positions on the CPU because
// SDL_Renderer has no view matrix. A GPU renderer would instead upload the
// matrix as a uniform and keep vertices in world space.
class Camera2D {
public:
    // Throws std::invalid_argument for a non-positive viewport or zoom.
    explicit Camera2D(Vec2 viewportSize, Vec2 center = {}, float zoom = 1.0f);

    Vec2 viewportSize() const { return viewport_; }
    Vec2 center() const { return center_; }
    float zoom() const { return zoom_; }

    void setViewportSize(Vec2 size);
    void setCenter(Vec2 center);
    void setZoom(float zoom);

    Vec2 worldToScreen(Vec2 world) const {
        return {(world.x - center_.x) * zoom_ + viewport_.x * 0.5f,
                (world.y - center_.y) * zoom_ + viewport_.y * 0.5f};
    }

    // The world-space rectangle the viewport currently shows; used for culling.
    Aabb visibleWorldBounds() const;

private:
    Vec2 viewport_;
    Vec2 center_;
    float zoom_;
};

} // namespace sb
