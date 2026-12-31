#!/bin/sh
# Tries the Linux app in a container with Chromium and a virtual screen: no window and no sound here. Needs Docker and
# desktop/client; see the Makefile. Names of tests run only those, and PICTURES is a folder for what they look like.
set -e
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export CGO_ENABLED=0 GOOS=linux
go build -tags production -o "$work/app" .
(cd ../server && go build -o "$work/server" .)
cp ../server/office.yaml "$work/"
version="$(livekit-server --version | sed 's/[^0-9.]//g')"
docker build -q --build-arg "LIVEKIT=$version" -t office-linux-test test/linux >/dev/null
for test in ${*:-test side-by-side settings}; do
  docker run --rm --init -e DEBUG --shm-size=1g -v "$work:/office:ro" -v "$PWD/test/linux:/test:ro" -v "$PWD/../client/node_modules:/node_modules:ro" \
  -v "${PICTURES:-$work}:/pictures" office-linux-test node "/test/$test.mjs"
done
