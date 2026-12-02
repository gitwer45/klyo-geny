#!/usr/bin/env bash
set -euo pipefail

# KLYO Ubuntu VPS Provisioning Script (Node.js 22 + PostgreSQL + Nginx + Certbot)
# Run on your Ubuntu VPS as root after cloning your GitHub repo into /var/www/klyo.

APP_DIR="/var/www/klyo"
DOMAIN="${1:-}"

echo "[1/6] Installing system packages (curl, git, nginx, certbot, postgresql)..."
apt-get update -y
apt-get install -y curl git nginx certbot python3-certbot-nginx postgresql postgresql-contrib

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 22 ]; then
  echo "[2/6] Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "[3/6] Installing dependencies and building KLYO frontend..."
cd "$APP_DIR"
npm ci
npm run build
chown -R www-data:www-data "$APP_DIR"

echo "[4/6] Configuring systemd service..."
cp "$APP_DIR/deploy/klyo.service" /etc/systemd/system/klyo.service
systemctl daemon-reload
systemctl enable klyo
systemctl restart klyo

echo "[5/6] Configuring Nginx reverse proxy..."
cp "$APP_DIR/deploy/nginx-klyo.conf" /etc/nginx/sites-available/klyo
ln -sf /etc/nginx/sites-available/klyo /etc/nginx/sites-enabled/klyo
rm -f /etc/nginx/sites-enabled/default
if [ -n "$DOMAIN" ]; then
  sed -i "s/server_name _;/server_name $DOMAIN;/" /etc/nginx/sites-available/klyo
fi
nginx -t
systemctl reload nginx

echo "[6/6] Setup complete."
if [ -n "$DOMAIN" ]; then
  echo "Run Certbot HTTPS setup: certbot --nginx -d $DOMAIN"
else
  echo "Access KLYO via http://$(hostname -I | awk '{print $1}'). Point a domain to activate HTTPS with certbot --nginx."
fi
