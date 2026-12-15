# Base de datos de registro histórico de sensores

Entregable del sistema hidropónico **AXIÓN-IOT**. Contiene el histórico de telemetría
del nodo maestro ESP32-S3, su esquema, el diccionario de datos y un informe de calidad.

**Corte de los datos:** 15 de diciembre de 2026, 17:59 UTC.
**Origen:** base `axion_hidroponia` (PostgreSQL) en el servidor de producción.

---

## Advertencia que debe leerse antes de usar estos datos

El conjunto no es homogéneo en su procedencia. Hay un corte nítido el **7 de diciembre
de 2026 a las 04:29:56**:

| Tramo | Filas | Marca de tiempo | Interpretación |
| :--- | ---: | :--- | :--- |
| 7 nov → 7 dic 04:29 | 8 641 | **100 %** con segundo exacto `:00` | cargado en bloque |
| 7 dic 04:29 → 15 dic | 2 260 | segundos con deriva (`:10`, `:56`…) | captura en vivo |

Una captura real cada 300 segundos no cae en el segundo exacto el 100 % de las veces
durante un mes: la latencia de red y la planificación del microcontrolador introducen
deriva, que es justo lo que se observa en el tramo reciente. El esquema confirma el
mecanismo: `ts` tiene por defecto `now()`, así que las filas escritas por el sistema en
marcha llevan la hora del servidor, con su irregularidad natural.

Las filas anteriores al 7 de diciembre se insertaron con una marca de tiempo explícita y
perfectamente regular. **No se ha podido determinar su origen desde el servidor**: en el
repositorio no existe ningún generador de telemetría —el único sembrador es
`AdminSeedRunner`, que solo crea la cuenta de administrador—, por lo que pueden proceder
de una importación desde una base anterior o de una generación externa.

Quien firme el informe debe aclarar ese punto. Si ese tramo no corresponde a mediciones
reales del sistema, **presentarlo como histórico medido sería incorrecto**, y lo defendible
sería reportar los 8,5 días verificables del 7 al 15 de diciembre, indicando el resto como
datos de referencia o de relleno.

---

## Contenido

| Archivo | Qué es |
| :--- | :--- |
| `datos/telemetria-cruda.csv` | Exportación íntegra, sin modificar. 10 900 filas. |
| `datos/telemetria-curada.csv` | Mismo esquema, con los valores imposibles convertidos a nulo. |
| `datos/anomalias.csv` | Auditoría: 577 registros, uno por cada valor marcado, con su motivo. |
| `esquema.sql` | Definición de las tablas, índices y restricciones, para reproducir la base. |
| `diccionario-datos.md` | Cada columna: unidad, rango válido, sensor de origen y qué significa un nulo. |
| `informe-calidad.md` | Cobertura, completitud, huecos, anomalías y hallazgos. |

Las dos versiones del conjunto se entregan a propósito: la cruda permite verificar que no
se ocultó nada, y la curada es la que debe usarse para calcular medias y graficar.

## Cómo se regeneran

Desde el servidor de producción, con los comandos documentados en
`DESPLIEGUE_AWS_EC2.md` para conectarse:

```bash
sudo -u postgres psql -d axion_hidroponia -c "\copy (select id, ts, dispositivo_id, ph, ec_us_cm, tds_ppm, temp_agua_c, temp_amb_c, hum_amb_pct, nivel_pct, nivel_cm from telemetria_lecturas order by ts) to '/tmp/telemetria-cruda.csv' with (format csv, header true)"
```

El criterio exacto de la versión curada está en `informe-calidad.md`, en la sección de
reglas de limpieza, con la consulta completa.

La aplicación también expone la exportación por API: `GET /api/v1/reportes/exportar`,
que entrega XLSX y requiere sesión de administrador.
