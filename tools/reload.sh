#!/bin/sh
# Herdr doesn't hot-reload mods through a symlink: switch away and back to load the repo's files.
herdr-app do layout.switch --name main >/dev/null && sleep 1 && herdr-app do layout.switch --name scaylart-corral
