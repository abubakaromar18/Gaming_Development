cmake_minimum_required(VERSION 3.20)
project(bitmap_font_renderer LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(BMFONT_BUILD_DEMO "Build the SDL2 demo executable" ON)
option(BMFONT_BUILD_TOOLS "Build the font_export command-line tool" ON)
option(BMFONT_BUILD_TESTS "Build the unit tests" ON)

if(MSVC)
  set(BMFONT_WARNINGS /W4 /permissive- /utf-8)
else()
  set(BMFONT_WARNINGS -Wall -Wextra -Wpedantic -Wconversion -Wshadow)
endif()

# Pure core: BMFont parsing, UTF-8, rich-text markup, layout, effects and the
# procedural pixel font. No SDL, no clock, no file I/O.
add_library(bmfont_core STATIC
  src/core/BmFont.cpp
  src/core/Color.cpp
  src/core/Image.cpp
  src/core/PixelFont.cpp
  src/core/RichText.cpp
  src/core/TextEffects.cpp
  src/core/TextLayout.cpp
  src/core/Utf8.cpp
)
target_include_directories(bmfont_core PUBLIC src)
target_compile_options(bmfont_core PRIVATE ${BMFONT_WARNINGS})

if(BMFONT_BUILD_TOOLS)
  add_executable(font_export tools/font_export.cpp)
  target_link_libraries(font_export PRIVATE bmfont_core)
  target_compile_options(font_export PRIVATE ${BMFONT_WARNINGS})
endif()

if(BMFONT_BUILD_DEMO)
  # SDL_RenderGeometry arrived in SDL 2.0.18.
  find_package(SDL2 2.0.18 QUIET)
  if(SDL2_FOUND)
    add_executable(bitmap_font_demo
      src/platform/main.cpp
      src/platform/SdlTextRenderer.cpp
    )
    if(TARGET SDL2::SDL2main)
      target_link_libraries(bitmap_font_demo PRIVATE SDL2::SDL2main)
    endif()
    target_link_libraries(bitmap_font_demo PRIVATE bmfont_core SDL2::SDL2)
    target_compile_options(bitmap_font_demo PRIVATE ${BMFONT_WARNINGS})
  else()
    message(WARNING "SDL2 >= 2.0.18 not found: building the core, tool and tests only. "
                    "Install it (apt install libsdl2-dev, brew install sdl2, vcpkg install sdl2).")
  endif()
endif()

if(BMFONT_BUILD_TESTS)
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
    tests/test_utf8_color.cpp
    tests/test_bmfont_parser.cpp
    tests/test_rich_text.cpp
    tests/test_text_layout.cpp
    tests/test_text_effects.cpp
    tests/test_pixel_font.cpp
  )
  target_link_libraries(core_tests PRIVATE bmfont_core Catch2::Catch2WithMain)
  target_compile_options(core_tests PRIVATE ${BMFONT_WARNINGS})
  catch_discover_tests(core_tests)
endif()
