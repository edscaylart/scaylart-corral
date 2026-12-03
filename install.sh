#!/bin/sh
# Installs Corral into the Herdr app's home (~/.config/herdr-app, or $HERDR_APP_HOME):
#   - symlinks the layout, its preview, the two themes and every mods/corral-* folder;
#   - never overwrites a file or mod that is already there (it says so and skips it);
#   - merges keys.json: adds Corral's keys, keeps every key you already bound, and saves
#     your previous file as keys.json.bak first;
#   - copies mods/better-icons (Better Icons, colour file icons) when none is installed: a copy,
#     because Herdr loads its code through a symlink but not its icons;
#   - builds the PRs panel's helper (tools/pr-helper, Go 1.23+) into mods/corral-prs/bin/herdr-pr
#     when Go is installed; without Go the PRs panel says what to run;
#   - creates data/corral/config.json from config/corral.example.json when there is none;
#   - checks every mod with `herdr-app check` and switches to the layout.
#
#   ./install.sh                        install (safe to run again)
#   ./install.sh --statusline <dir>     also record Claude Code quota for the account whose
#                                       config dir is <dir> (see README, "Agent usage")
#   ./install.sh --uninstall            remove Corral's symlinks, and Better Icons if it is still
#                                       Corral's unchanged copy (keys stay; see keys.json.bak)
#
# Herdr doesn't hot-reload a mod through a symlink: after editing, run tools/reload.sh.
set -eu

REPO=$(cd "$(dirname "$0")" && pwd)
HOME_DIR=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
LAYOUT=scaylart-corral

say() { printf '%s\n' "$*"; }

# link <source> <target>: a symlink, unless something else is already there.
link() {
  src=$1 dst=$2
  if [ -L "$dst" ]; then
    if [ "$(readlink "$dst")" = "$src" ]; then return 0; fi
    say "skip  $dst (already links to $(readlink "$dst"))"
    return 0
  fi
  if [ -e "$dst" ]; then
    say "skip  $dst (already exists; not overwritten)"
    return 0
  fi
  mkdir -p "$(dirname "$dst")"
  ln -s "$src" "$dst"
  say "link  $dst"
}

unlink_ours() {
  dst=$1
  if [ -L "$dst" ] && case "$(readlink "$dst")" in "$REPO"/*) true ;; *) false ;; esac; then
    rm "$dst"
    say "remove $dst"
  fi
}

each_target() {
  # prints "source target" pairs
  printf '%s %s\n' "$REPO/layouts/$LAYOUT.json" "$HOME_DIR/layouts/$LAYOUT.json"
  [ -f "$REPO/layouts/$LAYOUT.svg" ] && printf '%s %s\n' "$REPO/layouts/$LAYOUT.svg" "$HOME_DIR/layouts/$LAYOUT.svg"
  for t in "$REPO"/themes/*.json; do printf '%s %s\n' "$t" "$HOME_DIR/themes/$(basename "$t")"; done
  for m in "$REPO"/mods/corral-*/; do m=${m%/}; printf '%s %s\n' "$m" "$HOME_DIR/mods/$(basename "$m")"; done
}

merge_keys() {
  python3 -I - "$REPO/keys.json" "$HOME_DIR/keys.json" <<'PY'
import json, os, shutil, sys
ours_path, theirs_path = sys.argv[1], sys.argv[2]
ours = json.load(open(ours_path))
if not os.path.exists(theirs_path):
    json.dump(ours, open(theirs_path, "w"), indent=2, ensure_ascii=False)
    print("keys  created", theirs_path)
    sys.exit(0)
theirs = json.load(open(theirs_path))
added, kept = [], []
for section, binds in ours.items():
    have = theirs.setdefault(section, {})
    for key, action in binds.items():
        if key not in have:
            have[key] = action
            added.append(f"{section} {key}")
        elif have[key] != action:
            kept.append(f"{section} {key} (yours: {have[key]!r}, Corral's: {action!r})")
if not added:
    print("keys  nothing to add")
else:
    if not os.path.exists(theirs_path + ".bak"):
        shutil.copyfile(theirs_path, theirs_path + ".bak")  # the file before Corral, kept once
    tmp = theirs_path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(theirs, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, theirs_path)
    print(f"keys  added {len(added)} (your file from before Corral is keys.json.bak)")
for k in kept:
    print("keys  kept", k)
PY
}

