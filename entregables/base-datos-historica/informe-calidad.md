# Informe de calidad de los datos

Análisis del histórico de telemetría de AXIÓN-IOT, ejecutado sobre la base de producción
con corte el **15 de diciembre de 2026, 17:59 UTC**.

---

## 1. Resumen

| Indicador | Valor |
| :--- | :--- |
| Filas | 10 900 |
| Periodo | 7 nov 12:12 → 15 dic 17:59 (**38,2 días**) |
| Dispositivos | 1 (`ESP32_HIDRO_01`) |
| Cadencia nominal | 300 s |
| Intervalos dentro de 4–6 min | **98,9 %** (10 758 de 10 871) |
| Marcas de tiempo duplicadas | **0** |
| Tamaño en disco | 2,4 MB la tabla · 11 MB la base completa |

La cadencia es muy regular y no hay duplicados: el mecanismo de ingesta funciona bien.
Los problemas no están en cómo se guarda, sino en **qué se guarda**.

---

## 2. Hallazgo principal: la procedencia no es homogénea

Hay un corte nítido el **7 de diciembre de 2026 a las 04:29:56**:

| Tramo | Filas | % | Segundo de la marca de tiempo |
| :--- | ---: | ---: | :--- |
| 7 nov → 7 dic 04:29 | 8 641 | 79,3 % | `:00` exacto en el **100 %** de los casos |
| 7 dic 04:29 → 15 dic | 2 260 | 20,7 % | con deriva natural |

Un muestreo real cada 300 s no cae en el segundo exacto siempre durante un mes. La
columna `ts` tiene por defecto `now()`, de modo que las filas escritas por el sistema en
marcha llevan la hora del servidor con su irregularidad; las anteriores se insertaron con
una marca de tiempo explícita y perfectamente regular.

En el repositorio no existe ningún generador de telemetría, así que desde el servidor no
puede determinarse si ese tramo procede de una importación desde una base anterior o de
una generación externa.

**Implicación para el informe técnico:** el periodo verificable como medición en vivo son
los **8,5 días** del 7 al 15 de diciembre. Si el tramo de noviembre no corresponde a
mediciones reales del sistema, presentarlo como histórico medido sería incorrecto.

---

## 3. Completitud por variable

| Variable | Con dato | Nulos | Completitud |
| :--- | ---: | ---: | ---: |
| `ec_us_cm`, `tds_ppm` | 10 900 | 0 | **100 %** |
| `temp_agua_c`, `nivel_pct` | 10 889 | 11 | 99,9 % |
| `ph` | 9 766 | 1 134 | 89,6 % |
| `temp_amb_c`, `hum_amb_pct` | 9 729 | 1 171 | 89,3 % |

Cifras tomadas de `telemetria-cruda.csv`, el archivo entregado.

La pérdida no está repartida: **son dos sensores que dejaron de funcionar y no se han
recuperado**.

| Sensor | Último dato válido | Días sin registrar |
| :--- | :--- | ---: |
| pH | 11 dic 19:19 | ~4 |
| DHT22 (temperatura y humedad del aire) | 12 dic 00:44 | ~3,5 |

Coincide con lo que declara `sensor_estados`, que los marca como `desconectado`, y con las
alertas generadas. Es decir, **el sistema detectó la avería correctamente**; lo que falta
es repararla. En el tramo verificable de 8,5 días, dos de las cinco variables están
ausentes casi la mitad del tiempo.

---

## 4. Valores imposibles

Se auditaron 577 valores, detallados uno a uno en `datos/anomalias.csv`.

| Caso | Registros | Decisión |
| :--- | ---: | :--- |
| `ec_us_cm = 0` (y su `tds_ppm`) | 183 + 183 | anulado |
| `hum_amb_pct = 100,0` exacto | 159 | **conservado** |
| `temp_amb_c = 0` | 46 | anulado |
| `ph = 0` | 4 | anulado |
| `temp_amb_c = 1645,5 °C` | 1 | anulado |
| `hum_amb_pct = 0` | 1 | anulado |

**Total anulado: 418 valores.** Ninguna fila se eliminó; solo se vaciaron campos concretos.

### Por qué cada decisión

**Los ceros se anulan porque no son mediciones.** Una solución nutritiva no conduce
0 µS/cm, y un pH de 0 sería ácido de batería. Son el valor por defecto de una lectura que
falló, guardado como número en lugar de como nulo. Los 183 ceros de EC se concentran entre
el 7 y el 8 de diciembre y arrastran también el `tds_ppm` derivado.

**Los 0 °C de ambiente se anulan** porque son imposibles en Tarapoto y porque en 45 de los
46 casos la humedad de la misma fila era válida: falló el canal de temperatura, no el
sensor entero.

**Las humedades de 100,0 % se conservan.** Podría parecer un tope artificial, pero los 159
casos tienen temperatura válida en la misma fila, con media de 24,0 °C, y se concentran
entre el 8 y el 11 de diciembre. Es saturación real del aire, plausible en un recinto
hidropónico cerrado, y el DHT22 satura justo en 100. **Anularlas habría borrado
información legítima**, así que quedan marcadas en la auditoría pero intactas en el
conjunto curado.

