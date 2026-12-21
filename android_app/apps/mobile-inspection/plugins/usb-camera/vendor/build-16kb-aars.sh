#!/usr/bin/env bash
#
# Rebuilds the AndroidUSBCamera 3.2.7 native libraries with 16 KB ELF page
# alignment (Google Play requirement for apps targeting Android 15+) and
# publishes repackaged AARs into the local Maven repo used by
# plugins/with-usb-camera.js.
#
# Only the .so files change. Classes, resources and dependencies are the
# original JitPack 3.2.7 artifacts, verified by SHA-256 before repackaging.
#
# Usage: plugins/usb-camera/vendor/build-16kb-aars.sh
# Requires: git, curl, zip/unzip, Android SDK with NDK 27.1.12297006 and CMake 3.22.1
#
set -euo pipefail

UPSTREAM_REPO="https://github.com/jiangdongguo/AndroidUSBCamera.git"
UPSTREAM_COMMIT="7fa7a99996e242a83c2c6258009b590d6ad51f8d" # tag 3.2.7
JITPACK_BASE="https://jitpack.io/com/github/jiangdongguo/AndroidUSBCamera"
UPSTREAM_GROUP="com.github.jiangdongguo.AndroidUSBCamera"
UPSTREAM_VERSION="3.2.7"
VENDOR_GROUP="com.brakewise.vendor.androidusbcamera"
VENDOR_VERSION="3.2.7-16kb"
NDK_VERSION="27.1.12297006"
CMAKE_VERSION="3.22.1"
ABIS="arm64-v8a armeabi-v7a"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MAVEN_DIR="$SCRIPT_DIR/../maven"
SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
NDK_DIR="$SDK_DIR/ndk/$NDK_VERSION"
CMAKE_BIN="$SDK_DIR/cmake/$CMAKE_VERSION/bin"
LLVM_BIN="$(echo "$NDK_DIR"/toolchains/llvm/prebuilt/*/bin)"

expected_sha256() {
  case "$1" in
    libuvc.aar) echo "e84c859655607d3e47c96e33dedb37c69e5e974c636f005b2c6e9af79371dc54" ;;
    libuvc.pom) echo "978f2541d78558a2a88620be49c60de5b967c20940e536651d1b294d8506c5a2" ;;
    libnative.aar) echo "05289b8f3221bcc9e0a7b5c1b999b3775ee1d894386f701033481ac9b0d12ebf" ;;
    libnative.pom) echo "60cae4419dd7986ba88911445439ce42758968675f41c34bf900435a7adf69fb" ;;
    *) echo "unknown file: $1" >&2; exit 1 ;;
  esac
}

fail() {
  echo "error: $*" >&2
  exit 1
}

[ -x "$NDK_DIR/ndk-build" ] || fail "NDK $NDK_VERSION not found at $NDK_DIR"
[ -x "$CMAKE_BIN/cmake" ] || fail "CMake $CMAKE_VERSION not found at $CMAKE_BIN"

WORK_DIR="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$WORK_DIR"' EXIT
SRC_DIR="$WORK_DIR/src"
# Strip the random work-dir path from debug info so the build ID (and AAR bytes) are reproducible.
PREFIX_MAP="-ffile-prefix-map=$WORK_DIR=/build"

echo "==> Fetching upstream source at $UPSTREAM_COMMIT"
git init -q "$SRC_DIR"
git -C "$SRC_DIR" fetch -q --depth 1 "$UPSTREAM_REPO" "$UPSTREAM_COMMIT"
git -C "$SRC_DIR" checkout -q FETCH_HEAD

echo "==> Building libuvc (ndk-build)"
"$NDK_DIR/ndk-build" -j8 -C "$SRC_DIR/libuvc/src/main" \
  APP_ABI="$ABIS" \
  APP_PLATFORM=android-21 \
  APP_SUPPORT_FLEXIBLE_PAGE_SIZES=true \
  APP_CFLAGS="$PREFIX_MAP" \
  NDK_LIBS_OUT="$WORK_DIR/out/libuvc" >/dev/null

