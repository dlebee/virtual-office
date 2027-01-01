# 3D Virtual Office

A small virtual office, seen from above. Everybody is a small figure that can take a desk, walk around and meet
others. Companies run their own.

- `server/`: the Go server. It knows who is where, and runs LiveKit when enabled.
- `client/`: what people see (Preact and Three.js).
- `desktop/`: the app around it (Go). Wails makes its window on macOS and Windows. On Linux it is a window of Chrome or
  Chromium, as the WebKit of Ubuntu and Debian has no calls.
- `deploy/`: how to host the server on Kevaso. The settings of your office are in a folder of your own, like `deploy/example/`.

See [Boards in the office](BOARDS.md) for personal and shared 3D boards, Pocket Gecko and GitHub extensions.

## Start it

```sh
make setup      # once: LiveKit and the packages
make password   # once: choose the password, or get a strong one
make server     # http://localhost:8090
make desktop    # the app; type localhost:8090 as the server
```

`make package` only makes the app, in `desktop/bin`. `make test` tests the server and the client, and needs Chrome.
`make test-desktop` tests the app itself, with real windows, and `make test-linux` the Linux one, in Docker. `make client` shows the client in a browser, for working on it.

The app from `make package` is not signed by a known developer. On another Mac, open it once, then allow it in
System Settings > Privacy & Security. macOS asks for the camera and the microphone again after every new build.
`packaging/RELEASE.md` is about signed releases.

## How it works

**Meeting spots.** With LiveKit, the camera and the microphone are only on at a meeting spot, for the people at that spot. Nobody
sees or hears you at a desk or on the way. Every team has a couch in its office to meet on, there are places around the
fountain in the courtyard that look like open meeting rooms, and the common areas have larger ones. People can add more spots while the office is open. Those close when
the last person leaves.

**Offices.** Only the team can enter its office. Anybody can open a shared office, up to the number in the
configuration.

**Desks.** A desk has one owner, and stays theirs while they are away. Every desk is an electric standing desk: E moves it up or down, with everything on it.

**Chat.** With one person, with an office, with everyone, or at a meeting spot. The chat of a meeting spot is gone
when everyone leaves.

**Several offices.** The bar at the left has every office you are in, and + adds one. All of them stay connected and send
notifications, but only one LiveKit call at a time has the camera and the microphone. Cmd+1 to Cmd+9 (Ctrl elsewhere) change
between them. On a Mac, closing the window ends your LiveKit call, and messages still arrive.

Scroll out on the map as far as it goes, pause, and scroll out once more to see the offices next to each other. Scroll in on
one, or click its name, to go back to only that one. The button with two panes in the bar does the same. A click in an
office gives it the keys. Swipe sideways if they do not all fit.

**Looking.** Drag to move the map and scroll to get closer. Z and X turn it, V looks from above or from low; or drag with Shift,
with the right mouse button on a Mac, or with the wheel held down on Windows. The buttons at the right do the same.

**Walking.** WASD or the arrow keys, with Shift to run and Space to jump. Jump again right when you land, and you get faster with every hop. Jumping takes you over desks, tables, sofas and low walls, or onto them. Trees, shelves, the fountain and people stay in the way. Right-click or Control-click to choose Walk here, Run here, or an action for that place. Escape cancels. Stop beside your own chair to resume work in the last desk posture. The client remembers your choice of map or meeting grid. Stop on a meeting spot to join it and sit down.

**Reactions.** Press R, then a number: R 1 waves, R 3 claps, R 9 dances. The number alone works, too. The smiley button shows all of them with their keys, and **Change keys** is in its middle.

## Versions

The app and the server each speak a range of protocol versions, and get along if those meet. Otherwise the app says which
side needs an update, before anybody signs in. The ranges and what each version means are in `server/protocol.go` and
`client/src/protocol.ts`; change both together. The version of the app or the server is only shown and logged.

## Settings

`server/office.yaml` describes the building: teams, desks, meeting spots and limits. The map is made from that. With a
`center` number, a team or a common area gets a place closer to the courtyard; the highest is the closest. `server/.env` has the rest; see
`server/.env.example`. Restart the server after a change.

