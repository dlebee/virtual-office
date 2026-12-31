# 3D Virtual Office: the server

People join with the app; this is what they connect to. LiveKit, which carries the calls, is in here too and starts by
itself.

1. Put this folder at `/srv/office`, owned by a user `office`: `useradd --system --home-dir /srv/office office`.
2. `cp .env.example .env`, make it readable for that user only, and fill it in. For a password: `./office password`.
3. Say in `office.yaml` what your office looks like.
4. `cp office.service /etc/systemd/system/ && systemctl enable --now office`
5. Put something with a certificate in front of port 8090, such as Caddy.

Open to the internet: 443 for the app, and for calls 7891 (TCP) and 7892 (UDP), straight to this computer and not through
a proxy.

To update, replace `office` and `livekit-server` and restart. If an app is too old or too new for the server, it says so.
The server is released with a `server/*` tag; LiveKit can also be released on its own with `livekit/*`. See
`packaging/RELEASE.md`.
