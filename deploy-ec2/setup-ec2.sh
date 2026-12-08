#!/usr/bin/env bash
set -euo pipefail

echo "==> 1. Configurando swap de 2 GB para t3.micro"
if ! swapon --show | grep -q "/swapfile"; then
    sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    if ! grep -q "^/swapfile " /etc/fstab; then
        echo "/swapfile none swap sw 0 0" | sudo tee -a /etc/fstab >/dev/null
    fi
fi
sudo sysctl -w vm.swappiness=20 >/dev/null
echo "vm.swappiness=20" | sudo tee /etc/sysctl.d/99-axion-swap.conf >/dev/null

echo "==> 2. Instalando Java 21, PostgreSQL y Nginx"
export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -y
sudo apt-get install -y openjdk-21-jre-headless postgresql postgresql-contrib nginx

echo "==> 3. Ajustando memoria de PostgreSQL para instancia de 1 GB"
PG_CONF_DIR=$(ls -d /etc/postgresql/*/main/conf.d | head -n 1)
sudo tee "$PG_CONF_DIR/99-axion-t3micro.conf" >/dev/null <<'EOF'
shared_buffers = 128MB
work_mem = 4MB
maintenance_work_mem = 64MB
effective_cache_size = 256MB
max_connections = 40
EOF

sudo systemctl enable --now postgresql
sudo systemctl restart postgresql

echo "==> 4. Creando base de datos axion_hidroponia"
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'postgres';"
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='axion_hidroponia'" | grep -q 1; then
    sudo -u postgres createdb -O postgres axion_hidroponia
fi

echo "==> 5. Preparando directorios de despliegue"
sudo mkdir -p /opt/axion/backend /var/www/axion /var/www/axion-apk
sudo chown -R ubuntu:ubuntu /opt/axion /var/www/axion /var/www/axion-apk

echo "==> Provisionamiento base completado."
