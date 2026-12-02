#!/bin/sh
# Claude Code statusLine wrapper (installed by ./install.sh --statusline <config dir>).
# Saves the payload's rate_limits to <config dir>/corral/limits.json, then hands the same
# input to the account's previous statusLine command, so the status line looks the same.
#   claude-limits.sh <config dir> [previous command...]
dir=$1; shift
exec node "$(dirname "$0")/claude-limits.mjs" "$dir" "$@"
