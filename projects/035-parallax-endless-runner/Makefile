# Common tasks. LÖVE runs the folder directly; `make love` packages it.

.PHONY: run test test-all lint smoke love clean

run:
	love .

test:
	busted

# LÖVE runs LuaJIT; the core also stays portable to PUC Lua 5.1 and 5.4.
# 581 is off: "not (x >= y)" is deliberate, because it also rejects NaN.
lint:
	luacheck . --std max+busted --globals love --no-max-line-length --ignore 581

test-all:
	busted --lua=luajit
	busted --lua=lua5.1
	busted --lua=lua5.4

# Headless run of the real game loop with the bot playing (needs xvfb).
smoke:
	xvfb-run -a love . 7 --inspect --frames 3600

love:
	mkdir -p build
	rm -f build/parallax-endless-runner.love
	zip -9 -r build/parallax-endless-runner.love main.lua conf.lua src

clean:
	rm -rf build
