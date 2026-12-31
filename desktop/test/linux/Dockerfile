ARG LIVEKIT
FROM livekit/livekit-server:v$LIVEKIT AS livekit
FROM debian:13
RUN apt-get update -qq && apt-get install -qy --no-install-recommends chromium xvfb xauth dbus-x11 nodejs procps curl fonts-dejavu-core xdotool >/dev/null \
  && useradd -m ana && useradd -m ben
COPY --from=livekit /livekit-server /usr/local/bin/livekit-server
