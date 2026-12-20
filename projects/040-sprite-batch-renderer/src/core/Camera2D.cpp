#include "core/Camera2D.hpp"

#include <cmath>
#include <stdexcept>

namespace sb {

namespace {

void requirePositive(Vec2 size) {
    if (!(size.x > 0.0f) || !(size.y > 0.0f) || !std::isfinite(size.x) || !std::isfinite(size.y)) {
        throw std::invalid_argument("Camera2D: viewport size must be positive and finite");
    }
}

void requireZoom(float zoom) {
    if (!(zoom > 0.0f) || !std::isfinite(zoom)) {
        throw std::invalid_argument("Camera2D: zoom must be positive and finite");
    }
}

} // namespace

Camera2D::Camera2D(Vec2 viewportSize, Vec2 center, float zoom)
    : viewport_(viewportSize), center_(center), zoom_(zoom) {
    requirePositive(viewportSize);
    requireZoom(zoom);
}

void Camera2D::setViewportSize(Vec2 size) {
    requirePositive(size);
    viewport_ = size;
}

void Camera2D::setCenter(Vec2 center) {
    if (!std::isfinite(center.x) || !std::isfinite(center.y)) {
        throw std::invalid_argument("Camera2D: center must be finite");
    }
    center_ = center;
}

void Camera2D::setZoom(float zoom) {
    requireZoom(zoom);
    zoom_ = zoom;
}

Aabb Camera2D::visibleWorldBounds() const {
    const float halfW = viewport_.x * 0.5f / zoom_;
    const float halfH = viewport_.y * 0.5f / zoom_;
    return {center_.x - halfW, center_.y - halfH, center_.x + halfW, center_.y + halfH};
}

} // namespace sb