`OFFICE_STORE` says what outlives a restart: `memory` keeps nothing, `file` keeps the desks. Chats are never written
to the disk. Another way to keep things, such as a database, is another `Store` in `server/store.go`.

## Call providers

Set `call_providers` in `server/office.yaml` and restart the server. Update the desktop client too.

- `[livekit]` is the default and keeps automatic calls at meeting spots.
- `[meet]` runs without a LiveKit server or media ports. For local setup, run `cd client && npm install` to skip the LiveKit installation in `make setup`.
- `[livekit, meet]` has both next to each other: a spot starts on LiveKit, and anybody there with a Google account can
  click **Switch to Google Meet**, also in a ghost meeting. The meeting then opens for everybody at the spot, and for whoever comes later, inside the office window on a Mac, with buttons to make it smaller, to go on in Chrome and to leave. On Windows and Linux it opens in a Chrome window of its own, or in the usual browser without Chrome.
- `[meet, livekit]` starts on Meet if somebody at the spot has connected it, and on LiveKit if not.

Who arrives at a spot is in its call. Back from Meet to LiveKit each person clicks to join, as Meet may still have their microphone.

**More LiveKit servers.** `OFFICE_LIVEKITS` in `server/.env` lists them; `here` is the one that the office runs itself. A
meeting is on one server, for everybody in it, and a new one starts where the least is going on: calls count by how much
the server has to pass on, those of other offices too. The office sets up every call, so apps notice nothing, and only the
office has to reach the address in the list. Sound and pictures go straight to each server, which needs its own public
UDP and TCP port. When a server is gone, its meetings go on at another one after about a second. On Kevaso,
`deploy/livekit.sh OFFICE 2` starts two more as a silo set.

**Google Meet.** Use `OFFICE_AUTH=google` with the desktop client. Making meetings needs a client of your own at Google. It
has no secret:

