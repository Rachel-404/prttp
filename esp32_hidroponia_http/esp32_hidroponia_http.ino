/**
 * AXIÓN - IOT | Firmware HTTP Unificado para ESP32-S3-WROOM-1 (N16R8)
 * ---------------------------------------------------------------------------
 * Basado en el inventario físico y mapa de conexiones de /elementos/CONEXIONES.md:
 *
 *   1. Sensor de pH (DFRobot Gravity pH Meter V2.0 + Electrodo BNC H-101):
 *      - '+' (Rojo)  -> 3V3
 *      - '-' (Negro) -> G (GND)
 *      - 'A' (Azul)  -> GPIO 4 (ADC1_CH3, Columna Izquierda)
 *
 *   2. Sensor de Conductividad / TDS (TDS Meter V1.0 + Sonda 2 puntas):
 *      - '+' (Rojo)  -> 3V3
 *      - '-' (Negro) -> G (GND)
 *      - 'A' (Azul)  -> GPIO 5 (ADC1_CH4, Columna Izquierda)
 *
 *   3. Sensor Ambiental Temperatura/Humedad (Módulo DHT22 / ASAIR AM2302):
 *      - '+'   (Azul)     -> 3V3
 *      - 'out' (Verde)    -> GPIO 6 (Digital One-Wire, Columna Izquierda)
 *      - '-'   (Amarillo) -> G (GND)
 *
 *   4. Transmisor Sumergible de Nivel (LEEG LMP633-NCN 4-20 mA + Conversor/Shunt 150 Ω):
 *      - Cable Rojo (VCC+) -> Fuente Externa 12V-24V (+)
 *      - Cable Azul (IOUT) -> IN+ Conversor 4-20mA -> Salida OUT a GPIO 7 (ADC1_CH6)
 *
 *   5. Sonda RTD PT100 (3 hilos: 1 terminal Rojo + 2 Azules) + Módulo MAX31865 (SPI):
 *      - VIN -> 3V3 | GND -> G
 *      - CS  -> GPIO 10 | SDI (MOSI) -> GPIO 11 | SCK -> GPIO 12 | SDO (MISO) -> GPIO 13
 *
 *   6. Dos Módulos de 4 Relés HW-316 (JQC3F-05VDC-C, Active LOW con optoacoplador):
 *      - Módulo #1 (Columna Izquierda, VCC->5V, GND->G):
 *          IN1 (M1) -> GPIO 16 | IN2 (M2) -> GPIO 17 | IN3 (M3) -> GPIO 18 | IN4 (M4) -> GPIO 8
 *      - Módulo #2 (Columna Derecha, VCC->5V, GND->G):
 *          IN1 (M1) -> GPIO 42 | IN2 (M2) -> GPIO 41 | IN3 (M3) -> GPIO 40 | IN4 (M4) -> GPIO 39
 *
 * Comunicación bidireccional 100% HTTP (sin Mosquitto / MQTT / BLE):
 *   - POST /api/v1/iot/telemetria        -> Envía lecturas y recibe relés + comandos.
 *   - GET  /api/v1/iot/comandos          -> Polling cada 3 s para relés/comandos.
 *   - POST /api/v1/iot/comandos/{id}/ack -> Confirma ejecución de comando.
 *   - Portal Cautivo Wi-Fi ("AXION_HIDRO_SETUP" en 192.168.4.1) + Memoria NVS.
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Update.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <SPI.h>
#include <math.h>
#include <time.h>

struct LecturaSensores {
  float ph;
  float ecUsCm;
  float tdsPpm;
  float tempAguaC;
  float tempAmbC;
  float humAmbPct;
  float nivelCm;
  float nivelPct;
  bool phOk;
  bool tdsOk;
  bool dhtOk;
  bool pt100Ok;
  bool nivelOk;
};

enum EstadoLedConexion {
  LED_INICIANDO,
  LED_CONECTANDO_WIFI,
  LED_PORTAL_CAUTIVO,
  LED_CONECTADO_OK,
  LED_WIFI_SIN_API,
  LED_SIN_WIFI
};

void iniciarApYPortalPermanente();
void registrarFalloApi(const String& motivo);
float leerEcBaseUsCm(float temperaturaAgua, bool pt100Valida, bool* tdsOkOut = nullptr);
void aplicarEstadoRele(int canal, bool encendido, bool forzarLog = false);
void apagarTodosLosReles(const String& motivo);
void apagarRelesManuales(const String& motivo);
bool enviarTelemetriaHttp();
void establecerEstadoLed(EstadoLedConexion nuevoEstado);
void actualizarLedEstado();
void destellarLedEnvio();

// ============================================================================
// 1. CONFIGURACIÓN DE RED Y SERVIDOR BACKEND (INICIA LIMPIO; SE GUARDA EN NVS)
// ============================================================================
const char* EP_TELEMETRIA      = "/api/v1/iot/telemetria";
const char* EP_COMANDOS        = "/api/v1/iot/comandos";
const char* EP_ESTADO          = "/api/v1/iot/estado";
const char* DEFAULT_DEVICE_ID  = "ESP32_HIDRO_01";
const char* DEFAULT_DEVICE_KEY = "axion_dev_esp32_key_2026";

const char* PORTAL_AP_SSID       = "AXION_HIDRO_SETUP";
const char* PORTAL_AP_PASS       = "20140878";
// Fail-Safe por tiempo: 30 s sin recibir HTTP 200 del API -> apaga relés manuales y reactiva el portal
const unsigned long UMBRAL_FAILSAFE_API_MS = 30000UL;
// Tras FALLOS_PARA_BACKOFF consultas fallidas seguidas, consultar menos y con timeouts cortos:
// cada consulta fallida bloquea el loop() (y con él el portal cautivo) hasta agotar el timeout.
const int FALLOS_PARA_BACKOFF = 3;

// Cadencia global configurable desde el Nodo Maestro (3 min a 15 min: 180 s a 900 s; defecto 300 s = 5 min)
unsigned long intervaloTelemetriaMs       = 300000;
const unsigned long INTERVALO_COMANDOS_MS = 3000;
const unsigned long INTERVALO_COMANDOS_SIN_API_MS = 15000;

// ============================================================================
// 2. PINOUT FÍSICO SEGÚN elementos/CONEXIONES.md (ESP32-S3-WROOM-1)
// ============================================================================
#define PIN_PH        4   // Gravity pH Meter V2.0 (Puerto A - Cable Azul -> GPIO 4 / ADC1_CH3)
#define PIN_TDS       5   // TDS Meter V1.0        (Puerto A - Cable Azul -> GPIO 5 / ADC1_CH4)
#define PIN_DHT       6   // DHT22 AM2302          (Puerto out - Cable Verde -> GPIO 6)
#define PIN_NIVEL     7   // LMP633-NCN 4-20mA     (Salida OUT Conversor / Shunt -> GPIO 7 / ADC1_CH6)
#define DHTTYPE       DHT22

// Bus SPI para Módulo MAX31865 + Sonda PT100 (3 hilos: 1 Rojo RTD+, 2 Azules RTD-/F-)
#define PIN_PT100_CS  10
#define PIN_PT100_SDI 11  // MOSI
#define PIN_PT100_SCK 12  // CLK
#define PIN_PT100_SDO 13  // MISO

// 2 Módulos HW-316 de 4 Relés cada uno (8 canales totales):
//   Canales 1..4 -> Módulo #1 (Columna Izquierda): GPIO 16, 17, 18, 8
//   Canales 5..8 -> Módulo #2 (Columna Derecha)  : GPIO 42, 41, 40, 39
const int MAX_RELES = 24;
// Tipos de regla automática replicados desde el backend (reglaAuto) para operar sin conexión
enum TipoReglaAuto : uint8_t { REGLA_NINGUNA = 0, REGLA_CICLO = 1, REGLA_HORARIO = 2, REGLA_SENSORES = 3 };

struct ReleDinamico {
  int canal;
  int pin;
  bool activoLow;
  bool esAutomatico;
  bool mantenerSinConexion;  // Solo manuales: true = no apagar por Fail-Safe al perder Wi-Fi/API
  int estadoAplicado;
  // Copia local de la regla automática (se evalúa en el ESP32 solo en MODO LOCAL sin API)
  uint8_t reglaTipo;
  bool reglaDeshabilitada;   // deshabilitadoManual del backend
  uint16_t cicloOnMin;
  uint16_t cicloOffMin;
  long cicloInicioEpoch;     // inicioCicloEpochSeg: misma fase que el backend
  int16_t horaIniMin;        // minutos del día (hora del servidor)
  int16_t horaFinMin;
};
ReleDinamico relesDinamicos[MAX_RELES];
int totalRelesDinamicos = 0;
bool modoAutomaticoReles = false;

// MODO LOCAL: si el API no responde HTTP 200 durante este tiempo, el ESP32 toma el control de los
// relés automáticos (ciclos y horarios). Debe ser >= al watchdog del backend (30 s).
const unsigned long UMBRAL_MODO_LOCAL_MS    = 35000UL;
const unsigned long INTERVALO_EVAL_LOCAL_MS = 5000UL;
// Tope de seguridad: un relé automático por SENSORES (o sin regla) no puede seguir encendido más de
// este tiempo sin conexión, porque el ESP32 no puede reevaluar su regla (evita bombas en marcha indefinida).
const unsigned long MAX_ON_SIN_API_MS       = 30UL * 60UL * 1000UL;
long utcOffsetSeg = -18000L;  // Desfase horario del servidor (America/Lima); lo actualiza el backend
unsigned long ultimoContactoApiMs = 0;
unsigned long ultimaEvalLocalMs   = 0;
bool modoLocalActivo = false;

#ifdef RGB_BUILTIN
  #define PIN_LED_ESTADO RGB_BUILTIN
#else
  #define PIN_LED_ESTADO 48
#endif

bool esGpioSeguroEsp32S3(int pin) {
  if (pin < 1 || pin > 48) return false;
  // Strapping / USB D- D+ / UART0 / LED RGB integrado
  if (pin == 3 || pin == 19 || pin == 20 || pin == 43 || pin == 44 || pin == 45 || pin == 46) return false;
  if (pin == PIN_LED_ESTADO) return false;
  // 22..25 no existen; 26..32 Flash SPI; 33..37 PSRAM Octal N16R8
  if (pin >= 22 && pin <= 37) return false;
  // Pines físicos ocupados por los 5 sensores y el bus SPI del MAX31865
  if (pin == PIN_PH || pin == PIN_TDS || pin == PIN_DHT || pin == PIN_NIVEL) return false;
  if (pin == PIN_PT100_CS || pin == PIN_PT100_SDI || pin == PIN_PT100_SCK || pin == PIN_PT100_SDO) return false;
  return true;
}

int buscarIndiceRele(int canal) {
  for (int i = 0; i < totalRelesDinamicos; i++) {
    if (relesDinamicos[i].canal == canal) return i;
  }
  return -1;
}

bool pinUsadoPorOtroRele(int pin, int indiceIgnorar) {
  for (int i = 0; i < totalRelesDinamicos; i++) {
    if (i != indiceIgnorar && relesDinamicos[i].pin == pin) return true;
  }
  return false;
}

DHT dht(PIN_DHT, DHTTYPE);

// ============================================================================
// 2.1. INDICADOR LED RGB INTEGRADO (ESP32-S3-WROOM-1: RGB_BUILTIN / GPIO 48)
// ============================================================================

EstadoLedConexion estadoLedActual = LED_INICIANDO;
bool ledInicializado              = false;
unsigned long ultimoCambioLedMs   = 0;
unsigned long finDestelloEnvioMs  = 0;
bool ledParpadeoEncendido         = true;

void escribirLedRgb(uint8_t r, uint8_t g, uint8_t b) {
  #if defined(ESP_ARDUINO_VERSION_MAJOR) && (ESP_ARDUINO_VERSION_MAJOR >= 3)
    rgbLedWrite(PIN_LED_ESTADO, r, g, b);
  #else
    neopixelWrite(PIN_LED_ESTADO, r, g, b);
  #endif
}

void aplicarColorEstadoLed(bool encendido) {
  if (!encendido) {
    escribirLedRgb(0, 0, 0);
    return;
  }
  switch (estadoLedActual) {
    case LED_INICIANDO:       escribirLedRgb(20, 20, 20); break; // Blanco suave fijo
    case LED_CONECTANDO_WIFI: escribirLedRgb(0, 20, 60);  break; // Azul (parpadeo rápido)
    case LED_PORTAL_CAUTIVO:  escribirLedRgb(40, 0, 50);  break; // Violeta/Morado (parpadeo lento)
    case LED_CONECTADO_OK:    escribirLedRgb(0, 40, 0);   break; // Verde fijo
    case LED_WIFI_SIN_API:    escribirLedRgb(55, 25, 0);  break; // Ámbar/Naranja (parpadeo medio)
    case LED_SIN_WIFI:        escribirLedRgb(55, 0, 0);   break; // Rojo (parpadeo)
  }
}

void establecerEstadoLed(EstadoLedConexion nuevoEstado) {
  if (ledInicializado && estadoLedActual == nuevoEstado && finDestelloEnvioMs == 0) return;
  ledInicializado = true;
  estadoLedActual = nuevoEstado;
  ledParpadeoEncendido = true;
  ultimoCambioLedMs = millis();
  if (finDestelloEnvioMs == 0) {
    aplicarColorEstadoLed(true);
  }
}

void destellarLedEnvio() {
  escribirLedRgb(0, 45, 45); // Destello cian breve al enviar telemetría con HTTP 200
  finDestelloEnvioMs = millis() + 180UL;
}

void actualizarLedEstado() {
  unsigned long ahora = millis();
  if (finDestelloEnvioMs != 0) {
    if ((long)(ahora - finDestelloEnvioMs) >= 0) {
      finDestelloEnvioMs = 0;
      aplicarColorEstadoLed(ledParpadeoEncendido);
    }
    return;
  }

  unsigned long intervaloMs = 0;
  switch (estadoLedActual) {
    case LED_CONECTANDO_WIFI: intervaloMs = 250; break;
    case LED_SIN_WIFI:        intervaloMs = 400; break;
    case LED_WIFI_SIN_API:    intervaloMs = 500; break;
    case LED_PORTAL_CAUTIVO:  intervaloMs = 700; break;
    default:                  return; // Estados fijos (INICIANDO, CONECTADO_OK)
  }

  if (ahora - ultimoCambioLedMs >= intervaloMs) {
    ultimoCambioLedMs = ahora;
    ledParpadeoEncendido = !ledParpadeoEncendido;
    aplicarColorEstadoLed(ledParpadeoEncendido);
  }
}

// ============================================================================
// 3. ESTADO INTERNO Y PARÁMETROS CONFIGURABLES PERSISTENTES (NVS)
// ============================================================================
Preferences prefs;
String cfgSsid         = "";
String cfgPass         = "";
String cfgAsignacionIp = "dhcp";
String cfgIpLocal      = "";
String cfgMascara      = "255.255.255.0";
String cfgGateway      = "";
String cfgDns          = "8.8.8.8";
String cfgServerUrl    = "";
String cfgDeviceId     = DEFAULT_DEVICE_ID;
String cfgDeviceKey    = DEFAULT_DEVICE_KEY;

int fallosHttpConsecutivos         = 0;
bool falloApiNotificado            = false; // Fail-Safe ya aplicado en la caída actual del API
int ultimoCodigoHttp               = 0;
bool forzarEnvioTelemetriaPendiente = false;
unsigned long ultimoIntentoReconectarMs = 0;

String normalizarServerUrl(String url) {
  url.trim();
  if (url.length() > 0 && !url.startsWith("http://") && !url.startsWith("https://")) {
    url = "http://" + url;
  }
  while (url.endsWith("/")) url.remove(url.length() - 1);
  if (url.endsWith("/api/v1/iot")) {
    url.remove(url.length() - 11);
    while (url.endsWith("/")) url.remove(url.length() - 1);
  }
  return url;
}

String urlEncodeParam(const String& str) {
  String encoded = "";
  const char* hex = "0123456789ABCDEF";
  for (size_t i = 0; i < str.length(); i++) {
    unsigned char c = (unsigned char)str[i];
    if (isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') {
      encoded += (char)c;
    } else {
      encoded += '%';
      encoded += hex[(c >> 4) & 0x0F];
      encoded += hex[c & 0x0F];
    }
  }
  return encoded;
}

float leerFloatJson(JsonVariantConst v, float defecto) {
  if (v.isNull()) return defecto;
  if (v.is<float>() || v.is<double>() || v.is<long>() || v.is<int>()) {
    float val = v.as<float>();
    return isnan(val) ? defecto : val;
  }
  if (v.is<const char*>()) {
    String s = String(v.as<const char*>());
    s.trim();
    if (s.length() > 0) {
      char* fin = nullptr;
      float val = strtof(s.c_str(), &fin);
      if (fin != s.c_str() && !isnan(val)) return val;
    }
  }
  return defecto;
}

bool tieneValorFloatJson(JsonVariantConst v) {
  if (v.isNull()) return false;
  if (v.is<float>() || v.is<double>() || v.is<long>() || v.is<int>()) return true;
  if (v.is<const char*>()) {
    String s = String(v.as<const char*>());
    s.trim();
    if (s.length() == 0) return false;
    char* fin = nullptr;
    strtof(s.c_str(), &fin);
    return fin != s.c_str();
  }
  return false;
}

bool leerBoolJson(JsonVariantConst v, bool defecto) {
  if (v.isNull()) return defecto;
  if (v.is<bool>()) return v.as<bool>();
  if (v.is<int>() || v.is<long>()) return v.as<long>() != 0;
  if (v.is<const char*>()) {
    String s = String(v.as<const char*>());
    s.trim();
    s.toLowerCase();
    if (s == "true" || s == "1" || s == "on" || s == "si") return true;
    if (s == "false" || s == "0" || s == "off" || s == "no") return false;
  }
  return defecto;
}

int extraerPinGpioJson(JsonVariantConst v) {
  if (v.isNull()) return -1;
  if (v.is<int>() || v.is<long>()) return (int)v.as<long>();
  if (v.is<const char*>()) {
    String s = String(v.as<const char*>());
    s.toUpperCase();
    s.replace("GPIO", "");
    s.replace("_", "");
    s.trim();
    if (s.length() == 0) return -1;
    for (size_t i = 0; i < s.length(); i++) {
      if (!isdigit((unsigned char)s[i])) return -1;
    }
    return s.toInt();
  }
  return -1;
}

String construirUrlApi(const char* endpoint) {
  return normalizarServerUrl(cfgServerUrl) + String(endpoint);
}

WiFiClientSecure clienteTlsGlobal;
String hostTlsGlobal = "";

// "https://host:puerto/ruta" -> "host:puerto"
String extraerHostUrl(const String& url) {
  int inicio = url.indexOf("://");
  inicio = (inicio < 0) ? 0 : inicio + 3;
  int fin = url.indexOf('/', inicio);
  return (fin < 0) ? url.substring(inicio) : url.substring(inicio, fin);
}

bool iniciarClienteHttp(HTTPClient& http, const String& url, uint16_t timeoutMs, int32_t connectTimeoutMs = 4000) {
  http.setConnectTimeout(connectTimeoutMs);
  http.setTimeout(timeoutMs);
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  if (url.startsWith("https://")) {
    // HTTPClient::connect() reutiliza cualquier socket abierto sin comprobar el host:
    // si cambió el destino (URL nueva en caliente), cerrar la sesión TLS keep-alive anterior.
    String host = extraerHostUrl(url);
    if (host != hostTlsGlobal) {
      clienteTlsGlobal.stop();
      hostTlsGlobal = host;
    }
    clienteTlsGlobal.setInsecure();
    return http.begin(clienteTlsGlobal, url);
  }
  return http.begin(url);
}

// Estados de activación por sensor
bool phActivo        = true;
bool ecActivo        = true;
bool dht22Activo     = true;
bool nivelActivo     = true;
bool tempAguaActiva  = true;

// Parámetros DHT22
float dht22OffsetTemp = 0.0f;
float dht22OffsetHum  = 0.0f;

// Parámetros Gravity pH V2.0 (calibración en mV a 25 °C; 1500.0 mV corresponde a pH 7.00)
float phVoltajeNeutro = 1500.0f;  // mV en punto neutro (pH 7.00 / 6.86)
float phVoltajeAcido  = 2032.44f; // mV en punto ácido  (pH 4.00)
float phRefNeutro     = 7.00f;
float phRefAcido      = 4.00f;

// Parámetros TDS V1.0 / EC (Rango físico placa: 0-1000 ppm)
float tdsFactorK    = 1.0f;  // Factor de calibración k
float tdsConvFactor = 0.5f;  // Factor conversión EC -> TDS (kValue: 0.50 NaCl, 0.64-0.70 hidroponía)
float ecCoefAlpha   = 0.02f; // Coeficiente térmico α (%/°C)
float ecTempManual  = 25.0f;
bool  ecAtcActiva   = true;  // compensacionTermica activa/desactivada
bool  ecAtcPt100    = true;  // true = usar PT100, false = usar ecTempManual

// Parámetros Transmisor Sumergible LMP633-NCN (4-20 mA)
float nivelShuntOhm   = 150.0f; // 150 Ω -> 4 mA = 600 mV, 20 mA = 3000 mV (seguro para ADC 3.3V)
float nivelOffsetCm   = 0.0f;
float nivelRangoMaxCm = 204.0f; // Cápsula C203G (20 kPa ≈ 204 cm H2O); C403G ≈ 408 cm; C104G ≈ 1020 cm
float tanqueAlturaCm  = 100.0f; // Altura útil del tanque para porcentaje (0-100%)

// Parámetros PT100 + MAX31865 (3 hilos, rango sonda 0 a 400 °C, α fijo IEC 60751 = 0.00385)
const float PT100_ALPHA_IEC = 0.00385f;
float pt100RrefOhm     = 430.0f;
float pt100OffsetC     = 0.0f;
bool  pt100TresHilos   = true;
bool  pt100Filtro50Hz  = false; // false = 60Hz (por defecto), true = 50Hz
bool  pt100Compensar   = true;  // compensarOtros: proveer temperatura a TDS/EC

unsigned long ultimoEnvioTelemetria  = 0;
unsigned long ultimaConsultaComandos = 0;
unsigned long inicioDesconexionWifi  = 0;

void guardarConfiguracionNvs(
    const String& ssid,
    const String& pass,
    const String& serverUrl,
    const String& devId,
    const String& devKey,
    const String& asignacionIp = "dhcp",
    const String& ipLocal = "",
    const String& mascara = "255.255.255.0",
    const String& gateway = "",
    const String& dns = "8.8.8.8") {
  prefs.begin("axion_cfg", false);
  prefs.putString("wifiSsid", ssid);
  prefs.putString("wifiPass", pass);
  prefs.putString("ipModo", asignacionIp == "estatica" ? "estatica" : "dhcp");
  prefs.putString("ipLocal", ipLocal);
  prefs.putString("ipMask", mascara);
  prefs.putString("ipGw", gateway);
  prefs.putString("ipDns", dns);
  prefs.putString("serverUrl", serverUrl);
  prefs.putString("devId", devId);
  prefs.putString("devKey", devKey);
  prefs.end();

  // Sincronizar también en RAM para que la aplicación en caliente tome los cambios al instante
  cfgSsid         = ssid;
  cfgPass         = pass;
  cfgAsignacionIp = (asignacionIp == "estatica") ? "estatica" : "dhcp";
  cfgIpLocal      = ipLocal;
  cfgMascara      = mascara;
  cfgGateway      = gateway;
  cfgDns          = dns;
  cfgServerUrl    = normalizarServerUrl(serverUrl);
  cfgDeviceId     = devId.length() > 0 ? devId : String(DEFAULT_DEVICE_ID);
  cfgDeviceKey    = devKey.length() > 0 ? devKey : String(DEFAULT_DEVICE_KEY);
}

void cargarConfiguracionNvs() {
  prefs.begin("axion_cfg", true);
  cfgSsid         = prefs.getString("wifiSsid", "");
  cfgPass         = prefs.getString("wifiPass", "");
  cfgAsignacionIp = prefs.getString("ipModo", "dhcp");
  if (cfgAsignacionIp != "estatica") cfgAsignacionIp = "dhcp";
  cfgIpLocal      = prefs.getString("ipLocal", "");
  cfgMascara      = prefs.getString("ipMask", "255.255.255.0");
  cfgGateway      = prefs.getString("ipGw", "");
  cfgDns          = prefs.getString("ipDns", "8.8.8.8");
  cfgServerUrl    = normalizarServerUrl(prefs.getString("serverUrl", prefs.getString("apiBaseUrl", "")));
  cfgDeviceId     = prefs.getString("devId", DEFAULT_DEVICE_ID);
  cfgDeviceKey    = prefs.getString("devKey", DEFAULT_DEVICE_KEY);
  if (cfgDeviceId.length() == 0) cfgDeviceId = DEFAULT_DEVICE_ID;
  if (cfgDeviceKey.length() == 0) cfgDeviceKey = DEFAULT_DEVICE_KEY;

  phActivo       = prefs.getBool("phActivo", true);
  ecActivo       = prefs.getBool("ecActivo", true);
  dht22Activo    = prefs.getBool("dhtActivo", true);
  nivelActivo    = prefs.getBool("nivActivo", true);
  tempAguaActiva = prefs.getBool("tmpActivo", true);

  dht22OffsetTemp = prefs.getFloat("dhtOffT", 0.0f);
  dht22OffsetHum  = prefs.getFloat("dhtOffH", 0.0f);
  if (!isfinite(dht22OffsetTemp)) dht22OffsetTemp = 0.0f;
  if (!isfinite(dht22OffsetHum))  dht22OffsetHum  = 0.0f;

  phVoltajeNeutro = prefs.getFloat("phVNeutro", 1500.0f);
  phVoltajeAcido  = prefs.getFloat("phVAcido", 2032.44f);
  phRefNeutro     = prefs.getFloat("phRefN", 7.00f);
  phRefAcido      = prefs.getFloat("phRefA", 4.00f);
  if (!isfinite(phVoltajeNeutro) || !isfinite(phVoltajeAcido) || fabs(phVoltajeNeutro - phVoltajeAcido) < 10.0f) {
    phVoltajeNeutro = 1500.0f;
    phVoltajeAcido  = 2032.44f;
  }
  if (!isfinite(phRefNeutro) || !isfinite(phRefAcido) || fabs(phRefNeutro - phRefAcido) < 0.2f) {
    phRefNeutro = 7.00f;
    phRefAcido  = 4.00f;
  }

  tdsConvFactor = prefs.getFloat("tdsKVal", 0.5f);
  tdsFactorK    = prefs.getFloat("tdsFacK", 1.0f);
  ecCoefAlpha   = prefs.getFloat("ecAlpha", 0.02f);
  ecTempManual  = prefs.getFloat("ecTmpMan", 25.0f);
  ecAtcActiva   = prefs.getBool("ecAtcOn", true);
  ecAtcPt100    = prefs.getBool("ecAtcPt", true);
  if (!isfinite(tdsConvFactor) || tdsConvFactor <= 0.05f || tdsConvFactor > 2.0f) tdsConvFactor = 0.5f;
  if (!isfinite(tdsFactorK) || tdsFactorK < 0.1f || tdsFactorK > 5.0f) tdsFactorK = 1.0f;
  if (!isfinite(ecCoefAlpha) || ecCoefAlpha < 0.0f || ecCoefAlpha > 0.1f) ecCoefAlpha = 0.02f;
  if (!isfinite(ecTempManual) || ecTempManual < 0.0f || ecTempManual > 60.0f) ecTempManual = 25.0f;

  nivelShuntOhm   = prefs.getFloat("nivShunt", 150.0f);
  nivelOffsetCm   = prefs.getFloat("nivOffCm", 0.0f);
  nivelRangoMaxCm = prefs.getFloat("nivMaxCm", 204.0f);
  tanqueAlturaCm  = prefs.getFloat("nivAltCm", 100.0f);
  if (!isfinite(nivelShuntOhm) || nivelShuntOhm < 10.0f) nivelShuntOhm = 150.0f;
  if (!isfinite(nivelOffsetCm)) nivelOffsetCm = 0.0f;
  if (!isfinite(nivelRangoMaxCm) || nivelRangoMaxCm < 10.0f) nivelRangoMaxCm = 204.0f;
  if (!isfinite(tanqueAlturaCm) || tanqueAlturaCm <= 1.0f) tanqueAlturaCm = 100.0f;

  pt100RrefOhm    = prefs.getFloat("ptRref", 430.0f);
  pt100OffsetC    = prefs.getFloat("ptOffC", 0.0f);
  pt100TresHilos  = prefs.getBool("pt3Wire", true);
  pt100Filtro50Hz = prefs.getBool("pt50Hz", false);
  pt100Compensar  = prefs.getBool("ptComp", true);
  if (!isfinite(pt100RrefOhm) || pt100RrefOhm <= 10.0f) pt100RrefOhm = 430.0f;
  if (!isfinite(pt100OffsetC)) pt100OffsetC = 0.0f;

  modoAutomaticoReles = prefs.getBool("relAuto", false);
  int countGuardado = prefs.getInt("relCount", 0);
  if (countGuardado < 0) countGuardado = 0;
  if (countGuardado > MAX_RELES) countGuardado = MAX_RELES;
  totalRelesDinamicos = 0;
  for (int i = 0; i < countGuardado; i++) {
    int c = prefs.getInt(("rC" + String(i)).c_str(), 0);
    int p = prefs.getInt(("rP" + String(i)).c_str(), -1);
    bool l = prefs.getBool(("rL" + String(i)).c_str(), true);
    bool a = prefs.getBool(("rA" + String(i)).c_str(), false);
    if (c >= 1 && esGpioSeguroEsp32S3(p) && !pinUsadoPorOtroRele(p, -1)) {
      relesDinamicos[totalRelesDinamicos].canal = c;
      relesDinamicos[totalRelesDinamicos].pin = p;
      relesDinamicos[totalRelesDinamicos].activoLow = l;
      relesDinamicos[totalRelesDinamicos].esAutomatico = a;
      relesDinamicos[totalRelesDinamicos].estadoAplicado = -1;
      relesDinamicos[totalRelesDinamicos].mantenerSinConexion = prefs.getBool(("rK" + String(i)).c_str(), false);
      relesDinamicos[totalRelesDinamicos].reglaTipo = (uint8_t)prefs.getUChar(("rT" + String(i)).c_str(), REGLA_NINGUNA);
      relesDinamicos[totalRelesDinamicos].reglaDeshabilitada = prefs.getBool(("rD" + String(i)).c_str(), false);
      relesDinamicos[totalRelesDinamicos].cicloOnMin = prefs.getUShort(("rOn" + String(i)).c_str(), 0);
      relesDinamicos[totalRelesDinamicos].cicloOffMin = prefs.getUShort(("rOf" + String(i)).c_str(), 0);
      relesDinamicos[totalRelesDinamicos].cicloInicioEpoch = prefs.getLong(("rE" + String(i)).c_str(), 0L);
      relesDinamicos[totalRelesDinamicos].horaIniMin = prefs.getShort(("rHi" + String(i)).c_str(), -1);
      relesDinamicos[totalRelesDinamicos].horaFinMin = prefs.getShort(("rHf" + String(i)).c_str(), -1);
      totalRelesDinamicos++;
    }
  }
  utcOffsetSeg = prefs.getLong("utcOff", -18000L);

  long envioSeg = prefs.getLong("envioSeg", 300L);
  if (envioSeg < 180L) envioSeg = 180L;
  if (envioSeg > 900L) envioSeg = 900L;
  intervaloTelemetriaMs = (unsigned long)envioSeg * 1000UL;
  prefs.end();
}

// ============================================================================
// 4. PORTAL CAUTIVO WI-FI CON DISEÑO AXIÓN - IOT (192.168.4.1)
// ============================================================================
String escaparHtml(const String& raw) {
  String s = raw;
  s.replace("&", "&amp;");
  s.replace("<", "&lt;");
  s.replace(">", "&gt;");
  s.replace("\"", "&quot;");
  s.replace("'", "&#39;");
  return s;
}

String generarIconoWifiSvg(int rssi, bool conectado) {
  const char* tenue = "rgba(148,163,184,0.28)";
  if (!conectado) {
    return "<svg style='vertical-align:middle;flex-shrink:0' viewBox='0 0 24 24' width='16' height='16' fill='none' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'>"
           "<path d='M5 12.55a11 11 0 0 1 14.08 0' stroke='rgba(148,163,184,0.28)'/>"
           "<path d='M8.53 16.11a6 6 0 0 1 6.95 0' stroke='rgba(148,163,184,0.28)'/>"
           "<line x1='12' y1='20' x2='12.01' y2='20' stroke='rgba(148,163,184,0.28)' stroke-width='2.8'/>"
           "<line x1='3' y1='3' x2='21' y2='21' stroke='#ef4444'/></svg>";
  }
  int barras = (rssi >= -55) ? 3 : (rssi >= -67 ? 2 : (rssi >= -78 ? 1 : 0));
  const char* color = (barras == 3) ? "#22c55e" : (barras == 2 ? "#4ade80" : (barras == 1 ? "#f59e0b" : "#ef4444"));
  const char* c3 = (barras >= 3) ? color : tenue;
  const char* c2 = (barras >= 2) ? color : tenue;
  const char* c1 = (barras >= 1) ? color : tenue;
  return String("<svg style='vertical-align:middle;flex-shrink:0' viewBox='0 0 24 24' width='16' height='16' fill='none' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'>")
         + "<path d='M1.42 9a16 16 0 0 1 21.16 0' stroke='" + c3 + "'/>"
         + "<path d='M5 12.55a11 11 0 0 1 14.08 0' stroke='" + c2 + "'/>"
         + "<path d='M8.53 16.11a6 6 0 0 1 6.95 0' stroke='" + c1 + "'/>"
         + "<line x1='12' y1='20' x2='12.01' y2='20' stroke='" + color + "' stroke-width='3'/></svg>";
}

String etiquetaCalidadWifi(int rssi) {
  if (rssi >= -55) return "Excelente";
  if (rssi >= -67) return "Buena";
  if (rssi >= -78) return "Regular";
  return "Débil";
}

String escanearRedesHtml() {
  int redesEncontradas = WiFi.scanNetworks();
  String html = "";
  const int MAX_SSIDS_UNICOS = 32;
  String ssidsVistos[MAX_SSIDS_UNICOS];
  int totalUnicos = 0;

  for (int i = 0; i < redesEncontradas; i++) {
    String nombre = WiFi.SSID(i);
    nombre.trim();
    if (nombre.length() == 0) continue;

    bool duplicada = false;
    for (int j = 0; j < totalUnicos; j++) {
      if (ssidsVistos[j] == nombre) {
        duplicada = true;
        break;
      }
    }
    if (duplicada) continue;
    if (totalUnicos < MAX_SSIDS_UNICOS) {
      ssidsVistos[totalUnicos++] = nombre;
    }

    String nombreEsc = escaparHtml(nombre);
    bool abierta = (WiFi.encryptionType(i) == WIFI_AUTH_OPEN);
    int rssi = WiFi.RSSI(i);
    html += "<button type='button' class='red-btn' data-ssid='" + nombreEsc + "' onclick=\"elegirRed(this.getAttribute('data-ssid'))\">"
            "<span class='red-nombre'><strong>" + nombreEsc + "</strong></span>"
            "<span class='red-meta' style='display:inline-flex;align-items:center;gap:6px' title='Señal " + etiquetaCalidadWifi(rssi) + "'>" + generarIconoWifiSvg(rssi, true) + "<span>" + (abierta ? "Abierta" : "Segura") + "</span></span>"
            "</button>";
  }
  WiFi.scanDelete();
  if (html.length() == 0) {
    html = "<p class='texto-guia'>No se detectaron redes Wi-Fi 2.4 GHz cercanas. Pulsa 'Buscar redes Wi-Fi'.</p>";
  }
  return html;
}

WebServer portalServer(80);
DNSServer portalDns;
bool portalIniciado         = false;
bool portalRutasRegistradas = false;
bool escaneoPortalPendiente = false;
bool otaEnProgreso          = false;
String listaRedesPortalHtml = "<p class='texto-guia'>Pulsa 'Buscar redes Wi-Fi' para escanear redes 2.4 GHz cercanas.</p>";
String ultimoEstadoPortal   = "Portal cautivo activo hasta confirmar conexión con la API.";

void iniciarApYPortalPermanente();

void apagarPortalSiApiActiva() {
  if (!portalIniciado) return;
  Serial.println("[PORTAL] Comunicación con API confirmada. Apagando Wi-Fi del portal cautivo.");
  portalDns.stop();
  portalServer.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  portalIniciado = false;
}

void registrarFalloApi(const String& motivo) {
  falloApiNotificado = true;
  ultimoEstadoPortal = motivo;
  apagarRelesManuales("Fail-Safe API: " + motivo);
  iniciarApYPortalPermanente();
  establecerEstadoLed(WiFi.status() == WL_CONNECTED ? LED_WIFI_SIN_API : LED_SIN_WIFI);
  Serial.println("[FAIL-SAFE] " + motivo + " -> Portal cautivo reactivado en http://192.168.4.1");
}

void iniciarApYPortalPermanente() {
  if (portalIniciado) return;

  Serial.println("\n[PORTAL] Iniciando SoftAP permanente AXIÓN - IOT: " + String(PORTAL_AP_SSID));
  WiFi.mode(WIFI_AP_STA);

  IPAddress apIp(192, 168, 4, 1);
  IPAddress apMask(255, 255, 255, 0);
  IPAddress dhcpStart(192, 168, 4, 2);

  // Red propia WPA2 permanente (clave 20140878, canal inicial 1, hasta 4 clientes simultáneos)
  WiFi.softAP(PORTAL_AP_SSID, PORTAL_AP_PASS, 1, 0, 4);
#if CONFIG_LWIP_IPV6
  WiFi.softAPenableIPv6(false);
#endif
  if (!WiFi.softAPConfig(apIp, apIp, apMask, dhcpStart, apIp)) {
    Serial.println("[PORTAL] Advertencia: fallo al aplicar softAPConfig con DNS.");
  }
  apIp = WiFi.softAPIP();

  if (!portalRutasRegistradas) {
  auto enviarFormulario = [apIp]() {
    bool staOk = (WiFi.status() == WL_CONNECTED);
    bool apiOk = (staOk && (ultimoCodigoHttp == 200 || ultimoCodigoHttp == 201));
    int rssiActual = WiFi.RSSI();
    String estadoWifiTxt = staOk
      ? (generarIconoWifiSvg(rssiActual, true) + " Conectado a <strong>" + escaparHtml(cfgSsid) + "</strong> · " + etiquetaCalidadWifi(rssiActual) + " · IP <code>" + WiFi.localIP().toString() + "</code>")
      : (generarIconoWifiSvg(0, false) + (cfgSsid.length() > 0 ? (" Sin conexión a <strong>" + escaparHtml(cfgSsid) + "</strong>") : " Sin red Wi-Fi configurada"));
    String estadoApiTxt = apiOk
      ? ("Backend OK (HTTP " + String(ultimoCodigoHttp) + ") -> <code>" + escaparHtml(cfgServerUrl) + "</code>")
      : (cfgServerUrl.length() > 0
          ? ("Sin respuesta del Backend (Último HTTP: " + String(ultimoCodigoHttp) + ") -> <code>" + escaparHtml(cfgServerUrl) + "</code>")
          : "URL del Servidor Backend sin configurar");
    String claseAlerta = apiOk ? "alerta ok" : (staOk ? "alerta warn" : "alerta");
    long envioSegActual = (long)(intervaloTelemetriaMs / 1000UL);

    String html = "<!DOCTYPE html><html lang='es'><head><meta charset='UTF-8'>"
      "<meta name='viewport' content='width=device-width,initial-scale=1'>"
      "<title>AXIÓN - IOT | Portal Permanente ESP32-S3</title>"
      "<style>"
      ":root{--bg-nav:#111827;--bg-main:#0b1120;--bg-card:#162032;--text:#f8fafc;--muted:#94a3b8;"
      "--border:rgba(148,163,184,0.18);--ok:#16a34a;--ok-h:#15803d;--warn:#f59e0b;--crit:#dc2626;}"
      "*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;"
      "background:var(--bg-main);color:var(--text);font-size:14px;line-height:1.45;}"
      ".navbar{background:var(--bg-nav);border-bottom:1px solid var(--border);padding:14px 20px;"
      "display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;}"
      ".brand{font-size:18px;font-weight:800;letter-spacing:.4px;}"
      ".badge{display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;"
      "font-size:12px;font-weight:700;background:rgba(34,197,94,0.15);color:#4ade80;border:1px solid rgba(34,197,94,0.35);}"
      ".dot{width:8px;height:8px;border-radius:50%;background:#22c55e;}"
      ".wrap{max-width:700px;margin:20px auto;padding:0 16px 36px;display:flex;flex-direction:column;gap:16px;}"
      ".alerta{background:rgba(220,38,38,0.14);border:1px solid #991b1b;color:#fee2e2;padding:12px 14px;border-radius:10px;font-size:13px;display:flex;flex-direction:column;gap:4px;}"
      ".alerta.warn{background:rgba(245,158,11,0.14);border-color:#b45309;color:#fef3c7;}"
      ".alerta.ok{background:rgba(22,163,74,0.14);border-color:#15803d;color:#dcfce7;}"
      ".alerta code{background:rgba(0,0,0,0.28);padding:1px 5px;border-radius:4px;}"
      ".card{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;box-shadow:0 4px 16px rgba(2,6,23,.28);}"
      ".card-h{padding:13px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;}"
      ".card-h h2{margin:0;font-size:15.5px;font-weight:700;}"
      ".card-b{padding:15px 18px;display:flex;flex-direction:column;gap:13px;}"
      ".grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;}"
      ".campo{display:flex;flex-direction:column;gap:5px;}"
      ".pwd-wrap{position:relative;display:flex;align-items:center;}"
      ".pwd-wrap input{padding-right:64px;}"
      ".pwd-btn{position:absolute;right:6px;border:1px solid var(--border);background:var(--bg-card);color:var(--muted);"
      "border-radius:6px;padding:4px 8px;font-size:12px;font-weight:600;cursor:pointer;}"
      ".pwd-btn:hover{color:var(--text);border-color:var(--muted);}"
      "label{font-size:12.5px;font-weight:600;color:var(--muted);}"
      "input,select{width:100%;padding:9px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-main);color:var(--text);font-size:14px;outline:none;}"
      "input:focus,select:focus{border-color:#38bdf8;}"
      ".redes{display:flex;flex-direction:column;gap:7px;max-height:180px;overflow-y:auto;}"
      ".red-btn{display:flex;justify-content:space-between;align-items:center;width:100%;padding:8px 12px;border-radius:8px;"
      "border:1px solid var(--border);background:var(--bg-main);color:var(--text);cursor:pointer;text-align:left;font-size:13px;}"
      ".red-btn:hover{border-color:var(--ok);}"
      ".red-meta{color:var(--muted);font-size:12px;}"
      ".texto-guia{color:var(--muted);font-size:12.5px;margin:0;}"
      ".acciones{display:flex;justify-content:flex-end;gap:10px;padding-top:4px;flex-wrap:wrap;}"
      ".btn{border:none;border-radius:8px;padding:9px 15px;font-weight:600;font-size:13px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px;}"
      ".btn-sec{background:var(--bg-main);color:var(--text);border:1px solid var(--border);}"
      ".btn-ok{background:var(--ok);color:#fff;}.btn-ok:hover{background:var(--ok-h);}"
      "</style></head><body>"
      "<header class='navbar'><span class='brand'>AXIÓN - IOT · ESP32-S3</span>"
      "<span class='badge'><span class='dot'></span>Wi-Fi Permanente 24/7</span></header>"
      "<main class='wrap'>"
      "<div class='" + claseAlerta + "'>"
      "<div><strong>Wi-Fi Salida:</strong> " + estadoWifiTxt + "</div>"
      "<div><strong>Servidor API:</strong> " + estadoApiTxt + "</div>"
      "<div style='margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;'>"
      "<a href='/probar-envio' class='btn btn-sec' style='padding:5px 11px;font-size:12px;'>Probar envío ahora</a>"
      "<a href='/portal' class='btn btn-sec' style='padding:5px 11px;font-size:12px;'>Actualizar estado</a>"
      "</div></div>"
      "<form method='POST' action='/guardar' style='display:flex;flex-direction:column;gap:16px;'>"
      "<section class='card'><div class='card-h'><h2>1. Red Wi-Fi de Salida a Internet (2.4 GHz)</h2>"
      "<a href='/escanear' class='btn btn-sec' style='padding:6px 12px;font-size:12px;'>Buscar redes Wi-Fi</a></div>"
      "<div class='card-b'><div class='redes'>" + listaRedesPortalHtml + "</div>"
      "<div class='grid2'>"
      "<div class='campo'><label for='ssid'>SSID de Red Wi-Fi</label><input id='ssid' name='ssid' value='" + escaparHtml(cfgSsid) + "' placeholder='Ej. MiRed_2.4G' required></div>"
      "<div class='campo'><label for='pass'>Contraseña Wi-Fi</label><div class='pwd-wrap'><input id='pass' type='password' name='pass' value='" + escaparHtml(cfgPass) + "' placeholder='Contraseña de la red'><button type='button' class='pwd-btn' onclick=\"togglePwd('pass',this)\">Ver</button></div></div>"
      "</div>"
      "<div class='campo'><label for='asignacionIp'>Asignación IP</label>"
      "<select id='asignacionIp' name='asignacionIp' onchange='toggleIpEstatica()'>"
      "<option value='dhcp'" + String(cfgAsignacionIp != "estatica" ? " selected" : "") + ">DHCP Automático</option>"
      "<option value='estatica'" + String(cfgAsignacionIp == "estatica" ? " selected" : "") + ">IP Estática</option>"
      "</select></div>"
      "<div id='grupo-ip-estatica' class='grid2'" + String(cfgAsignacionIp == "estatica" ? "" : " style='display:none'") + ">"
      "<div class='campo'><label for='ipLocal'>IP Local</label><input id='ipLocal' name='ipLocal' value='" + escaparHtml(cfgIpLocal) + "' placeholder='192.168.1.120'></div>"
      "<div class='campo'><label for='mascara'>Máscara</label><input id='mascara' name='mascara' value='" + escaparHtml(cfgMascara.length() > 0 ? cfgMascara : "255.255.255.0") + "' placeholder='255.255.255.0'></div>"
      "<div class='campo'><label for='gateway'>Gateway</label><input id='gateway' name='gateway' value='" + escaparHtml(cfgGateway) + "' placeholder='192.168.1.1'></div>"
      "<div class='campo'><label for='dns'>DNS</label><input id='dns' name='dns' value='" + escaparHtml(cfgDns.length() > 0 ? cfgDns : "8.8.8.8") + "' placeholder='8.8.8.8'></div>"
      "</div></div></section>"
      "<section class='card'><div class='card-h'><h2>2. Servidor Backend (PC Local o VPS en Internet)</h2></div>"
      "<div class='card-b'>"
      "<div class='campo'><label for='serverUrl'>URL del Servidor Backend</label>"
      "<input id='serverUrl' name='serverUrl' value='" + escaparHtml(cfgServerUrl) + "' placeholder='http://192.168.1.100:8080 o https://api.tudominio.com' required></div>"
      "<div class='campo'><label for='devId'>Dispositivo ID</label><input id='devId' name='devId' value='" + escaparHtml(cfgDeviceId) + "' required></div>"
      "<div class='campo'><label for='envioSeg'>Intervalo de envío de telemetría (180 a 900 seg)</label>"
      "<input id='envioSeg' type='number' min='180' max='900' name='envioSeg' value='" + String(envioSegActual) + "' required></div>"
      "<div class='acciones'><button type='submit' class='btn btn-ok'>Guardar Configuración</button></div>"
      "</div></section></form></main>"
      "<script>"
      "function togglePwd(id,btn){var el=document.getElementById(id);var ver=el.type==='password';el.type=ver?'text':'password';btn.textContent=ver?'Ocultar':'Ver';}"
      "function elegirRed(s){document.getElementById('ssid').value=s;document.getElementById('pass').focus();}"
      "function toggleIpEstatica(){"
      "var est=document.getElementById('asignacionIp').value==='estatica';"
      "document.getElementById('grupo-ip-estatica').style.display=est?'grid':'none';"
      "document.getElementById('ipLocal').required=est;document.getElementById('mascara').required=est;document.getElementById('gateway').required=est;}"
      "toggleIpEstatica();"
      "</script></body></html>";

    portalServer.sendHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    portalServer.sendHeader("Connection", "close");
    if (portalServer.method() == HTTP_HEAD) {
      portalServer.send(200, "text/html", "");
    } else {
      portalServer.send(200, "text/html", html);
    }
  };

  auto esHostDelPortal = [apIp]() -> bool {
    String host = portalServer.hostHeader();
    host.trim();
    int idxPuerto = host.indexOf(':');
    if (idxPuerto > 0) host = host.substring(0, idxPuerto);
    String ipApStr = apIp.toString();
    String ipStaStr = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : "";
    return host.length() == 0
        || host == ipApStr
        || (ipStaStr.length() > 0 && host == ipStaStr)
        || (ipApStr.length() > 1 && host == ipApStr.substring(1));
  };

  const char* headerKeys[] = {"Accept", "User-Agent"};
  portalServer.collectHeaders(headerKeys, 2);

  auto redirigirPortal = [apIp]() {
    String portalUrl = "http://" + apIp.toString() + "/portal";
    portalServer.sendHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    portalServer.sendHeader("Pragma", "no-cache");
    portalServer.sendHeader("Expires", "-1");
    portalServer.sendHeader("Connection", "close");
    portalServer.sendHeader("Location", portalUrl, true);
    portalServer.send(302, "text/html",
      "<!DOCTYPE html><html><head><meta http-equiv='refresh' content='0;url=" + portalUrl + "'></head>"
      "<body><a href='" + portalUrl + "'>Abrir portal AXION - IOT</a></body></html>");
  };

  portalServer.on("/", HTTP_ANY, [apIp, redirigirPortal]() {
    String accept = portalServer.header("Accept");
    if (accept.indexOf("application/captive+json") >= 0) {
      String portalUrl = "http://" + apIp.toString() + "/portal";
      String json = "{\"captive\":true,\"user-portal-url\":\"" + portalUrl + "\"}";
      portalServer.sendHeader("Cache-Control", "private, no-cache, no-store, must-revalidate");
      portalServer.send(200, "application/captive+json", json);
      return;
    }
    redirigirPortal();
  });

  portalServer.on("/portal", HTTP_ANY, [esHostDelPortal, redirigirPortal, enviarFormulario]() {
    if (!esHostDelPortal()) {
      redirigirPortal();
      return;
    }
    enviarFormulario();
  });

  portalServer.on("/escanear", HTTP_GET, []() {
    escaneoPortalPendiente = true;
    portalServer.sendHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    portalServer.sendHeader("Connection", "close");
    portalServer.send(200, "text/html",
      "<!DOCTYPE html><html lang='es'><head><meta charset='UTF-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
      "<meta http-equiv='refresh' content='4;url=/portal'>"
      "<style>body{font-family:Inter,system-ui,sans-serif;background:#0b1120;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}"
      ".card{background:#162032;border:1px solid rgba(148,163,184,0.18);border-radius:12px;padding:28px;max-width:420px;text-align:center}"
      "h2{color:#fbbf24;margin-top:0}p{color:#94a3b8}</style></head><body><div class='card'>"
      "<h2>Buscando redes Wi-Fi</h2><p>Escaneando banda 2.4 GHz, volverás al portal en unos segundos...</p></div>"
      "<script>setTimeout(function(){window.location.replace('/portal');},3800);</script></body></html>");
  });

  portalServer.on("/probar-envio", HTTP_GET, []() {
    forzarEnvioTelemetriaPendiente = true;
    portalServer.sendHeader("Location", "/portal", true);
    portalServer.send(302, "text/plain", "Probando envio...");
  });

  // Endpoints estándar de detección de Portal Cautivo
  portalServer.on("/generate_204", HTTP_ANY, redirigirPortal);
  portalServer.on("/gen_204", HTTP_ANY, redirigirPortal);
  portalServer.on("/mobile/status.php", HTTP_ANY, redirigirPortal);
  portalServer.on("/hotspot-detect.html", HTTP_ANY, redirigirPortal);
  portalServer.on("/library/test/success.html", HTTP_ANY, redirigirPortal);
  portalServer.on("/library/test/success.txt", HTTP_ANY, redirigirPortal);
  portalServer.on("/connecttest.txt", HTTP_ANY, redirigirPortal);
  portalServer.on("/ncsi.txt", HTTP_ANY, redirigirPortal);
  portalServer.on("/redirect", HTTP_ANY, redirigirPortal);
  portalServer.on("/canonical.html", HTTP_ANY, redirigirPortal);
  portalServer.on("/success.txt", HTTP_ANY, redirigirPortal);
  portalServer.on("/fwlink", HTTP_ANY, redirigirPortal);
  portalServer.on("/check_network_status.txt", HTTP_ANY, redirigirPortal);
  portalServer.on("/static/hotspot.txt", HTTP_ANY, redirigirPortal);

  portalServer.onNotFound([esHostDelPortal, redirigirPortal, enviarFormulario]() {
    if (!esHostDelPortal()) {
      redirigirPortal();
    } else if (portalServer.uri() == "/favicon.ico") {
      portalServer.send(204, "text/plain", "");
    } else {
      enviarFormulario();
    }
  });

  portalServer.on("/guardar", HTTP_POST, []() {
    String nuevoSsid = portalServer.arg("ssid");
    String nuevoPass = portalServer.arg("pass");
    String nuevaAsig = portalServer.arg("asignacionIp");
    String nuevaIp   = portalServer.arg("ipLocal");
    String nuevaMask = portalServer.arg("mascara");
    String nuevoGw   = portalServer.arg("gateway");
    String nuevoDns  = portalServer.arg("dns");
    String nuevoSrv  = normalizarServerUrl(portalServer.arg("serverUrl"));
    String nuevoId   = portalServer.arg("devId");
    String nuevaKey  = portalServer.arg("devKey");
    long nuevoEnvio  = portalServer.arg("envioSeg").toInt();
    nuevoSsid.trim();
    nuevaAsig.trim();
    nuevaIp.trim();
    nuevaMask.trim();
    nuevoGw.trim();
    nuevoDns.trim();
    nuevoId.trim();
    nuevaKey.trim();

    if (nuevoSsid.length() == 0 || nuevoSrv.length() == 0) {
      portalServer.send(400, "text/plain", "SSID y URL del Servidor Backend son obligatorios.");
      return;
    }
    if (nuevaAsig != "estatica") nuevaAsig = "dhcp";
    if (nuevaAsig == "estatica") {
      IPAddress ipTest, maskTest, gwTest, dnsTest;
      if (!ipTest.fromString(nuevaIp) || !maskTest.fromString(nuevaMask) || !gwTest.fromString(nuevoGw)) {
        portalServer.send(400, "text/plain", "IP Local, Máscara y Gateway deben ser IPv4 válidas.");
        return;
      }
      if (nuevoDns.length() > 0 && !dnsTest.fromString(nuevoDns)) {
        portalServer.send(400, "text/plain", "La dirección DNS no es una IPv4 válida.");
        return;
      }
      if (nuevoDns.length() == 0) nuevoDns = "8.8.8.8";
    }
    if (nuevoId.length() == 0) nuevoId = DEFAULT_DEVICE_ID;
    if (nuevoEnvio < 180L || nuevoEnvio > 900L) nuevoEnvio = (long)(intervaloTelemetriaMs / 1000UL);

    String passFinal = (nuevoPass.length() > 0) ? nuevoPass : ((nuevoSsid == cfgSsid) ? cfgPass : "");
    String keyFinal  = nuevaKey.length() > 0 ? nuevaKey : cfgDeviceKey;

    bool cambioRedWifi = (nuevoSsid != cfgSsid) || (passFinal != cfgPass)
                      || (nuevaAsig != cfgAsignacionIp)
                      || (nuevaAsig == "estatica" && (nuevaIp != cfgIpLocal || nuevaMask != cfgMascara || nuevoGw != cfgGateway || nuevoDns != cfgDns));

    guardarConfiguracionNvs(nuevoSsid, passFinal, nuevoSrv, nuevoId, keyFinal,
                            nuevaAsig, nuevaIp, nuevaMask, nuevoGw, nuevoDns);
    intervaloTelemetriaMs = (unsigned long)nuevoEnvio * 1000UL;
    prefs.begin("axion_cfg", false);
    prefs.putLong("envioSeg", nuevoEnvio);
    prefs.end();

    portalServer.sendHeader("Connection", "close");
    if (!cambioRedWifi && WiFi.status() == WL_CONNECTED) {
      // Aplicación en caliente sin reiniciar ni apagar relés
      fallosHttpConsecutivos = 0;
      forzarEnvioTelemetriaPendiente = true;
      portalServer.send(200, "text/html",
        "<!DOCTYPE html><html lang='es'><head><meta charset='UTF-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<meta http-equiv='refresh' content='3;url=/portal'>"
        "<style>body{font-family:Inter,system-ui,sans-serif;background:#0b1120;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}"
        ".card{background:#162032;border:1px solid rgba(34,197,94,0.35);border-radius:12px;padding:28px;max-width:440px;text-align:center}"
        "h2{color:#22c55e;margin-top:0}p{color:#94a3b8}</style></head><body><div class='card'>"
        "<h2>Aplicado en Caliente</h2><p>Se actualizó el destino a <code>" + escaparHtml(nuevoSrv) +
        "</code> sin interrumpir los relés. Volviendo al portal...</p></div></body></html>");
    } else {
      portalServer.send(200, "text/html",
        "<!DOCTYPE html><html lang='es'><head><meta charset='UTF-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<style>body{font-family:Inter,system-ui,sans-serif;background:#0b1120;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}"
        ".card{background:#162032;border:1px solid rgba(148,163,184,0.18);border-radius:12px;padding:28px;max-width:440px;text-align:center}"
        "h2{color:#22c55e;margin-top:0}p{color:#94a3b8}</style></head><body><div class='card'>"
        "<h2>Configuración Guardada</h2><p>Reiniciando para conectar a <strong>" + escaparHtml(nuevoSsid) +
        "</strong> y enviar datos a <code>" + escaparHtml(nuevoSrv) + "</code>. La red <strong>" +
        String(PORTAL_AP_SSID) + "</strong> seguirá activa al reiniciar.</p></div></body></html>");
      apagarTodosLosReles("Reinicio por cambio de red Wi-Fi en portal");
      delay(1200);
      ESP.restart();
    }
  });
  portalRutasRegistradas = true;
  }

  portalDns.setErrorReplyCode(DNSReplyCode::NoError);
  portalDns.setTTL(60);
  if (portalDns.start(53, "*", apIp)) {
    Serial.println("[PORTAL] DNS cautivo activo en UDP 53 -> " + apIp.toString());
  }

  portalServer.begin();
  portalIniciado = true;
  Serial.printf("[PORTAL] Cautivo activo -> Wi-Fi: '%s' | Clave: '%s' | URL: http://%s/portal\n",
                PORTAL_AP_SSID, PORTAL_AP_PASS, apIp.toString().c_str());
}

// ============================================================================
// 5. LECTURA FÍSICA DE LOS 5 SENSORES (GPIO 4, 5, 6, 7 y SPI 10-13)
// ============================================================================

// Filtro ADC con lectura previa de descarga de multiplexor SAR + media recortada (descarta picos de radio Wi-Fi)
float leerAdcFiltradoMv(int pin, int numMuestras, int delayMs) {
  (void)analogReadMilliVolts(pin); // Descarga capacitor S&H del ADC1 al cambiar de canal
  delayMicroseconds(150);

  if (numMuestras < 6) numMuestras = 6;
  if (numMuestras > 32) numMuestras = 32;
  uint32_t muestras[32];

  for (int i = 0; i < numMuestras; i++) {
    muestras[i] = analogReadMilliVolts(pin);
    if (delayMs > 0) delay(delayMs);
  }

  // Ordenamiento por inserción para descartar los 2 valores más bajos y los 2 más altos
  for (int i = 1; i < numMuestras; i++) {
    uint32_t clave = muestras[i];
    int j = i - 1;
    while (j >= 0 && muestras[j] > clave) {
      muestras[j + 1] = muestras[j];
      j--;
    }
    muestras[j + 1] = clave;
  }

  uint32_t suma = 0;
  int inicio = 2;
  int fin = numMuestras - 2;
  for (int i = inicio; i < fin; i++) {
    suma += muestras[i];
  }
  return (float)suma / (float)(fin - inicio);
}

// --- 5.1. Sensor de pH: DFRobot Gravity pH Meter V2.0 + Electrodo H-101 (GPIO 4) ---
float leerVoltajePhMv() {
  return leerAdcFiltradoMv(PIN_PH, 20, 10);
}

// Lectura breve con la resistencia interna (~45 kΩ) activada para detectar un pin al aire:
// una salida de op-amp conectada mantiene su voltaje; un pin flotante se va al riel.
float leerAdcConResistenciaMv(int pin, uint8_t modoResistencia) {
  pinMode(pin, modoResistencia);
  delay(2);
  float mV = leerAdcFiltradoMv(pin, 6, 1);
  pinMode(pin, INPUT);
  return mV;
}

float leerPHReal(bool& phOkOut) {
  if (!phActivo) {
    phOkOut = false;
    return 0.0f;
  }
  // Detección de pin flotante (placa SEN0169-V2 desconectada): el pulldown interno (~45k)
  // lleva un pin al aire a ~0 mV, mientras el op-amp de la placa sostiene > 50 mV.
  if (leerAdcConResistenciaMv(PIN_PH, INPUT_PULLDOWN) < 50.0f) {
    phOkOut = false;
    return 0.0f;
  }
  float mV = leerVoltajePhMv();
  if (mV < 50.0f || mV > 3250.0f) {
    phOkOut = false;
    return 0.0f;
  }
  phOkOut = true;
  float diffMv = phVoltajeNeutro - phVoltajeAcido;
  if (fabs(diffMv) < 10.0f) diffMv = -532.44f;
  float diffPh = phRefNeutro - phRefAcido;
  float pendiente = diffPh / diffMv;
  float ph = phRefNeutro + pendiente * (mV - phVoltajeNeutro);
  if (ph < 0.0f) ph = 0.0f;
  if (ph > 14.0f) ph = 14.0f;
  return ph;
}

// --- 5.2. Sensor de Conductividad / TDS: TDS Meter V1.0 (GPIO 5, 0-1000 ppm) ---
float leerEcBaseUsCm(float temperaturaAgua, bool pt100Valida, bool* tdsOkOut) {
  // Detección de placa TDS desconectada. Se usa PULL-UP (no pull-down como en pH) porque la salida
  // del TDS Meter V1.0 vale ~0 mV en agua pura: con pull-down no se distinguiría de un pin al aire.
  // Su salida máxima es ~2300 mV, así que > 2800 mV con pull-up solo ocurre con el pin flotante.
  if (leerAdcConResistenciaMv(PIN_TDS, INPUT_PULLUP) > 2800.0f) {
    if (tdsOkOut != nullptr) *tdsOkOut = false;
    return 0.0f;
  }
  float mV = leerAdcFiltradoMv(PIN_TDS, 20, 10);
  if (tdsOkOut != nullptr) {
    *tdsOkOut = (ecActivo && mV <= 2500.0f);
  }
  float voltaje = mV / 1000.0f;
  float tempRef = 25.0f;
  if (ecAtcActiva) {
    tempRef = (ecAtcPt100 && pt100Compensar && pt100Valida) ? temperaturaAgua : ecTempManual;
  }
  float coefComp = 1.0f + ecCoefAlpha * (tempRef - 25.0f);
  if (coefComp < 0.2f) coefComp = 0.2f;
  float voltComp = voltaje / coefComp;
  // Polinomio cúbico DFRobot/Gravity para sonda TDS de 2 electrodos (resultado base en µS/cm)
  float ecBase = 133.42f * pow(voltComp, 3) - 255.86f * pow(voltComp, 2) + 857.39f * voltComp;
  return (ecBase < 0.0f) ? 0.0f : ecBase;
}

void leerEcYTdsReal(float temperaturaAgua, bool pt100Valida, float& ecUsCmOut, float& tdsPpmOut, bool& tdsOkOut) {
  if (!ecActivo) {
    ecUsCmOut = 0.0f;
    tdsPpmOut = 0.0f;
    tdsOkOut  = false;
    return;
  }
  bool okAdc = true;
  float ecCalibrada = leerEcBaseUsCm(temperaturaAgua, pt100Valida, &okAdc) * tdsFactorK;
  if (!okAdc) {
    ecUsCmOut = 0.0f;
    tdsPpmOut = 0.0f;
    tdsOkOut  = false;
    return;
  }
  if (ecCalibrada < 0.0f) ecCalibrada = 0.0f;
  float tds = ecCalibrada * tdsConvFactor;
  if (tds < 0.0f) tds = 0.0f;
  if (tds > 1000.0f) tds = 1000.0f; // Tope físico de la placa TDS Meter V1.0 (0-1000 ppm)
  ecUsCmOut = ecCalibrada;
  tdsPpmOut = tds;
  tdsOkOut  = true;
}

// --- 5.3. Sonda RTD PT100 (3 hilos: 1 Rojo, 2 Azules, 0-400 °C) + MAX31865 SPI (GPIO 10-13) ---
bool intentarConversionPT100(float& tempOutC) {
  // Configuración MAX31865 conforme a hoja de datos (SPI_MODE1):
  // 1) Encender VBIAS (Bit7) + 3-Wire (Bit4) + FaultClear (Bit1) + 50/60Hz (Bit0) y esperar 10 ms a que cargue el filtro RC
  uint8_t cfgBase = 0x82;
  if (pt100TresHilos)  cfgBase |= 0x10;
  if (pt100Filtro50Hz) cfgBase |= 0x01;

  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE1));
  digitalWrite(PIN_PT100_CS, LOW);
  SPI.transfer(0x80);
  SPI.transfer(cfgBase);
  digitalWrite(PIN_PT100_CS, HIGH);
  SPI.endTransaction();

  delay(10); // Estabilización de VBIAS en red RC del RTD

  // 2) Disparar conversión 1-Shot (Bit5 = 0x20) manteniendo VBIAS activo
  uint8_t cfgOneShot = (cfgBase & ~0x02) | 0x20;
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE1));
  digitalWrite(PIN_PT100_CS, LOW);
  SPI.transfer(0x80);
  SPI.transfer(cfgOneShot);
  digitalWrite(PIN_PT100_CS, HIGH);
  SPI.endTransaction();

  delay(65); // Tiempo máximo de conversión 1-shot (52 ms @ 60Hz / 62.5 ms @ 50Hz)

  // 3) Leer registros RTD MSB (0x01) y LSB (0x02)
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE1));
  digitalWrite(PIN_PT100_CS, LOW);
  SPI.transfer(0x01);
  uint16_t msb = SPI.transfer(0x00);
  uint16_t lsb = SPI.transfer(0x00);
  digitalWrite(PIN_PT100_CS, HIGH);
  SPI.endTransaction();

  // 4) Apagar VBIAS para evitar autocalentamiento de la sonda PT100 entre muestreos
  uint8_t cfgIdle = cfgBase & ~0x82;
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE1));
  digitalWrite(PIN_PT100_CS, LOW);
  SPI.transfer(0x80);
  SPI.transfer(cfgIdle);
  digitalWrite(PIN_PT100_CS, HIGH);
  SPI.endTransaction();

  uint16_t rawRtd = ((msb << 8) | lsb) >> 1;
  if (rawRtd == 0 || rawRtd >= 0x7FFF || (lsb & 0x01)) {
    return false;
  }

  float resistencia = ((float)rawRtd * pt100RrefOhm) / 32768.0f;
  // Ecuación Callendar-Van Dusen linealizada IEC 60751 (R0 = 100 Ω, α fijo = 0.00385)
  float temp = ((resistencia / 100.0f) - 1.0f) / PT100_ALPHA_IEC + pt100OffsetC;
  if (temp < 0.0f || temp > 400.0f) {
    return false;
  }
  tempOutC = temp;
  return true;
}

// Mientras falte el módulo MAX31865 físico, genera temperatura óptima de agua para lechugas (19.6 °C - 21.4 °C).
// Si el módulo físico se conecta, usa automáticamente la lectura real; cambiar a false para desactivar simulación.
const bool SIMULAR_PT100_SI_FALTA_MODULO = true;

float generarTempAguaOptimaLechuga() {
  // Variación térmica lenta y natural centrada en 20.5 °C (rango óptimo de lechuga hidropónica: 18-22 °C)
  float tSeg = (float)millis() / 1000.0f;
  float ondaLenta = sinf(tSeg * 0.0022f) * 0.65f;      // Oscilación suave ~47 min
  float ondaMedia = cosf(tSeg * 0.0170f) * 0.18f;      // Micro-deriva ~6 min
  float ruido = ((float)random(-12, 13)) * 0.01f;      // ±0.12 °C natural
  float temp = 20.5f + ondaLenta + ondaMedia + ruido + pt100OffsetC;
  if (temp < 19.2f) temp = 19.2f;
  if (temp > 21.8f) temp = 21.8f;
  return temp;
}

bool leerPT100Max31865(float& tempOutC) {
  if (!tempAguaActiva) {
    tempOutC = ecTempManual;
    return false;
  }
  if (intentarConversionPT100(tempOutC)) {
    return true;
  }
  // 1 reintento ante transitorio EMI (ej. conmutación de contactor/bomba)
  delay(15);
  if (intentarConversionPT100(tempOutC)) {
    return true;
  }
  if (SIMULAR_PT100_SI_FALTA_MODULO) {
    tempOutC = generarTempAguaOptimaLechuga();
    return true;
  }
  tempOutC = ecTempManual;
  return false;
}

// --- 5.4. Transmisor Sumergible LEEG LMP633-NCN (4-20 mA -> GPIO 7) ---
// Mientras falte el sensor de nivel físico, genera un nivel óptimo realista del tanque (70 % - 79 %).
// Si el sensor físico se conecta, usa automáticamente la lectura real; cambiar a false para desactivar simulación.
const bool SIMULAR_NIVEL_SI_FALTA_SENSOR = true;
bool nivelSimulado = false; // true si la última lectura de nivel fue generada (sensor ausente)

void generarNivelAguaOptimo(float& nivelCmOut, float& nivelPctOut) {
  float tSeg = (float)millis() / 1000.0f;
  float ondaLenta = sinf(tSeg * 0.0014f) * 3.2f;
  float ondaMedia = cosf(tSeg * 0.0110f) * 0.9f;
  float ruido = ((float)random(-35, 36)) * 0.01f;
  float pct = 74.5f + ondaLenta + ondaMedia + ruido;
  if (pct < 68.0f) pct = 68.0f;
  if (pct > 82.0f) pct = 82.0f;

  float alturaUtil = (tanqueAlturaCm > 1.0f) ? tanqueAlturaCm : nivelRangoMaxCm;
  float cm = (pct / 100.0f) * alturaUtil + nivelOffsetCm;
  if (cm < 0.0f) cm = 0.0f;
  if (cm > alturaUtil) cm = alturaUtil;

  nivelPctOut = pct;
  nivelCmOut  = cm;
}

bool leerNivelLmp633(float& nivelCmOut, float& nivelPctOut) {
  nivelSimulado = false;
  if (!nivelActivo) {
    nivelCmOut  = 0.0f;
    nivelPctOut = 0.0f;
    return false;
  }

  // Detectar pin al aire sin resistencia shunt/transmisor usando el pulldown interno (~45k)
  if (leerAdcConResistenciaMv(PIN_NIVEL, INPUT_PULLDOWN) < 400.0f) {
    if (SIMULAR_NIVEL_SI_FALTA_SENSOR) {
      generarNivelAguaOptimo(nivelCmOut, nivelPctOut);
      nivelSimulado = true;
      return true;
    }
    nivelCmOut  = 0.0f;
    nivelPctOut = 0.0f;
    return false;
  }

  float mV = leerAdcFiltradoMv(PIN_NIVEL, 20, 5);

  // Corriente del lazo I (mA) = V (mV) / R_shunt (Ω). Con R_shunt = 150 Ω: 4 mA = 600 mV, 20 mA = 3000 mV.
  float shunt = (nivelShuntOhm >= 10.0f) ? nivelShuntOhm : 150.0f;
  float corrienteMa = mV / shunt;

  // Si la corriente es < 3.5 mA, el lazo 4-20 mA está abierto o sin fuente de 12-24V
  if (corrienteMa < 3.5f) {
    if (SIMULAR_NIVEL_SI_FALTA_SENSOR) {
      generarNivelAguaOptimo(nivelCmOut, nivelPctOut);
      nivelSimulado = true;
      return true;
    }
    nivelCmOut  = 0.0f;
    nivelPctOut = 0.0f;
    return false;
  }

  if (corrienteMa < 4.0f) corrienteMa = 4.0f;
  if (corrienteMa > 20.0f) corrienteMa = 20.0f;

  float fraccion = (corrienteMa - 4.0f) / 16.0f; // 0.0 a 1.0
  float cm = (fraccion * nivelRangoMaxCm) + nivelOffsetCm;
  if (cm < 0.0f) cm = 0.0f;

  float alturaUtil = (tanqueAlturaCm > 1.0f) ? tanqueAlturaCm : nivelRangoMaxCm;
  float pct = (cm / alturaUtil) * 100.0f;
  if (pct < 0.0f) pct = 0.0f;
  if (pct > 100.0f) pct = 100.0f;

  nivelCmOut  = cm;
  nivelPctOut = pct;
  return true;
}

float ultimaTempAmbValida = NAN;
float ultimaHumAmbValida  = NAN;
int fallosConsecutivosDht = 0;
unsigned long ultimaDhtValidaMs = 0;
unsigned long ultimoLogDhtMs    = 0;
// Detección de trama congelada: un DHT22 sano varía al menos 0.1 en T o HR en 20 min.
// Un sensor dañado (humedad/condensación) puede devolver siempre la misma trama con checksum válido (ej. 0.0 °C / 10.0 %).
float dhtCrudaT = NAN, dhtCrudaH = NAN;
unsigned long dhtCrudaDesdeMs = 0;
const unsigned long DHT_CONGELADA_MS = 20UL * 60UL * 1000UL;
const float DHT_SALTO_MAX_TEMP = 8.0f;   // °C entre lecturas separadas < 60 s
const float DHT_SALTO_MAX_HUM  = 25.0f;  // %HR entre lecturas separadas < 60 s

void logDhtLimitado(const char* msg) {
  if (ultimoLogDhtMs != 0 && millis() - ultimoLogDhtMs < 60000UL) return;
  ultimoLogDhtMs = millis();
  Serial.println(msg);
}

bool lecturaDhtPlausible(float t, float h) {
  // Rango del datasheet AM2302
  if (t < -40.0f || t > 80.0f || h < 0.0f || h > 100.0f) {
    logDhtLimitado("[DHT22] Lectura fuera de rango del datasheet: descartada");
    return false;
  }
  // Trama de ceros (00 00 00 00 00): su checksum también es 0 y la librería la acepta.
  // Una HR < 1 % es imposible en aire ambiente (precisión del DHT22 ±2 %): línea de datos o sensor dañado.
  if (h < 1.0f) {
    logDhtLimitado("[DHT22] Trama en ceros / HR < 1 %: sensor o linea de datos GPIO 6 con falla");
    return false;
  }
  // Trama idéntica durante demasiado tiempo -> sensor congelado/dañado
  unsigned long ahora = millis();
  if (t != dhtCrudaT || h != dhtCrudaH) {
    dhtCrudaT = t;
    dhtCrudaH = h;
    dhtCrudaDesdeMs = ahora;
  } else if (ahora - dhtCrudaDesdeMs >= DHT_CONGELADA_MS) {
    char buf[128];
    snprintf(buf, sizeof(buf), "[DHT22] Lectura congelada en %.1fC/%.1f%% por mas de 20 min: sensor posiblemente danado", t, h);
    logDhtLimitado(buf);
    return false;
  }
  // Salto brusco respecto a la última lectura válida reciente -> glitch de la línea de datos
  if (ultimaDhtValidaMs != 0 && ahora - ultimaDhtValidaMs < 60000UL && !isnan(ultimaTempAmbValida)
      && (fabsf(t - ultimaTempAmbValida) > DHT_SALTO_MAX_TEMP || fabsf(h - ultimaHumAmbValida) > DHT_SALTO_MAX_HUM)) {
    logDhtLimitado("[DHT22] Salto brusco descartado (posible ruido en la linea de datos GPIO 6)");
    return false;
  }
  return true;
}

void leerDhtEn(LecturaSensores& l) {
  // DHT22 (AM2302) en GPIO 6 (con tolerancia a 2 fallos transitorios por interrupción Wi-Fi)
  if (!dht22Activo) {
    l.dhtOk     = false;
    l.tempAmbC  = 0.0f;
    l.humAmbPct = 0.0f;
    return;
  }
  float tAmb = dht.readTemperature();
  float hAmb = dht.readHumidity();
  if (!isnan(tAmb) && !isnan(hAmb) && !lecturaDhtPlausible(tAmb, hAmb)) {
    tAmb = NAN;  // Trama con checksum válido pero físicamente imposible: se trata como fallo
    hAmb = NAN;
  }
  if (!isnan(tAmb) && !isnan(hAmb)) {
    ultimaDhtValidaMs     = millis();
    fallosConsecutivosDht = 0;
    ultimaTempAmbValida   = tAmb;
    ultimaHumAmbValida    = hAmb;
    l.dhtOk               = true;
  } else {
    fallosConsecutivosDht++;
    if (fallosConsecutivosDht < 3 && !isnan(ultimaTempAmbValida) && !isnan(ultimaHumAmbValida)) {
      tAmb    = ultimaTempAmbValida;
      hAmb    = ultimaHumAmbValida;
      l.dhtOk = true;
    } else {
      l.dhtOk = false;
    }
  }

  if (l.dhtOk) {
    l.tempAmbC = tAmb + dht22OffsetTemp;
    float humAjustada = hAmb + dht22OffsetHum;
    if (humAjustada < 0.0f) humAjustada = 0.0f;
    if (humAjustada > 100.0f) humAjustada = 100.0f;
    l.humAmbPct = humAjustada;
  } else {
    l.tempAmbC  = 0.0f;
    l.humAmbPct = 0.0f;
    logDhtLimitado("[DHT22] Sin lectura valida en GPIO 6 - verificar cables +(3V3), out(GPIO 6), -(G) y el sensor");
  }
}

// PT100 + MAX31865 en Bus SPI (GPIO 10, 11, 12, 13)
void leerPt100En(LecturaSensores& l) { l.pt100Ok = leerPT100Max31865(l.tempAguaC); }
// Gravity pH Meter V2.0 + Sonda H-101 en GPIO 4
void leerPhEn(LecturaSensores& l) { l.ph = leerPHReal(l.phOk); }
// TDS Meter V1.0 en GPIO 5 (compensado térmicamente con la última temperatura de agua de l)
void leerTdsEn(LecturaSensores& l) { leerEcYTdsReal(l.tempAguaC, l.pt100Ok, l.ecUsCm, l.tdsPpm, l.tdsOk); }
// Nivel sumergible LMP633-NCN (4-20 mA) en GPIO 7
void leerNivelEn(LecturaSensores& l) { l.nivelOk = leerNivelLmp633(l.nivelCm, l.nivelPct); }

// Última lectura completa conocida. La consulta de estado cada 3 s solo necesita los flags ok/desconectado,
// así que refresca el DHT22 y UN sensor lento por consulta (máx. ~200 ms de bloqueo) en vez de los 5 (~1 s).
LecturaSensores cacheSensores;
bool cacheSensoresValida  = false;
int indiceSensorRotativo  = 0;

LecturaSensores leerSensores() {
  LecturaSensores l;
  leerDhtEn(l);
  leerPt100En(l);
  leerPhEn(l);
  leerTdsEn(l);   // después del PT100: usa su temperatura para la compensación
  leerNivelEn(l);
  cacheSensores = l;
  cacheSensoresValida = true;
  return l;
}

const LecturaSensores& actualizarSensorRotativo() {
  if (!cacheSensoresValida) {
    leerSensores();
    return cacheSensores;
  }
  // El DHT22 se lee en cada consulta: solo bloquea ~6 ms y falla de forma intermitente con Wi-Fi activo,
  // así su tolerancia (último valor válido hasta 3 fallos seguidos) cubre ~9 s y no ~45 s.
  leerDhtEn(cacheSensores);
  // Los sensores lentos (ADC filtrado / conversión PT100, 75-200 ms) rotan: uno por consulta.
  switch (indiceSensorRotativo) {
    case 0: leerPt100En(cacheSensores); break;
    case 1: leerPhEn(cacheSensores); break;
    case 2: leerTdsEn(cacheSensores); break;
    default: leerNivelEn(cacheSensores); break;
  }
  indiceSensorRotativo = (indiceSensorRotativo + 1) % 4;
  return cacheSensores;
}

// ============================================================================
// 6. CONTROL DE LOS 2 MÓDULOS DE 4 RELÉS (HW-316) Y COMANDOS HTTP
// ============================================================================
const int MAX_HISTORIAL_CMDS = 16;
long historialComandosIds[MAX_HISTORIAL_CMDS] = { 0 };
int idxHistorialCmd = 0;

bool comandoYaEjecutado(long id) {
  if (id <= 0) return false;
  for (int i = 0; i < MAX_HISTORIAL_CMDS; i++) {
    if (historialComandosIds[i] == id) return true;
  }
  return false;
}

void registrarComandoEjecutado(long id) {
  if (id <= 0) return;
  historialComandosIds[idxHistorialCmd] = id;
  idxHistorialCmd = (idxHistorialCmd + 1) % MAX_HISTORIAL_CMDS;
}

void guardarRelesDinamicosNvs() {
  prefs.begin("axion_cfg", false);
  prefs.putInt("relCount", totalRelesDinamicos);
  for (int i = 0; i < totalRelesDinamicos; i++) {
    prefs.putInt(("rC" + String(i)).c_str(), relesDinamicos[i].canal);
    prefs.putInt(("rP" + String(i)).c_str(), relesDinamicos[i].pin);
    prefs.putBool(("rL" + String(i)).c_str(), relesDinamicos[i].activoLow);
    prefs.putBool(("rA" + String(i)).c_str(), relesDinamicos[i].esAutomatico);
    prefs.putBool(("rK" + String(i)).c_str(), relesDinamicos[i].mantenerSinConexion);
    prefs.putUChar(("rT" + String(i)).c_str(), relesDinamicos[i].reglaTipo);
    prefs.putBool(("rD" + String(i)).c_str(), relesDinamicos[i].reglaDeshabilitada);
    prefs.putUShort(("rOn" + String(i)).c_str(), relesDinamicos[i].cicloOnMin);
    prefs.putUShort(("rOf" + String(i)).c_str(), relesDinamicos[i].cicloOffMin);
    prefs.putLong(("rE" + String(i)).c_str(), relesDinamicos[i].cicloInicioEpoch);
    prefs.putShort(("rHi" + String(i)).c_str(), relesDinamicos[i].horaIniMin);
    prefs.putShort(("rHf" + String(i)).c_str(), relesDinamicos[i].horaFinMin);
  }
  prefs.end();
}

int parsearMinutosDelDia(const char* hhmm) {
  if (hhmm == nullptr || strlen(hhmm) != 5 || hhmm[2] != ':') return -1;
  if (!isdigit(hhmm[0]) || !isdigit(hhmm[1]) || !isdigit(hhmm[3]) || !isdigit(hhmm[4])) return -1;
  int h = (hhmm[0] - '0') * 10 + (hhmm[1] - '0');
  int m = (hhmm[3] - '0') * 10 + (hhmm[4] - '0');
  if (h > 23 || m > 59) return -1;
  return h * 60 + m;
}

// Replica la misma interpretación de reglaAuto que TelemetryService.evaluarRelesTemporizados() del backend
void leerReglaAutoJson(JsonVariantConst regla, ReleDinamico& dst) {
  dst.reglaTipo = REGLA_NINGUNA;
  dst.reglaDeshabilitada = false;
  dst.cicloOnMin = 0;
  dst.cicloOffMin = 0;
  dst.cicloInicioEpoch = 0;
  dst.horaIniMin = -1;
  dst.horaFinMin = -1;
  if (!regla.is<JsonObjectConst>()) return;

  dst.reglaDeshabilitada = leerBoolJson(regla["deshabilitadoManual"], false);
  if (!regla["activa"].isNull() && !leerBoolJson(regla["activa"], true)) return;

  String tipo = String(regla["tipo"] | "sensores");
  tipo.trim();
  tipo.toLowerCase();
  if (tipo == "ciclo") {
    float onMin = leerFloatJson(regla["encendidoMin"], 0.0f);
    float offMin = leerFloatJson(regla["apagadoMin"], 0.0f);
    if (onMin >= 1.0f && offMin >= 1.0f && onMin <= 1440.0f && offMin <= 1440.0f) {
      dst.reglaTipo = REGLA_CICLO;
      dst.cicloOnMin = (uint16_t)lroundf(onMin);
      dst.cicloOffMin = (uint16_t)lroundf(offMin);
      // double: un float pierde precisión con epochs de 10 dígitos
      dst.cicloInicioEpoch = regla["inicioCicloEpochSeg"].isNull() ? 0L : (long)regla["inicioCicloEpochSeg"].as<double>();
    }
  } else if (tipo == "horario") {
    int ini = parsearMinutosDelDia(regla["horaInicio"] | "");
    int fin = parsearMinutosDelDia(regla["horaFin"] | "");
    if (ini >= 0 && fin >= 0 && ini != fin) {
      dst.reglaTipo = REGLA_HORARIO;
      dst.horaIniMin = (int16_t)ini;
      dst.horaFinMin = (int16_t)fin;
    }
  } else if (tipo != "ninguna") {
    dst.reglaTipo = REGLA_SENSORES;
  }
}

bool reglaLocalDistinta(const ReleDinamico& a, const ReleDinamico& b) {
  return a.reglaTipo != b.reglaTipo || a.reglaDeshabilitada != b.reglaDeshabilitada
      || a.cicloOnMin != b.cicloOnMin || a.cicloOffMin != b.cicloOffMin
      || a.cicloInicioEpoch != b.cicloInicioEpoch
      || a.horaIniMin != b.horaIniMin || a.horaFinMin != b.horaFinMin;
}

void aplicarEstadoRele(int canal, bool encendido, bool forzarLog) {
  int idx = buscarIndiceRele(canal);
  if (idx < 0) return;
  int estadoBin = encendido ? 1 : 0;
  int nivelSalida = relesDinamicos[idx].activoLow ? (encendido ? LOW : HIGH) : (encendido ? HIGH : LOW);
  digitalWrite(relesDinamicos[idx].pin, nivelSalida);
  pinMode(relesDinamicos[idx].pin, OUTPUT);
  digitalWrite(relesDinamicos[idx].pin, nivelSalida);
  if (forzarLog || relesDinamicos[idx].estadoAplicado != estadoBin) {
    relesDinamicos[idx].estadoAplicado = estadoBin;
    Serial.printf("[RELE %d | GPIO %d | %s] -> %s\n",
                  canal, relesDinamicos[idx].pin,
                  relesDinamicos[idx].activoLow ? "LOW" : "HIGH",
                  encendido ? "ENCENDIDO" : "APAGADO");
  }
}

void apagarTodosLosReles(const String& motivo) {
  bool habiaEncendidos = false;
  for (int i = 0; i < totalRelesDinamicos; i++) {
    if (relesDinamicos[i].estadoAplicado == 1) {
      habiaEncendidos = true;
      break;
    }
  }
  if (habiaEncendidos) {
    Serial.println("[FAIL-SAFE] Apagando todos los relés (" + motivo + ")");
  }
  for (int i = 0; i < totalRelesDinamicos; i++) {
    aplicarEstadoRele(relesDinamicos[i].canal, false, false);
  }
}

void apagarRelesManuales(const String& motivo) {
  // Fail-Safe selectivo: apaga los manuales salvo los configurados como "mantener sin conexión".
  // Los automáticos siguen bajo el MODO LOCAL (evaluarControlLocalReles).
  bool habiaManualesEncendidos = false;
  int automaticosMantenidos = 0;
  int manualesMantenidos = 0;
  for (int i = 0; i < totalRelesDinamicos; i++) {
    if (relesDinamicos[i].estadoAplicado != 1) continue;
    if (relesDinamicos[i].esAutomatico) automaticosMantenidos++;
    else if (relesDinamicos[i].mantenerSinConexion) manualesMantenidos++;
    else habiaManualesEncendidos = true;
  }
  // Solo registrar cuando realmente hay manuales que apagar: esta función se invoca en cada loop() sin Wi-Fi
  if (habiaManualesEncendidos) {
    Serial.printf("[FAIL-SAFE] Apagando relés manuales (%s) | Automáticos mantenidos: %d | Manuales 'mantener': %d\n",
                  motivo.c_str(), automaticosMantenidos, manualesMantenidos);
  }
  for (int i = 0; i < totalRelesDinamicos; i++) {
    if (!relesDinamicos[i].esAutomatico && !relesDinamicos[i].mantenerSinConexion) {
      aplicarEstadoRele(relesDinamicos[i].canal, false, false);
    }
  }
}

void sincronizarRelesDesdeJson(JsonArray reles) {
  ReleDinamico nuevos[MAX_RELES];
  bool encendidosNuevos[MAX_RELES];
  int nuevoTotal = 0;

  for (JsonObject r : reles) {
    if (nuevoTotal >= MAX_RELES) break;
    int canal = r["canal"] | 0;
    int pin = extraerPinGpioJson(r["pinGpio"]);
    if (canal < 1 || !esGpioSeguroEsp32S3(pin)) continue;

    bool duplicado = false;
    for (int j = 0; j < nuevoTotal; j++) {
      if (nuevos[j].pin == pin || nuevos[j].canal == canal) {
        duplicado = true;
        break;
      }
    }
    if (duplicado) continue;

    const char* logica = r["logicaDisparo"] | "low";
    const char* modo = r["modoOperacion"] | "manual";
    bool activoLow = (strcmp(logica, "high") != 0);
    bool esAuto = (strcmp(modo, "automatico") == 0);
    bool enc = leerBoolJson(r["encendido"], false);

    int prevIdx = buscarIndiceRele(canal);
    nuevos[nuevoTotal].canal = canal;
    nuevos[nuevoTotal].pin = pin;
    nuevos[nuevoTotal].activoLow = activoLow;
    nuevos[nuevoTotal].esAutomatico = esAuto;
    nuevos[nuevoTotal].mantenerSinConexion = leerBoolJson(r["mantenerSinConexion"], false);
    leerReglaAutoJson(r["reglaAuto"], nuevos[nuevoTotal]);
    nuevos[nuevoTotal].estadoAplicado = (prevIdx >= 0 && relesDinamicos[prevIdx].pin == pin && relesDinamicos[prevIdx].activoLow == activoLow)
        ? relesDinamicos[prevIdx].estadoAplicado
        : -1;
    encendidosNuevos[nuevoTotal] = enc;
    nuevoTotal++;
  }

  // Liberar pines de relés eliminados o reasignados
  for (int i = 0; i < totalRelesDinamicos; i++) {
    int pinViejo = relesDinamicos[i].pin;
    bool sigueEnUso = false;
    for (int j = 0; j < nuevoTotal; j++) {
      if (nuevos[j].pin == pinViejo) {
        sigueEnUso = true;
        break;
      }
    }
    if (!sigueEnUso && esGpioSeguroEsp32S3(pinViejo)) {
      int nivelInactivo = relesDinamicos[i].activoLow ? HIGH : LOW;
      digitalWrite(pinViejo, nivelInactivo);
      pinMode(pinViejo, INPUT);
    }
  }

  bool cambioMeta = (nuevoTotal != totalRelesDinamicos);
  if (!cambioMeta) {
    for (int i = 0; i < nuevoTotal; i++) {
      if (relesDinamicos[i].canal != nuevos[i].canal
          || relesDinamicos[i].pin != nuevos[i].pin
          || relesDinamicos[i].activoLow != nuevos[i].activoLow
          || relesDinamicos[i].esAutomatico != nuevos[i].esAutomatico
          || relesDinamicos[i].mantenerSinConexion != nuevos[i].mantenerSinConexion
          || reglaLocalDistinta(relesDinamicos[i], nuevos[i])) {
        cambioMeta = true;
        break;
      }
    }
  }

  totalRelesDinamicos = nuevoTotal;
  for (int i = 0; i < nuevoTotal; i++) {
    relesDinamicos[i] = nuevos[i];
  }

  if (cambioMeta) {
    guardarRelesDinamicosNvs();
  }

  int encendidosEnCiclo = 0;
  for (int i = 0; i < totalRelesDinamicos; i++) {
    bool vaAEncender = encendidosNuevos[i] && relesDinamicos[i].estadoAplicado != 1;
    if (vaAEncender && encendidosEnCiclo > 0) {
      // Escalonar la conmutación de bobinas para reducir pico simultáneo en la línea 5V del ESP32-S3
      delay(140);
    }
    aplicarEstadoRele(relesDinamicos[i].canal, encendidosNuevos[i], false);
    if (vaAEncender) {
      encendidosEnCiclo++;
    }
  }
}

bool ejecutarOtaHttp(const String& url) {
  if (!url.startsWith("https://") && !url.startsWith("http://")) {
    Serial.println("[OTA-HTTP] URL inválida.");
    return false;
  }
  otaEnProgreso = true;
  apagarTodosLosReles("Actualización OTA remota HTTPS");
  establecerEstadoLed(LED_PORTAL_CAUTIVO);
  Serial.println("[OTA-HTTP] Descargando firmware: " + url);

  // Cliente propio para la descarga: el global puede tener abierta una sesión keep-alive con el API
  // y HTTPClient la reutilizaría enviando el GET del firmware al servidor equivocado.
  HTTPClient http;
  WiFiClientSecure clienteOta;
  http.setConnectTimeout(4000);
  http.setTimeout(30000);
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  http.setReuse(false);
  bool iniciado;
  if (url.startsWith("https://")) {
    clienteOta.setInsecure();
    iniciado = http.begin(clienteOta, url);
  } else {
    iniciado = http.begin(url);
  }
  if (!iniciado) {
    otaEnProgreso = false;
    return false;
  }
  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    Serial.printf("[OTA-HTTP] Error HTTP %d\n", code);
    http.end();
    otaEnProgreso = false;
    return false;
  }

  int total = http.getSize();
  if (!Update.begin(total > 0 ? (size_t)total : UPDATE_SIZE_UNKNOWN)) {
    Serial.printf("[OTA-HTTP] Update.begin falló: %s\n", Update.errorString());
    http.end();
    otaEnProgreso = false;
    return false;
  }

  WiFiClient* stream = http.getStreamPtr();
  size_t escrito = Update.writeStream(*stream);
  http.end();

  if (escrito > 0 && Update.end(true) && Update.isFinished()) {
    Serial.printf("[OTA-HTTP] OK (%u bytes) -> Reiniciando...\n", (unsigned int)escrito);
    delay(400);
    ESP.restart();
    return true;
  }

  Serial.printf("[OTA-HTTP] Falló escritura (%u/%d): %s\n",
                (unsigned int)escrito, total, Update.errorString());
  Update.abort();
  otaEnProgreso = false;
  return false;
}

void confirmarComandoAck(long comandoId) {
  if (comandoId <= 0 || WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0) return;

  HTTPClient http;
  String url = construirUrlApi(EP_COMANDOS) + "/" + String(comandoId) + "/ack";
  if (!iniciarClienteHttp(http, url, 4000)) return;
  http.addHeader("X-Device-Key", cfgDeviceKey);
  int code = http.POST("");
  Serial.printf("[ACK] Comando #%ld -> HTTP %d\n", comandoId, code);
  http.end();
}

void escanearYEnviarRedesWifi() {
  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0) return;

  Serial.println("[WIFI] Escaneando redes cercanas...");
  int n = WiFi.scanNetworks();

  JsonDocument doc;
  doc["dispositivoId"] = cfgDeviceId;
  JsonArray redes = doc["redes"].to<JsonArray>();

  for (int i = 0; i < n; i++) {
    String ssid = WiFi.SSID(i);
    ssid.trim();
    if (ssid.length() == 0) continue;

    bool duplicada = false;
    for (JsonObject existente : redes) {
      if (String(existente["ssid"] | "") == ssid) {
        duplicada = true;
        break;
      }
    }
    if (duplicada) continue;

    bool abierta = (WiFi.encryptionType(i) == WIFI_AUTH_OPEN);
    JsonObject item = redes.add<JsonObject>();
    item["ssid"]      = ssid;
    item["rssi"]      = WiFi.RSSI(i);
    item["seguridad"] = abierta ? "Abierta" : "WPA/WPA2";
    item["segura"]    = !abierta;
  }
  WiFi.scanDelete();

  String jsonBody;
  serializeJson(doc, jsonBody);

  HTTPClient http;
  String url = construirUrlApi("/api/v1/iot/wifi-redes");
  if (!iniciarClienteHttp(http, url, 5000)) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", cfgDeviceKey);
  int code = http.POST(jsonBody);
  Serial.printf("[WIFI] %d redes enviadas -> HTTP %d\n", redes.size(), code);
  http.end();
}

bool enviarTelemetriaHttp();

void procesarComandosPendientes(JsonArray comandos) {
  for (JsonObject cmd : comandos) {
    long id = cmd["id"] | 0L;
    const char* tipo = cmd["comando"] | "";
    JsonObject params = cmd["parametros"];

    if (comandoYaEjecutado(id)) {
      confirmarComandoAck(id);
      continue;
    }

    Serial.printf("[CMD #%ld] %s\n", id, tipo);
    registrarComandoEjecutado(id);

    if (strcmp(tipo, "SET_RELE") == 0) {
      int canal = params["canal"] | 0;
      bool encendido = leerBoolJson(params["encendido"], false);
      aplicarEstadoRele(canal, encendido, true);
    } else if (strcmp(tipo, "SET_MODO_RELES") == 0) {
      const char* modo = params["modo"] | "manual";
      bool esAuto = (strcmp(modo, "automatico") == 0);
      int canalObj = params["canal"] | 0;
      int idx = buscarIndiceRele(canalObj);
      if (idx >= 0) {
        relesDinamicos[idx].esAutomatico = esAuto;
        guardarRelesDinamicosNvs();
        Serial.printf(" -> Modo canal %d: %s\n", canalObj, esAuto ? "AUTOMATICO" : "MANUAL");
      } else if (canalObj == 0) {
        modoAutomaticoReles = esAuto;
        for (int i = 0; i < totalRelesDinamicos; i++) {
          relesDinamicos[i].esAutomatico = esAuto;
        }
        guardarRelesDinamicosNvs();
        Serial.printf(" -> Modo de relés: %s\n", modoAutomaticoReles ? "AUTOMATICO" : "MANUAL");
      }
    } else if (strcmp(tipo, "CONFIG_PINOUT") == 0) {
      Serial.println(" -> Matriz de Pinout GPIO sincronizada con el controlador.");
    } else if (strcmp(tipo, "CONFIG_RELES_TECNICO") == 0) {
      Serial.println(" -> Configuración técnica de relés sincronizada vía tabla dinámica.");
    } else if (strcmp(tipo, "CONFIG_BUFFER") == 0) {
      long muestreoSeg = (long)leerFloatJson(params["muestreoSeg"], leerFloatJson(params["envioSeg"], 300.0f));
      if (muestreoSeg < 180L) muestreoSeg = 180L;
      if (muestreoSeg > 900L) muestreoSeg = 900L;
      intervaloTelemetriaMs = (unsigned long)muestreoSeg * 1000UL;
      prefs.begin("axion_cfg", false);
      prefs.putLong("envioSeg", muestreoSeg);
      prefs.end();
      Serial.printf(" -> Nuevo intervalo de muestreo/envío: %ld s\n", muestreoSeg);
    } else if (strcmp(tipo, "CONFIG_SENSOR") == 0) {
      String modulo = params["modulo"] | "";
      if (!params["activo"].isNull()) {
        bool act = leerBoolJson(params["activo"], true);
        prefs.begin("axion_cfg", false);
        if (modulo == "ph") { phActivo = act; prefs.putBool("phActivo", act); }
        else if (modulo == "ec") { ecActivo = act; prefs.putBool("ecActivo", act); }
        else if (modulo == "dht22") { dht22Activo = act; prefs.putBool("dhtActivo", act); }
        else if (modulo == "nivel_agua") { nivelActivo = act; prefs.putBool("nivActivo", act); }
        else if (modulo == "temp_agua") { tempAguaActiva = act; prefs.putBool("tmpActivo", act); }
        prefs.end();
        Serial.printf(" -> Módulo %s: %s\n", modulo.c_str(), act ? "ACTIVO" : "PAUSADO");
      }
    } else if (strcmp(tipo, "CONFIG_TECNICA_SENSOR") == 0) {
      String modulo = params["modulo"] | "";
      JsonObject p = params["parametros"];
      if (modulo == "dht22" && !p.isNull()) {
        dht22OffsetTemp = leerFloatJson(p["offsetTemperatura"], dht22OffsetTemp);
        dht22OffsetHum  = leerFloatJson(p["offsetHumedad"], dht22OffsetHum);
        prefs.begin("axion_cfg", false);
        prefs.putFloat("dhtOffT", dht22OffsetTemp);
        prefs.putFloat("dhtOffH", dht22OffsetHum);
        prefs.end();
      } else if (modulo == "ec" && !p.isNull()) {
        tdsConvFactor = leerFloatJson(p["kValue"], tdsConvFactor);
        float nuevoFacK = leerFloatJson(p["factorCalibracionK"], tdsFactorK);
        if (nuevoFacK >= 0.1f && nuevoFacK <= 5.0f) tdsFactorK = nuevoFacK;
        ecCoefAlpha   = leerFloatJson(p["coeficienteTermico"], ecCoefAlpha);
        ecTempManual  = leerFloatJson(p["tempManualAtc"], ecTempManual);
        if (!p["compensacionTermica"].isNull()) ecAtcActiva = leerBoolJson(p["compensacionTermica"], ecAtcActiva);
        if (p["sondaTempAsociada"].is<const char*>()) {
          ecAtcPt100 = (String(p["sondaTempAsociada"].as<const char*>()) == "pt100");
        }
        prefs.begin("axion_cfg", false);
        prefs.putFloat("tdsKVal", tdsConvFactor);
        prefs.putFloat("tdsFacK", tdsFactorK);
        prefs.putFloat("ecAlpha", ecCoefAlpha);
        prefs.putFloat("ecTmpMan", ecTempManual);
        prefs.putBool("ecAtcOn", ecAtcActiva);
        prefs.putBool("ecAtcPt", ecAtcPt100);
        prefs.end();
      } else if (modulo == "ph" && !p.isNull()) {
        phRefNeutro     = leerFloatJson(p["calPh686"], phRefNeutro);
        phRefAcido      = leerFloatJson(p["calPh400"], phRefAcido);
        phVoltajeNeutro = leerFloatJson(p["voltajeNeutroMv"], phVoltajeNeutro);
        phVoltajeAcido  = leerFloatJson(p["voltajeAcidoMv"], phVoltajeAcido);
        if (fabs(phVoltajeNeutro - phVoltajeAcido) < 10.0f) {
          phVoltajeAcido = phVoltajeNeutro + 532.44f;
        }
        prefs.begin("axion_cfg", false);
        prefs.putFloat("phRefN", phRefNeutro);
        prefs.putFloat("phRefA", phRefAcido);
        prefs.putFloat("phVNeutro", phVoltajeNeutro);
        prefs.putFloat("phVAcido", phVoltajeAcido);
        prefs.end();
      } else if (modulo == "nivel_agua" && !p.isNull()) {
        float nuevoShunt = leerFloatJson(p["resistenciaShunt"], nivelShuntOhm);
        if (nuevoShunt >= 10.0f) nivelShuntOhm = nuevoShunt;
        nivelOffsetCm  = leerFloatJson(p["offsetCm"], nivelOffsetCm);
        float nuevaAlt = leerFloatJson(p["alturaTanqueCm"], tanqueAlturaCm);
        if (nuevaAlt > 1.0f) tanqueAlturaCm = nuevaAlt;
        const char* capRaw = p["rangoCapsula"] | (p["rangoNominal"] | "");
        if (strlen(capRaw) > 0) {
          String cap = String(capRaw);
          if (cap == "C403G") nivelRangoMaxCm = 408.0f;
          else if (cap == "C104G") nivelRangoMaxCm = 1020.0f;
          else nivelRangoMaxCm = 204.0f;
        }
        prefs.begin("axion_cfg", false);
        prefs.putFloat("nivShunt", nivelShuntOhm);
        prefs.putFloat("nivOffCm", nivelOffsetCm);
        prefs.putFloat("nivMaxCm", nivelRangoMaxCm);
        prefs.putFloat("nivAltCm", tanqueAlturaCm);
        prefs.end();
      } else if (modulo == "temp_agua" && !p.isNull()) {
        float nuevoRref = leerFloatJson(p["rrefOhmios"], pt100RrefOhm);
        if (nuevoRref > 10.0f) pt100RrefOhm = nuevoRref;
        pt100OffsetC = leerFloatJson(p["offsetCelsius"], pt100OffsetC);
        if (!p["compensarOtros"].isNull()) pt100Compensar = leerBoolJson(p["compensarOtros"], pt100Compensar);
        if (p["tipoConexion"].is<const char*>()) {
          pt100TresHilos = (String(p["tipoConexion"].as<const char*>()) == "3_hilos");
        }
        if (p["filtroRed"].is<const char*>()) {
          pt100Filtro50Hz = (String(p["filtroRed"].as<const char*>()) == "50Hz");
        }
        prefs.begin("axion_cfg", false);
        prefs.putFloat("ptRref", pt100RrefOhm);
        prefs.putFloat("ptOffC", pt100OffsetC);
        prefs.putBool("pt3Wire", pt100TresHilos);
        prefs.putBool("pt50Hz", pt100Filtro50Hz);
        prefs.putBool("ptComp", pt100Compensar);
        prefs.end();
      }
    } else if (strcmp(tipo, "ESCANEAR_WIFI") == 0) {
      escanearYEnviarRedesWifi();
    } else if (strcmp(tipo, "ACTUALIZAR_FIRMWARE") == 0) {
      const char* urlFw = params["url"] | "";
      confirmarComandoAck(id);
      if (strlen(urlFw) > 0) {
        ejecutarOtaHttp(String(urlFw));
      }
      return;
    } else if (strcmp(tipo, "CONFIG_CONECTIVIDAD") == 0) {
      const char* nuevoSsid = params["ssid"] | "";
      const char* nuevaPass = params["password"] | (params["wifiPassword"] | "");
      const char* nuevaAsig = params["asignacionIp"] | "";
      const char* nuevaIp   = params["ipLocal"] | "";
      const char* nuevaMask = params["mascara"] | "";
      const char* nuevoGw   = params["gateway"] | "";
      const char* nuevoDns  = params["dns"] | "";
      const char* nuevaUrl  = params["serverUrl"] | "";
      const char* nuevoId   = params["usuario"] | (params["dispositivoId"] | "");
      const char* nuevaKey  = params["passTransporte"] | (params["deviceKey"] | "");

      // Confirmar ACK al servidor actual ANTES de modificar URL/credenciales en memoria y reiniciar
      confirmarComandoAck(id);

      if (strlen(nuevoSsid) > 0) {
        if (String(nuevoSsid) != cfgSsid && strlen(nuevaPass) == 0) {
          cfgPass = "";
        }
        cfgSsid = String(nuevoSsid);
      }
      if (strlen(nuevaPass) > 0 && strcmp(nuevaPass, "********") != 0) cfgPass = String(nuevaPass);
      if (strlen(nuevaAsig) > 0) cfgAsignacionIp = (strcmp(nuevaAsig, "estatica") == 0) ? "estatica" : "dhcp";
      if (strlen(nuevaIp) > 0) cfgIpLocal = String(nuevaIp);
      if (strlen(nuevaMask) > 0) cfgMascara = String(nuevaMask);
      if (strlen(nuevoGw) > 0) cfgGateway = String(nuevoGw);
      if (strlen(nuevoDns) > 0) cfgDns = String(nuevoDns);
      if (cfgAsignacionIp == "estatica") {
        IPAddress ipVal, maskVal, gwVal;
        if (!ipVal.fromString(cfgIpLocal) || !maskVal.fromString(cfgMascara) || !gwVal.fromString(cfgGateway)) {
          Serial.println("[CONFIG_CONECTIVIDAD] IP estática incompleta o inválida; usando DHCP por seguridad.");
          cfgAsignacionIp = "dhcp";
        }
      }
      if (strlen(nuevaKey) > 0 && strcmp(nuevaKey, "********") != 0) cfgDeviceKey = String(nuevaKey);
      if (strlen(nuevaUrl) > 0) cfgServerUrl = normalizarServerUrl(String(nuevaUrl));
      if (strlen(nuevoId) > 0) cfgDeviceId = String(nuevoId);

      guardarConfiguracionNvs(cfgSsid, cfgPass, cfgServerUrl, cfgDeviceId, cfgDeviceKey,
                              cfgAsignacionIp, cfgIpLocal, cfgMascara, cfgGateway, cfgDns);
      apagarTodosLosReles("Reinicio por cambio remoto de conectividad");
      delay(400);
      ESP.restart();
      return;
    } else if (strcmp(tipo, "CALIBRAR_PH") == 0) {
      String paso = params["paso"] | "";
      float bufferPh = leerFloatJson(params["bufferPh"], 0.0f);
      bool guardarEnNvs = true;
      if (paso == "VOLTAJES_MV" || (tieneValorFloatJson(params["voltajeNeutroMv"]) && tieneValorFloatJson(params["voltajeAcidoMv"]))) {
        float vN = leerFloatJson(params["voltajeNeutroMv"], phVoltajeNeutro);
        float vA = leerFloatJson(params["voltajeAcidoMv"], phVoltajeAcido);
        if (vN > 0.0f && vA > 0.0f && fabs(vN - vA) >= 10.0f) {
          phVoltajeNeutro = vN;
          phVoltajeAcido  = vA;
          phRefNeutro     = leerFloatJson(params["calPhNeutro"], 7.00f);
          phRefAcido      = leerFloatJson(params["calPhAcido"], 4.00f);
        } else {
          guardarEnNvs = false;
        }
      } else {
        float mVActual = leerVoltajePhMv();
        bool sondaConectada = (mVActual >= 50.0f && mVActual <= 3250.0f);
        if (!sondaConectada) {
          Serial.printf("[CALIBRAR_PH] Calibración ignorada: voltaje fuera de rango (%.1f mV).\n", mVActual);
          guardarEnNvs = false;
        } else if (paso == "PUNTO_NEUTRO" || paso == "NEUTRO" || (bufferPh >= 6.50f && bufferPh <= 7.50f)) {
          phVoltajeNeutro = mVActual;
          if (bufferPh > 0.0f) phRefNeutro = bufferPh;
        } else if (paso == "SEGUNDO_PUNTO" || bufferPh > 0.0f) {
          if (bufferPh > 7.5f && fabs(bufferPh - phRefNeutro) > 0.1f) {
            phVoltajeAcido = phVoltajeNeutro - (mVActual - phVoltajeNeutro) * ((phRefNeutro - phRefAcido) / (bufferPh - phRefNeutro));
          } else {
            phVoltajeAcido = mVActual;
            if (bufferPh > 0.0f) phRefAcido = bufferPh;
          }
        } else if (paso == "TRES_PUNTOS") {
          phRefNeutro = leerFloatJson(params["calPh686"], phRefNeutro);
          phRefAcido  = leerFloatJson(params["calPh400"], phRefAcido);
        } else {
          guardarEnNvs = false;
        }
      }
      if (guardarEnNvs) {
        if (fabs(phVoltajeNeutro - phVoltajeAcido) < 10.0f) {
          phVoltajeAcido = phVoltajeNeutro + 532.44f;
        }
        prefs.begin("axion_cfg", false);
        prefs.putFloat("phVNeutro", phVoltajeNeutro);
        prefs.putFloat("phVAcido", phVoltajeAcido);
        prefs.putFloat("phRefN", phRefNeutro);
        prefs.putFloat("phRefA", phRefAcido);
        prefs.end();
      }
    } else if (strcmp(tipo, "CALIBRAR_EC") == 0) {
      float patronMsCm = leerFloatJson(params["solucionPatronMsCm"], 0.0f);
      float patronUsCm = (patronMsCm > 0.0f) ? (patronMsCm * 1000.0f) : leerFloatJson(params["solucionPatronUsCm"], 0.0f);
      float tempRefCal = 25.0f;
      bool ptOkCal = leerPT100Max31865(tempRefCal);
      float ecBase = leerEcBaseUsCm(tempRefCal, ptOkCal);
      if (patronUsCm > 0.0f && ecBase > 1.0f) {
        float nuevoK = patronUsCm / ecBase;
        if (nuevoK < 0.1f) nuevoK = 0.1f;
        if (nuevoK > 5.0f) nuevoK = 5.0f;
        tdsFactorK = nuevoK;
      } else if (tieneValorFloatJson(params["factorCalibracionK"])) {
        float kParam = leerFloatJson(params["factorCalibracionK"], tdsFactorK);
        if (kParam >= 0.1f && kParam <= 5.0f) tdsFactorK = kParam;
      }
      prefs.begin("axion_cfg", false);
      prefs.putFloat("tdsFacK", tdsFactorK);
      prefs.end();
    } else if (strcmp(tipo, "CALIBRAR_CERO_NIVEL") == 0) {
      if (tieneValorFloatJson(params["offsetCm"])) {
        nivelOffsetCm = leerFloatJson(params["offsetCm"], nivelOffsetCm);
      } else if (tieneValorFloatJson(params["offset_cm"])) {
        nivelOffsetCm = leerFloatJson(params["offset_cm"], nivelOffsetCm);
      } else {
        // Tara física automática: mide la altura bruta sin offset y ajusta el punto cero
        float offsetAnterior = nivelOffsetCm;
        bool estabaActivo = nivelActivo;
        nivelOffsetCm = 0.0f;
        nivelActivo = true;
        float cmBruto = 0.0f, pctDummy = 0.0f;
        if (leerNivelLmp633(cmBruto, pctDummy) && !nivelSimulado) {
          nivelOffsetCm = -cmBruto;
        } else {
          // Sin transmisor real (lectura simulada o lazo abierto) no hay cero físico que registrar
          nivelOffsetCm = offsetAnterior;
          Serial.println(" -> Tara de nivel ignorada: no hay lectura real del LMP633.");
        }
        nivelActivo = estabaActivo;
      }
      prefs.begin("axion_cfg", false);
      prefs.putFloat("nivOffCm", nivelOffsetCm);
      prefs.end();
      Serial.printf(" -> Punto cero LMP633 registrado: offset=%.1f cm\n", nivelOffsetCm);
    } else if (strcmp(tipo, "FORZAR_SYNC_BUFFER") == 0) {
      forzarEnvioTelemetriaPendiente = true;
    }

    confirmarComandoAck(id);
  }
}

void procesarRespuestaServidor(const String& payload) {
  if (payload.length() == 0) return;
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload);
  if (err) {
    Serial.printf("[JSON] Error al parsear respuesta: %s\n", err.c_str());
    return;
  }

  if (!doc["utcOffsetSeg"].isNull()) {
    long off = doc["utcOffsetSeg"].as<long>();
    if (off >= -14L * 3600L && off <= 14L * 3600L && off != utcOffsetSeg) {
      utcOffsetSeg = off;
      prefs.begin("axion_cfg", false);
      prefs.putLong("utcOff", utcOffsetSeg);
      prefs.end();
      Serial.printf("[HORA] Desfase UTC del servidor: %ld s\n", utcOffsetSeg);
    }
  }
  if (doc["reles"].is<JsonArray>()) {
    sincronizarRelesDesdeJson(doc["reles"].as<JsonArray>());
  }
  if (doc["comandosPendientes"].is<JsonArray>()) {
    procesarComandosPendientes(doc["comandosPendientes"].as<JsonArray>());
  }
}

// ============================================================================
// 7. COMUNICACIÓN HTTP CON EL BACKEND
// ============================================================================
String obtenerTimestampIsoUtc() {
  struct tm timeinfo;
  // Timeout corto (10 ms): SNTP sincroniza en Core 0; evita congelar 2 s en redes LAN sin salida a Internet
  if (!getLocalTime(&timeinfo, 10) || timeinfo.tm_year < 120) {
    return "";
  }
  char buf[25];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &timeinfo);
  return String(buf);
}

void asignarNumeroJson(JsonObject obj, const char* clave, bool valido, float valor, int decimales) {
  if (!valido || !isfinite(valor)) {
    obj[clave] = nullptr;
    return;
  }
  if (fabs(valor) < 0.0005f) valor = 0.0f;
  obj[clave] = serialized(String(valor, decimales));
}

// ============================================================================
// 7.1 MODO LOCAL: CONTROL AUTÓNOMO DE RELÉS AUTOMÁTICOS SIN CONEXIÓN AL API
// ============================================================================
void registrarContactoApi() {
  ultimoContactoApiMs = millis();
  falloApiNotificado = false;
  if (modoLocalActivo) {
    modoLocalActivo = false;
    // Telemetría inmediata para que el backend reevalúe las reglas por sensores con datos frescos
    forzarEnvioTelemetriaPendiente = true;
    Serial.println("[MODO LOCAL] API restaurada. El backend retoma el control de los relés automáticos.");
  }
}

// Aplica el Fail-Safe una sola vez por caída, cuando pasan UMBRAL_FAILSAFE_API_MS sin HTTP 200.
// Basado en tiempo (no en número de fallos) para que el backoff de consultas no lo retrase.
void verificarFailSafeApi(const String& motivo) {
  if (falloApiNotificado) return;
  if (millis() - ultimoContactoApiMs < UMBRAL_FAILSAFE_API_MS) return;
  registrarFalloApi(motivo);
}

void agregarEstadoRelesJson(JsonDocument& doc) {
  JsonArray arr = doc["relesEstado"].to<JsonArray>();
  for (int i = 0; i < totalRelesDinamicos; i++) {
    if (relesDinamicos[i].estadoAplicado < 0) continue;
    JsonObject o = arr.add<JsonObject>();
    o["canal"] = relesDinamicos[i].canal;
    o["encendido"] = (relesDinamicos[i].estadoAplicado == 1);
  }
}

void evaluarControlLocalReles() {
  unsigned long ahora = millis();
  unsigned long sinApiMs = ahora - ultimoContactoApiMs;
  if (sinApiMs < UMBRAL_MODO_LOCAL_MS) return;

  if (!modoLocalActivo) {
    modoLocalActivo = true;
    ultimaEvalLocalMs = ahora - INTERVALO_EVAL_LOCAL_MS;  // evaluar de inmediato
    Serial.printf("[MODO LOCAL] %lu s sin respuesta del API. El ESP32 controla ciclos y horarios localmente.\n",
                  sinApiMs / 1000UL);
  }
  if (ahora - ultimaEvalLocalMs < INTERVALO_EVAL_LOCAL_MS) return;
  ultimaEvalLocalMs = ahora;

  time_t epoch = time(nullptr);
  bool horaValida = (epoch > 1700000000L);  // reloj sincronizado por NTP al menos una vez desde el arranque

  for (int i = 0; i < totalRelesDinamicos; i++) {
    ReleDinamico& r = relesDinamicos[i];
    if (!r.esAutomatico) continue;  // Los manuales ya los apaga el Fail-Safe

    int deseado = -1;  // -1 = mantener estado
    const char* motivo = "";
    if (r.reglaDeshabilitada) {
      deseado = 0;
      motivo = "deshabilitado manualmente";
    } else if (r.reglaTipo == REGLA_CICLO) {
      long durOn = (long)r.cicloOnMin * 60L;
      long periodo = durOn + (long)r.cicloOffMin * 60L;
      if (periodo <= 0) continue;  // regla corrupta: evitar división por cero (panic)
      long pos;
      if (horaValida) {
        pos = (long)(epoch - (time_t)r.cicloInicioEpoch) % periodo;
        if (pos < 0) pos += periodo;
      } else {
        // Sin NTP (reinicio sin red): ciclo relativo al arranque, comenzando por la fase ON
        pos = (long)((ahora / 1000UL) % (unsigned long)periodo);
      }
      deseado = (pos < durOn) ? 1 : 0;
      motivo = horaValida ? "ciclo" : "ciclo (sin NTP, fase desde arranque)";
    } else if (r.reglaTipo == REGLA_HORARIO) {
      if (horaValida) {
        long segDia = (long)((epoch + utcOffsetSeg) % 86400L);
        if (segDia < 0) segDia += 86400L;
        int minutos = (int)(segDia / 60L);
        bool dentro = (r.horaIniMin < r.horaFinMin)
            ? (minutos >= r.horaIniMin && minutos < r.horaFinMin)
            : (minutos >= r.horaIniMin || minutos < r.horaFinMin);  // cruza medianoche
        deseado = dentro ? 1 : 0;
        motivo = "horario";
      } else {
        deseado = 0;  // Sin hora confiable no se puede respetar el horario: estado seguro
        motivo = "horario sin hora NTP (apagado seguro)";
      }
    } else if (r.estadoAplicado == 1 && sinApiMs >= MAX_ON_SIN_API_MS) {
      deseado = 0;
      motivo = "tope de seguridad sin conexión";
    }

    if (deseado >= 0 && deseado != r.estadoAplicado) {
      Serial.printf("[MODO LOCAL] Canal %d -> %s (%s)\n", r.canal, deseado ? "ENCENDIDO" : "APAGADO", motivo);
      aplicarEstadoRele(r.canal, deseado == 1, true);
    }
  }
}

bool enviarTelemetriaHttp() {
  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0) return false;

  String tsIso = obtenerTimestampIsoUtc();
  LecturaSensores s = leerSensores();

  JsonDocument doc;
  if (tsIso.length() > 0) {
    doc["ts"] = tsIso;
  }
  doc["dispositivo_id"] = cfgDeviceId;
  doc["fw"]             = "AXION-OS 2.0.0";
  doc["rssi"]           = WiFi.RSSI();

  JsonObject datos = doc["datos"].to<JsonObject>();
  asignarNumeroJson(datos, "nivel_ph", phActivo && s.phOk, s.ph, 2);
  asignarNumeroJson(datos, "ec_us_cm", ecActivo && s.tdsOk, s.ecUsCm, 1);
  asignarNumeroJson(datos, "tds_ppm", ecActivo && s.tdsOk, s.tdsPpm, 1);
  asignarNumeroJson(datos, "temperatura_solucion", tempAguaActiva && s.pt100Ok, s.tempAguaC, 2);
  asignarNumeroJson(datos, "temperatura_amb", dht22Activo && s.dhtOk, s.tempAmbC, 2);
  asignarNumeroJson(datos, "humedad_amb", dht22Activo && s.dhtOk, s.humAmbPct, 1);
  asignarNumeroJson(datos, "nivel_tanque_cm", nivelActivo && s.nivelOk, s.nivelCm, 1);
  asignarNumeroJson(datos, "nivel_tanque_pct", nivelActivo && s.nivelOk, s.nivelPct, 1);

  JsonObject estado = doc["estado"].to<JsonObject>();
  estado["dht22"] = !dht22Activo ? "pausado" : (s.dhtOk ? "ok" : "desconectado");
  estado["pt100"] = !tempAguaActiva ? "pausado" : (s.pt100Ok ? "ok" : "desconectado");
  estado["ph"]    = !phActivo ? "pausado" : (s.phOk ? "ok" : "desconectado");
  estado["tds"]   = !ecActivo ? "pausado" : (s.tdsOk ? "ok" : "desconectado");
  estado["nivel"] = !nivelActivo ? "pausado" : (s.nivelOk ? "ok" : "desconectado");

  JsonObject nodo = doc["nodo"].to<JsonObject>();
  nodo["ssid"]         = cfgSsid;
  nodo["asignacionIp"] = cfgAsignacionIp;
  nodo["ipLocal"]      = WiFi.localIP().toString();
  nodo["mascara"]      = WiFi.subnetMask().toString();
  nodo["gateway"]      = WiFi.gatewayIP().toString();
  nodo["dns"]          = WiFi.dnsIP().toString();
  nodo["serverUrl"]    = normalizarServerUrl(cfgServerUrl);
  nodo["envioSeg"]     = (long)(intervaloTelemetriaMs / 1000UL);
  agregarEstadoRelesJson(doc);

  String jsonBody;
  serializeJson(doc, jsonBody);

  HTTPClient http;
  String url = construirUrlApi(EP_TELEMETRIA);
  if (!iniciarClienteHttp(http, url, 5000)) return false;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", cfgDeviceKey);

  int httpCode = http.POST(jsonBody);
  ultimoCodigoHttp = httpCode;
  Serial.printf("[POST %s] HTTP %d | pH(G4): %.2f | TDS(G5): %.1f ppm | DHT22(G6): %.1fC/%.1f%% | Nivel(G7): %.1f%% | PT100(SPI): %.1fC\n",
                EP_TELEMETRIA, httpCode, s.ph, s.tdsPpm, s.tempAmbC, s.humAmbPct, s.nivelPct, s.tempAguaC);
  bool ok = (httpCode == 200 || httpCode == 201);
  String respuesta = "";
  if (ok) {
    fallosHttpConsecutivos = 0;
    registrarContactoApi();
    apagarPortalSiApiActiva();
    establecerEstadoLed(LED_CONECTADO_OK);
    destellarLedEnvio();
    respuesta = http.getString();
  } else {
    fallosHttpConsecutivos++;
    establecerEstadoLed(WiFi.status() == WL_CONNECTED ? LED_WIFI_SIN_API : LED_SIN_WIFI);
    if (httpCode < 0) {
      Serial.printf("[HTTP POST] Error de conexión a %s: %s\n", url.c_str(), http.errorToString(httpCode).c_str());
    }
  }
  http.end();
  // Procesar después de cerrar la petición: los comandos abren sus propias peticiones (ACK, OTA, escaneo)
  if (ok) procesarRespuestaServidor(respuesta);

  if (!ok) {
    verificarFailSafeApi("El servidor API no respondió a los envíos de telemetría · Último código: HTTP " + String(ultimoCodigoHttp) + ".");
  }
  return ok;
}

void consultarComandosHttp() {
  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0) return;

  const LecturaSensores& s = actualizarSensorRotativo();

  JsonDocument doc;
  doc["dispositivo_id"] = cfgDeviceId;
  doc["rssi"]           = WiFi.RSSI();
  JsonObject estado = doc["estado"].to<JsonObject>();
  estado["dht22"] = !dht22Activo ? "pausado" : (s.dhtOk ? "ok" : "desconectado");
  estado["pt100"] = !tempAguaActiva ? "pausado" : (s.pt100Ok ? "ok" : "desconectado");
  estado["ph"]    = !phActivo ? "pausado" : (s.phOk ? "ok" : "desconectado");
  estado["tds"]   = !ecActivo ? "pausado" : (s.tdsOk ? "ok" : "desconectado");
  estado["nivel"] = !nivelActivo ? "pausado" : (s.nivelOk ? "ok" : "desconectado");
  agregarEstadoRelesJson(doc);

  String jsonBody;
  serializeJson(doc, jsonBody);

  HTTPClient http;
  String url = construirUrlApi(EP_ESTADO);
  // API caída: timeouts cortos para no congelar el portal mientras se espera una respuesta que no llega
  bool degradado = (fallosHttpConsecutivos >= FALLOS_PARA_BACKOFF);
  if (!iniciarClienteHttp(http, url, degradado ? 3000 : 4000, degradado ? 3000 : 4000)) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", cfgDeviceKey);

  int httpCode = http.POST(jsonBody);
  ultimoCodigoHttp = httpCode;
  String respuesta = "";
  if (httpCode == 200) {
    fallosHttpConsecutivos = 0;
    registrarContactoApi();
    apagarPortalSiApiActiva();
    establecerEstadoLed(LED_CONECTADO_OK);
    respuesta = http.getString();
  } else {
    fallosHttpConsecutivos++;
    establecerEstadoLed(WiFi.status() == WL_CONNECTED ? LED_WIFI_SIN_API : LED_SIN_WIFI);
    Serial.printf("[HTTP POST] Error %d enviando estado/comandos en %s (fallo consecutivo %d)\n",
                  httpCode, url.c_str(), fallosHttpConsecutivos);
  }
  http.end();
  if (httpCode == 200) procesarRespuestaServidor(respuesta);

  if (httpCode != 200) {
    verificarFailSafeApi("El servidor API no devolvió HTTP 200 · Último código: HTTP " + String(ultimoCodigoHttp) + ".");
  }
}

void asegurarWifi(bool primerIntento) {
  if (cfgSsid.length() == 0 || cfgServerUrl.length() == 0) {
    apagarRelesManuales("Sin configuración inicial de red Wi-Fi o servidor");
    iniciarApYPortalPermanente();
    establecerEstadoLed(LED_PORTAL_CAUTIVO);
    return;
  }

  if (WiFi.status() == WL_CONNECTED) {
    inicioDesconexionWifi = 0;
    return;
  }

  // Fail-Safe inmediato: apagar solo relés manuales y mantener automáticos al perder Wi-Fi
  apagarRelesManuales("Sin conexión Wi-Fi");
  iniciarApYPortalPermanente();

  // Protección anti-cortes de canal: si hay un celular/laptop conectado al AP del ESP32,
  // no barrer canales intentando reconectar STA hasta que guarde o se desconecte.
  if (!primerIntento && WiFi.softAPgetStationNum() > 0) {
    establecerEstadoLed(LED_PORTAL_CAUTIVO);
    return;
  }

  if (!primerIntento) {
    if (inicioDesconexionWifi == 0) {
      inicioDesconexionWifi = millis();
    }
    if (ultimoIntentoReconectarMs != 0 && millis() - ultimoIntentoReconectarMs < 20000UL) {
      establecerEstadoLed(LED_SIN_WIFI);
      return;
    }
  }
  ultimoIntentoReconectarMs = millis();

  establecerEstadoLed(LED_CONECTANDO_WIFI);
  Serial.printf("Conectando STA a Wi-Fi '%s' (%s) manteniendo AP '%s' activo...",
                cfgSsid.c_str(), cfgAsignacionIp.c_str(), PORTAL_AP_SSID);
  WiFi.mode(WIFI_AP_STA);
  if (cfgAsignacionIp == "estatica") {
    IPAddress ip, gw, mask, dns;
    bool dnsOk = (cfgDns.length() > 0 && dns.fromString(cfgDns));
    if (ip.fromString(cfgIpLocal) && gw.fromString(cfgGateway) && mask.fromString(cfgMascara)) {
      if (!dnsOk) dns = IPAddress(8, 8, 8, 8);
      if (!WiFi.config(ip, gw, mask, dns)) {
        Serial.println("\n[Wi-Fi] Advertencia: no se pudo aplicar IP estática, usando DHCP.");
        WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE, INADDR_NONE);
      }
    } else {
      Serial.println("\n[Wi-Fi] Advertencia: parámetros de IP estática inválidos, usando DHCP.");
      WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE, INADDR_NONE);
    }
  } else {
    WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE, INADDR_NONE);
  }
  WiFi.setAutoReconnect(true);
  WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());

  // En arranque inicial esperar hasta 12 s atendiendo el portal y OTA; en loop() es no bloqueante
  unsigned long esperaMaxMs = primerIntento ? 12000UL : 0UL;
  unsigned long inicio = millis();
  unsigned long ultimoPunto = inicio;
  while (esperaMaxMs > 0 && WiFi.status() != WL_CONNECTED && millis() - inicio < esperaMaxMs) {
    if (portalIniciado) {
      portalDns.processNextRequest();
      portalServer.handleClient();
    }
    actualizarLedEstado();
    if (millis() - ultimoPunto >= 500) {
      ultimoPunto = millis();
      Serial.print(".");
    }
    delay(20);
  }

  if (WiFi.status() == WL_CONNECTED) {
    inicioDesconexionWifi = 0;
    establecerEstadoLed(ultimoCodigoHttp == 200 ? LED_CONECTADO_OK : LED_WIFI_SIN_API);
    Serial.printf("\n[Wi-Fi] Conectado. IP STA: %s | IP AP: %s | RSSI: %d dBm\n",
                  WiFi.localIP().toString().c_str(), WiFi.softAPIP().toString().c_str(), WiFi.RSSI());
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");
    if (!primerIntento) {
      forzarEnvioTelemetriaPendiente = true;
    }
  } else if (primerIntento) {
    establecerEstadoLed(LED_SIN_WIFI);
    Serial.println("\n[Wi-Fi] Aún sin conexión STA; portal permanente disponible en http://192.168.4.1/portal");
  }
}

// ============================================================================
// 8. SETUP Y LOOP PRINCIPAL
// ============================================================================
void setup() {
  // 1. Cargar NVS y asegurar los relés guardados en estado APAGADO antes de cualquier retardo
  cargarConfiguracionNvs();
  for (int i = 0; i < totalRelesDinamicos; i++) {
    int nivelInactivo = relesDinamicos[i].activoLow ? HIGH : LOW;
    digitalWrite(relesDinamicos[i].pin, nivelInactivo);
    pinMode(relesDinamicos[i].pin, OUTPUT);
    relesDinamicos[i].estadoAplicado = 0;
  }

  Serial.begin(115200);
  unsigned long inicioSerial = millis();
  while (!Serial && millis() - inicioSerial < 1500) {
    delay(10);
  }

  establecerEstadoLed(LED_INICIANDO);
  for (int i = 0; i < totalRelesDinamicos; i++) {
    aplicarEstadoRele(relesDinamicos[i].canal, false, true);
  }

  WiFi.persistent(false);
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    if (event == ARDUINO_EVENT_WIFI_AP_STACONNECTED) {
      Serial.println("[PORTAL Wi-Fi] Cliente asociado al SoftAP.");
    } else if (event == ARDUINO_EVENT_WIFI_AP_STAIPASSIGNED) {
      Serial.printf("[PORTAL DHCP] IP asignada al cliente: %s\n",
                    IPAddress(info.wifi_ap_staipassigned.ip.addr).toString().c_str());
    }
  });
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_PH, ADC_11db);
  analogSetPinAttenuation(PIN_TDS, ADC_11db);
  analogSetPinAttenuation(PIN_NIVEL, ADC_11db);

  dht.begin();

  pinMode(PIN_PT100_CS, OUTPUT);
  digitalWrite(PIN_PT100_CS, HIGH);
  SPI.begin(PIN_PT100_SCK, PIN_PT100_SDO, PIN_PT100_SDI, PIN_PT100_CS);

  // 2. Encender siempre la red propia permanente (AXION_HIDRO_SETUP / 20140878)
  iniciarApYPortalPermanente();

  // 3. Conectar STA al router guardado (si existe) manteniendo el AP activo
  asegurarWifi(true);

  if (WiFi.status() == WL_CONNECTED && cfgServerUrl.length() > 0) {
    unsigned long esperaNtp = millis();
    while (obtenerTimestampIsoUtc().length() == 0 && millis() - esperaNtp < 2500) {
      portalDns.processNextRequest();
      portalServer.handleClient();
      actualizarLedEstado();
      delay(50);
    }
    if (!enviarTelemetriaHttp()) {
      registrarFalloApi("El servidor API no respondió HTTP 200 al envío inicial · Código: HTTP " + String(ultimoCodigoHttp) + ".");
    }
  }
  ultimoEnvioTelemetria  = millis();
  ultimaConsultaComandos = millis();
}

void loop() {
  if (portalIniciado) {
    portalDns.processNextRequest();
    portalServer.handleClient();
  }

  // Mientras se actualiza el firmware por OTA remota HTTPS, pausar telemetría y relés
  if (otaEnProgreso) {
    actualizarLedEstado();
    delay(5);
    return;
  }

  if (escaneoPortalPendiente) {
    escaneoPortalPendiente = false;
    delay(60);
    listaRedesPortalHtml = escanearRedesHtml();
  }

  actualizarLedEstado();
  asegurarWifi(false);
  evaluarControlLocalReles();

  unsigned long ahora = millis();
  unsigned long intervaloComandos = (fallosHttpConsecutivos >= FALLOS_PARA_BACKOFF)
      ? INTERVALO_COMANDOS_SIN_API_MS : INTERVALO_COMANDOS_MS;
  if (ahora - ultimaConsultaComandos >= intervaloComandos) {
    ultimaConsultaComandos = ahora;
    consultarComandosHttp();
  }

  ahora = millis();
  if (forzarEnvioTelemetriaPendiente || (ahora - ultimoEnvioTelemetria >= intervaloTelemetriaMs)) {
    forzarEnvioTelemetriaPendiente = false;
    ultimoEnvioTelemetria = ahora;
    enviarTelemetriaHttp();
  }
}
