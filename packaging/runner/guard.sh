#!/bin/bash
# Runs before every job of this runner, before any step. A pull request brings its own workflow files, so
# the workflow can't be trusted to keep others out: only the release workflow on a client/* tag may use this
# Mac. Server and LiveKit tags do not. Only the owner should be able to push those tags.
# Root owns this file. A failed check alone isn't enough, as steps with "if: always()" would still
# run, so the whole runner is killed. launchd starts it again.
# add.sh fills in the repository.
PATH=/usr/bin:/bin
repo="@REPO@"
if [[ "$GITHUB_REPOSITORY" == "$repo" && "$GITHUB_EVENT_NAME" == push \
   && "$GITHUB_REF" =~ ^refs/tags/client/[0-9][0-9A-Za-z.-]*$ && "$GITHUB_JOB" == macos \
   && "$GITHUB_WORKFLOW_REF" == "$repo/.github/workflows/release.yml@$GITHUB_REF" ]]; then
  echo "allowed: release $GITHUB_REF"; exit 0
fi
echo "$(date -u +%FT%TZ) refused: $GITHUB_REPOSITORY $GITHUB_EVENT_NAME $GITHUB_REF $GITHUB_JOB $GITHUB_WORKFLOW_REF by $GITHUB_ACTOR" | tee -a "$HOME/refused.log"
kill -9 -1
exit 1
