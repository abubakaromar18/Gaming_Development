cmake_minimum_required(VERSION 3.20)
project(sprite_batch_renderer LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(SPRITEBATCH_BUILD_DEMO "Build the SDL2 demo executable" ON)
option(SPRITEBATCH_BUILD_BENCH "Build the headless batching benchmark" ON)
option(SPRITEBATCH_BUILD_TESTS "Build the unit tests" ON)

if(MSVC)
  set(SPRITEBATCH_WARNINGS /W4 /permissive-)
else()
  set(SPRITEBATCH_WARNINGS -Wall -Wextra -Wpedantic -Wconversion -Wshadow)
endif()

# Pure core: sort keys, radix sort, batcher, procedural art, demo scene.
# No SDL, no clock, no file I/O.
add_library(spritebatch_core STATIC
  src/core/ArtLibrary.cpp
  src/core/Camera2D.cpp
  src/core/DemoScene.cpp
  src/core/ProceduralArt.cpp
  src/core/RadixSort.cpp
  src/core/SortKey.cpp
  src/core/SpriteBatcher.cpp
)
target_include_directories(spritebatch_core PUBLIC src)
target_compile_options(spritebatch_core PRIVATE ${SPRITEBATCH_WARNINGS})

if(SPRITEBATCH_BUILD_DEMO)
  # SDL_RenderGeometryRaw arrived in SDL 2.0.18.
  find_package(SDL2 2.0.18 QUIET)
  if(SDL2_FOUND)
    add_executable(sprite_batch_demo
      src/platform/main.cpp
      src/platform/SdlSpriteRenderer.cpp
    )
    if(TARGET SDL2::SDL2main)
      target_link_libraries(sprite_batch_demo PRIVATE SDL2::SDL2main)
    endif()
    target_link_libraries(sprite_batch_demo PRIVATE spritebatch_core SDL2::SDL2)
    target_compile_options(sprite_batch_demo PRIVATE ${SPRITEBATCH_WARNINGS})
  else()
    message(WARNING "SDL2 >= 2.0.18 not found: building the core, benchmark and tests only. "
                    "Install it (apt install libsdl2-dev, brew install sdl2, vcpkg install sdl2).")
  endif()
endif()

if(SPRITEBATCH_BUILD_BENCH)
  add_executable(sprite_bench bench/sprite_bench.cpp)
  target_link_libraries(sprite_bench PRIVATE spritebatch_core)
  target_compile_options(sprite_bench PRIVATE ${SPRITEBATCH_WARNINGS})
endif()

if(SPRITEBATCH_BUILD_TESTS)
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
    tests/test_sort_key.cpp
    tests/test_radix_sort.cpp
    tests/test_sprite_batcher.cpp
    tests/test_procedural_art.cpp
    tests/test_demo_scene.cpp
    tests/test_stress.cpp
  )
  target_link_libraries(core_tests PRIVATE spritebatch_core Catch2::Catch2WithMain)
  target_compile_options(core_tests PRIVATE ${SPRITEBATCH_WARNINGS})
  catch_discover_tests(core_tests)
endif()
