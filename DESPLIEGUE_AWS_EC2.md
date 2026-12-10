# Despliegue y Conexión al Servidor AWS EC2

Documentación de la infraestructura en AWS EC2 para **AXIÓN-IOT**, servicios instalados, acceso remoto y flujo de actualización.

---

## 1. Especificaciones del servidor AWS EC2

- **Región:** `us-east-2`
- **Instancia:** `i-0942441de26d3cf17` · Nombre `Hdrop`
- **Tipo:** `t3.micro` · `1 GB` RAM + `2 GB` Swap en `/swapfile`
- **Sistema operativo:** Ubuntu Server `24.04 LTS` · `64-bit x86`
- **Almacenamiento:** `20 GiB` EBS `gp3`
- **IP Elástica fija:** `3.17.35.63`
- **Dominio HTTPS:** `https://axion-hidroponia.duckdns.org` vía DuckDNS + Let's Encrypt
- **Clave SSH:** par de claves `ED25519` en formato `.pem`

### Reglas de entrada en Security Group
| Protocolo | Puerto | Origen | Uso |
| :--- | :---: | :--- | :--- |
| TCP | `22` | `0.0.0.0/0` | Acceso SSH y transferencia `scp` |
| TCP | `80` | `0.0.0.0/0` | HTTP y redirección automática a HTTPS |
| TCP | `443` | `0.0.0.0/0` | HTTPS para web, API, APK y OTA del ESP32-S3 |

---

## 2. Arquitectura y servicios en EC2

Los scripts de aprovisionamiento y configuración están en la carpeta `deploy-ec2/`:

- `deploy-ec2/setup-ec2.sh` · Crea `2 GB` de swap, instala OpenJDK 21, PostgreSQL 16 optimizado para `1 GB` de RAM y Nginx, y prepara directorios.
- `deploy-ec2/nginx-axion.conf` · Proxy inverso Nginx con soporte SPA, `/api/`, `/axion-iot-debug.apk`, `/app-version.json` y `/firmware/`.
- `deploy-ec2/axion-backend.service` · Servicio `systemd` para Spring Boot con límites `-Xms160m -Xmx420m -XX:+UseSerialGC`.
- `deploy-ec2/apply-release.sh` · Restaura respaldo de base de datos, instala el JAR, despliega `dist/` y reinicia servicios.
- `deploy-ec2/enable-https.sh` · Instala Certbot, emite el certificado SSL de Let's Encrypt y actualiza `CORS_ALLOWED_ORIGINS`.

### Rutas principales en el servidor
| Servicio / Recurso | Ruta en EC2 |
| :--- | :--- |
| Backend JAR y `.env` | `/opt/axion/backend/` |
| Frontend compilado | `/var/www/axion/` |
| APK y `app-version.json` | `/var/www/axion-apk/` |
| Binarios OTA del ESP32-S3 | `/var/www/axion-firmware/` |
| Configuración Nginx | `/etc/nginx/sites-available/axion` |
| Servicio `systemd` backend | `/etc/systemd/system/axion-backend.service` |

---

## 3. Qué contiene actualmente el servidor

### Software y servicios activos
- **OpenJDK:** `21.0.13.1` ejecutando `axion-backend.service` en el puerto interno `8080`
- **PostgreSQL:** `16.16` ejecutando la base de datos `axion_hidroponia` en `127.0.0.1:5432`
- **Nginx:** `1.24.0` sirviendo HTTPS en `443` y redirigiendo HTTP desde `80`
- **Certbot:** `2.9.0` con certificado SSL de Let's Encrypt para `axion-hidroponia.duckdns.org` y renovación automática mediante `certbot.timer`

### Artefactos desplegados
- **Backend:** `/opt/axion/backend/hidroponia-backend-1.1.0.jar` de `78 MB`, acompañado de `/opt/axion/backend/.env` con las variables de PostgreSQL, JWT, clave del ESP32-S3, API de Groq para Axion y Gmail SMTP.
- **Frontend web:** `/var/www/axion/` con el build de producción de React y Vite compilado con `VITE_API_BASE_URL=/api/v1`.
- **Aplicación Android y Android TV:** `/var/www/axion-apk/axion-iot-debug.apk` de `4.8 MB` y `/var/www/axion-apk/app-version.json` apuntando a `https://axion-hidroponia.duckdns.org/api/v1`.
- **Firmware OTA del ESP32-S3:** `/var/www/axion-firmware/esp32.bin` de `1.2 MB` con soporte de relés dinámicos, fail-safe selectivo y actualización remota por HTTPS.

### Base de datos `axion_hidroponia`
Contiene `10` tablas:
- `telemetria_lecturas` · `9,379` lecturas históricas y en tiempo real
- `sensor_configuracion` · `5` módulos de sensores configurados
- `sensor_estados` · estado en vivo de cada sensor
- `reles_canales` · `3` relés dinámicos registrados
- `dispositivos` · nodo `ESP32_HIDRO_01`
- `comandos_pendientes` · cola de comandos HTTP hacia el ESP32-S3
- `alertas` · `6` alertas activas
- `auditoria_cambios` · `346` registros en la bitácora
- `admin_cuenta` · credenciales del administrador
- `sistema_preferencias` · tema, tipografía y retención

