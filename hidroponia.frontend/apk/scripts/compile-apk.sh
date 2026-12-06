#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APK_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ANDROID_DIR="${APK_DIR}/android"
OUT_DIR="${APK_DIR}/dist-apk"

SDK_PATH="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
if [ ! -d "${SDK_PATH}" ]; then
  echo "Error: No se encontró Android SDK en ${SDK_PATH}" >&2
  exit 1
fi

export ANDROID_HOME="${SDK_PATH}"
export ANDROID_SDK_ROOT="${SDK_PATH}"
echo "sdk.dir=${SDK_PATH}" > "${ANDROID_DIR}/local.properties"

echo "Compilando APK con Gradle usando SDK en ${SDK_PATH}..."
chmod +x "${ANDROID_DIR}/gradlew"
(
  cd "${ANDROID_DIR}"
  ./gradlew assembleDebug --no-daemon
)

BUILT_APK="${ANDROID_DIR}/app/build/outputs/apk/debug/app-debug.apk"
if [ ! -f "${BUILT_APK}" ]; then
  echo "Error: No se generó ${BUILT_APK}" >&2
  exit 1
fi

mkdir -p "${OUT_DIR}"
cp -f "${BUILT_APK}" "${OUT_DIR}/axion-iot-debug.apk"
echo "=========================================================="
echo "APK GENERADO CON ÉXITO:"
ls -lh "${OUT_DIR}/axion-iot-debug.apk"
echo "=========================================================="
