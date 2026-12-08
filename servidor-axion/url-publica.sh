#!/usr/bin/env bash
set -euo pipefail

echo "=== Estado de servicios AXIÓN-IOT ==="
for svc in axion-backend axion-web axion-tunnel; do
  printf "%-15s: %s\n" "$svc" "$(systemctl --user is-active "$svc.service" 2>/dev/null || true)"
done

echo ""
echo "=== URL pública HTTPS fija ==="

echo "https://arming-unvaried-renovate.ngrok-free.dev"
