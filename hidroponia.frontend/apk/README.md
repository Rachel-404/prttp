# AXIÓN - IOT | Empaquetado APK (Celular Android + Android TV)

Esta carpeta contiene toda la infraestructura aislada para generar el archivo `.apk` de **AXIÓN - IOT** sin modificar ningún archivo original de `hidroponia.frontend`.

## Comandos principales

### Compilar e instalar directamente en una TV (Windows, Linux o macOS)

Desde la raíz del repositorio:

```bash
npm --prefix hidroponia.frontend/apk run tv:deploy
```

Este comando compila el frontend, sincroniza Capacitor, genera el APK, verifica su
paquete y firma, instala con `adb install -r`, abre la aplicación en la TV y
comprueba el resultado. Las siguientes ejecuciones conservan los datos de la edición
de desarrollo. No publica nada en AWS ni modifica el backend.

La comprobación final mira que la aplicación quedó en primer plano, que su servidor
responde, que el latido llega y que las tres vistas del panel entran completas, sin
desplazamiento. Guarda una captura de cada vista en `dist-apk/verificacion-tv/` y el
resultado en `dist-apk/ultima-instalacion-tv.json`. Se omite con `--sin-verificar`.

Por defecto instala **AXIÓN-IOT Desarrollo** (`com.axion.hidroponia.dev`) junto a la
aplicación oficial. Así se puede trabajar con una clave local sin reemplazar la
instalación oficial de la pantalla. Los APK y el respaldo de la versión anterior
quedan en `dist-apk/`, junto con `ultima-instalacion-tv.json` al completar la instalación.

Requisitos:

- Node.js y las dependencias instaladas con `npm ci` tanto en el frontend como en `apk/`.
- **JDK 17 para Android**: Capacitor 6 y Gradle 8.2.1 declaran Java 17. El backend
  Spring Boot conserva su requisito independiente de **Java 21**.
- Android SDK con `platform-tools`, `platforms;android-34` y `build-tools;34.0.0`.
- La TV vinculada mediante depuración inalámbrica y accesible desde la computadora.

Copia `.tv.example.json` a `.tv.local.json` y ajusta `device`, `mac`, `sdkRoot`,
`javaHome`, `adb` y `scrcpy`. El archivo local está excluido de Git. También se respetan `JAVA_HOME`,
`ANDROID_HOME` / `ANDROID_SDK_ROOT` y `ADB`; el comando solo ajusta el entorno de sus
procesos, sin cambiar la configuración global. Los iconos y el splash ya están
versionados y se reutilizan; no se necesitan Bash ni ImageMagick para este flujo.

Otros comandos, desde la raíz del repositorio:

```bash
npm --prefix hidroponia.frontend/apk run tv:view     # ver y controlar la TV con scrcpy
npm --prefix hidroponia.frontend/apk run tv:verify   # solo comprobar, sin compilar
node hidroponia.frontend/apk/scripts/deploy-tv.mjs --check
node hidroponia.frontend/apk/scripts/deploy-tv.mjs --device 192.168.1.100:12345
```

Con `--device` manda esa dirección: si no responde, el comando se detiene en vez de
instalar en otra TV. Si no se indica ninguna, solo acepta equipos con la función
Android Leanback y nunca elige un celular conectado por USB.

### Cómo se encuentra la TV

La TV toma su IP por DHCP y el puerto de **Depuración inalámbrica** cambia en cada
reinicio, así que una dirección fija deja de servir sin aviso. `scripts/tv-conexion.mjs`
resuelve la dirección para los tres comandos, en este orden:

1. La dirección de `.tv.local.json`, y la misma IP en el puerto `5555`.
2. Un televisor ya presente en `adb devices`, por ejemplo conectado por USB.
3. La IP que corresponda a `mac` en la tabla ARP del sistema.
4. Un barrido del puerto `5555` en las redes privadas de esta computadora.

Antes de cada `adb connect` sondea el puerto, porque `adb` tarda unos veinte segundos
en rendirse ante una dirección muerta. Al entrar por el puerto variable de depuración
inalámbrica ejecuta `adb tcpip 5555`, que es predecible, y guarda la dirección
resultante en `.tv.local.json`. El descubrimiento por mDNS no sirve en esta red:
`adb mdns services` no devuelve nada porque bloquea la multidifusión.

Después de reiniciar la TV puede hacer falta leer una vez el puerto en
**Ajustes → Sistema → Opciones de desarrollador → Depuración inalámbrica** y pasarlo
con `--device IP:PUERTO`; el comando reabre el `5555` y ya no vuelve a pedirlo.

### Ver y controlar la TV desde la computadora

```bash
npm --prefix hidroponia.frontend/apk run tv:view
```

