#!/bin/sh
# Copies shared/ui.js into every mods/corral-*/ folder (a mod imports only from its own folder).
set -eu
cd "$(dirname "$0")/.."
for d in mods/corral-*/; do cp shared/ui.js "$d/ui.js"; done
