#!/usr/bin/env bash
# Create a release: tag the latest main with the next version and push the tag.
# The CI/CD pipeline then publishes the image to ghcr.io/tghcastro/capital-care-v2 as
# <version>, <major>.<minor> and sha-<sha>, smoke-checks the published image and creates the
# GitHub Release with notes made from the commits (CAP-37).
# Policy: docs/tech/definitions/ci-cd.md#releases.
#
# Usage: scripts/release.sh [--dry-run] [<version>]
#   no version   the version comes from the commits since the last release tag:
#                feat -> minor, fix -> patch. It refuses when there is nothing to release
#                (only chore/docs/test/refactor) or when a breaking change needs a major
#                version: then the owner chooses the version and passes it.
#   <version>    MAJOR.MINOR.PATCH (a leading "v" is accepted), higher than the last release.
#   --dry-run    print the version and the release notes; create and push nothing.
set -euo pipefail

usage() {
  echo "Usage: $0 [--dry-run] [<version>]   (e.g. $0, or $0 1.2.3)" >&2
  exit 1
}

dry_run=false
requested=""
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=true ;;
    -*) usage ;;
    *) [ -z "$requested" ] || usage; requested="$arg" ;;
  esac
done

cd "$(git rev-parse --show-toplevel)"
notes_py="scripts/release_notes.py"

if [ -n "$(git status --porcelain)" ]; then
  echo "Error: working tree has uncommitted changes. Commit or stash them first." >&2
  exit 1
fi

git fetch --quiet origin main --tags
git checkout --quiet main
git merge --ff-only --quiet origin/main

last="$(git tag --merged HEAD --list 'v*' --sort=-v:refname | grep -E '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' | head -n 1 || true)"
read -r bump computed <<< "$(python3 "$notes_py" next-version --ref HEAD)"

if [ -n "$requested" ]; then
  version="${requested#v}"
  if ! [[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
    echo "Error: '$requested' is not a valid version. Use MAJOR.MINOR.PATCH, e.g. 1.2.3" >&2
    exit 1
  fi
  if [ -n "$last" ]; then
    highest="$(printf '%s\n%s\n' "${last#v}" "$version" | sort -V | tail -n 1)"
    if [ "$version" = "${last#v}" ] || [ "$highest" != "$version" ]; then
      echo "Error: $version is not higher than the last release ${last}." >&2
      exit 1
    fi
  fi
else
  case "$bump" in
    none)
      echo "Nothing to release: no feat or fix commit since ${last:-the first commit}." >&2
      echo "To release anyway, pass the version: $0 <version>" >&2
      exit 1
      ;;
    major)
      echo "A breaking change since ${last:-the first commit} needs a major version (${computed})." >&2
      echo "The owner chooses it: $0 <version>" >&2
      exit 1
      ;;
  esac
  version="$computed"
fi
tag="v${version}"

if git rev-parse -q --verify "refs/tags/${tag}" >/dev/null; then
  echo "Error: tag ${tag} already exists." >&2
  exit 1
fi

commit="$(git rev-parse --short HEAD)"
echo "Release ${tag} (commits since ${last:-the first commit} ask for: ${bump}) on main at ${commit}: $(git log -1 --format=%s)"
echo
python3 "$notes_py" notes --tag "$tag" --ref HEAD

if [ "$dry_run" = true ]; then
  echo "Dry run: no tag was created."
  exit 0
fi

git tag -a "$tag" -m "Release ${tag}"
git push origin "$tag"

echo
echo "Pushed ${tag}. The pipeline will publish ghcr.io/tghcastro/capital-care-v2:${version},"
echo "smoke-check it and create the GitHub Release."
echo "Watch it at: https://github.com/tghcastro/capital-care-v2/actions"
