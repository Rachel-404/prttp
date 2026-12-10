# Contexto General del Proyecto — AXIÓN-IOT

Guía técnica para poner al día rápidamente a cualquier desarrollador o agente IA que trabaje en este repositorio.

---

## 1. Visión general y arquitectura

**AXIÓN-IOT** es un sistema de monitoreo y control hidropónico en tiempo real compuesto por cuatro piezas:

1. **Microcontrolador `esp32_hidroponia_http/`:** firmware único en `esp32_hidroponia_http/esp32_hidroponia_http.ino` para **ESP32-S3-WROOM-1 N16R8**. Lee `5` sensores, controla `N` relés dinámicos y se comunica por HTTPS con el backend usando el header `X-Device-Key`. Soporta actualización OTA remota por HTTPS desde AWS EC2.
2. **Backend `hidroponia.backend/`:** API REST en **Spring Boot 3.4 / Java 21 / PostgreSQL 16**. Almacena telemetría, evalúa alertas consolidadas con envío Gmail SMTP, ejecuta automatizaciones de relés por sensores, ciclos u horarios diarios, exporta reportes en Excel y bitácora en PDF, y expone el asistente de voz **Axion** con Groq + Edge Neural TTS.
3. **Frontend web `hidroponia.frontend/`:** SPA en **React + Vite + Chart.js**. Consume la API por ruta relativa `/api/v1`.
4. **App Android y Android TV `hidroponia.frontend/apk/`:** empaquetado aislado con Capacitor que genera `axion-iot-debug.apk` con modo TV solo Dashboard y actualizador OTA integrado.

---

## 2. Producción en AWS EC2

- **URL web y API:** https://axion-hidroponia.duckdns.org
- **Descarga de APK:** https://axion-hidroponia.duckdns.org/axion-iot-debug.apk
- **Binario OTA ESP32-S3:** https://axion-hidroponia.duckdns.org/firmware/esp32.bin
- **Instancia EC2:** `i-0942441de26d3cf17` · región `us-east-2` · `t3.micro` Ubuntu `24.04 LTS` · IP elástica `3.17.35.63` · zona horaria `America/Lima`
- **Servicios en EC2:** `nginx` en puertos `80`/`443` con Let's Encrypt automático, `axion-backend.service` en `127.0.0.1:8080` y `postgresql` 16 en `127.0.0.1:5432`

Detalle completo de infraestructura, rutas y comandos en [DESPLIEGUE_AWS_EC2.md](./DESPLIEGUE_AWS_EC2.md).

### Acceso del equipo a la máquina virtual EC2
El acceso del equipo se realiza por **AWS CLI + EC2 Instance Connect** con el usuario IAM `axion-equipo` sin compartir archivos `.pem`. Las credenciales `Access Key ID` y `Secret Access Key` se comparten por canal privado y nunca se suben al repositorio.

```bash
aws configure
# Access Key ID: <SOLICITAR AL ADMINISTRADOR>
# Secret Access Key: <SOLICITAR AL ADMINISTRADOR>
# Default region name: us-east-2

aws ec2-instance-connect ssh --instance-id i-0942441de26d3cf17 --os-user ubuntu --region us-east-2
```

---

## 3. Funcionalidades clave implementadas

- **Dashboard en React:** tarjetas KPI y Estado de Equipos en `src/pages/dashboard/TarjetasKpi.jsx` y `modeloDashboard.js`; gráficas analíticas con zoom, pan y selectores independientes en `src/controllers/dashboard_charts.js`; consulta consolidada `/api/v1/dashboard/tendencias-multi` con tope de `1,500` puntos e índice SQL `idx_telemetria_ts`.
- **Relés dinámicos:** tabla expandible y 100% responsive en `src/pages/Reles.jsx` y `src/controllers/reles.js` para crear `N` relés con nombre y pin GPIO, personalizar lógica de disparo `low`/`high` y reglas automáticas por sensores, ciclo repetitivo u horario diario.
- **Interruptor en modo Automático:** en modo **Automático**, el interruptor habilita o deshabilita el funcionamiento automático del relé; al deshabilitarlo apaga la salida y pausa su regla hasta volver a habilitarlo.
- **Fail-safe selectivo y protección de 5V en ESP32-S3:** al perder Wi-Fi o enlace con la API se apagan únicamente los relés en modo **Manual** y se conservan los **Automáticos**. Cuando varios relés encienden en el mismo ciclo, el firmware escalona `140 ms` entre activaciones para reducir picos en la línea de `5V`.
- **Mapa de Pines GPIO en vivo:** en `Controlador Maestro`, la tabla se construye dinámicamente desde `sensor_configuracion`, `sensor_estados` y `reles_canales`.
- **Alertas y correo SMTP:** notificaciones consolidadas en `AlertEvaluationService` y `EmailAlertService` con enfriamiento de `30 minutos` por severidad repetida e hilo dedicado `axion-smtp-worker`.
- **Reportes y bitácora:** exportación de reportes en Excel corporativo y bitácora filtrable en PDF A4 horizontal con OpenPDF.
- **Asistente de voz Axion:** integrado con Groq y persistente en `App.jsx` con orbe reactivo de partículas.

---

## 4. Puesta en marcha local para desarrollo

### Requisitos
- Java `21` y Maven
- Node.js `20+` y npm
- PostgreSQL `16+` con base de datos `axion_hidroponia`
- Opcional para firmware: `arduino-cli` con core `esp32:esp32` y librerías `ArduinoJson`, `DHT sensor library`, `Adafruit Unified Sensor`

### Backend local
1. Crea `hidroponia.backend/.env` con las variables privadas:
```env
SERVER_PORT=8080
SPRING_PROFILES_ACTIVE=dev
DB_URL=jdbc:postgresql://localhost:5432/axion_hidroponia
DB_USERNAME=postgres
DB_PASSWORD=postgres
IOT_DEVICE_KEY=<CLAVE_BASE64>
JWT_SECRET=<CLAVE_BASE64>
ADMIN_EMAIL=admin@axion.com
ADMIN_PASSWORD=<CLAVE_ADMIN>
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
IA_API_KEY=<CLAVE_GROQ>
IA_MODEL=qwen/qwen3.8-27b
IA_API_URL=https://api.groq.com/openai/v1/chat/completions
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=<CORREO_SMTP>
SMTP_PASS=<APP_PASSWORD_GMAIL>
```
2. Compila y ejecuta:
```bash
mvn -f hidroponia.backend/pom.xml spring-boot:run
```

### Frontend local
```bash
npm --prefix hidroponia.frontend install
npm --prefix hidroponia.frontend run dev
```

---

## 5. Reglas de trabajo y seguridad del repositorio

- **No subir secretos:** `.env`, claves `.pem`, `Access Key ID`, `Secret Access Key` y `secrets.h` están excluidos y no deben commitearse.
- **No modificar sin revisión:** `SecurityConfig.java` gestiona el filtro JWT y permisos de rutas públicas/privadas.
- **APK aislado:** mantener todo lo específico de Android y Android TV dentro de `hidroponia.frontend/apk/`.
- **Despliegue de cambios:** probar en local, commitear en `main` y desplegar a EC2 siguiendo [DESPLIEGUE_AWS_EC2.md](./DESPLIEGUE_AWS_EC2.md).
