A version to try, for Windows and macOS.

### New
- Google Meet is part of signing in: Google asks for it on the same page. Tick the box for Google Meet there, and you can move a call to Meet with one click. The app tells you so before it opens Google.
- If you did not tick it, the app says so when you want Google Meet, and lets you add it.
- An office can let you sign in with Google inside the app (Mac). Then its Google Meet is signed in as well: one sign-in for both.
- Before a Meet, the app checks that you are signed in to Google where Meet runs. If not, you sign in first, so nobody lands in a meeting they cannot join.
- Reactions have keys: press R, then a number. The wheel shows them.

### Better
- Signing out of an office signs out of everything there: the office, Google Meet, and the Google account of its browser.
- Offices need no secret from Google any more.
- When Google refuses a permission for Meet, the app asks again instead of showing a wrong message.

### For who runs an office
- The settings in `office.yaml` are written as in Kubernetes now: `callProviders`, `hallwaySpots`, `keepDesksDays` and so on. Rename them when you update the server.
- New: `google.signIn: browser` (the usual one) or `app`.
- The server and the app belong together: update both.

### Which file
- Windows: `windows-x64.msi`, or `windows-arm64.msi` for a computer with an ARM chip.
- Mac: `macos-universal.dmg`, for Apple and Intel chips.
