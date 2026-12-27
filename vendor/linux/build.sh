#!/bin/sh
# Rebuilds the binaries in this folder (needs podman or docker). Debian 12 is used so they also run
# on distributions with an older C library.
#   lua51.so     LuaJIT, runs Path of Building's code
#   lua-utf8.so  text library Path of Building uses
#   libSDL3.so.0 controller support only (no video or sound)
#   binkpipe.exe skill preview videos, run through Proton (src/binkpipe.c)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
# LuaJIT and lua-utf8 at the versions Path of Building's own build uses (PathOfBuilding-SimpleGraphic).
# Its code needs the += operators of a recent LuaJIT, and a later one refuses its files' first line.
LUAJIT=2460b3ff93a1c955de3d62cfc825de7d68dc272e
LUAUTF8=d65ebfa4a00d6e582970ab729013bb2a629e74c9
SDL=402fc52af4e731184ad6a704068b5ccd27d8f1b8
if [ "${1:-}" != inside ]; then
  tool=$(command -v podman || command -v docker)
  exec "$tool" run --rm --security-opt label=disable -v "$here:/out" docker.io/library/debian:12 sh /out/build.sh inside
fi
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends git ca-certificates gcc g++ make cmake ninja-build libudev-dev libdbus-1-dev gcc-mingw-w64-x86-64 >/dev/null
cd /tmp
get() { git init -q "$3" && git -C "$3" fetch -q --depth 1 "$1" "$2" && git -C "$3" checkout -q FETCH_HEAD; }
get https://github.com/LuaJIT/LuaJIT "$LUAJIT" luajit
get https://github.com/starwing/luautf8 "$LUAUTF8" luautf8
get https://github.com/libsdl-org/SDL "$SDL" sdl
make -s -C luajit -j"$(nproc)" >/dev/null
cp luajit/src/libluajit.so /out/lua51.so
gcc -O2 -shared -fPIC -Iluajit/src -o /out/lua-utf8.so luautf8/lutf8lib.c
cmake -S sdl -B sdl/b -G Ninja -DCMAKE_BUILD_TYPE=Release -DSDL_UNIX_CONSOLE_BUILD=ON -DSDL_VIDEO=OFF -DSDL_RENDER=OFF -DSDL_GPU=OFF \
  -DSDL_AUDIO=OFF -DSDL_CAMERA=OFF -DSDL_STATIC=OFF -DSDL_TEST_LIBRARY=OFF >/dev/null
cmake --build sdl/b >/dev/null
cp -L sdl/b/libSDL3.so.0 /out/libSDL3.so.0
x86_64-w64-mingw32-gcc -O2 -Wall -s -o /out/binkpipe.exe /out/src/binkpipe.c -lwinmm
strip /out/lua51.so /out/lua-utf8.so /out/libSDL3.so.0
cp luajit/COPYRIGHT /out/LICENSE-LuaJIT.txt
cp luautf8/LICENSE /out/LICENSE-lua-utf8.txt
cp sdl/LICENSE.txt /out/LICENSE-SDL.txt
for r in luajit luautf8 sdl; do echo "$r $(git -C $r rev-parse HEAD)"; done > /out/VERSIONS.txt
ls -l /out
