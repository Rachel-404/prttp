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

El servidor **no tiene una clave fija instalada**: se usa **EC2 Instance Connect**, que
envía la llave pública a la instancia y la deja válida 60 segundos. Hay que enviarla
justo antes de cada conexión nueva.

```bash
# La ruta va en formato Windows: la CLI de AWS no entiende las rutas /c/... de Git Bash.
aws ec2-instance-connect send-ssh-public-key --instance-id i-0942441de26d3cf17 --instance-os-user ubuntu --ssh-public-key "file://C:/Users/<usuario>/.ssh/axion_ec2.pub" --region us-east-2 --profile axion
ssh -i ~/.ssh/axion_ec2 -o IdentitiesOnly=yes ubuntu@3.17.35.63
```

El script `~/.ssh/conectar-axion.ps1` hace ambos pasos. Para copiar archivos, envía
primero la llave y luego usa `scp` con la misma clave:

```bash
scp -i ~/.ssh/axion_ec2 -o IdentitiesOnly=yes archivo_local ubuntu@3.17.35.63:/tmp/
```

> La clave `~/.ssh/hermes-aws.pem` **no sirve aquí**: es de otro proyecto y el servidor
> la rechaza. Ver la sección 8.

> Nota de red: varias redes del campus, entre ellas `HDROP-FISI` y `Administrativos UNSM`,
> bloquean la salida por el puerto `22`. Si SSH devuelve `Connection timed out`, comprueba
> con `Test-NetConnection github.com -Port 22`: si también falla, el bloqueo es de la red y
> no del servidor. Lo más simple es cambiar de red. La alternativa usada el 14 de diciembre
> de 2026 fue saltar por otra máquina con `ssh -J`, descrita en la sección 8.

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
scp -i ~/.ssh/axion_ec2 -o IdentitiesOnly=yes ubuntu@3.17.35.63:/tmp/backup_axion.sql ~/Descargas/
```

---

## 6. Cómo desplegar actualizaciones

> Antes de cada `scp` o `ssh` de esta sección, envía la llave con
> `aws ec2-instance-connect send-ssh-public-key ...` como se indica en la sección 4:
> solo es válida 60 segundos y hace falta para cada conexión nueva.

### Actualizar frontend
```bash
# La base de la API vive en hidroponia.frontend/.env.production, no en esta línea.
# Pasarla como variable desde Git Bash la convierte en C:/Program Files/Git/api/v1
# y el panel web se queda sin datos.
npm --prefix hidroponia.frontend run build
tar -czf /tmp/axion-dist.tar.gz -C hidroponia.frontend/dist .
scp -i ~/.ssh/axion_ec2 -o IdentitiesOnly=yes /tmp/axion-dist.tar.gz ubuntu@3.17.35.63:/tmp/
ssh -i ~/.ssh/axion_ec2 -o IdentitiesOnly=yes ubuntu@3.17.35.63 'rm -rf /var/www/axion/* && tar -xzf /tmp/axion-dist.tar.gz -C /var/www/axion && rm -f /tmp/axion-dist.tar.gz'
```

### Actualizar backend
```bash
JAVA_HOME=~/herramientas/jdk-21 mvn -f hidroponia.backend/pom.xml package -DskipTests -q   # el backend exige JDK 21
scp -i ~/.ssh/axion_ec2 -o IdentitiesOnly=yes hidroponia.backend/target/hidroponia-backend-1.1.0.jar ubuntu@3.17.35.63:/tmp/
ssh -i ~/.ssh/axion_ec2 -o IdentitiesOnly=yes ubuntu@3.17.35.63 'mv /tmp/hidroponia-backend-1.1.0.jar /opt/axion/backend/hidroponia-backend-1.1.0.jar && sudo systemctl restart axion-backend'
```

### Actualizar firmware del ESP32-S3 de forma remota por HTTPS
```bash
arduino-cli compile --fqbn esp32:esp32:esp32s3:PSRAM=opi --output-dir /tmp/axion-esp32-build esp32_hidroponia_http
scp -i ~/.ssh/axion_ec2 -o IdentitiesOnly=yes /tmp/axion-esp32-build/esp32_hidroponia_http.ino.bin ubuntu@3.17.35.63:/var/www/axion-firmware/esp32.bin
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

---

## 8. Cuentas, límites y dependencias externas

Anotado el 14 de diciembre de 2026, tras un despliegue en el que estas fronteras
importaron. Sirve para que quien retome el proyecto sepa de qué depende y de qué no.

### Dos cuentas de AWS distintas

| | Cuenta | Región | Instancia |
| :--- | :--- | :---: | :--- |
| **AXIÓN-IOT** | `335333753805`, usuario `axion-equipo`, perfil `axion` | `us-east-2` | `i-0942441de26d3cf17` «Hdrop», t3.micro, `3.17.35.63` |
| **hermes-aws** | `419799697394` | `us-east-1` | `i-041889af006d802fd`, t4g.small, arm64 |

`hermes-aws` pertenece a otro proyecto personal (Eyes-Lab) y **no forma parte de esta
infraestructura**.

**El backend de AXIÓN no depende de hermes en absoluto.** Ni el servicio, ni nginx, ni la
base de datos, ni la descarga del APK, ni los latidos de las pantallas lo tocan. Lo único
que ocurrió es que, con el puerto 22 bloqueado por la red del campus, se usó esa máquina
como **salto SSH** (`ssh -J hermes-aws ubuntu@3.17.35.63`) para poder desplegar ese día.
Hermes solo retransmitió TCP: la sesión iba cifrada de extremo a extremo y la clave
privada no salió de la laptop. No quedó nada almacenado allí. Desde cualquier red que
permita el puerto 22 se conecta directo y hermes no interviene.

La cuenta del proyecto está dentro de una organización de AWS (cuenta matriz
`933479670539`) con una política de control de servicios que deniega operaciones fuera de
lo permitido. Al intentar `describe-instances` en `us-east-1` responde con un *explicit
deny*. Tenerlo presente antes de planificar recursos en otras regiones o servicios.

### Dependencias fuera del proyecto

Ninguna afecta al funcionamiento del sistema en producción, pero sí a quién puede operarlo.

1. **Tailnet personal de Tailscale.** El acceso remoto por ADB a la TV del laboratorio
   depende de la cuenta `nestor-hernandez-diaz.github`. La TV, la laptop de desarrollo y
   hermes son miembros, y el permiso que habilita `tcp:5555` hacia la TV vive en esa
   política. Si esa cuenta cambia de manos o el tailnet se reorganiza, el laboratorio
   pierde el acceso remoto a la pantalla. El detalle del permiso está en
   `hidroponia.frontend/apk/README.md`.
2. **Clave de firma del APK.** El APK publicado se firma con la `debug.keystore` de la
   laptop de desarrollo. La clave con la que se firmaron las versiones anteriores se
   perdió, y por eso hubo que desinstalar y reinstalar la aplicación en la TV. Si esta
   también se pierde, habrá que repetir esa operación en cada televisor. **Conviene
   respaldarla fuera del equipo.**
3. **Salto SSH por hermes.** No es permanente: solo hace falta mientras la red desde la
   que se despliega bloquee el puerto 22. Si se vuelve a usar, es un punto único de fallo
   que está fuera de la cuenta del proyecto.
