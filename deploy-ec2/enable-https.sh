#!/usr/bin/env bash
set -euo pipefail

DOMAIN="axion-hidroponia.duckdns.org"
EMAIL="syshdropaxion@gmail.com"
EIP="3.17.35.63"

echo "==> 1. Verificando DNS desde EC2"
getent hosts "$DOMAIN" || true

echo "==> 2. Actualizando server_name en Nginx"
sudo sed -i "s/server_name _;/server_name ${DOMAIN} _;/" /etc/nginx/sites-available/axion
sudo nginx -t
sudo systemctl reload nginx

echo "==> 3. Instalando Certbot"
export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -y
sudo apt-get install -y certbot python3-certbot-nginx

echo "==> 4. Emitiendo certificado HTTPS con Let's Encrypt"
sudo certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --email "$EMAIL" --redirect

echo "==> 5. Actualizando CORS_ALLOWED_ORIGINS en el backend"
sed -i "s|^CORS_ALLOWED_ORIGINS=.*|CORS_ALLOWED_ORIGINS=https://${DOMAIN},http://${DOMAIN},http://${EIP},https://${EIP},http://localhost:5173,http://127.0.0.1:5173,http://localhost,https://localhost|" /opt/axion/backend/.env
sudo systemctl restart axion-backend

echo "==> 6. Verificando renovacion automatica y arranque"
sudo systemctl status certbot.timer --no-pager | head -n 5 || true
for i in $(seq 1 25); do
    if curl -fsS http://127.0.0.1:8080/api/v1/dashboard/resumen >/dev/null 2>&1; then
        echo "   Backend activo en intento $i."
        break
    fi
    sleep 2
done
