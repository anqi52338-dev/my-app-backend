#!/usr/bin/env bash
set -euo pipefail
cd /home/ubuntu
node=/usr/bin/node
"$node" test.cjs
if ! getent passwd rosephone >/dev/null; then useradd --system --home /var/lib/rose-phone --shell /usr/sbin/nologin rosephone; fi
install -d -o root -g root -m 0755 /opt/rose-phone
install -d -o rosephone -g rosephone -m 0700 /var/lib/rose-phone
install -o root -g root -m 0644 server.cjs /opt/rose-phone/server.cjs
if [ ! -f /etc/rose-phone.env ]; then
  invite="$(openssl rand -hex 32)"
  printf 'ROSE_DATA=/var/lib/rose-phone\nROSE_PORT=3101\nROSE_ORIGIN=https://anqi52338-dev.github.io\nROSE_INVITE=%s\n' "$invite" > /etc/rose-phone.env
  chmod 0600 /etc/rose-phone.env
fi
install -o root -g root -m 0644 rose-phone.service /etc/systemd/system/rose-phone.service
systemctl daemon-reload
systemctl enable --now rose-phone.service
systemctl restart rose-phone.service
systemctl is-active rose-phone.service
curl --fail --silent http://127.0.0.1:3101/health