Abre la pantalla de la TV en una ventana con [scrcpy](https://github.com/Genymobile/scrcpy):
flechas y Enter navegan, clic izquierdo selecciona, clic derecho vuelve atrás y Alt+F
pone pantalla completa. Al cerrar la ventana la aplicación sigue funcionando en la TV.
Si scrcpy no está en el `PATH`, anota la ruta de su ejecutable en `scrcpy` dentro de
`.tv.local.json`. El acceso directo del escritorio llama a este mismo script con
`--aviso`, que muestra los errores en una ventana.

Para actualizar la aplicación oficial con su misma clave de firma:

```bash
node hidroponia.frontend/apk/scripts/deploy-tv.mjs --official
```

Si las firmas no coinciden, se detiene antes de instalar. Nunca desinstala ni borra
datos de la TV. Conserva la clave de desarrollo para poder actualizar la misma
edición en el futuro; no subas claves al repositorio.

### Acceso a la TV desde otra red

**Comprobado el 14 de diciembre de 2026: Tailscale instalado en la TV no basta
para usar ADB ni scrcpy desde otra red.** La TV (`sala-de-estar`, `100.112.187.47`)
aparece en línea en el tailnet y responde a `tailscale ping` y `tailscale ping --tsmp`,
pero ningún puerto TCP de la TV es alcanzable por su dirección `100.x`.

Pruebas realizadas, con la TV y la computadora en la misma red:

| Prueba | Por LAN (`192.168.161.40`) | Por Tailscale (`100.112.187.47`) |
|---|---|---|
| ADB 5555 | conecta | agota el tiempo de espera |
| Depuración inalámbrica 41203 | conecta | agota el tiempo de espera |
| Chromecast 8008 | conecta | agota el tiempo de espera |
| Puerto de prueba 9999 (`toybox nc -L`) | conecta | agota el tiempo de espera |
| Salida de la TV a un puerto abierto de la laptop | conecta | agota el tiempo de espera |

Descartados como causa: ACL del tailnet (`--tsmp` responde), filtrado de ruta inversa
(`rp_filter` = 0 en `all`, `wlan0` y `tun1`), puerto ADB cerrado y firewall de Windows.
Tampoco lo resuelve reiniciar el cliente de la TV. Solo responden los servicios del
propio `tailscaled` (MagicDNS `100.100.100.100:53` sí contesta desde la TV).

La causa está en el enrutamiento de la VPN de este Android 14 de TCL: el túnel se
levanta (`tun1`, `100.112.187.47/32`, UIDs `0-99999`), pero el tráfico de aplicaciones
hacia y desde otros nodos no cruza el túnel. Corregirlo exige root, que esta TV no tiene
(`su` no existe; `adbd` corre como `shell`).

Opciones que sí funcionan para trabajar fuera de la red de la TV:

1. **Enrutador de subred de Tailscale en la red de la TV.** Un equipo encendido de
   forma permanente en `192.168.160.0/21` con
   `tailscale up --advertise-routes=192.168.160.0/21`, aprobado en la consola de
   Tailscale. Desde cualquier red, `adb connect 192.168.161.40:5555` y scrcpy
   funcionan sin tocar la TV. Es la vía estándar y la única que da depuración real
   remota. Android no puede cumplir este papel: el cliente de Android no anuncia rutas.
2. **Despliegue remoto sin ADB.** Publicar el APK en el servidor y dejar que la TV se
   actualice sola, apoyándose en los latidos para confirmar el estado. No permite
   depurar ni ver la pantalla, pero ya funciona: el actualizador de la aplicación se
   corrigió y se comprobó en la TV el 14 de diciembre de 2026.

### Actualizador dentro de la aplicación

El APK consulta `<servidor>/app-version.json` desde su WebView, cuyo origen es
`https://localhost`. Nginx sirve ese archivo como estático, así que **la ubicación debe
enviar cabeceras CORS y responder al preflight**; sin ellas el actualizador falla con
`Failed to fetch`, aunque el archivo se descargue bien con `curl`. El preflight es
obligatorio porque el puente añade `ngrok-skip-browser-warning` a toda petición.
La configuración está en `deploy-ec2/nginx-axion.conf`.

El JSON publicado incluye `"disponible": true`, que exigen los APK anteriores al
14 de diciembre de 2026 para habilitar el botón de instalar. Lo genera
`deploy-ec2/apply-release.sh`, que además toma la versión de `APK_VERSION` y, si no se
indica, conserva la ya publicada. Las versiones nuevas del puente ya no dependen de ese
campo. La descarga del APK la hace el código nativo, así que no le afecta CORS.

Mientras no exista una de las dos, `tv:deploy` y scrcpy requieren estar en la misma red
que la TV. Para eso, `device` usa la dirección LAN; la dirección `100.x` de Tailscale no
sirve.

### Flujo original para generar el APK oficial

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
