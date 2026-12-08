cmake_minimum_required(VERSION 3.20)
project(debug_overlay_console LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(DEBUGCON_BUILD_GAME "Build the raylib demo executable" ON)
option(DEBUGCON_FETCH_RAYLIB "Download and build raylib 5.0 if it isn't installed" OFF)
option(DEBUGCON_BUILD_TESTS "Build the unit tests" ON)

if(MSVC)
  set(DEBUGCON_WARNINGS /W4 /permissive-)
else()
  # Designated initializers that skip optional fields are the intended style
  # for CVarSpec/CommandSpec, so that one -Wextra warning is turned off.
  set(DEBUGCON_WARNINGS -Wall -Wextra -Wpedantic -Wconversion -Wshadow
                        -Wno-missing-field-initializers)
endif()

# Pure core: cvars, console, line editor, frame stats, watches, demo sim.
# No raylib, no clock, no file I/O.
add_library(debugcon_core STATIC
  src/core/BallSim.cpp
  src/core/Builtins.cpp
  src/core/Console.cpp
  src/core/CVar.cpp
  src/core/DebugGame.cpp
  src/core/FrameStats.cpp
  src/core/LineEditor.cpp
  src/core/Tokenizer.cpp
  src/core/WatchBoard.cpp
)
target_include_directories(debugcon_core PUBLIC src)
target_compile_options(debugcon_core PRIVATE ${DEBUGCON_WARNINGS})

if(DEBUGCON_BUILD_GAME)
  find_package(raylib 5.0 QUIET)
  if(NOT raylib_FOUND AND DEBUGCON_FETCH_RAYLIB)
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
    add_executable(debug_console_demo
      src/platform/main.cpp
      src/platform/ConsoleInput.cpp
      src/platform/OverlayRenderer.cpp
    )
    target_link_libraries(debug_console_demo PRIVATE debugcon_core raylib)
    target_compile_options(debug_console_demo PRIVATE ${DEBUGCON_WARNINGS})
  else()
    message(WARNING "raylib 5.0 not found: building the core and tests only. "
                    "Install raylib (brew install raylib, vcpkg install raylib) or "
                    "configure with -DDEBUGCON_FETCH_RAYLIB=ON to build it from source.")
  endif()
endif()

if(DEBUGCON_BUILD_TESTS)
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
    tests/test_tokenizer.cpp
    tests/test_cvar.cpp
    tests/test_console.cpp
    tests/test_line_editor.cpp
    tests/test_frame_stats.cpp
    tests/test_watch_board.cpp
    tests/test_debug_game.cpp
  )
  target_link_libraries(core_tests PRIVATE debugcon_core Catch2::Catch2WithMain)
  target_compile_options(core_tests PRIVATE ${DEBUGCON_WARNINGS})
  catch_discover_tests(core_tests)
endif()