echo "==> Building libnative (CMake)"
for abi in $ABIS; do
  build_dir="$WORK_DIR/build/libnative/$abi"
  # lame only includes <stdlib.h>/<string.h> when STDC_HEADERS is defined;
  # current clang rejects the implicit declarations it otherwise relies on.
  "$CMAKE_BIN/cmake" -S "$SRC_DIR/libnative/src/main/cpp" -B "$build_dir" -G Ninja \
    -DCMAKE_MAKE_PROGRAM="$CMAKE_BIN/ninja" \
    -DCMAKE_TOOLCHAIN_FILE="$NDK_DIR/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI="$abi" \
    -DANDROID_PLATFORM=android-21 \
    -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON \
    -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_C_FLAGS="-DSTDC_HEADERS $PREFIX_MAP" \
    -DCMAKE_CXX_FLAGS="$PREFIX_MAP" >/dev/null
  "$CMAKE_BIN/cmake" --build "$build_dir" >/dev/null
  mkdir -p "$WORK_DIR/out/libnative/$abi"
  cp "$build_dir/libnativelib.so" "$WORK_DIR/out/libnative/$abi/"
done

echo "==> Verifying 16 KB alignment"
for so in "$WORK_DIR"/out/*/*/*.so; do
  "$LLVM_BIN/llvm-strip" --strip-unneeded "$so"
  case "$so" in
    */arm64-v8a/*)
      if "$LLVM_BIN/llvm-objdump" -p "$so" | awk '/LOAD/ {print $NF}' | grep -qE '2\*\*1[23]$'; then
        fail "$so is not 16 KB aligned"
      fi
      ;;
  esac
done

for module in libuvc libnative; do
  echo "==> Repackaging $module"
  module_dir="$WORK_DIR/$module"
  mkdir -p "$module_dir/aar"

  for ext in aar pom; do
    curl -sfL -o "$module_dir/original.$ext" \
      "$JITPACK_BASE/$module/$UPSTREAM_VERSION/$module-$UPSTREAM_VERSION.$ext"
    actual="$(shasum -a 256 "$module_dir/original.$ext" | cut -d' ' -f1)"
    [ "$actual" = "$(expected_sha256 "$module.$ext")" ] ||
      fail "$module.$ext checksum mismatch ($actual)"
  done

  (cd "$module_dir/aar" && unzip -q "../original.aar")

  original_libs="$(cd "$module_dir/aar" && find jni -name '*.so' | sort)"
  rebuilt_libs="$(cd "$WORK_DIR/out/$module" && find . -name '*.so' | sed 's#^\./#jni/#' | sort)"
  [ "$original_libs" = "$rebuilt_libs" ] ||
    fail "$module native library set differs from the original AAR"

  for abi in $ABIS; do
    cp "$WORK_DIR/out/$module/$abi/"*.so "$module_dir/aar/jni/$abi/"
  done

  dest="$MAVEN_DIR/$(echo "$VENDOR_GROUP" | tr . /)/$module/$VENDOR_VERSION"
  mkdir -p "$dest"
  rm -f "$dest/$module-$VENDOR_VERSION.aar"
  find "$module_dir/aar" -exec touch -t 198002010000 {} +
  (cd "$module_dir/aar" && find . -type f | sed 's#^\./##' | sort | zip -X -q "$dest/$module-$VENDOR_VERSION.aar" -@)

  # Rewrite only the project coordinates; dependencies stay on the upstream artifacts.
  # The Gradle module metadata marker is dropped because only the POM is published here.
  sed -e '/published-with-gradle-metadata/d' \
    -e "1,/<dependencies>/ s#<groupId>$UPSTREAM_GROUP</groupId>#<groupId>$VENDOR_GROUP</groupId>#" \
    -e "1,/<dependencies>/ s#<version>$UPSTREAM_VERSION</version>#<version>$VENDOR_VERSION</version>#" \
    "$module_dir/original.pom" >"$dest/$module-$VENDOR_VERSION.pom"
done

echo "==> Done: $MAVEN_DIR"
