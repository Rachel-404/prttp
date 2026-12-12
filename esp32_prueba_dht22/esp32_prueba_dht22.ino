// Prueba aislada del DHT22 (GPIO 6) sin Wi-Fi.
// Sirve para saber si los fallos de lectura vienen del sensor/cableado o de la interferencia del Wi-Fi.
// Después de la prueba, volver a grabar esp32_hidroponia_http.ino.
#include <DHT.h>

DHT dht(6, DHT22);
int ok = 0, fallos = 0;

void setup() {
  Serial.begin(115200);
  dht.begin();
}

void loop() {
  delay(3000);
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) fallos++; else ok++;
  Serial.printf("T=%.1f H=%.1f | ok=%d fallos=%d\n", t, h, ok, fallos);
}
