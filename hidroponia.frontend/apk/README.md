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

### Encender y apagar la pantalla

```bash
npm --prefix hidroponia.frontend/apk run tv:wake    # sacarla del salvapantallas
node hidroponia.frontend/apk/scripts/tv-energia.mjs --estado
```

`tv:wake` sirve para el caso habitual: la TV entra en salvapantallas («Dreaming»),
sigue respondiendo a ADB y este comando la devuelve al panel. Eso también reanuda
los latidos, que el salvapantallas detiene al pausar el WebView.

**`tv:sleep` es un viaje de ida y por eso exige `--confirmar`.** Comprobado el 14 de
diciembre de 2026: una vez dormida, esta TCL deja de aceptar conexiones ADB nuevas,
tanto por Tailscale como por LAN. Solo sobrevive la sesión que ya estuviera abierta,
así que después hay que encenderla en persona o con el control por infrarrojos.

Por lo mismo **no conviene programar un apagado nocturno** sin alguien que pueda
encenderla por la mañana: la tarea dormiría la pantalla y ningún comando podría
devolverla. Para un horario desatendido haría falta algo que despierte la TV desde
su propia red, como Wake-on-LAN si el televisor lo admite, y eso está sin comprobar.

### Cómo se encuentra la TV

La TV toma su IP por DHCP y el puerto de **Depuración inalámbrica** cambia en cada
reinicio, así que una dirección fija deja de servir sin aviso. `scripts/tv-conexion.mjs`
resuelve la dirección para los tres comandos, en este orden:

1. Si existe `tailscaleDevice`, esa dirección y después `device` como respaldo LAN.
   Si ambas fallan se detiene, para evitar elegir otra TV al trabajar desde otra red.
2. Sin `tailscaleDevice`, la dirección `device` y la misma IP en el puerto `5555`.
3. Un televisor ya presente en `adb devices`, por ejemplo conectado por USB.
4. La IP que corresponda a `mac` en la tabla ARP del sistema.
5. Un barrido del puerto `5555` en las redes privadas de esta computadora.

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

**Funcionando y comprobado el 14 de diciembre de 2026 desde otra red.** La causa
del fallo anterior era la política del tailnet, que deniega por defecto y no tenía
ninguna regla hacia la TV. Un `tailscale ping` correcto no demuestra que TCP esté
permitido: ese fue el error de diagnóstico que llevó a culpar al enrutamiento de
Android y a descartar Tailscale.

El permiso ya está aplicado. Queda documentado por si hay que rehacerlo: en
[Access controls](https://login.tailscale.com/admin/acls), conservando la política
existente, el arreglo `grants` incluye este objeto:

```json
{
  "src": ["100.79.220.57"],
  "dst": ["100.112.187.47"],
  "ip": ["tcp:5555"]
}
```

Solo permite ADB desde esta laptop a esta TV. No requiere abrir puertos del router.
La sintaxis está documentada en [Tailscale Grants](https://tailscale.com/docs/reference/syntax/grants).

En `.tv.local.json`, mantener `device` como respaldo LAN y añadir la dirección VPN:

```json
{
  "device": "192.168.161.40:5555",
  "tailscaleDevice": "100.112.187.47:5555"
}
```

Los tres comandos (`tv:view`, `tv:deploy`, `tv:verify`) priorizan Tailscale y no
reemplazan la dirección LAN al conectarse por VPN. Para comprobar exclusivamente
esa ruta, sin respaldo LAN:

```bash
node hidroponia.frontend/apk/scripts/deploy-tv.mjs --device 100.112.187.47:5555 --check
npm --prefix hidroponia.frontend/apk run tv:view -- --device 100.112.187.47:5555
```

La prueba final se hizo con la laptop fuera del Wi-Fi del campus, conectada por el
cable del celular, y la TV en su red habitual. Resultado: `tv:deploy --check`
resuelve solo por Tailscale, `tv:verify` pasa sus nueve comprobaciones y scrcpy
muestra y controla la pantalla a 1280x720. También se abrió la aplicación en la TV
por ADB remoto. Nótese que `tailscale ping` sigue sin responder, porque el permiso
cubre solo `tcp:5555`; eso es normal y no indica fallo.

En la TV se configuraron Tailscale como VPN siempre activa y la excepción de
ahorro de batería. Falta comprobar la recuperación después de reiniciar: el puerto
abierto mediante `adb tcpip 5555` puede cerrarse y requerir una intervención local.
Por ello todavía no se garantiza acceso desatendido después de un reinicio.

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
