#!/usr/bin/env bash
# Creates a GitHub release for the version in package.json, if it is new.
# DRY_RUN=1 prints the release instead of creating it.
set -euo pipefail

version=$(node -p "require('./package.json').version")
tag="v$version"

if git rev-parse --quiet --verify "refs/tags/$tag" >/dev/null; then
  echo "$tag is already released. Nothing to do."
  exit 0
fi

previous=$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || true)
notes=$(mktemp)
{
  echo "## Changes"
  echo
  git log --no-merges --invert-grep --grep='^chore: release ' --format='- %s' "${previous:+$previous..}HEAD"
  echo
  echo "## Install or update"
  echo
  echo "- **Claude Code:** \`/plugin install consultant --marketplace alidaghighi/consultant-skill\`, or \`claude plugin update consultant@consultant-skill\`"
  echo "- **Antigravity:** \`agy plugin install https://github.com/alidaghighi/consultant-skill\`"
  echo
  echo "Read [the risks](https://github.com/alidaghighi/consultant-skill/blob/$tag/README.md#before-you-install) before you install."
  if [ -n "$previous" ]; then
    echo
    echo "**Full changelog**: https://github.com/alidaghighi/consultant-skill/compare/$previous...$tag"
  fi
} > "$notes"

if [ -n "${DRY_RUN:-}" ]; then
  echo "Would release $tag from $(git rev-parse --short HEAD):"
  cat "$notes"
  exit 0
fi

gh release create "$tag" --target "$(git rev-parse HEAD)" --title "$tag" --notes-file "$notes"
