cmake_minimum_required(VERSION 3.20)
project(destructible_pixel_terrain LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(TERRAIN_BUILD_DEMO "Build the raylib demo executable" ON)
option(TERRAIN_FETCH_RAYLIB "Download and build raylib 5.0 if it isn't installed" OFF)
option(TERRAIN_BUILD_TESTS "Build the unit tests" ON)
option(TERRAIN_BUILD_BENCH "Build the terrain benchmark" ON)

if(MSVC)
  set(TERRAIN_WARNINGS /W4 /permissive-)
else()
  set(TERRAIN_WARNINGS -Wall -Wextra -Wpedantic -Wconversion -Wshadow)
endif()

# Pure simulation: bitmask, generation, islands, collision, physics, debris,
# world. No raylib, no clock, no file I/O.
add_library(terrain_core STATIC
  src/core/Collision.cpp
  src/core/Debris.cpp
  src/core/Islands.cpp
  src/core/Painter.cpp
  src/core/Physics.cpp
  src/core/TerrainGen.cpp
  src/core/TerrainMask.cpp
  src/core/World.cpp
  src/core/WorldConfig.cpp
)
target_include_directories(terrain_core PUBLIC src)
target_compile_options(terrain_core PRIVATE ${TERRAIN_WARNINGS})

if(TERRAIN_BUILD_DEMO)
  find_package(raylib 5.0 QUIET)
  if(NOT raylib_FOUND AND TERRAIN_FETCH_RAYLIB)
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
    add_executable(terrain_demo
      src/platform/main.cpp
      src/platform/TerrainRenderer.cpp
    )
    target_link_libraries(terrain_demo PRIVATE terrain_core raylib)
    target_compile_options(terrain_demo PRIVATE ${TERRAIN_WARNINGS})
  else()
    message(WARNING "raylib 5.0 not found: building the core, tests and benchmark only. "
                    "Install raylib (brew install raylib, vcpkg install raylib) or "
                    "configure with -DTERRAIN_FETCH_RAYLIB=ON to build it from source.")
  endif()
endif()

if(TERRAIN_BUILD_BENCH)
  add_executable(terrain_benchmark bench/terrain_benchmark.cpp)
  target_link_libraries(terrain_benchmark PRIVATE terrain_core)
  target_compile_options(terrain_benchmark PRIVATE ${TERRAIN_WARNINGS})
endif()

if(TERRAIN_BUILD_TESTS)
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
    tests/test_terrain_mask.cpp
    tests/test_generation_islands.cpp
    tests/test_collision_physics.cpp
    tests/test_debris_painter.cpp
    tests/test_world.cpp
    tests/test_stress.cpp
  )
  target_link_libraries(core_tests PRIVATE terrain_core Catch2::Catch2WithMain)
  target_compile_options(core_tests PRIVATE ${TERRAIN_WARNINGS})
  catch_discover_tests(core_tests)
endif()
