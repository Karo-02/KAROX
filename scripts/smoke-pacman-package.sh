#!/usr/bin/env bash
set -euo pipefail

# The official Arch Linux image is x86_64. ARM archives are inspected by the
# cross-platform verifier on their native build runner, not run under emulation.
artifact_dir="$(cd "${1:?Expected release directory}" && pwd)"
shopt -s nullglob
packages=("$artifact_dir"/*-x64.pacman)
if (( ${#packages[@]} != 1 )); then
  echo 'Expected exactly one x64 pacman package' >&2
  exit 1
fi

docker run --rm --platform linux/amd64 \
  --mount "type=bind,src=$artifact_dir,dst=/artifacts,readonly" \
  --env "KAROX_PACKAGE=/artifacts/$(basename "${packages[0]}")" \
  archlinux:base bash -euo pipefail -c '
    pacman -Syu --noconfirm
    pacman -U --noconfirm "$KAROX_PACKAGE"
    pacman -Qk karox
    test "$(readlink -f /usr/bin/karox)" = /opt/KAROX/karox
    test -f /usr/share/applications/karox.desktop
    test -f /usr/share/icons/hicolor/256x256/apps/karox.png
    test "$(cat /opt/KAROX/resources/package-type)" = pacman
    ldd /opt/KAROX/karox > /tmp/karox-ldd.log
    cat /tmp/karox-ldd.log
    if grep -q "not found" /tmp/karox-ldd.log; then
      echo "Packaged Electron has unresolved runtime dependencies" >&2
      exit 1
    fi
    /opt/KAROX/resources/extra/linux/x64/aria2c --version
    # Reinstallation exercises post_upgrade as well as post_install.
    pacman -U --noconfirm "$KAROX_PACKAGE"
    test -x /usr/bin/karox
    pacman -R --noconfirm karox
    test ! -e /opt/KAROX
    test ! -e /usr/share/applications/karox.desktop
    test ! -L /usr/bin/karox
  '