### Reglas aplicadas

```sql
nullif(ph, 0)                                        as ph,
nullif(ec_us_cm, 0)                                  as ec_us_cm,
case when ec_us_cm = 0 then null else tds_ppm end    as tds_ppm,
case when temp_amb_c = 0 or temp_amb_c > 60
     then null else temp_amb_c end                   as temp_amb_c,
nullif(hum_amb_pct, 0)                               as hum_amb_pct
```

---

## 5. Continuidad

Nueve interrupciones de más de 30 minutos, todas entre el 7 y el 11 de diciembre, es decir
**dentro del tramo capturado en vivo**:

| Desde | Duración |
| :--- | ---: |
| 7 dic 12:12 | 2 h 42 min |
| 7 dic 15:27 | 1 h 09 min |
| 7 dic 16:53 | 36 min |
| 7 dic 18:19 | 1 h 05 min |
| 8 dic 11:33 | 1 h 11 min |
| 8 dic 18:01 | 1 h 13 min |
| 8 dic 19:50 | 36 min |
| **10 dic 10:33** | **4 h 25 min** |
| 11 dic 21:43 | 1 h 54 min |

Suman unas 14 horas sin registro. Un día completo son 288 lecturas; los días afectados
caen a 232–270.

Además, la EC repitió **el mismo valor 69 veces seguidas**, casi seis horas, lo que
corresponde a la racha de ceros del 7 y 8 de diciembre. Las demás variables no muestran
congelamiento relevante: la temperatura del agua repite como máximo 3 veces y el nivel 8.

---

## 6. Comportamiento de las variables

| Variable | Mínimo | Media | Máximo | Desv. |
| :--- | ---: | ---: | ---: | ---: |
| pH | 0,00 | 6,32 | 10,14 | 0,76 |
| EC (µS/cm) | 0,0 | 1175,4 | 3122,9 | 501,8 |
| Temp. agua (°C) | 19,2 | 20,4 | 21,6 | 0,57 |
| Temp. ambiente (°C) | 0,0 | 23,2 | 1645,5 | 16,8 |
| Humedad (%) | 0,0 | 67,8 | 100,0 | 9,4 |
| Nivel (%) | 51,4 | 71,2 | 100,0 | 10,0 |

Estas cifras son sobre el conjunto **crudo**: las medias de pH, EC, temperatura ambiente y
humedad están sesgadas por los valores imposibles de la sección 4 y deben recalcularse
sobre el conjunto curado.

La temperatura del agua es la serie más sólida: rango de 2,4 °C en 38 días y desviación de
0,57. Es la única variable que puede presentarse sin reservas.

### Cambio de régimen de la EC

```
4–6 dic     ~1 200 µS/cm
10 dic       2 953   (máx. 3 119)
11 dic       2 660   (máx. 3 123)
12–15 dic    ~395
```

Un factor de siete entre extremos en cinco días. El rango operativo configurado es
800–1800 µS/cm, de modo que el sistema lleva desde el 12 de diciembre reportando EC baja de
forma continua, lo que coincide con la alerta activa.

**Esto no es una serie continua y no debe graficarse como tal sin explicación.** Puede
corresponder a una recalibración del sensor, a un cambio de solución nutritiva o a una
avería. La causa debe documentarse en el informe técnico; los datos por sí solos no la
revelan.

---

## 7. Conservación

| Mecanismo | Estado |
| :--- | :--- |
| Respaldo nocturno | cron diario a la 01:30, hora de Lima |
| Retención | 365 días, configurable en `sistema_preferencias` |
| Acción al vencer | archivar a XLSX antes de depurar, tarea diaria a las 02:00 |
| Copias verificadas | 10, 11 y 13 de diciembre |

Al ritmo actual —unas 288 filas y 63 kB por día— un año ocupa en torno a 23 MB, frente a
los 20 GiB del disco. **El volumen no es una limitación** ni lo será a medio plazo.

---

## 8. Conclusiones

Lo que funciona bien: la cadencia de muestreo, la ausencia de duplicados, los índices, el
respaldo automático y la detección de sensores caídos.

Lo que debe resolverse antes de presentar el entregable:

1. **Aclarar el origen del tramo anterior al 7 de diciembre.** Es el 79 % de los datos y
   condiciona qué puede afirmarse en el informe.
2. **Reparar el sensor de pH y el DHT22.** Llevan días sin registrar y son dos de las cinco
   variables del sistema.
3. **Explicar el cambio de régimen de la EC** entre el 10 y el 12 de diciembre.
4. **Usar el conjunto curado** para toda media, gráfica o estadística.

Mejora recomendada para el firmware, fuera del alcance de este entregable: que el nodo
envíe nulo en vez de cero cuando una lectura falla. Eso eliminaría de raíz **417 de los
418 valores anulados**; el único que quedaría es la lectura de 1645,5 °C.
