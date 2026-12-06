# AXIÓN - IOT | Empaquetado APK (Celular Android + Android TV)

Esta carpeta contiene toda la infraestructura aislada para generar el archivo `.apk` de **AXIÓN - IOT** sin modificar ningún archivo original de `hidroponia.frontend`.

## Comandos principales

```bash
cd hidroponia.frontend/apk

# 1. Recompilar el frontend web, sincronizar assets y compilar el APK:
npm run build:apk
```

El instalador final queda listo en:
- `dist-apk/axion-iot-debug.apk`

## Cómo conectarlo hoy (PC local) y mañana (VPS)

El mismo `.apk` sirve para ambos entornos **sin recompilar**:
1. Abre **AXIÓN - IOT** en tu celular o televisor TCL (Android TV / Google TV).
2. Toca el botón **Servidor API** (abajo a la izquierda).
3. Escribe:
   - **Hoy (red local)**: `http://192.168.1.X:8080` *(reemplaza por la IP local de tu PC con el puerto `8080` abierto en el firewall y tu IP agregada en `CORS_ALLOWED_ORIGINS`)*.
   - **En el VPS**: `https://tudominio.com`
4. Pulsa **Probar y Guardar**.
