#!/usr/bin/env bash
set -euo pipefail

echo "==> 1. Deteniendo backend si estaba activo"
sudo systemctl stop axion-backend 2>/dev/null || true

echo "==> 2. Restaurando respaldo de PostgreSQL en axion_hidroponia"
if [ -f /tmp/axion_hidroponia.sql ]; then
    sed -i '/^SET transaction_timeout /d' /tmp/axion_hidroponia.sql
    sudo -u postgres psql -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'axion_hidroponia' AND pid <> pg_backend_pid();" >/dev/null
    sudo -u postgres dropdb --if-exists axion_hidroponia
    sudo -u postgres createdb -O postgres axion_hidroponia
    sudo -u postgres psql -v ON_ERROR_STOP=1 -d axion_hidroponia -f /tmp/axion_hidroponia.sql >/dev/null
    rm -f /tmp/axion_hidroponia.sql
    echo "   Base de datos restaurada correctamente."
fi

echo "==> 3. Instalando backend y .env"
mv /tmp/hidroponia-backend-1.1.0.jar /opt/axion/backend/hidroponia-backend-1.1.0.jar
if [ -f /tmp/axion-ec2.env ]; then
    mv /tmp/axion-ec2.env /opt/axion/backend/.env
    chmod 600 /opt/axion/backend/.env
fi

echo "==> 4. Desplegando frontend y APK"
rm -rf /var/www/axion/*
tar -xzf /tmp/axion-dist.tar.gz -C /var/www/axion
rm -f /tmp/axion-dist.tar.gz

if [ -f /tmp/axion-iot-debug.apk ]; then
    # La version se toma de APK_VERSION; si no se indica, conserva la ya publicada
    # para que volver a desplegar nunca la haga retroceder.
    APP_VERSION="${APK_VERSION:-}"
    if [ -z "$APP_VERSION" ] && [ -f /var/www/axion-apk/app-version.json ]; then
        APP_VERSION=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' /var/www/axion-apk/app-version.json)
    fi
    APP_VERSION="${APP_VERSION:-1.2.0}"
    mv /tmp/axion-iot-debug.apk /var/www/axion-apk/axion-iot-debug.apk
    APK_SIZE=$(stat -c%s /var/www/axion-apk/axion-iot-debug.apk)
    APK_TS=$(stat -c%Y /var/www/axion-apk/axion-iot-debug.apk)
    # "disponible" lo exigen las versiones del APK anteriores al 14/12/2026 para
    # habilitar el boton de instalar; sin ese campo el actualizador falla.
    cat > /var/www/axion-apk/app-version.json <<EOF
{"disponible":true,"version":"${APP_VERSION}","buildTimestamp":${APK_TS}000,"apkUrl":"/axion-iot-debug.apk","sizeBytes":${APK_SIZE}}
EOF
fi

echo "==> 5. Configurando systemd y Nginx"
sudo mv /tmp/axion-backend.service /etc/systemd/system/axion-backend.service
sudo chmod 644 /etc/systemd/system/axion-backend.service
sudo systemctl daemon-reload
sudo systemctl enable axion-backend

sudo mv /tmp/nginx-axion.conf /etc/nginx/sites-available/axion
sudo ln -sf /etc/nginx/sites-available/axion /etc/nginx/sites-enabled/axion
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t

echo "==> 6. Iniciando servicios"
sudo systemctl restart axion-backend
sudo systemctl enable --now nginx
sudo systemctl reload nginx

echo "==> Esperando arranque de Spring Boot en puerto 8080..."
for i in $(seq 1 30); do
    if curl -fsS http://127.0.0.1:8080/api/v1/dashboard/resumen >/dev/null 2>&1; then
        echo "   Spring Boot respondiendo OK en el intento $i."
        break
    fi
    sleep 2
done

sudo systemctl is-active axion-backend nginx postgresql
free -h
