#!/usr/bin/env bash
# Install the kit's own openlabs-* skills (local, no network), then fetch the
# research skills listed in the lab's .agents/skills/vendor.json at the pinned
# upstream commit. Labs don't commit the skills; every run fetches them, and a
# checksum makes sure they are exactly the files a human reviewed.
#
#   openlabs skills-sync               fetch at the pin, verify treeSha256, install
#   openlabs skills-sync --bump <sha>  fetch at <sha>, write commit + treeSha256 to
#                                      vendor.json (a human reviews that change)
#
# SKILLS_DEST=<dir> installs somewhere other than .agents/skills (used by CI to
# compare two versions). Needs: curl, tar, node, shasum. No GitHub auth.
set -euo pipefail

root="$(cd "${OPENLABS_LAB_ROOT:-$PWD}" && pwd)"
engine="$(cd "$(dirname "$0")/.." && pwd)"
manifest="$root/.agents/skills/vendor.json"
dest="${SKILLS_DEST:-$root/.agents/skills}"

# The kit's skills come first and need no network, so an agent whose
# upstream fetch fails still has the pipeline and its rules.
mkdir -p "$dest"
for dir in "$engine"/skills/*/; do
  name="$(basename "$dir")"
  rm -rf "${dest:?}/$name"
  cp -R "$dir" "$dest/$name"
done
echo "Kit skills installed: $(cd "$engine/skills" && ls -d */ | tr -d / | tr '\n' ' ')"

mode="sync"
target=""
if [ "${1:-}" = "--bump" ]; then
  mode="bump"
  target="${2:-}"
  [ -n "$target" ] || { echo "usage: $0 --bump <commit-sha>" >&2; exit 2; }
fi

field() { node -p "const m=require(process.argv[1]);$1" "$manifest"; }
repo="$(field 'm.source.repo')"
pinned="$(field 'm.source.commit')"
expected="$(field 'm.source.treeSha256 || ""')"
skills="$(field 'm.skills.join(" ")')"
excludes="$(field 'm.exclude.join("\n")')"
commit="${target:-$pinned}"

# vendor.json is data: refuse anything that could reach outside the work folder.
[[ "$repo" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "vendor.json: bad source.repo" >&2; exit 1; }
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "vendor.json: commit must be a full 40-character sha" >&2; exit 1; }
for skill in $skills; do
  [[ "$skill" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "vendor.json: bad skill name: $skill" >&2; exit 1; }
done
while IFS= read -r path; do
  [ -z "$path" ] || [[ "$path" =~ ^[A-Za-z0-9_][A-Za-z0-9_./-]*$ && "$path" != *..* ]] \
    || { echo "vendor.json: bad exclude path: $path" >&2; exit 1; }
done <<< "$excludes"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl -fsSL "https://codeload.github.com/$repo/tar.gz/$commit" -o "$work/src.tgz"
mkdir "$work/src" "$work/stage"
tar -xzf "$work/src.tgz" -C "$work/src" --strip-components=1

for skill in $skills; do
  [ -d "$work/src/skills/$skill" ] || { echo "upstream has no skill: $skill" >&2; exit 1; }
  cp -R "$work/src/skills/$skill" "$work/stage/$skill"
done
while IFS= read -r path; do
  [ -n "$path" ] && rm -rf "$work/stage/$path"
done <<< "$excludes"

# Hash of every file path and content, independent of tarball compression.
actual="$(cd "$work/stage" && find . -type f -print0 | LC_ALL=C sort -z \
  | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1)"

if [ "$mode" = "sync" ] && [ -n "$expected" ] && [ "$actual" != "$expected" ]; then
  echo "Checksum mismatch for $repo@$commit:" >&2
  echo "  expected $expected" >&2
  echo "  got      $actual" >&2
  echo "Nothing installed. Do not run with unverified skills." >&2
  exit 1
fi

mkdir -p "$dest"
for skill in $skills; do
  rm -rf "${dest:?}/$skill"
  cp -R "$work/stage/$skill" "$dest/$skill"
done

if [ "$mode" = "bump" ]; then
  node -e "
const fs=require('fs');const p=process.argv[1];const m=JSON.parse(fs.readFileSync(p));
m.source.commit=process.argv[2];m.source.treeSha256=process.argv[3];
fs.writeFileSync(p,JSON.stringify(m,null,2)+'\n')" "$manifest" "$commit" "$actual"
  echo "Pinned $repo@$commit (treeSha256 $actual). Review the upstream diff before committing."
else
  echo "Skills synced: $repo@${commit:0:7}, checksum ok, into ${dest#"$root"/}"
fi
