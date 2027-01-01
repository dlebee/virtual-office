#!/bin/sh
# Runs in the VM, as root, as often as you like: installs what the office needs. deploy.sh brings the office itself, and
# livekit.sh the servers for the calls. The ingress of the cluster has the certificate.
set -eu

id office >/dev/null 2>&1 || useradd --system --home-dir /srv/office --shell /usr/sbin/nologin office
install -d -o office -g office -m 750 /srv/office
[ -e /srv/office/.env ] || install -o office -g office -m 600 /dev/stdin /srv/office/.env <<EOF
OFFICE_STORE=file
OFFICE_STORE_FILE=/srv/office/office-state.json
OFFICE_TOKEN_KEY=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d " \n")
EOF

cat > /etc/systemd/system/office.service <<'EOF'
[Unit]
After=network-online.target
Wants=network-online.target
[Service]
User=office
WorkingDirectory=/srv/office
ExecStart=/srv/office/office
Restart=always
RestartSec=2
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/srv/office
ProtectHome=true
PrivateTmp=true
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --quiet office
