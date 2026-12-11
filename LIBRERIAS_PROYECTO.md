# Librerías del Proyecto — AXIÓN-IOT

Inventario de librerías y dependencias utilizadas en el firmware del **ESP32-S3**, el **backend Spring Boot**, el **frontend React** y el **empaquetador Android / Android TV**, junto con su función concreta dentro del sistema.

---

## 1. Firmware ESP32-S3

Archivo principal: `esp32_hidroponia_http/esp32_hidroponia_http.ino` · Core `esp32:esp32` `4.0.0`.

| Librería / Header | Origen | Uso en el proyecto |
| :--- | :--- | :--- |
| `WiFi.h` | Core ESP32 | Conexión a la red Wi-Fi del router en modo STA, levantamiento del SoftAP `AXION_HIDRO_SETUP`, escaneo de redes y lectura de señal RSSI |
| `WiFiClientSecure.h` | Core ESP32 | Conexión TLS cifrada para consumir el backend por HTTPS en `https://axion-hidroponia.duckdns.org` |
| `HTTPClient.h` | Core ESP32 | Envío de telemetría `POST /api/v1/iot/telemetria`, reporte de estados `POST /api/v1/iot/estado`, consulta de comandos, ACK y descarga de binarios OTA |
| `WebServer.h` | Core ESP32 | Servidor HTTP interno en `192.168.4.1` para servir el portal cautivo de configuración inicial de Wi-Fi y red |
| `DNSServer.h` | Core ESP32 | Redirección DNS del portal cautivo cuando un teléfono o laptop se conecta al SoftAP del ESP32-S3 |
| `Update.h` | Core ESP32 | Escritura directa en la partición flash OTA durante actualizaciones remotas de firmware por HTTPS mediante `ACTUALIZAR_FIRMWARE` |
| `Preferences.h` | Core ESP32 | Almacenamiento persistente en memoria NVS de credenciales Wi-Fi, URL del backend, `deviceKey`, calibraciones de sensores, pines y modos de relés dinámicos |
| `ArduinoJson.h` | Externa | Serialización del JSON de lecturas de sensores y parseo de respuestas del backend con la lista de relés y comandos pendientes |
| `DHT.h` + `Adafruit Unified Sensor` | Externa | Lectura digital 1-Wire de temperatura ambiental y humedad relativa desde el sensor DHT22 en `GPIO 6` |
| `SPI.h` | Core ESP32 | Comunicación por bus SPI con el módulo MAX31865 para leer la sonda RTD PT100 de temperatura del agua |
| `math.h` | Estándar C | Cálculos matemáticos de compensación térmica, curvas de calibración, validación con `isfinite` y promedios de muestreo |
| `time.h` | Estándar C / SNTP | Sincronización de hora UTC mediante NTP con `pool.ntp.org` y `time.nist.gov` para sellar el timestamp de cada lectura |

---

## 2. Backend Spring Boot

Archivo principal: `hidroponia.backend/pom.xml` · Spring Boot `3.4.3` · Java `21`.

| Librería | Versión | Uso en el proyecto |
| :--- | :--- | :--- |
| `spring-boot-starter-web` | `3.4.3` | Servidor Tomcat embebido y controladores REST para dashboard, sensores, relés, reportes, nodo maestro, IoT y asistente de voz |
| `spring-boot-starter-validation` | `3.4.3` | Validación de datos de entrada en peticiones HTTP hacia la API |
| `spring-boot-starter-data-jpa` | `3.4.3` | Capa ORM con Hibernate y repositorios JPA para las `10` tablas de `axion_hidroponia` |
| `postgresql` | Administrada por Boot | Driver JDBC para conectar Spring Boot con PostgreSQL 16 |
| `spring-boot-starter-security` | `3.4.3` | Protección de rutas administrativas, filtro de autenticación JWT y manejo de contraseñas con BCrypt |
| `jjwt-api`, `jjwt-impl`, `jjwt-jackson` | `0.12.6` | Generación, firma HMAC-SHA y verificación de tokens JWT para la sesión del administrador |
| `poi-ooxml` | `5.4.0` | Generación de reportes históricos estilizados en formato Excel `.xlsx` con hojas, estilos corporativos y promedios |
| `spring-boot-starter-mail` | `3.4.3` | Envío asíncrono de alertas consolidadas y correos de prueba por Gmail SMTP en el puerto `587` |
| `openpdf` | `2.0.3` | Exportación de la bitácora de auditoría filtrada en documento PDF A4 horizontal con diseño corporativo |
| `spring-boot-maven-plugin` | `3.4.3` | Empaquetado del JAR ejecutable `hidroponia-backend-1.1.0.jar` para despliegue en AWS EC2 |

---

## 3. Frontend Web

Archivo principal: `hidroponia.frontend/package.json`.

| Librería | Versión | Uso en el proyecto |
| :--- | :--- | :--- |
| `react` | `^18.3.1` | Construcción de componentes de interfaz, estado global en `AxionContext`, Dashboard, sensores, relés, reportes y orbe de voz Axion |
| `react-dom` | `^18.3.1` | Renderizado del árbol React en el DOM del navegador |
| `react-router-dom` | `^6.28.0` | Enrutamiento SPA entre Dashboard, Sensores, Control de Relés, Reportes, Controlador Maestro, Configuración y Login |
| `chart.js` | `^4.4.7` | Gráficas interactivas del Dashboard y Reportes: solución nutritiva pH vs EC, microclima VPD, radar de salud, estabilidad, comparativa térmica, sparklines y explorador con zoom y pan |
| `vite` | `^6.0.1` | Servidor de desarrollo rápido y empaquetador de producción que genera `dist/` |
| `@vitejs/plugin-react` | `^4.3.4` | Compilación de JSX y recarga en caliente de React dentro de Vite |

---

## 4. Aplicación Android y Android TV

Archivo principal: `hidroponia.frontend/apk/package.json`.

| Librería | Versión | Uso en el proyecto |
| :--- | :--- | :--- |
| `@capacitor/core` | `^6.2.0` | Puente nativo entre la web compilada de React y el contenedor Android |
| `@capacitor/android` | `^6.2.0` | Proyecto nativo Android con Gradle para compilar `axion-iot-debug.apk` |
| `@capacitor/cli` | `^6.2.0` | Sincronización de assets web y plugins nativos con `cap sync android` |
| `@capacitor-community/speech-recognition` | `^6.0.0` | Reconocimiento de voz nativo en Android para interactuar con el asistente Axion |
| `@capacitor/splash-screen` | `^6.0.3` | Pantalla de bienvenida al abrir la app en móvil y Android TV |
| `@capacitor/status-bar` | `^6.0.2` | Control de color y estilo de la barra de estado del dispositivo Android |
