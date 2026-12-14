#include "core/ParticlePool.hpp"

#include <algorithm>
#include <stdexcept>

namespace fx {

ParticlePool::ParticlePool(std::size_t capacity) : capacity_(capacity) {
    if (capacity == 0) throw std::invalid_argument("particle pool capacity must be positive");
    forEachColumn([capacity](auto& column) { column.resize(capacity); });
}

bool ParticlePool::spawn(const ParticleInit& init) {
    if (size_ == capacity_) {
        ++dropped_;
        return false;
    }
    const std::size_t i = size_++;
    x_[i] = init.position.x;
    y_[i] = init.position.y;
    vx_[i] = init.velocity.x;
    vy_[i] = init.velocity.y;
    age_[i] = init.age;
    lifetime_[i] = init.lifetime;
    rotation_[i] = init.rotation;
    spin_[i] = init.spin;
    startSize_[i] = init.startSize;
    currentSize_[i] = init.startSize;
    tint_[i] = init.tint;
    color_[i] = init.tint;
    style_[i] = init.style;
    highWater_ = std::max(highWater_, size_);
    return true;
}

void ParticlePool::kill(std::size_t index) {
    if (index >= size_) throw std::out_of_range("ParticlePool::kill: index is not a live particle");
    const std::size_t last = --size_;
    if (index != last) forEachColumn([index, last](auto& column) { column[index] = column[last]; });
}

void ParticlePool::resetStats() {
    highWater_ = size_;
    dropped_ = 0;
}

ParticleColumns ParticlePool::columns() {
    const std::size_t n = size_;
    return {{x_.data(), n},         {y_.data(), n},        {vx_.data(), n},       {vy_.data(), n},
            {age_.data(), n},       {lifetime_.data(), n}, {rotation_.data(), n}, {spin_.data(), n},
            {startSize_.data(), n}, {currentSize_.data(), n}, {tint_.data(), n},     {color_.data(), n},
            {style_.data(), n}};
}

ConstParticleColumns ParticlePool::columns() const {
    const std::size_t n = size_;
    return {{x_.data(), n},         {y_.data(), n},        {vx_.data(), n},       {vy_.data(), n},
            {age_.data(), n},       {lifetime_.data(), n}, {rotation_.data(), n}, {spin_.data(), n},
            {startSize_.data(), n}, {currentSize_.data(), n}, {tint_.data(), n},     {color_.data(), n},
            {style_.data(), n}};
}

} // namespace fx
