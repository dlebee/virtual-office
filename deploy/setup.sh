#!/bin/sh
# Runs in the VM, as root, as often as you like: installs what the office needs. deploy.sh brings the office itself, and
# livekit.sh the servers for the calls. FRONT is who has the certificate: ingress, the cluster's own, or caddy, in the VM.
set -eu
NAME=$1
FRONT=$2
CADDY=2.11.9

[ "$FRONT" = ingress ] || { # the demo office, until its name points to the ingress as well
fetch() { # url, file, checksum file, checksum program
  curl -fsSL -o "$2" "$1/$2" && curl -fsSL -o sums "$1/$3" && grep " $2\$" sums | "$4" -c -
}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT; cd "$work"
[ "$(caddy version 2>/dev/null | cut -d' ' -f1)" = "v$CADDY" ] || {
  fetch "https://github.com/caddyserver/caddy/releases/download/v$CADDY" "caddy_${CADDY}_linux_amd64.tar.gz" "caddy_${CADDY}_checksums.txt" sha512sum
  tar xzf caddy_*.tar.gz caddy && install caddy /usr/local/bin/caddy
}
id caddy >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/caddy --shell /usr/sbin/nologin caddy
install -d -m 755 /etc/caddy
cat > /etc/caddy/Caddyfile <<EOF
{
	servers { # who is asking, through Cloudflare (cloudflare.com/ips) and nobody else
		trusted_proxies static 10.64.0.0/16 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
		client_ip_headers CF-Connecting-IP
	}
}
# Until the name points to the ingress of the cluster: that asks here without TLS, and gets its certificate through here.
http://$NAME, https://$NAME {
	handle /.well-known/acme-challenge/* {
		reverse_proxy http://147.135.11.54:80
	}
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
systemctl daemon-reload
systemctl enable --quiet caddy
systemctl restart caddy
}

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
[ "$FRONT" != ingress ] || ! [ -e /etc/systemd/system/caddy.service ] || { # it was there before
  systemctl disable --quiet --now caddy
  rm -f /etc/systemd/system/caddy.service /usr/local/bin/caddy
  systemctl daemon-reload
}