# --statusline <config dir>: wrap that Claude Code account's statusLine command so each
# refresh also saves its rate_limits to <dir>/corral/limits.json. The wrapper passes the
# input to the previous command unchanged, so the status line looks the same.
statusline() {
  dir=$(cd "$1" && pwd)
  python3 -I - "$dir" "$REPO/tools/claude-limits.sh" <<'PY'
import json, os, shlex, shutil, sys, time
d, wrapper = sys.argv[1], sys.argv[2]
p = os.path.join(d, "settings.json")
s = json.load(open(p)) if os.path.exists(p) else {}
cur = s.get("statusLine") or {}
cmd = cur.get("command", "")
if wrapper in cmd:
    print("statusline already recording for", d); sys.exit(0)
shutil.copyfile(p, p + f".bak-corral-{int(time.time())}") if os.path.exists(p) else None
new = f"{shlex.quote(wrapper)} {shlex.quote(d)}" + (f" {cmd}" if cmd else "")
s["statusLine"] = {**cur, "type": "command", "command": new}
s["statusLine"].setdefault("refreshInterval", 5)
tmp = p + ".tmp"
with open(tmp, "w") as f:
    json.dump(s, f, indent=2, ensure_ascii=False); f.write("\n")
os.replace(tmp, p)
print("statusline recording for", d, "(backup next to settings.json)")
PY
}

case "${1:-}" in
  --uninstall)
    each_target | while read -r src dst; do unlink_ours "$dst"; done
    icons="$HOME_DIR/mods/better-icons"
    if [ -d "$icons" ] && diff -rq -x gpui-kit.d.ts -x herdr.d.ts -x jsconfig.json "$REPO/mods/better-icons" "$icons" >/dev/null 2>&1; then
      rm -rf "$icons"; say "remove $icons"
    fi
    say "Corral removed. Your keys.json keeps Corral's keys; keys.json.bak has your previous file."
    exit 0 ;;
  --statusline)
    [ $# -ge 2 ] || { say "usage: $0 --statusline <claude config dir>"; exit 2; }
    statusline "$2"
    exit 0 ;;
  "") ;;
  *) say "usage: $0 [--uninstall | --statusline <dir>]"; exit 2 ;;
esac

[ -d "$HOME_DIR" ] || { say "No Herdr app home at $HOME_DIR. Start Herdr once first."; exit 1; }

each_target | while read -r src dst; do link "$src" "$dst"; done
if [ -e "$HOME_DIR/mods/better-icons" ]; then
  say "skip  $HOME_DIR/mods/better-icons (already installed; not overwritten)"
else
  cp -R "$REPO/mods/better-icons" "$HOME_DIR/mods/better-icons"
  say "copy  $HOME_DIR/mods/better-icons"
fi
if command -v go >/dev/null 2>&1; then
  (cd "$REPO/tools/pr-helper" && go build -trimpath -o "$REPO/mods/corral-prs/bin/herdr-pr" .) && say "build mods/corral-prs/bin/herdr-pr" || say "build failed: the PRs panel's helper (tools/pr-helper)"
else
  say "skip  the PRs panel's helper: install Go 1.23+ (brew install go) and run ./install.sh again"
fi
mkdir -p "$HOME_DIR/data/corral"
if [ ! -e "$HOME_DIR/data/corral/config.json" ]; then
  cp "$REPO/config/corral.example.json" "$HOME_DIR/data/corral/config.json"
  say "config $HOME_DIR/data/corral/config.json (from config/corral.example.json; edit folders and accounts there)"
fi
merge_keys

if command -v herdr-app >/dev/null 2>&1; then
  failed=0
  for m in "$REPO"/mods/corral-*/; do
    herdr-app check "$HOME_DIR/mods/$(basename "$m")" >/dev/null 2>&1 || { say "check failed: $(basename "$m")"; failed=1; }
  done
  herdr-app check "$HOME_DIR/mods/better-icons" >/dev/null 2>&1 || { say "check failed: better-icons"; failed=1; }
  [ $failed -eq 0 ] && say "check passed: every Corral mod"
  herdr-app do layout.switch --name "$LAYOUT" >/dev/null 2>&1 && say "Switched to Corral (ctrl-shift-l switches back)." || say "Open Herdr and run: herdr-app do layout.switch --name $LAYOUT"
fi
