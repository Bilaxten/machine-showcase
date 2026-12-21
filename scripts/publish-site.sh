#!/usr/bin/env bash
# Publish the built site to https://bilaxten.art/<TARGET>/ (LIVE; TARGET defaults to showroom): a production build with
# BASE_PATH=/<TARGET>/ is copied into the bilaxten.art repo's `master` branch through a throwaway worktree (the site checkout
# is never switched). Only <TARGET>/ changes; the write goes through bilaxten.art scripts/push-master.sh (<TARGET> must be listed
# in its scripts/external-dirs.txt on master). Vercel deploys on push.
#
#   scripts/publish-site.sh                     build, copy, publish, verify live (/showroom/)
#   TARGET=showroomv2 scripts/publish-site.sh   same for /showroomv2/
#   scripts/publish-site.sh --dry-run           everything except the push and the live check
#
# Site repo location: $BILAXTEN_ART_DIR, else ~/bilaxten.art, else ~/Documents/Projects/bilaxten.art.
set -euo pipefail

repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
target="${TARGET:-showroom}"
case "$target" in ''|*[!a-z0-9-]*|-*) echo "HATA  TARGET must be lowercase letters, digits and dashes: $target" >&2; exit 1 ;; esac
url="https://bilaxten.art/$target/"
die() { printf 'HATA  %s\n' "$*" >&2; exit 1; }
say() { printf '\033[1m%s\033[0m\n' "$*"; }
dry=""
case "${1:-}" in "") ;; --dry-run) dry="--dry-run" ;; *) die "unknown argument: $1 (valid: --dry-run)" ;; esac

site="${BILAXTEN_ART_DIR:-}"
if [ -z "$site" ]; then
  for d in "$HOME/bilaxten.art" "$HOME/Documents/Projects/bilaxten.art"; do
    [ -d "$d/.git" ] && { site="$d"; break; }
  done
fi
[ -n "$site" ] && [ -d "$site/.git" ] || die "bilaxten.art repo not found (set BILAXTEN_ART_DIR)"
pm="$site/scripts/push-master.sh"
[ -f "$pm" ] || die "$pm missing (pull the bilaxten.art checkout)"

say "1. state"
[ -z "$(git -C "$repo" status --porcelain -- . ':!dist')" ] || die "uncommitted changes (commit first)"
rev="$(git -C "$repo" rev-parse --short HEAD)"
echo "ok    clean, $rev"

# in-place sed that works with both GNU (Windows, Linux) and BSD (macOS) sed
sedi() { sed -i.bak "$1" "$2" && rm -f "$2.bak"; }

say "2. build for /$target/"
out="$(mktemp -d)"
wt=""
cleanup() { rm -rf "$out"; [ -z "$wt" ] || git -C "$site" worktree remove --force "$wt" >/dev/null 2>&1 || true; }
trap cleanup EXIT
(cd "$repo" && node scripts/validate-product.mjs >/dev/null && node scripts/copy-decoders.mjs >/dev/null && MSYS2_ENV_CONV_EXCL=BASE_PATH BASE_PATH="/$target/" npx vite build --outDir "$out" --emptyOutDir >/dev/null) || die "build failed"
[ -s "$out/index.html" ] && [ -s "$out/products/turbofan/model.glb" ] || die "build output incomplete"
[ -s "$out/overview/index.html" ] || die "overview/index.html missing from the build"
[ -s "$out/story/index.html" ] || die "story/index.html missing from the build"
# index.html is the viewer ($url); overview/index.html is the sales page (${url}overview/); story/index.html is the scroll story (${url}story/). All need absolute link-preview URLs.
for page in index.html overview/index.html story/index.html; do
  case "$page" in index.html) purl="$url" ;; overview/*) purl="${url}overview/" ;; *) purl="${url}story/" ;; esac
  grep -q "\"/$target/assets/" "$out/$page" || die "$page does not use the /$target/ base"
  # Link previews need an absolute image URL.
  sedi "s#content=\"\./og\.png\"#content=\"https://bilaxten.art/$target/og.png\"#" "$out/$page"
  grep -q "content=\"https://bilaxten.art/$target/og.png\"" "$out/$page" || die "$page: og:image was not made absolute"
  sedi "s#content=\"\./og-url\"#content=\"$purl\"#" "$out/$page"
  grep -q "content=\"$purl\"" "$out/$page" || die "$page: og:url was not set"
  sedi "s#href=\"\./og-url\"#href=\"$purl\"#" "$out/$page"
  grep -q "rel=\"canonical\" href=\"$purl\"" "$out/$page" || die "$page: canonical was not set"
done
echo "ok    built, $(find "$out" -type f | wc -l | tr -d ' ') files, $(du -sk "$out" | cut -f1) kB"

say "3. copy into bilaxten.art master"
git -C "$site" fetch -q origin master
wt="$(mktemp -d)"
git -C "$site" worktree add -q --detach "$wt" origin/master
grep -qx "$target" <(sed -e 's/#.*//' "$wt/scripts/external-dirs.txt" | awk 'NF{print $1}') || die "$target is not in scripts/external-dirs.txt on origin/master: release the site branch with it first"
rm -rf "$wt/$target"
mkdir -p "$wt/$target"
cp -R "$out"/. "$wt/$target/"
git -C "$wt" add -A "$target"
if git -C "$wt" diff --cached --quiet; then
  echo "ok    live $target already at $rev"
else
  changed="$(git -C "$wt" diff --cached --name-only)"
  [ -z "$(printf '%s\n' "$changed" | grep -v "^$target/")" ] || die "unexpected changes outside $target/"
  git -C "$wt" commit -q -m "Showroom ($target): $rev" -m "Published from machine-showcase scripts/publish-site.sh. Only $target/ changes."
  bash "$pm" $dry "$wt" "$target/" || die "push-master failed, nothing published"
fi
[ -z "$dry" ] || { echo "ok    DRY-RUN done (nothing pushed, live check skipped)"; exit 0; }

say "4. verify live: $url"
want="$(sha256sum < "$out/index.html" | cut -d' ' -f1)"
for i in 1 2 3 4 5 6 7 8 9; do
  got="$(curl -fsS -H 'Cache-Control: no-cache' "${url}?v=$(date +%s)" 2>/dev/null | sha256sum | cut -d' ' -f1 || true)"
  [ "$want" = "$got" ] && { echo "ok    live = $rev  $url"; exit 0; }
  sleep 15
done
die "live still differs after ~2 min, check the Vercel deploy"
