#!/bin/bash
# Compila o maincut-nvenc-antigo.exe: o FFmpeg 6.1.1 só com o gravador H.264 da NVIDIA, feito com os
# cabeçalhos da API NVENC 11.1 (driver 471.41 ou mais novo). O FFmpeg que vai no maincut exige o driver
# 531.61, que não existe para placas da geração Kepler (GT 740, GTX 650, GTX 780…).
# Ubuntu 24.04: sudo apt-get install gcc-mingw-w64-x86-64-posix nasm pkgconf make
# Uso: native/nvenc-antigo/compilar.sh   -> bin/nvenc-antigo/maincut-nvenc-antigo.exe
set -euo pipefail
cd "$(dirname "$0")"
aqui=$PWD
raiz=$(cd ../.. && pwd)
versao=6.1.1
soma=8684f4b00f94b85461884c3719382f1261f0d9eb3d59640a1f4ac0873616f968
obra=$(mktemp -d)
trap 'rm -rf "$obra"' EXIT
fonte=${FFMPEG_FONTE:-$obra/ffmpeg.tar.xz}
[ -f "$fonte" ] || curl -fsSL --retry 4 -o "$fonte" "https://ffmpeg.org/releases/ffmpeg-$versao.tar.xz"
echo "$soma  $fonte" | sha256sum -c -
tar xJf "$fonte" -C "$obra"
mkdir -p "$obra/pc" "$obra/b" "$obra/include" "$raiz/bin/nvenc-antigo"
cp -r "$aqui/ffnvcodec" "$obra/include/"
printf 'Name: ffnvcodec\nDescription: NVENC 11.1\nVersion: 11.1.5.3\nCflags: -I%s\n' "$obra/include" > "$obra/pc/ffnvcodec.pc"
export PKG_CONFIG_LIBDIR="$obra/pc"
cd "$obra/b"
"../ffmpeg-$versao/configure" --arch=x86_64 --target-os=mingw32 --cross-prefix=x86_64-w64-mingw32- --pkg-config=pkgconf \
  --enable-gpl --enable-version3 --enable-static --disable-shared --disable-debug --disable-doc \
  --disable-autodetect --disable-everything --disable-ffprobe --disable-ffplay \
  --enable-ffnvcodec --enable-nvenc --enable-encoder=h264_nvenc --enable-decoder=rawvideo,wrapped_avframe \
  --enable-demuxer=nut,rawvideo --enable-muxer=mp4,mov,nut,null --enable-protocol=pipe,file \
  --enable-filter=format,scale,null,testsrc2 --enable-indev=lavfi --extra-ldflags=-static
make -j"$(nproc)" ffmpeg.exe
cp ffmpeg.exe "$raiz/bin/nvenc-antigo/maincut-nvenc-antigo.exe"
ls -l "$raiz/bin/nvenc-antigo"
