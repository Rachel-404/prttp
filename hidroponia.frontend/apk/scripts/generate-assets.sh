#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APK_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
LOGO_SRC="${APK_DIR}/../public/img/logo.png"
RES_DIR="${APK_DIR}/android/app/src/main/res"

if [ ! -f "${LOGO_SRC}" ]; then
  echo "Error: No se encontró ${LOGO_SRC}" >&2
  exit 1
fi

if [ ! -d "${RES_DIR}" ]; then
  echo "Error: Aún no existe ${RES_DIR}. Ejecuta primero npx cap add android." >&2
  exit 1
fi

echo "Generando íconos Android, Splash Screen (#0b1120) y Banner Android TV desde logo.png..."

generar_icono() {
  local carpeta="$1"
  local tam="$2"
  local logo_tam=$(( tam * 72 / 100 ))
  mkdir -p "${RES_DIR}/${carpeta}"

  # Ícono cuadrado con esquinas limpias y fondo #0b1120
  magick -size "${tam}x${tam}" xc:"#0b1120" \
    \( "${LOGO_SRC}" -resize "${logo_tam}x${logo_tam}" \) \
    -gravity center -composite \
    "${RES_DIR}/${carpeta}/ic_launcher.png"

  cp "${RES_DIR}/${carpeta}/ic_launcher.png" "${RES_DIR}/${carpeta}/ic_launcher_round.png"

  # Foreground adaptativo transparente (safe zone 66%)
  local fg_tam=$(( tam * 108 / 48 ))
  local fg_logo=$(( fg_tam * 56 / 100 ))
  magick -size "${fg_tam}x${fg_tam}" xc:none \
    \( "${LOGO_SRC}" -resize "${fg_logo}x${fg_logo}" \) \
    -gravity center -composite \
    "${RES_DIR}/${carpeta}/ic_launcher_foreground.png"
}

generar_icono "mipmap-mdpi" 48
generar_icono "mipmap-hdpi" 72
generar_icono "mipmap-xhdpi" 96
generar_icono "mipmap-xxhdpi" 144
generar_icono "mipmap-xxxhdpi" 192

# Fondo adaptativo #0b1120
mkdir -p "${RES_DIR}/values"
cat > "${RES_DIR}/values/ic_launcher_background.xml" << 'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0B1120</color>
</resources>
EOF

# Splash Screen oscuro #0b1120 (universal + portrait/landscape)
mkdir -p "${RES_DIR}/drawable"
magick -size 1280x1280 xc:"#0b1120" \
  \( "${LOGO_SRC}" -resize 360x360 \) \
  -gravity center -composite \
  "${RES_DIR}/drawable/splash.png"

for dir_sp in drawable-port-hdpi drawable-port-xhdpi drawable-port-xxhdpi drawable-port-xxxhdpi \
              drawable-land-hdpi drawable-land-xhdpi drawable-land-xxhdpi drawable-land-xxxhdpi; do
  if [ -d "${RES_DIR}/${dir_sp}" ]; then
    cp "${RES_DIR}/drawable/splash.png" "${RES_DIR}/${dir_sp}/splash.png"
  fi
done

# Banner oficial 320x180 para Android TV / Google TV (TCL, Sony, Xiaomi, Chromecast)
mkdir -p "${RES_DIR}/drawable-xhdpi"
magick -size 320x180 xc:"#0b1120" \
  \( "${LOGO_SRC}" -resize 120x120 \) \
  -gravity center -composite \
  "${RES_DIR}/drawable-xhdpi/tv_banner.png"

echo "OK: Íconos, Splash Screen y Banner TV generados correctamente."
