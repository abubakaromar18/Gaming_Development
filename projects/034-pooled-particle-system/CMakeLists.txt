cmake_minimum_required(VERSION 3.20)
project(pooled_particle_system LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(PARTICLES_BUILD_DEMO "Build the raylib demo executable" ON)
option(PARTICLES_FETCH_RAYLIB "Download and build raylib 5.0 if it isn't installed" OFF)
option(PARTICLES_BUILD_TESTS "Build the unit tests" ON)
option(PARTICLES_BUILD_BENCH "Build the particle benchmark" ON)

if(MSVC)
  set(PARTICLES_WARNINGS /W4 /permissive-)
else()
  # Designated initializers that skip trailing Burst fields are intended.
  set(PARTICLES_WARNINGS -Wall -Wextra -Wpedantic -Wconversion -Wshadow
                         -Wno-missing-field-initializers)
endif()

# Pure simulation: pool, emitters, curves, presets. No raylib, clock, or I/O.
add_library(particles_core STATIC
  src/core/EmitterConfig.cpp
  src/core/ParticlePool.cpp
  src/core/ParticleSystem.cpp
  src/core/Presets.cpp
)
target_include_directories(particles_core PUBLIC src)
target_compile_options(particles_core PRIVATE ${PARTICLES_WARNINGS})

if(PARTICLES_BUILD_DEMO)
  find_package(raylib 5.0 QUIET)
  if(NOT raylib_FOUND AND PARTICLES_FETCH_RAYLIB)
    include(FetchContent)
    set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(raylib
      GIT_REPOSITORY https://github.com/raysan5/raylib.git
      GIT_TAG 5.0
      GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(raylib)
    set(raylib_FOUND TRUE)
  endif()

  if(raylib_FOUND)
    add_executable(particle_demo
      src/platform/main.cpp
      src/platform/Renderer.cpp
    )
    target_link_libraries(particle_demo PRIVATE particles_core raylib)
    target_compile_options(particle_demo PRIVATE ${PARTICLES_WARNINGS})
  else()
    message(WARNING "raylib 5.0 not found: building the core, tests and benchmark only. "
                    "Install raylib (brew install raylib, vcpkg install raylib) or "
                    "configure with -DPARTICLES_FETCH_RAYLIB=ON to build it from source.")
  endif()
endif()

if(PARTICLES_BUILD_BENCH)
  add_executable(particle_benchmark bench/particle_benchmark.cpp)
  target_link_libraries(particle_benchmark PRIVATE particles_core)
  target_compile_options(particle_benchmark PRIVATE ${PARTICLES_WARNINGS})
endif()

if(PARTICLES_BUILD_TESTS)
  enable_testing()
  find_package(Catch2 3 QUIET)
  if(NOT Catch2_FOUND)
    include(FetchContent)
    FetchContent_Declare(Catch2
      GIT_REPOSITORY https://github.com/catchorg/Catch2.git
      GIT_TAG v3.4.0)
    FetchContent_MakeAvailable(Catch2)
    list(APPEND CMAKE_MODULE_PATH ${catch2_SOURCE_DIR}/extras)
  endif()
  include(Catch)

  add_executable(core_tests
    tests/test_curve.cpp
    tests/test_emitter_config.cpp
    tests/test_emitter.cpp
    tests/test_particle_pool.cpp
    tests/test_particle_system.cpp
  )
  target_link_libraries(core_tests PRIVATE particles_core Catch2::Catch2WithMain)
  target_compile_options(core_tests PRIVATE ${PARTICLES_WARNINGS})
  catch_discover_tests(core_tests)

  # Separate binary: it replaces global operator new to count allocations,
  # which must not interfere with the other tests.
  add_executable(allocation_tests tests/test_no_allocations.cpp)
  target_link_libraries(allocation_tests PRIVATE particles_core Catch2::Catch2WithMain)
  target_compile_options(allocation_tests PRIVATE ${PARTICLES_WARNINGS})
  catch_discover_tests(allocation_tests)
endif()