1. In a project of your company at [Google Cloud](https://console.cloud.google.com), enable the Google Meet REST API.
2. Under Audience choose **Internal**. Then only accounts of your Google Workspace can connect Meet, and Google shows them
   no warning and needs no review. With External, and before Google reviewed it, people see a warning and only 100 can connect.
3. Under Data access add `https://www.googleapis.com/auth/meetings.space.created`.
4. Under Clients make one of the type **iOS** with the bundle ID `app.office.desktop`, and put its ID in `office.yaml`, as
   `google.client`. From then on people sign in with it, too; an Internal one only lets accounts of your Workspace in.

A client of the type "Desktop app" works as well. That one has a secret: put both in `server/.env`, see below.

Signing in to the office never asks for this, so nobody is kept out by it. The app asks when somebody first chooses
Google Meet at a spot. If they say no, or Google does, the calls of the office still work. The first person there who has
allowed it creates one meeting for everyone. A guest arriving first waits for an authorized person. It opens in the
system browser by itself. Leave the call separately in Meet. Emptying the spot or switching
providers clears the office link but does not end the Google call or revoke membership.

**The permission is the person's.** They connect Google once, and end it with the small arrow next to the switch. It stays
on their computer, sealed, so that only this office can use it and only for them. The server has the permission in memory while it runs, never on
its disk. While the consent screen is in Testing, Google ends permissions after 7 days, and the app asks again.

**Automatic invitations.** The server uses the organizer's grant
to [add members](https://developers.google.com/workspace/meet/api/guides/meeting-space-members) by verified
Google email as they enter. This shares their addresses with Google for the host's meeting, including people
already at the spot. It sends no Calendar or email invitations. Tell your team before enabling this feature.

Personal Gmail and other Workspace accounts must still be allowed into the office. Google controls admission.
Guest passes have no verified email. Guests and anyone Google cannot add automatically
(for example after the host token expires) can use the same button and may need host approval.
Meet handles its own media, permissions and encryption.

## Signing in

`OFFICE_AUTH` chooses the way: one password for everybody (`password`), or Google (`google`).

**Password.** The client makes two things from it:

- A proof, which goes to the server. If it is right, the server answers with an access token: a JWT that it signed,
  which says who you are. The client uses that from then on. The server only has a hash of the proof.
- A key, which never leaves the client. LiveKit calls and chats are encrypted with keys made from it, so the server passes
  them on but cannot read them. It does see who is where, and who writes to whom.

**Google.** Google says who you are, and `google.allow` in `office.yaml` says who may come in. There is no
password. You can be here with several computers at the same time. After a month, Google is asked again.

The server gives the key for LiveKit calls and chats to whoever it lets in, guests too. Nobody in between can read them, but
unlike with a password, whoever controls the server could. The key is made from `OFFICE_TOKEN_KEY` in `server/.env`: set that
to the output of `openssl rand -hex 32`, and keep it secret.

The app asks the server how people sign in, so every copy of it works with every office. Google needs no secret and nothing
to set up there: the server knows the client of the app, for offices without one of their own. Only the app for Linux does
not work with that yet. If you need it, or the apps before 0.1.0, make a client of the
type "Desktop app" in Google Cloud, and put its id and secret in `server/.env` (`OFFICE_GOOGLE_CLIENT_ID` and
`OFFICE_GOOGLE_CLIENT_SECRET`). The secret stays on the server. Also set `OFFICE_AUTH=google`, `google.allow`, and
`OFFICE_URL`: every address that people type for the office. The sign-in is made for the address that you typed, so
another office cannot use it here.

**Trying it alone.** Admins can call a test robot under Guests. It comes to their meeting spot, accepts invitations and copies their moves. Somebody on the server can answer for it, such as an AI: `office robot SOCKET` gives them its own chat with who called it, and the chats and calls of the meetings it is in. That is off unless `OFFICE_ROBOT_SOCKET` is set, and the robot says so when it comes to a meeting.

**The picture of an office.** `image:` in `office.yaml` is what the app shows in its list of offices.
It leaves with them, or after half an hour.

**Guests**, with Google only. The `admins` in `office.yaml` invite them by name, for some time, with a link and a code. Both
are needed, they work once and for one computer, and five wrong codes lock them. Set `OFFICE_STORE=file`, or a restart
forgets the guests. Guests type their full name when they join, and are shown with it and “(guest)”.

After 10 wrong tries from one address in 10 minutes, it has to wait.

What this does not protect from:

- Somebody who has the server's files can try to guess the password. Take a strong one. With Google, they have the key.
- Everybody who was inside had the key, guests too. Removing somebody keeps them out, but if they also got at what goes
  through the server, they could read it. When you do not trust somebody any more, change the password, or with
  Google `OFFICE_TOKEN_KEY`. That ends all sign-ins, chats and guests.
- The server says who is who. A bad one could show somebody under another name, or let in somebody who has the key.
- The page of an invitation comes from the server. A bad one could read the link there, and would then only have to
  guess the code. Pasting the link into the app avoids that page.
- Over plain http, others on the network can take your sign-in while you make it. And an address like
  `http://192.168.1.20:8090` can be another office in another network, so Google does not protect you as well there.
- Whoever leaves the company stays signed in for up to a month if the list has the whole company. Change
  `OFFICE_TOKEN_KEY` to end it sooner.

Another way to sign in is another `Auth` in `server/auth.go`.

## License

Copyright (C) 2026 David Lebee and the people who contributed.

This is free software under the [GNU Affero General Public License, version 3](LICENSE) only. You may use, change, share and sell
it. If you share it, or let others use a changed version over a network, offer them its source under the same license. It comes
without any warranty.

Not part of that license, and no permission to use them:

- The name "3D Virtual Office" and its logo, in `brand/` and in the icons of the app. Run the app and the server as they are
  with them; give a changed version that you share a name and a logo of its own.
- The names and logos of others, which belong to them: Google, LiveKit, GIPHY and KLIPY are trademarks of their owners.

Would the AGPL not work for your company, or do you want help with running an office? Ask in an
[issue](https://github.com/dlebee/virtual-office/issues). To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md).