### Uso de recursos verificado
- **Disco:** `4.9 GB` usados de `19 GB` · `27%` ocupado, `14 GB` libres
- **Memoria:** `604 MiB` usados de `909 MiB` · `305 MiB` disponibles + `2.0 GiB` de swap configurado

---

## 4. Cómo conectarse al servidor

### Conexión por SSH
Asigna permisos seguros a tu clave `.pem` una sola vez y conéctate como usuario `ubuntu`:

```bash
chmod 400 ~/Descargas/claves.pem
ssh -i ~/Descargas/claves.pem ubuntu@3.17.35.63
```

Si necesitas copiar archivos hacia EC2 usa `scp`:

```bash
scp -i ~/Descargas/claves.pem archivo_local ubuntu@3.17.35.63:/tmp/
```

> Nota de red: algunas redes Wi-Fi como `HDROP-FISI` bloquean la salida por el puerto `22`. Si SSH devuelve `Connection timed out`, cambia a otra red con salida SSH habilitada.

### Conexión con AWS CLI v2
AWS CLI v2 está instalado en `~/.local/bin/aws` con región por defecto `us-east-2`. Para iniciar sesión desde el navegador sin claves estáticas:

```bash
aws login
aws sts get-caller-identity
```

Consultar estado de la instancia desde CLI:

```bash
aws ec2 describe-instances --region us-east-2 --instance-ids i-0942441de26d3cf17 \
  --query "Reservations[0].Instances[0].[InstanceId,State.Name,PublicIpAddress]" --output table
```

---

## 5. Comandos útiles dentro de EC2

### Verificar estado de servicios y memoria
```bash
sudo systemctl status axion-backend nginx postgresql --no-pager
free -h
```

### Ver logs en tiempo real del backend
```bash
sudo journalctl -u axion-backend -f
```

### Verificar renovación automática del certificado HTTPS
```bash
sudo systemctl status certbot.timer --no-pager
```

### Generar un respaldo de PostgreSQL
```bash
sudo -u postgres pg_dump -d axion_hidroponia --no-owner --no-acl -f /tmp/backup_axion.sql
```

Para descargarlo a tu PC local:

```bash
scp -i ~/Descargas/claves.pem ubuntu@3.17.35.63:/tmp/backup_axion.sql ~/Descargas/
```

---

## 6. Cómo desplegar actualizaciones

### Actualizar frontend
```bash
VITE_API_BASE_URL=/api/v1 npm --prefix hidroponia.frontend run build
tar -czf /tmp/axion-dist.tar.gz -C hidroponia.frontend/dist .
scp -i ~/Descargas/claves.pem /tmp/axion-dist.tar.gz ubuntu@3.17.35.63:/tmp/
ssh -i ~/Descargas/claves.pem ubuntu@3.17.35.63 'rm -rf /var/www/axion/* && tar -xzf /tmp/axion-dist.tar.gz -C /var/www/axion && rm -f /tmp/axion-dist.tar.gz'
```

### Actualizar backend
```bash
mvn -o -f hidroponia.backend/pom.xml package -DskipTests -q
scp -i ~/Descargas/claves.pem hidroponia.backend/target/hidroponia-backend-1.1.0.jar ubuntu@3.17.35.63:/tmp/
ssh -i ~/Descargas/claves.pem ubuntu@3.17.35.63 'mv /tmp/hidroponia-backend-1.1.0.jar /opt/axion/backend/hidroponia-backend-1.1.0.jar && sudo systemctl restart axion-backend'
```

### Actualizar firmware del ESP32-S3 de forma remota por HTTPS
```bash
arduino-cli compile --fqbn esp32:esp32:esp32s3:PSRAM=opi --output-dir /tmp/axion-esp32-build esp32_hidroponia_http
scp -i ~/Descargas/claves.pem /tmp/axion-esp32-build/esp32_hidroponia_http.ino.bin ubuntu@3.17.35.63:/var/www/axion-firmware/esp32.bin
```

Luego dispara el comando remoto desde el endpoint protegido:

```http
POST https://axion-hidroponia.duckdns.org/api/v1/nodo-maestro/ESP32_HIDRO_01/ota
Authorization: Bearer <TOKEN_JWT>
Content-Type: application/json

{
  "url": "https://axion-hidroponia.duckdns.org/firmware/esp32.bin"
}
```

El ESP32-S3 descargará el `.bin` por HTTPS, lo grabará en su partición OTA y se reiniciará automáticamente.

---

## 7. URLs en producción

- **Aplicación web:** https://axion-hidroponia.duckdns.org
- **API resumen:** https://axion-hidroponia.duckdns.org/api/v1/dashboard/resumen
- **Descarga de APK:** https://axion-hidroponia.duckdns.org/axion-iot-debug.apk
- **Binario OTA ESP32-S3:** https://axion-hidroponia.duckdns.org/firmware/esp32.bin
