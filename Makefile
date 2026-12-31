.PHONY: setup build server client desktop package client-for-desktop test test-desktop test-linux password

# What it needs besides Go and Node (macOS)
setup:
	brew install livekit
	cd client && npm install

build:
	mkdir -p build
	cd server && go build -o ../build/office .
	cd client && npm run build

# Sets the password. Needed once, before the first start.
password:
	cd server && go run . password

server:
	cd server && go run .

# The client in a browser, for working on it, at http://localhost:5173
client:
	cd client && npm run dev

# Makes the desktop app and starts it
desktop: package
	open desktop/bin/Office.app

# Makes the desktop app for this computer's own use: desktop/bin/Office.app. For others, see packaging/RELEASE.md.
package: client-for-desktop
	desktop/package-mac.sh

client-for-desktop:
	cd client && npx tsc -b && npx vite build --outDir ../desktop/client --emptyOutDir

test:
	cd server && go vet ./... && go test -race ./...
	cd client && npm run build && npm test

# The Linux app, in a container: no windows. Needs Docker.
test-linux: client-for-desktop
	desktop/test/linux/run.sh

# Opens windows of the test app, and takes some minutes
test-desktop: client-for-desktop
	TAGS=drive ARCHS=$$(go env GOARCH) desktop/package-mac.sh
	cd desktop && go vet ./... && go test ./... && node test/boards.mjs && node test/desktop.mjs && node test/encryption.mjs && node test/google.mjs

# The world clock is a plugin that draws itself. Any clang that knows wasm32 does, with wasm-ld.
CLANG ?= /opt/homebrew/opt/llvm/bin/clang
clock:
	cd client/src/extensions && $(CLANG) --target=wasm32 -Oz -nostdlib -mbulk-memory -Wall -Wl,--no-entry,--import-memory,--strip-all,-z,stack-size=8192 clock.c -o clock.wasm
	printf '{\n  "api": "drawing/1",\n  "name": "World Clock",\n  "sha256": "%s",\n  "requests": []\n}\n' $$(shasum -a 256 client/src/extensions/clock.wasm | cut -d" " -f1) > client/src/extensions/clock.json
