-- ============================================================================
-- AXIÓN - IOT | Esquema idempotente y datos semilla (PostgreSQL)
-- Preserva los datos históricos, calibraciones y bitácora entre reinicios.
-- ============================================================================

-- 1. Dispositivos (Controlador Maestro ESP32-S3)
CREATE TABLE IF NOT EXISTS dispositivos (
    id VARCHAR(64) PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    firmware VARCHAR(32) NOT NULL DEFAULT 'AXION-OS 2.0.0',
    conectado BOOLEAN NOT NULL DEFAULT TRUE,
    rssi INTEGER DEFAULT -58,
    alimentacion VARCHAR(64) DEFAULT '5V USB-C',
    consumo_ma INTEGER DEFAULT 160,
    psram_ocupada_pct INTEGER DEFAULT 12,
    buffer_tramas INTEGER DEFAULT 0,
    ultimo_heartbeat TIMESTAMPTZ,
    config_red JSONB NOT NULL DEFAULT '{}'::jsonb,
    config_buffer JSONB NOT NULL DEFAULT '{}'::jsonb,
    pinout JSONB NOT NULL DEFAULT '[]'::jsonb,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Configuración de Sensores (ec, ph, nivel_agua, temp_agua, dht22)
CREATE TABLE IF NOT EXISTS sensor_configuracion (
    modulo VARCHAR(32) PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    min_normal DOUBLE PRECISION,
    max_normal DOUBLE PRECISION,
    parametros_tecnicos JSONB NOT NULL DEFAULT '{}'::jsonb,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE sensor_configuracion DROP COLUMN IF EXISTS frecuencia_seg;

-- 3. Telemetría (Series Temporales)
CREATE TABLE IF NOT EXISTS telemetria_lecturas (
    id BIGSERIAL PRIMARY KEY,
    ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    dispositivo_id VARCHAR(64) NOT NULL REFERENCES dispositivos(id),
    ph DOUBLE PRECISION,
    ec_us_cm DOUBLE PRECISION,
    tds_ppm DOUBLE PRECISION,
    temp_agua_c DOUBLE PRECISION,
    temp_amb_c DOUBLE PRECISION,
    hum_amb_pct DOUBLE PRECISION,
    nivel_pct DOUBLE PRECISION,
    nivel_cm DOUBLE PRECISION
);

ALTER TABLE telemetria_lecturas DROP COLUMN IF EXISTS estado_sensores;
ALTER TABLE telemetria_lecturas DROP COLUMN IF EXISTS rssi;

CREATE INDEX IF NOT EXISTS idx_telemetria_disp_ts ON telemetria_lecturas (dispositivo_id, ts DESC);
CREATE INDEX IF NOT EXISTS idx_telemetria_ts ON telemetria_lecturas (ts ASC);

-- 4. Control de Equipos / Relés (8 Canales: 2x Módulos HW-316 de 4 Relés)
CREATE TABLE IF NOT EXISTS reles_canales (
    canal INTEGER PRIMARY KEY CHECK (canal >= 1),
    nombre VARCHAR(120) NOT NULL,
    pin_gpio VARCHAR(32) NOT NULL,
    encendido BOOLEAN NOT NULL DEFAULT FALSE,
    modo_operacion VARCHAR(20) NOT NULL DEFAULT 'manual',
    logica_disparo VARCHAR(10) NOT NULL DEFAULT 'low',
    regla_auto JSONB NOT NULL DEFAULT '{}'::jsonb,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE reles_canales DROP CONSTRAINT IF EXISTS reles_canales_canal_check;
ALTER TABLE reles_canales ADD CONSTRAINT reles_canales_canal_check CHECK (canal >= 1);
ALTER TABLE reles_canales ADD COLUMN IF NOT EXISTS regla_auto JSONB NOT NULL DEFAULT '{}'::jsonb;
-- Relés manuales: true = mantener su estado si el ESP32 pierde Wi-Fi/API; false = apagar (fail-safe)
ALTER TABLE reles_canales ADD COLUMN IF NOT EXISTS mantener_sin_conexion BOOLEAN NOT NULL DEFAULT FALSE;

-- 5. Alertas del Sistema
CREATE TABLE IF NOT EXISTS alertas (
    id BIGSERIAL PRIMARY KEY,
    nivel VARCHAR(20) NOT NULL,
    modulo VARCHAR(64) NOT NULL,
    titulo VARCHAR(160) NOT NULL,
    detalle VARCHAR(320) NOT NULL,
    url_destino VARCHAR(160) DEFAULT '/',
    leida BOOLEAN NOT NULL DEFAULT FALSE,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alertas_leida_fecha ON alertas (leida, creada_en DESC);

-- 6. Bitácora Inmutable de Auditoría
CREATE TABLE IF NOT EXISTS auditoria_cambios (
    id BIGSERIAL PRIMARY KEY,
    fecha_hora TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modulo VARCHAR(80) NOT NULL,
    parametro VARCHAR(120) NOT NULL,
    valor_anterior VARCHAR(200),
    valor_nuevo VARCHAR(200),
    usuario VARCHAR(80) NOT NULL DEFAULT 'Administrador Único'
);

CREATE INDEX IF NOT EXISTS idx_auditoria_modulo_fecha ON auditoria_cambios (modulo, fecha_hora DESC);

-- 7. Cuenta del Administrador Único
CREATE TABLE IF NOT EXISTS admin_cuenta (
    id INTEGER PRIMARY KEY DEFAULT 1,
    correo VARCHAR(160) NOT NULL UNIQUE,
    password_hash VARCHAR(200) NOT NULL,
    nombre_visible VARCHAR(120) NOT NULL DEFAULT 'Ing. Soporte Principal',
    expiracion_minutos INTEGER NOT NULL DEFAULT 30,
    token_recuperacion VARCHAR(120),
    token_version INTEGER NOT NULL DEFAULT 1,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Preferencias Globales y Política de Respaldos
CREATE TABLE IF NOT EXISTS sistema_preferencias (
    id INTEGER PRIMARY KEY DEFAULT 1,
    tema VARCHAR(20) NOT NULL DEFAULT 'oscuro',
    title_px INTEGER NOT NULL DEFAULT 24,
    subtitle_px INTEGER NOT NULL DEFAULT 18,
    base_px INTEGER NOT NULL DEFAULT 14,
    backup_frecuencia VARCHAR(20) NOT NULL DEFAULT 'diario',
    backup_formato VARCHAR(20) NOT NULL DEFAULT 'zip',
    dias_retencion INTEGER NOT NULL DEFAULT 365,
    accion_vencimiento VARCHAR(20) NOT NULL DEFAULT 'archivar',
    config_respaldos JSONB NOT NULL DEFAULT '{
        "correo": {
            "activo": false,
            "correo": "admin@universidad.edu",
            "frecuencia": "semanal",
            "formato": "xlsx"
        },
        "drive": {
            "conectado": false,
            "cuenta": "admin@universidad.edu",
            "ruta": "/AXION-IOT/Respaldos_Hidroponia/",
            "frecuencia": "24h",
            "ultimoRespaldo": "Sin respaldos registrados"
        }
    }'::jsonb,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Notificaciones por correo: destinatarios adicionales (separados por coma) y
-- cada cuántos minutos se repite el aviso de una alerta que sigue activa.
ALTER TABLE sistema_preferencias ADD COLUMN IF NOT EXISTS correos_alertas_extra VARCHAR(1000) NOT NULL DEFAULT '';
ALTER TABLE sistema_preferencias ADD COLUMN IF NOT EXISTS intervalo_correo_min INTEGER NOT NULL DEFAULT 120;

-- 9. Cola de Comandos HTTP (Backend -> ESP32-S3)
CREATE TABLE IF NOT EXISTS comandos_pendientes (
    id BIGSERIAL PRIMARY KEY,
    dispositivo_id VARCHAR(64) NOT NULL REFERENCES dispositivos(id),
    comando VARCHAR(64) NOT NULL,
    parametros JSONB NOT NULL DEFAULT '{}'::jsonb,
    estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE',
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    entregado_en TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_comandos_disp_estado ON comandos_pendientes (dispositivo_id, estado, creado_en ASC);

-- ============================================================================
-- DATOS SEMILLA INICIALES (IDEMPOTENTES)
-- ============================================================================

INSERT INTO dispositivos (id, nombre, firmware, conectado, rssi, ultimo_heartbeat, config_red, config_buffer, pinout)
VALUES (
    'ESP32_HIDRO_01',
    'Nodo Maestro ESP32-S3-WROOM-1',
    '1.1.0-http-real',
    FALSE,
    NULL,
    NULL,
    '{"ssid":"","asignacionIp":"dhcp","ipLocal":"","mascara":"255.255.255.0","gateway":"","dns":"8.8.8.8","protocolo":"http","serverUrl":"http://localhost:8080","usuario":"ESP32_HIDRO_01"}'::jsonb,
    '{"muestreoSeg":300,"envioSeg":300}'::jsonb,
    '[
      {"gpio":"GPIO 4","interfaz":"ADC1_CH3","modulo":"Sensor de pH Industrial","estado":"Normal"},
      {"gpio":"GPIO 5","interfaz":"ADC1_CH4","modulo":"Sensor EC / TDS","estado":"Normal"},
      {"gpio":"GPIO 6","interfaz":"Digital 1-Wire","modulo":"DHT22 · Temperatura y humedad del aire","estado":"Normal"},
      {"gpio":"GPIO 7","interfaz":"Digital 1-Wire · Pull-up 4.7 kΩ","modulo":"Sonda Digital DS18B20","estado":"Normal"},
      {"gpio":"GPIO 9","interfaz":"ADC1_CH8","modulo":"Nivel Sumergible LMP633","estado":"Normal"},
      {"gpio":"GPIO 16, 17, 18, 8","interfaz":"Salida Digital","modulo":"Módulo 4 Relés #1 HW-316","estado":"Normal"},
      {"gpio":"GPIO 42, 41, 40, 39","interfaz":"Salida Digital","modulo":"Módulo 4 Relés #2 HW-316","estado":"Normal"}
    ]'::jsonb
) ON CONFLICT (id) DO NOTHING;

INSERT INTO sensor_configuracion (modulo, nombre, activo, min_normal, max_normal, parametros_tecnicos) VALUES
('ec', 'Conductividad Eléctrica', TRUE, 800, 1800, '{"ecMinMs":0.8,"ecMaxMs":1.8,"tdsMin":400,"tdsMax":900,"sondaTempAsociada":"ds18b20","coeficienteTermico":0.02,"tempManualAtc":25.0,"factorCalibracionK":1.0,"kValue":0.5,"gpioAdc":"5","atenuacionAdc":"11db"}'::jsonb),
('ph', 'Sensor de pH Industrial', TRUE, 5.5, 6.5, '{"gpioAdc":"4","atenuacionAdc":"11db","voltajeNeutroMv":1500.0,"voltajeAcidoMv":2032.44,"calPh400":4.00,"calPh686":7.00,"calPh918":9.18,"estandar":"NIST"}'::jsonb),
('nivel_agua', 'Nivel de Agua', TRUE, 20, 90, '{"unidadPrincipal":"pct","nivelMinCm":15,"nivelMaxCm":90,"resistenciaShunt":150,"offsetCm":0.0,"rangoCapsula":"C203G","pinAdc420":"9","litros":350}'::jsonb),
('temp_agua', 'Temperatura del Agua', TRUE, 18.0, 24.0, '{"compensarOtros":true,"pinData":"7","resolucionBits":12,"offsetCelsius":0.0}'::jsonb),
('dht22', 'Temperatura y humedad del aire', TRUE, 18.0, 28.0, '{"pinGpio":"6","tempMin":18.0,"tempMax":28.0,"humMin":50.0,"humMax":80.0,"offsetTemperatura":0.0,"offsetHumedad":0.0}'::jsonb)
ON CONFLICT (modulo) DO NOTHING;

UPDATE sensor_configuracion
SET parametros_tecnicos = jsonb_set(
        parametros_tecnicos - 'resistenciaPullUp',
        '{pinGpio}',
        to_jsonb(COALESCE((REGEXP_MATCH(COALESCE(parametros_tecnicos->>'pinGpio', '6'), '(\d+)'))[1], '6'))
    )
WHERE modulo = 'dht22'
  AND (parametros_tecnicos ? 'resistenciaPullUp' OR (parametros_tecnicos->>'pinGpio') ~ '[^0-9]');

UPDATE sensor_configuracion
SET parametros_tecnicos = jsonb_set(
        parametros_tecnicos,
        '{pinAdc420}',
        '"9"'::jsonb
    )
WHERE modulo = 'nivel_agua'
  AND (parametros_tecnicos->>'pinAdc420' = '7' OR (parametros_tecnicos->>'pinAdc420') ~ '[^0-9]');

UPDATE sensor_configuracion
SET parametros_tecnicos = (parametros_tecnicos - 'tipoConexion' - 'pinCs' - 'rrefOhmios' - 'filtroRed')
    || jsonb_build_object(
        'pinData', COALESCE(NULLIF(parametros_tecnicos->>'pinData', ''), '7'),
        'resolucionBits', COALESCE((parametros_tecnicos->>'resolucionBits')::int, 12)
    )
WHERE modulo = 'temp_agua'
  AND (parametros_tecnicos ? 'pinCs' OR parametros_tecnicos ? 'tipoConexion' OR NOT (parametros_tecnicos ? 'pinData'));

UPDATE sensor_configuracion
SET parametros_tecnicos = jsonb_set(parametros_tecnicos, '{sondaTempAsociada}', '"ds18b20"'::jsonb)
WHERE modulo = 'ec'
  AND parametros_tecnicos->>'sondaTempAsociada' = 'pt100';

DELETE FROM sensor_estados WHERE sensor = 'pt100';
DELETE FROM alertas WHERE modulo = 'sensor_pt100';

UPDATE sensor_configuracion
SET parametros_tecnicos = jsonb_set(
        parametros_tecnicos,
        '{gpioAdc}',
        to_jsonb(COALESCE((REGEXP_MATCH(COALESCE(parametros_tecnicos->>'gpioAdc', CASE WHEN modulo = 'ph' THEN '4' ELSE '5' END), '(\d+)'))[1], CASE WHEN modulo = 'ph' THEN '4' ELSE '5' END))
    )
WHERE modulo IN ('ph', 'ec') AND (parametros_tecnicos->>'gpioAdc') ~ '[^0-9]';

UPDATE reles_canales
SET pin_gpio = REGEXP_REPLACE(pin_gpio, '[^0-9]', '', 'g')
WHERE pin_gpio ~ '[^0-9]';

INSERT INTO sistema_preferencias (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Limpieza de tablas obsoletas de visión por imágenes
DROP TABLE IF EXISTS cultivo_chat_mensajes;
DROP TABLE IF EXISTS cultivo_imagenes;
DROP TABLE IF EXISTS cultivo_vision_config;

-- 10. Estados en Vivo de Sensores (actualizados cada 3 s por el ESP32 o marcados desconectados por el Watchdog)
CREATE TABLE IF NOT EXISTS sensor_estados (
    sensor VARCHAR(32) PRIMARY KEY,
    dispositivo_id VARCHAR(64) NOT NULL REFERENCES dispositivos(id),
    estado VARCHAR(32) NOT NULL DEFAULT 'desconectado',
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO sensor_estados (sensor, dispositivo_id, estado) VALUES
('ph', 'ESP32_HIDRO_01', 'desconectado'),
('tds', 'ESP32_HIDRO_01', 'desconectado'),
('pt100', 'ESP32_HIDRO_01', 'desconectado'),
('dht22', 'ESP32_HIDRO_01', 'desconectado'),
('nivel', 'ESP32_HIDRO_01', 'desconectado')
ON CONFLICT (sensor) DO NOTHING;

-- Pantallas TV (APK en Android TV): cada una envía un latido cada minuto.
-- Si una calla más de axion.tv.silencio-min minutos, se crea una alerta y se envía correo.
CREATE TABLE IF NOT EXISTS pantallas_tv (
    id VARCHAR(40) PRIMARY KEY,
    nombre VARCHAR(60) NOT NULL DEFAULT 'TV',
    version_app VARCHAR(40),
    modelo VARCHAR(120),
    ultimo_dato TIMESTAMPTZ,
    ultimo_latido TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    en_linea BOOLEAN NOT NULL DEFAULT TRUE,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Nombre estándar del DHT22 (antes «Microclima Ambiental»): igual al que muestra la web.
-- Solo cambia filas con el nombre viejo; el historial de auditoría no se reescribe.
UPDATE sensor_configuracion SET nombre = 'Temperatura y humedad del aire'
WHERE modulo = 'dht22' AND nombre = 'Microclima Ambiental';

UPDATE dispositivos
SET pinout = replace(pinout::text, 'DHT22 Microclima Ambiental', 'DHT22 · Temperatura y humedad del aire')::jsonb
WHERE pinout::text LIKE '%DHT22 Microclima Ambiental%';
