# Common tasks. LÖVE runs the folder directly; `make love` packages it.

.PHONY: run demo test test-all lint smoke love clean

run:
	love .

demo:
	love . --demo

test:
	busted

# LÖVE runs LuaJIT; the core also stays portable to PUC Lua 5.1 and 5.4.
lint:
	luacheck . --std max+busted --globals love --no-max-line-length

test-all:
	busted --lua=luajit
	busted --lua=lua5.1
	busted --lua=lua5.4

# Headless run of the real game loop with the demo bot playing (needs xvfb).
smoke:
	xvfb-run -a love . 7 --frames 3600

love:
	mkdir -p build
	rm -f build/game-feel-toolkit.love
	zip -9 -r build/game-feel-toolkit.love main.lua conf.lua src

clean:
	rm -rf build
