#!/bin/sh
# Runs in the VM, as root, as often as you like: installs what the office needs. deploy.sh brings the office itself.
set -eu
IP=147.135.15.26
NAME=demo-office.mslink.net # an A record to that address, proxied by Cloudflare. Calls go straight to the address, not over the name
CADDY=2.11.9
LIVEKIT=1.14.1

fetch() { # url, file, checksum file, checksum program
  curl -fsSL -o "$2" "$1/$2" && curl -fsSL -o sums "$1/$3" && grep " $2\$" sums | "$4" -c -
}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT; cd "$work"
[ "$(caddy version 2>/dev/null | cut -d' ' -f1)" = "v$CADDY" ] || {
  fetch "https://github.com/caddyserver/caddy/releases/download/v$CADDY" "caddy_${CADDY}_linux_amd64.tar.gz" "caddy_${CADDY}_checksums.txt" sha512sum
  tar xzf caddy_*.tar.gz caddy && install caddy /usr/local/bin/caddy
}
livekit-server --version 2>/dev/null | grep -q "$LIVEKIT" || {
  fetch "https://github.com/livekit/livekit/releases/download/v$LIVEKIT" "livekit_${LIVEKIT}_linux_amd64.tar.gz" checksums.txt sha256sum
  tar xzf livekit_*.tar.gz livekit-server && install livekit-server /usr/local/bin/livekit-server
}

id office >/dev/null 2>&1 || useradd --system --home-dir /srv/office --shell /usr/sbin/nologin office
id caddy >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/caddy --shell /usr/sbin/nologin caddy
install -d -o office -g office -m 750 /srv/office
install -d -m 755 /etc/caddy
[ -e /srv/office/.env ] || install -o office -g office -m 600 /dev/stdin /srv/office/.env <<EOF
OFFICE_STORE=file
OFFICE_STORE_FILE=/srv/office/office-state.json
OFFICE_ADDR=127.0.0.1:8090
OFFICE_MEDIA_IP=$IP
EOF

cat > /etc/caddy/Caddyfile <<EOF
{
	servers { # who is asking, through Cloudflare (cloudflare.com/ips) and nobody else
		trusted_proxies static 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
		client_ip_headers CF-Connecting-IP
	}
}
$NAME {
	reverse_proxy 127.0.0.1:8090 {
		header_up X-Forwarded-For {client_ip}
	}
}
EOF
cat > /etc/systemd/system/caddy.service <<'EOF'
[Unit]
After=network-online.target
Wants=network-online.target
[Service]
User=caddy
ExecStart=/usr/local/bin/caddy run --config /etc/caddy/Caddyfile
ExecReload=/usr/local/bin/caddy reload --config /etc/caddy/Caddyfile --force
AmbientCapabilities=CAP_NET_BIND_SERVICE
ProtectSystem=full
PrivateTmp=true
Restart=always
[Install]
WantedBy=multi-user.target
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
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/srv/office
ProtectHome=true
PrivateTmp=true
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --quiet caddy office
systemctl restart caddy
