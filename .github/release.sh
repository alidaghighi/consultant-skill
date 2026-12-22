#!/usr/bin/env bash
# Creates a GitHub release for the version in package.json, if it is new.
# Versions such as 0.3.0-nightly.1 become pre-releases, from the nightly branch only.
# DRY_RUN=1 prints the release instead of creating it.
set -euo pipefail

version=$(node -p "require('./package.json').version")
tag="v$version"
branch=${GITHUB_REF_NAME:-$(git branch --show-current)}

if git rev-parse --quiet --verify "refs/tags/$tag" >/dev/null; then
  echo "$tag is already released. Nothing to do."
  exit 0
fi

case "$branch:$version" in
  nightly:*-nightly.*)
    ref='#nightly'
    # "Latest" stays on the newest stable release.
    flags=(--prerelease --latest=false)
    exclude=()
    ;;
  nightly:* | *:*-*)
    echo "Version $version cannot be released from the branch '$branch'." >&2
    exit 1
    ;;
  *)
    ref=''
    flags=()
    # Stable notes cover everything since the last stable release.
    exclude=(--exclude '*-*')
    ;;
esac

previous=$(git describe --tags --abbrev=0 --match 'v*' ${exclude[@]+"${exclude[@]}"} 2>/dev/null || true)
notes=$(mktemp)
{
  if [ -n "$ref" ]; then
    echo "This is a nightly version for testing. It can break."
    echo
  fi
  echo "## Changes"
  echo
  git log --no-merges --invert-grep --grep='^chore: release ' --format='- %s' "${previous:+$previous..}HEAD"
  echo
  echo "## Install or update"
  echo
  if [ -n "$ref" ]; then
    echo "For Claude Code. If you have the stable version, first remove it with \`claude plugin uninstall consultant@consultant-skill\` and \`claude plugin marketplace remove consultant-skill\`. Then run:"
    echo
    echo '```bash'
    echo "claude plugin marketplace add alidaghighi/consultant-skill$ref"
    echo "claude plugin install consultant@consultant-skill"
    echo '```'
    echo
    echo "To update a nightly version, run \`claude plugin update consultant@consultant-skill\`."
  else
    echo "- **Claude Code:** \`/plugin install consultant --marketplace alidaghighi/consultant-skill\`, or \`claude plugin update consultant@consultant-skill\`"
    echo "- **Antigravity:** \`agy plugin install https://github.com/alidaghighi/consultant-skill\`"
  fi
  echo
  echo "Read [the risks](https://github.com/alidaghighi/consultant-skill/blob/$tag/README.md#before-you-install) before you install."
  if [ -n "$previous" ]; then
    echo
    echo "**Full changelog**: https://github.com/alidaghighi/consultant-skill/compare/$previous...$tag"
  fi
} > "$notes"

if [ -n "${DRY_RUN:-}" ]; then
  echo "Would release $tag from $branch at $(git rev-parse --short HEAD), flags: ${flags[*]-}"
  cat "$notes"
  exit 0
fi

gh release create "$tag" --target "$(git rev-parse HEAD)" --title "$tag" --notes-file "$notes" ${flags[@]+"${flags[@]}"}
