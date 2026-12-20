#!/usr/bin/env bash
# Which commit's images to use for a commit (P3-CI-002, ASSUMPTIONS D-23, docs/CD.md). Used by images.yml (to add a
# version tag) and cd.yml (to deploy a release), on GitHub's Ubuntu runners.
#
#   scripts/image-source.sh <commit>      prints a full SHA, or fails
#
# images.yml builds every commit pushed to dev and tags its nine images with the full SHA. A release tag usually
# points at such a commit, and then that is the answer. If it points at a commit that was never built, such as the
# merge commit dev -> main, a parent with exactly the same files (the same git tree) is used instead: the same source,
# so its images are what this commit would have built, and nothing is rebuilt (NFR-015). Anything else fails: a
# commit with different files needs its own images.
#
# Needs the commit's parents in the clone (actions/checkout with fetch-depth: 2) and read access to the registry.
# LMS_REGISTRY: the image name prefix (default ghcr.io/addasher/lms-).
set -euo pipefail

if [ $# -ne 1 ]; then
    echo "Usage: $0 <commit>" >&2
    exit 2
fi
registry="${LMS_REGISTRY:-ghcr.io/addasher/lms-}"
commit=$(git rev-parse --verify "$1^{commit}")
tree=$(git rev-parse "$commit^{tree}")
# The commit itself, then its parents.
for candidate in $(git rev-list --parents -n 1 "$commit"); do
    if [ "$(git rev-parse "$candidate^{tree}")" != "$tree" ]; then
        echo "$candidate: other files than $commit, not used" >&2
        continue
    fi
    if docker buildx imagetools inspect "${registry}config-server:$candidate" > /dev/null 2>&1; then
        echo "$candidate"
        exit 0
    fi
    echo "$candidate: no images in the registry" >&2
done
echo "::error::No images for $commit or for a parent with the same files. Tag a commit that images.yml built (a commit on dev), or merge it so its tree matches." >&2
exit 1
