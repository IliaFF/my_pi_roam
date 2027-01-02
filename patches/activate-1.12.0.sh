#!/bin/bash
# Run as pi-roam, with the system service stopped. No root privileges.
set -euo pipefail
umask 077
[[ $(id -un) == pi-roam && $HOME == /var/lib/pi-roam ]] || exit 1
cd "$HOME"
install=.local/share/pi/install
next=pi-roam/202612251826
[[ $(readlink "$install/current") == pi-roam/202612211633 ]]
[[ $("$install/$next/bin/pi-roam" --version) == 1.12.0 ]]
[[ $(systemctl is-active pi-roam.service || :) == inactive ]] || { echo 'Stop pi-roam first.' >&2; exit 1; }
mkdir -p .local/share/pi/rollback
file=.local/share/pi/rollback/pre-1.12.0-$(date +%Y%m%d-%H%M%S).tar.zst
trap 'rm -f "$file.part" "$install/next.$$"' EXIT
# Keep at least 1 GiB available for migration. If the archive exceeds the cap,
# abort before switching the launcher and keep the original database in place.
free=$(df --output=avail -k . | tail -1)
cap=$((free-1048576))
(( cap >= 262144 )) || { echo 'Insufficient disk space.' >&2; exit 1; }
tar -cf - .local/share/pi/pis/default .config/pi | (ulimit -f "$cap"; zstd -q -T1 -3 -o "$file.part")
zstd -tq "$file.part"
mv "$file.part" "$file"
echo "Backup: $HOME/$file"
ln -s "$next" "$install/next.$$"
mv -Tf "$install/next.$$" "$install/current"
