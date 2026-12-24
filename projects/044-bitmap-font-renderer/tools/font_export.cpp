// Writes the procedural pixel font to disk as a standard BMFont pair:
// <name>.fnt (text format) plus <name>_0.bmp (32-bit, alpha). The files load
// in this project's demo (--font) and in any engine with a BMFont importer.
//
//   font_export <output-dir> [--scale N] [--name NAME]

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <string_view>

#include "core/BmFont.hpp"
#include "core/Image.hpp"
#include "core/PixelFont.hpp"

namespace {

int usage() {
    std::cerr << "usage: font_export <output-dir> [--scale N] [--name NAME]\n";
    return 2;
}

void writeFile(const std::filesystem::path& path, const char* data, std::size_t size) {
    std::ofstream out(path, std::ios::binary);
    out.write(data, static_cast<std::streamsize>(size));
    if (!out) throw std::runtime_error("cannot write " + path.string());
}

} // namespace

int main(int argc, char** argv) {
    if (argc < 2) return usage();
    const std::filesystem::path dir = argv[1];
    bmf::PixelFontOptions options;
    std::string name = "pixel5x7";

    for (int i = 2; i < argc; ++i) {
        const std::string_view arg = argv[i];
        if (arg == "--scale" && i + 1 < argc) {
            options.scale = std::atoi(argv[++i]);
        } else if (arg == "--name" && i + 1 < argc) {
            name = argv[++i];
        } else {
            return usage();
        }
    }

    try {
        options.pageFile = name + "_0.bmp";
        const bmf::GeneratedFont gen = bmf::generatePixelFont(options);
        std::filesystem::create_directories(dir);

        const std::string fnt = bmf::serializeBmFont(gen.font);
        writeFile(dir / (name + ".fnt"), fnt.data(), fnt.size());
        const auto bmp = bmf::encodeBmp(gen.atlas);
        writeFile(dir / options.pageFile, reinterpret_cast<const char*>(bmp.data()), bmp.size());

        std::cout << "wrote " << (dir / (name + ".fnt")).string() << " (" << gen.font.glyphs.size() << " glyphs, "
                  << gen.font.kerning.size() << " kerning pairs) and " << (dir / options.pageFile).string() << " ("
                  << gen.atlas.width << "x" << gen.atlas.height << ")\n";
    } catch (const std::exception& e) {
        std::cerr << "font_export: " << e.what() << '\n';
        return 1;
    }
    return 0;
}
