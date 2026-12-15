# Diccionario de datos

Tabla `telemetria_lecturas`. Una fila por muestreo del nodo maestro, cada 5 minutos.

## Columnas

| Columna | Tipo | Unidad | Rango válido | Sensor de origen |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | — | secuencial | clave primaria, generada por la base |
| `ts` | `timestamptz` | UTC | — | hora del servidor al insertar (`now()`) |
| `dispositivo_id` | `varchar(64)` | — | `ESP32_HIDRO_01` | clave foránea a `dispositivos` |
| `ph` | `double precision` | pH | 0 – 14; operativo 5,5 – 6,6 | sonda de pH industrial, GPIO 4, ADC1_CH3 |
| `ec_us_cm` | `double precision` | µS/cm | > 0; operativo 800 – 1800 | sensor EC/TDS, GPIO 5, ADC1_CH4 |
| `tds_ppm` | `double precision` | ppm | > 0 | **derivado**: es `ec_us_cm / 2` |
| `temp_agua_c` | `double precision` | °C | 0 – 50; operativo 18 – 24 | sonda PT100 + MAX31865, bus SPI |
| `temp_amb_c` | `double precision` | °C | −40 – 80 (DHT22) | DHT22, GPIO 6, 1-Wire |
| `hum_amb_pct` | `double precision` | % HR | 0 – 100 | DHT22, GPIO 6, 1-Wire |
| `nivel_pct` | `double precision` | % | 0 – 100; operativo 20 – 90 | nivel sumergible LMP633, GPIO 7 |
| `nivel_cm` | `double precision` | cm | ≥ 0 | mismo sensor, lectura en altura |

## Qué significa un nulo

Un nulo indica **ausencia de medición**, no un valor de cero. Se produce en tres casos:

1. El sensor está marcado como desconectado y el nodo no envía ese campo. Es lo que ocurre
   con el pH desde el 11 de diciembre y con el DHT22 desde el 12.
2. La trama llegó incompleta.
3. En `telemetria-curada.csv`, el valor original era físicamente imposible y se anuló.
   Cada caso está documentado en `anomalias.csv` con su motivo.

En `telemetria-cruda.csv` los nulos son solo de los dos primeros casos: ese archivo no se
modificó.

## Notas de uso

**`tds_ppm` no es una medición independiente.** Coincide con `ec_us_cm / 2` en el 95,5 %
de las filas; es una conversión aplicada por el firmware con un factor fijo de 0,5. No debe
tratarse como una segunda variable ni usarse para corroborar la EC.

**`nivel_pct` y `nivel_cm` provienen del mismo sensor.** La primera es el porcentaje sobre
la capacidad del depósito, configurada en 350 litros; la segunda es la altura de columna.

**La hora es UTC.** El servidor opera en `America/Lima` para las tareas programadas, pero
la telemetría se almacena en UTC. Para informes en hora local hay que restar 5 horas.

**El rango operativo no es el rango válido.** El rango válido es el que el sensor puede
medir físicamente; el operativo es el configurado como deseable para el cultivo en
`sensor_configuracion`, y salirse de él genera alertas pero no invalida el dato.

## Tablas relacionadas

| Tabla | Para qué sirve en el análisis |
| :--- | :--- |
| `dispositivos` | Estado del nodo: firmware, RSSI, consumo, último heartbeat. |
| `sensor_configuracion` | Umbrales normales de cada variable, que definen el rango operativo. |
| `sensor_estados` | Estado declarado de cada sensor: `ok` o `desconectado`. |
| `alertas` | Eventos generados al salirse de umbral o al perderse un sensor. |
| `reles_canales` | Estado y modo de los actuadores, útil para correlacionar con la telemetría. |
