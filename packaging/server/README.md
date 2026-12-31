# 3D Virtual Office: the server

People join with the app; this is what they connect to. LiveKit, which carries the calls, is a program of
its own that you install next to it.

1. Put this folder at `/srv/office`, owned by a user `office`: `useradd --system --home-dir /srv/office office`.
2. `cp .env.example .env`, make it readable for that user only, and fill it in. For a password: `./office password`.
3. Say in `office.yaml` what your office looks like.
4. `cp office.service /etc/systemd/system/ && systemctl enable --now office`
5. Send HTTPS to port 8090 from whatever you already have for that, such as your ingress controller or load balancer.

For calls, get [LiveKit](https://github.com/livekit/livekit/releases) and put `livekit-server` in this folder or in the
`PATH`: the office starts it by itself. Or let the office use LiveKits that run elsewhere, such as the image
`livekit/livekit-server`: `OFFICE_LIVEKITS` in `.env`. Only Google Meet and no LiveKit at all is `call_providers: [meet]` in
`office.yaml`.

Open to the internet: 443 for the app, and for calls 7891 (TCP) and 7892 (UDP), straight to this computer and not through
a proxy.

To update, replace `office` and restart. If an app is too old or too new for the server, it says so. The server is released with
a `server/*` tag; see `packaging/RELEASE.md`.
