#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 VPS (run as root on the server):
#   bash server-setup.sh
# Installs Docker from Docker's own apt repository, opens only SSH/HTTP/HTTPS, enables automatic
# security updates and creates /opt/motoride.
set -euo pipefail

apt-get update
apt-get install -y ca-certificates curl gnupg ufw unattended-upgrades rsync

install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

dpkg-reconfigure -f noninteractive unattended-upgrades

mkdir -p /opt/motoride
echo "✔ Server ready. Next, from your Mac: scripts/deploy/push.sh root@<server>"
