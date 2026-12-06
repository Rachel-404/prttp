#!/usr/bin/env bash
set -euo pipefail

SDK_ROOT="${ANDROID_HOME:-$HOME/Android/Sdk}"
CMDLINE_DIR="${SDK_ROOT}/cmdline-tools/latest"
ZIP_TMP="/tmp/android-commandlinetools-linux.zip"
CMDLINE_URL="https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"

mkdir -p "${SDK_ROOT}/cmdline-tools"

if [ ! -x "${CMDLINE_DIR}/bin/sdkmanager" ]; then
  echo "[1/3] Descargando Android Command-Line Tools oficial (~147 MB)..."
  curl -fL --connect-timeout 5 --retry 2 -o "${ZIP_TMP}" "${CMDLINE_URL}"
  echo "[2/3] Extrayendo herramientas en ${CMDLINE_DIR}..."
  rm -rf "${SDK_ROOT}/cmdline-tools/cmdline-tools" "${CMDLINE_DIR}"
  unzip -q "${ZIP_TMP}" -d "${SDK_ROOT}/cmdline-tools"
  mv "${SDK_ROOT}/cmdline-tools/cmdline-tools" "${CMDLINE_DIR}"
  rm -f "${ZIP_TMP}"
fi

echo "[3/3] Instalando paquetes mínimos del SDK (platform-tools, android-34, build-tools;34.0.0)..."
yes | "${CMDLINE_DIR}/bin/sdkmanager" --sdk_root="${SDK_ROOT}" --licenses >/dev/null 2>&1 || true
"${CMDLINE_DIR}/bin/sdkmanager" --sdk_root="${SDK_ROOT}" \
  "platform-tools" \
  "platforms;android-34" \
  "build-tools;34.0.0"

echo "OK: Android SDK listo en ${SDK_ROOT}"
