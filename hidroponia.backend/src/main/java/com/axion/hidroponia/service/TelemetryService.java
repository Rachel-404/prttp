package com.axion.hidroponia.service;

import com.axion.hidroponia.model.Dispositivo;
import com.axion.hidroponia.model.ReleCanal;
import com.axion.hidroponia.model.SensorConfiguracion;
import com.axion.hidroponia.model.SensorEstado;
import com.axion.hidroponia.model.TelemetriaLectura;
import com.axion.hidroponia.repository.DispositivoRepository;
import com.axion.hidroponia.repository.ReleCanalRepository;
import com.axion.hidroponia.repository.SensorConfiguracionRepository;
import com.axion.hidroponia.repository.SensorEstadoRepository;
import com.axion.hidroponia.repository.TelemetriaLecturaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class TelemetryService {

    private static final List<String> CLAVES_SENSORES_ESTADO = List.of("ph", "tds", "ds18b20", "dht22", "nivel");

    private final DispositivoRepository dispositivoRepo;
    private final SensorConfiguracionRepository sensorRepo;
    private final SensorEstadoRepository sensorEstadoRepo;
    private final TelemetriaLecturaRepository telemetriaRepo;
    private final ReleCanalRepository releRepo;
    private final DeviceCommandService commandService;
    private final AlertEvaluationService alertEvaluationService;

    public TelemetryService(
            DispositivoRepository dispositivoRepo,
            SensorConfiguracionRepository sensorRepo,
            SensorEstadoRepository sensorEstadoRepo,
            TelemetriaLecturaRepository telemetriaRepo,
            ReleCanalRepository releRepo,
            DeviceCommandService commandService,
            AlertEvaluationService alertEvaluationService) {
        this.dispositivoRepo = dispositivoRepo;
        this.sensorRepo = sensorRepo;
        this.sensorEstadoRepo = sensorEstadoRepo;
        this.telemetriaRepo = telemetriaRepo;
        this.releRepo = releRepo;
        this.commandService = commandService;
        this.alertEvaluationService = alertEvaluationService;
    }

    @Transactional
    public void actualizarEstadosSensores(String dispositivoId, Map<String, Object> estados, Integer rssi) {
        actualizarEstadosSensores(dispositivoId, estados, rssi, null);
    }

    @Transactional
    public void actualizarEstadosSensores(String dispositivoId, Map<String, Object> estados, Integer rssi, Object relesEstado) {
        String id = (dispositivoId != null && !dispositivoId.isBlank()) ? dispositivoId.trim() : "ESP32_HIDRO_01";
        Dispositivo disp = dispositivoRepo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Dispositivo no encontrado: " + id));
        OffsetDateTime ahora = OffsetDateTime.now();
        boolean reconecta = !disp.isConectado();
        disp.setConectado(true);
        if (rssi != null) {
            disp.setRssi(rssi);
        }
        disp.setUltimoHeartbeat(ahora);
        disp.setActualizadoEn(ahora);
        dispositivoRepo.save(disp);

        sincronizarTablaEstadosSensores(id, estados, ahora);
        if (reconecta) {
            conciliarRelesTrasReconexion(id, relesEstado);
        }
    }

    /**
     * Al reconectar, el ESP32 pudo haber conmutado relés automáticos en modo local (ciclos/horarios)
     * o haberlos apagado por el tope de seguridad. Se adopta el estado físico reportado para los
     * automáticos y luego se reevalúan ciclos/horarios, evitando reenviar un estado obsoleto de la BD.
     */
    private void conciliarRelesTrasReconexion(String dispositivoId, Object relesEstado) {
        Map<Integer, Boolean> reportados = new HashMap<>();
        if (relesEstado instanceof List<?> lista) {
            for (Object item : lista) {
                if (item instanceof Map<?, ?> m && m.get("canal") instanceof Number c && m.get("encendido") instanceof Boolean enc) {
                    reportados.put(c.intValue(), enc);
                }
            }
        }
        if (!reportados.isEmpty()) {
            OffsetDateTime ahora = OffsetDateTime.now();
            for (ReleCanal r : releRepo.findAllByOrderByCanalAsc()) {
                if (!"automatico".equalsIgnoreCase(r.getModoOperacion())) {
                    continue;
                }
                Boolean fisico = reportados.get(r.getCanal());
                if (fisico != null && fisico != r.isEncendido()) {
                    r.setEncendido(fisico);
                    r.setActualizadoEn(ahora);
                    releRepo.save(r);
                }
            }
        }
        evaluarRelesTemporizados(dispositivoId);
    }

    @Transactional
    public void marcarSensoresDesconectados(String dispositivoId) {
        String id = (dispositivoId != null && !dispositivoId.isBlank()) ? dispositivoId.trim() : "ESP32_HIDRO_01";
        OffsetDateTime ahora = OffsetDateTime.now();
        for (String clave : CLAVES_SENSORES_ESTADO) {
            SensorEstado se = sensorEstadoRepo.findById(clave).orElseGet(() -> {
                SensorEstado nuevo = new SensorEstado();
                nuevo.setSensor(clave);
                nuevo.setDispositivoId(id);
                return nuevo;
            });
            se.setDispositivoId(id);
            se.setEstado("desconectado");
            se.setActualizadoEn(ahora);
            sensorEstadoRepo.save(se);
        }
    }

    private void sincronizarTablaEstadosSensores(String dispositivoId, Map<String, Object> estados, OffsetDateTime ahora) {
        if (estados == null || estados.isEmpty()) {
            return;
        }
        for (String clave : CLAVES_SENSORES_ESTADO) {
            if (!estados.containsKey(clave) || estados.get(clave) == null) {
                continue;
            }
            String valor = String.valueOf(estados.get(clave)).trim().toLowerCase();
            if (valor.isEmpty()) {
                valor = "desconectado";
            }
            if (valor.length() > 32) {
                valor = valor.substring(0, 32);
            }
            SensorEstado se = sensorEstadoRepo.findById(clave).orElseGet(() -> {
                SensorEstado nuevo = new SensorEstado();
                nuevo.setSensor(clave);
                nuevo.setDispositivoId(dispositivoId);
                return nuevo;
            });
            se.setDispositivoId(dispositivoId);
            se.setEstado(valor);
            se.setActualizadoEn(ahora);
            sensorEstadoRepo.save(se);
        }
        alertEvaluationService.evaluarEstadosSensores(estados);
    }

    @Transactional
    public void registrarHeartbeat(String dispositivoId) {
        String id = (dispositivoId != null && !dispositivoId.isBlank()) ? dispositivoId.trim() : "ESP32_HIDRO_01";
        Dispositivo disp = dispositivoRepo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Dispositivo no encontrado: " + id));
        OffsetDateTime ahora = OffsetDateTime.now();
        boolean reconecta = !disp.isConectado();
        disp.setConectado(true);
        disp.setUltimoHeartbeat(ahora);
        disp.setActualizadoEn(ahora);
        dispositivoRepo.save(disp);
        if (reconecta) {
            conciliarRelesTrasReconexion(id, null);
        }
    }

    private boolean sensorOperativo(Map<String, Object> estados, String clave) {
        if (estados == null || !estados.containsKey(clave) || estados.get(clave) == null) {
            return true;
        }
        return "ok".equalsIgnoreCase(String.valueOf(estados.get(clave)).trim());
    }

    @Transactional
    public TelemetriaLectura procesarTrama(Map<String, Object> trama) {
        if (trama == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "La trama de telemetría no puede ser nula");
        }
        OffsetDateTime fechaRecoleccion = parsearTimestampObligatorio(trama.get("ts"));

        Object rawId = trama.get("dispositivo_id");
        String dispositivoId = (rawId != null && !String.valueOf(rawId).isBlank() && !"null".equalsIgnoreCase(String.valueOf(rawId).trim()))
                ? String.valueOf(rawId).trim()
                : "ESP32_HIDRO_01";
        Dispositivo disp = dispositivoRepo.findById(dispositivoId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Dispositivo no encontrado: " + dispositivoId));

        Map<String, Object> datos = extraerMapaSeguro(trama.get("datos"));
        Map<String, Object> estado = extraerMapaSeguro(trama.get("estado"));

        TelemetriaLectura lectura = new TelemetriaLectura();
        lectura.setTs(fechaRecoleccion);
        lectura.setDispositivoId(dispositivoId);

        if (sensorOperativo(estado, "ph")) {
            lectura.setPh(toDouble(datos.get("nivel_ph")));
        }
        if (sensorOperativo(estado, "tds")) {
            lectura.setEcUsCm(toDouble(datos.get("ec_us_cm")));
            lectura.setTdsPpm(toDouble(datos.get("tds_ppm")));

            if (lectura.getEcUsCm() == null && lectura.getTdsPpm() != null) {
                double k = obtenerKValueEc();
                lectura.setEcUsCm(Math.round((lectura.getTdsPpm() / k) * 100.0) / 100.0);
            } else if (lectura.getTdsPpm() == null && lectura.getEcUsCm() != null) {
                lectura.setTdsPpm(Math.round(lectura.getEcUsCm() * obtenerKValueEc() * 100.0) / 100.0);
            }
        }
        if (sensorOperativo(estado, "ds18b20")) {
            lectura.setTempAguaC(toDouble(datos.get("temperatura_solucion")));
        }
        if (sensorOperativo(estado, "dht22")) {
            lectura.setTempAmbC(toDouble(datos.get("temperatura_amb")));
            lectura.setHumAmbPct(toDouble(datos.get("humedad_amb")));
        }
        if (sensorOperativo(estado, "nivel")) {
            lectura.setNivelCm(toDouble(datos.get("nivel_tanque_cm")));
            lectura.setNivelPct(toDouble(datos.get("nivel_tanque_pct")));
        }

        TelemetriaLectura guardada = telemetriaRepo.save(lectura);

        Object fwObj = trama.get("fw");
        String fw = fwObj != null ? String.valueOf(fwObj).trim() : "";

        OffsetDateTime ahora = OffsetDateTime.now();
        boolean reconecta = !disp.isConectado();
        disp.setConectado(true);
        if (trama.get("rssi") instanceof Number n) {
            disp.setRssi(n.intValue());
        }
        if (!fw.isBlank() && !"null".equalsIgnoreCase(fw)) {
            disp.setFirmware(fw);
        }
        sincronizarConfigNodoDesdeTrama(disp, extraerMapaSeguro(trama.get("nodo")));
        disp.setUltimoHeartbeat(ahora);
        disp.setActualizadoEn(ahora);
        dispositivoRepo.save(disp);

        sincronizarTablaEstadosSensores(dispositivoId, estado, ahora);
        if (reconecta) {
            conciliarRelesTrasReconexion(dispositivoId, trama.get("relesEstado"));
        }
        alertEvaluationService.evaluarYNotificar(guardada);
        evaluarModoAutomaticoReles(dispositivoId, guardada);
        return guardada;
    }

    private void sincronizarConfigNodoDesdeTrama(Dispositivo disp, Map<String, Object> nodo) {
        if (nodo.isEmpty()) return;

        Map<String, Object> red = new HashMap<>(disp.getConfigRed() != null ? disp.getConfigRed() : Map.of());
        for (String clave : List.of("ssid", "asignacionIp", "ipLocal", "mascara", "gateway", "dns", "serverUrl")) {
            Object val = nodo.get(clave);
            if (val != null) {
                String txt = String.valueOf(val).trim();
                if (!txt.isEmpty() && !"null".equalsIgnoreCase(txt)) {
                    red.put(clave, txt);
                }
            }
        }
        red.remove("brokerUrl");
        red.remove("endpoint");
        red.remove("habilitarTls");
        red.put("usuario", disp.getId());
        disp.setConfigRed(red);

        Double envioSeg = toDouble(nodo.get("envioSeg"));
        if (envioSeg != null && envioSeg >= 180 && envioSeg <= 900) {
            int seg = (int) Math.round(envioSeg);
            Map<String, Object> buf = new HashMap<>(disp.getConfigBuffer() != null ? disp.getConfigBuffer() : Map.of());
            buf.put("muestreoSeg", seg);
            buf.put("envioSeg", seg);
            disp.setConfigBuffer(buf);
        }
    }

    public void recalcularModoAutomaticoReles(String dispositivoId) {
        String id = (dispositivoId != null && !dispositivoId.isBlank()) ? dispositivoId.trim() : "ESP32_HIDRO_01";
        Dispositivo disp = dispositivoRepo.findById(id).orElse(null);
        if (disp == null || !disp.isConectado()) {
            return;
        }
        evaluarRelesTemporizados(id);
        telemetriaRepo.findTopByDispositivoIdOrderByIdDesc(id)
                .ifPresent(ultima -> evaluarModoAutomaticoReles(id, ultima));
    }

    /**
     * Evalúa cada 10 s los relés en modo automático configurados por 'ciclo' (X min ON / Y min OFF)
     * o por 'horario' diario (ej. 18:00 a 06:00). Respeta el Fail-Safe si el ESP32 está desconectado.
     */
    public void evaluarRelesTemporizados(String dispositivoId) {
        String id = (dispositivoId != null && !dispositivoId.isBlank()) ? dispositivoId.trim() : "ESP32_HIDRO_01";
        Dispositivo disp = dispositivoRepo.findById(id).orElse(null);
        if (disp == null || !disp.isConectado()) {
            return;
        }
        List<ReleCanal> reles = releRepo.findAllByOrderByCanalAsc();
        if (reles.isEmpty()) {
            return;
        }

        OffsetDateTime ahora = OffsetDateTime.now();
        long ahoraEpochSeg = ahora.toEpochSecond();
        java.time.LocalTime horaActual = ahora.toLocalTime();
        int minutosAhora = horaActual.getHour() * 60 + horaActual.getMinute();
        TelemetriaLectura ultimaLectura = null;
        Map<String, SensorConfiguracion> configsCache = null;

        for (ReleCanal r : reles) {
            if (!"automatico".equalsIgnoreCase(r.getModoOperacion())) {
                continue;
            }
            Map<String, Object> regla = r.getReglaAuto();
            if (regla == null || regla.isEmpty() || Boolean.FALSE.equals(regla.get("activa"))) {
                continue;
            }
            if (Boolean.TRUE.equals(regla.get("deshabilitadoManual"))) {
                if (r.isEncendido()) {
                    r.setEncendido(false);
                    r.setActualizadoEn(ahora);
                    releRepo.save(r);
                    commandService.encolarComando(id, "SET_RELE", Map.of("canal", r.getCanal(), "encendido", false));
                }
                continue;
            }
            String tipo = String.valueOf(regla.getOrDefault("tipo", "sensores")).trim().toLowerCase();
            Boolean deseado = null;

            if ("sensores".equals(tipo)) {
                Double onD = toDouble(regla.get("encendidoMin"));
                Double offD = toDouble(regla.get("apagadoMin"));
                if (onD != null && offD != null && onD >= 1 && offD >= 1) {
                    if (ultimaLectura == null) {
                        ultimaLectura = telemetriaRepo.findTopByDispositivoIdOrderByIdDesc(id).orElse(null);
                    }
                    if (ultimaLectura != null) {
                        if (configsCache == null) {
                            configsCache = sensorRepo.findAll().stream()
                                    .collect(java.util.stream.Collectors.toMap(SensorConfiguracion::getModulo, s -> s));
                        }
                        deseado = evaluarReglaSensoresConCiclo(r, regla, ultimaLectura, configsCache, ahoraEpochSeg);
                    }
                }
            } else if ("ciclo".equals(tipo)) {
                Double onD = toDouble(regla.get("encendidoMin"));
                Double offD = toDouble(regla.get("apagadoMin"));
                Double inicioD = toDouble(regla.get("inicioCicloEpochSeg"));
                if (onD != null && offD != null && onD >= 1 && offD >= 1) {
                    long durOn = Math.round(onD) * 60L;
                    long durOff = Math.round(offD) * 60L;
                    long periodo = durOn + durOff;
                    long baseEpoch = inicioD != null ? Math.round(inicioD) : 0L;
                    long pos = Math.floorMod(ahoraEpochSeg - baseEpoch, periodo);
                    deseado = (pos < durOn);
                }
            } else if ("horario".equals(tipo)) {
                String hIni = String.valueOf(regla.getOrDefault("horaInicio", "")).trim();
                String hFin = String.valueOf(regla.getOrDefault("horaFin", "")).trim();
                Integer iniMin = parsearMinutosDelDia(hIni);
                Integer finMin = parsearMinutosDelDia(hFin);
                if (iniMin != null && finMin != null && !iniMin.equals(finMin)) {
                    if (iniMin < finMin) {
                        deseado = (minutosAhora >= iniMin && minutosAhora < finMin);
                    } else {
                        // Intervalo que cruza medianoche (ej. 18:00 a 06:00)
                        deseado = (minutosAhora >= iniMin || minutosAhora < finMin);
                    }
                }
            }

            if (deseado != null && r.isEncendido() != deseado) {
                r.setEncendido(deseado);
                r.setActualizadoEn(ahora);
                releRepo.save(r);
                commandService.encolarComando(id, "SET_RELE", Map.of("canal", r.getCanal(), "encendido", deseado));
            }
        }
    }

    private Integer parsearMinutosDelDia(String hhmm) {
        if (hhmm == null || !hhmm.matches("^([01]\\d|2[0-3]):[0-5]\\d$")) {
            return null;
        }
        String[] partes = hhmm.split(":");
        return Integer.parseInt(partes[0]) * 60 + Integer.parseInt(partes[1]);
    }

    private record ContextoVariable(Double valor, Double min, Double max, boolean disponible) {}

    private void evaluarModoAutomaticoReles(String dispositivoId, TelemetriaLectura lectura) {
        if (lectura == null) {
            return;
        }
        List<ReleCanal> reles = releRepo.findAllByOrderByCanalAsc();
        if (reles.isEmpty()) {
            return;
        }

        boolean hayAlgunAutomatico = reles.stream()
                .anyMatch(r -> "automatico".equalsIgnoreCase(r.getModoOperacion()));
        if (!hayAlgunAutomatico) {
            return;
        }

        Map<String, SensorConfiguracion> configs = sensorRepo.findAll().stream()
                .collect(java.util.stream.Collectors.toMap(SensorConfiguracion::getModulo, s -> s));

        OffsetDateTime ahora = OffsetDateTime.now();
        for (ReleCanal r : reles) {
            if (!"automatico".equalsIgnoreCase(r.getModoOperacion())) {
                continue;
            }
            Map<String, Object> regla = r.getReglaAuto();
            if (regla == null || regla.isEmpty()) {
                continue;
            }
            if (Boolean.TRUE.equals(regla.get("deshabilitadoManual"))) {
                if (r.isEncendido()) {
                    r.setEncendido(false);
                    r.setActualizadoEn(ahora);
                    releRepo.save(r);
                    commandService.encolarComando(dispositivoId, "SET_RELE", Map.of("canal", r.getCanal(), "encendido", false));
                }
                continue;
            }
            String tipoRegla = String.valueOf(regla.getOrDefault("tipo", "sensores")).trim().toLowerCase();
            if ("ciclo".equals(tipoRegla) || "horario".equals(tipoRegla)) {
                continue; // Evaluados cada 10 s por evaluarRelesTemporizados()
            }

            Boolean deseado = evaluarReglaSensoresConCiclo(r, regla, lectura, configs, ahora.toEpochSecond());
            if (deseado != null && r.isEncendido() != deseado) {
                r.setEncendido(deseado);
                r.setActualizadoEn(ahora);
                releRepo.save(r);
                commandService.encolarComando(dispositivoId, "SET_RELE", Map.of("canal", r.getCanal(), "encendido", deseado));
            }
        }
    }

    private Boolean evaluarReglaSensoresConCiclo(
            ReleCanal r,
            Map<String, Object> regla,
            TelemetriaLectura lectura,
            Map<String, SensorConfiguracion> configs,
            long ahoraEpochSeg) {
        List<Map<String, Object>> encenderList = extraerListaCondiciones(regla.get("encender"));
        List<Map<String, Object>> apagarList = extraerListaCondiciones(regla.get("apagar"));

        if (encenderList.isEmpty()) {
            if (Boolean.FALSE.equals(regla.get("activa"))) {
                return null;
            }
            String variable = String.valueOf(regla.getOrDefault("variable", "ninguna")).trim();
            if (variable.isEmpty() || "ninguna".equalsIgnoreCase(variable)) {
                return null;
            }
            Map<String, Object> encLegacy = new LinkedHashMap<>();
            encLegacy.put("variable", variable);
            encLegacy.put("condicion", String.valueOf(regla.getOrDefault("encenderCuando", "menor_min")).trim());
            if (regla.get("umbralEncendido") != null) {
                encLegacy.put("umbral", regla.get("umbralEncendido"));
            }
            encenderList = List.of(encLegacy);

            Map<String, Object> apaLegacy = new LinkedHashMap<>();
            apaLegacy.put("variable", variable);
            apaLegacy.put("condicion", String.valueOf(regla.getOrDefault("apagarCuando", "en_rango")).trim());
            if (regla.get("umbralApagado") != null) {
                apaLegacy.put("umbral", regla.get("umbralApagado"));
            }
            apagarList = List.of(apaLegacy);
        } else if (Boolean.FALSE.equals(regla.get("activa"))) {
            return null;
        }

        Boolean cumpleEnc = evaluarListaCondiciones(encenderList, lectura, configs, null);
        Boolean cumpleApa = apagarList.isEmpty()
                ? (cumpleEnc != null ? !cumpleEnc : null)
                : evaluarListaCondiciones(apagarList, lectura, configs, cumpleEnc);

        Double onD = toDouble(regla.get("encendidoMin"));
        Double offD = toDouble(regla.get("apagadoMin"));
        boolean tieneCiclo = onD != null && offD != null && onD >= 1 && offD >= 1;

        if (!tieneCiclo) {
            boolean deseado = r.isEncendido();
            if (Boolean.TRUE.equals(cumpleApa)) {
                deseado = false;
            } else if (Boolean.TRUE.equals(cumpleEnc)) {
                deseado = true;
            }
            return deseado;
        }

        boolean estabaActiva = Boolean.TRUE.equals(regla.get("condicionSensoresActiva"));
        boolean condicionActiva = estabaActiva;
        if (Boolean.TRUE.equals(cumpleApa)) {
            condicionActiva = false;
        } else if (Boolean.TRUE.equals(cumpleEnc)) {
            condicionActiva = true;
        }

        if (condicionActiva != estabaActiva) {
            Map<String, Object> actualizada = new LinkedHashMap<>(regla);
            actualizada.put("condicionSensoresActiva", condicionActiva);
            if (condicionActiva) {
                actualizada.put("inicioCicloEpochSeg", ahoraEpochSeg);
            }
            r.setReglaAuto(actualizada);
            releRepo.save(r);
            regla = actualizada;
        }

        if (!condicionActiva) {
            return false;
        }

        long durOn = Math.round(onD) * 60L;
        long durOff = Math.round(offD) * 60L;
        long periodo = durOn + durOff;
        Double inicioD = toDouble(regla.get("inicioCicloEpochSeg"));
        long baseEpoch = inicioD != null ? Math.round(inicioD) : ahoraEpochSeg;
        long pos = Math.floorMod(ahoraEpochSeg - baseEpoch, periodo);
        return pos < durOn;
    }

    private List<Map<String, Object>> extraerListaCondiciones(Object raw) {
        if (!(raw instanceof List<?> rawList) || rawList.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> out = new java.util.ArrayList<>();
        for (Object item : rawList) {
            if (item instanceof Map<?, ?> m) {
                Map<String, Object> mapa = new LinkedHashMap<>();
                m.forEach((k, v) -> {
                    if (k != null) {
                        mapa.put(String.valueOf(k), v);
                    }
                });
                out.add(mapa);
            }
        }
        return out;
    }

    private Boolean combinarAnd(Boolean a, Boolean b) {
        if (Boolean.FALSE.equals(a) || Boolean.FALSE.equals(b)) {
            return Boolean.FALSE;
        }
        if (Boolean.TRUE.equals(a) && Boolean.TRUE.equals(b)) {
            return Boolean.TRUE;
        }
        return null;
    }

    private Boolean evaluarListaCondiciones(
            List<Map<String, Object>> lista,
            TelemetriaLectura lectura,
            Map<String, SensorConfiguracion> configs,
            Boolean cumpleEncendido) {
        if (lista == null || lista.isEmpty()) {
            return null;
        }
        Boolean resultadoOr = Boolean.FALSE;
        boolean hayOrDesconocido = false;
        Boolean terminoAnd = evaluarItemCondicion(lista.get(0), lectura, configs, cumpleEncendido);

        for (int i = 1; i < lista.size(); i++) {
            Map<String, Object> item = lista.get(i);
            String conector = String.valueOf(item.getOrDefault("conector", "OR")).trim().toUpperCase();
            Boolean val = evaluarItemCondicion(item, lectura, configs, cumpleEncendido);

            if ("AND".equals(conector)) {
                terminoAnd = combinarAnd(terminoAnd, val);
            } else {
                if (Boolean.TRUE.equals(terminoAnd)) {
                    resultadoOr = Boolean.TRUE;
                } else if (terminoAnd == null) {
                    hayOrDesconocido = true;
                }
                terminoAnd = val;
            }
        }

        if (Boolean.TRUE.equals(terminoAnd)) {
            resultadoOr = Boolean.TRUE;
        } else if (terminoAnd == null) {
            hayOrDesconocido = true;
        }

        if (Boolean.TRUE.equals(resultadoOr)) {
            return Boolean.TRUE;
        }
        return hayOrDesconocido ? null : Boolean.FALSE;
    }

    private Boolean evaluarItemCondicion(
            Map<String, Object> item,
            TelemetriaLectura lectura,
            Map<String, SensorConfiguracion> configs,
            Boolean cumpleEncendido) {
        String cond = String.valueOf(item.getOrDefault("condicion", "")).trim();
        if ("inverso_encendido".equals(cond)) {
            return cumpleEncendido != null ? !cumpleEncendido : null;
        }
        String variable = String.valueOf(item.getOrDefault("variable", "")).trim().toLowerCase();
        ContextoVariable ctx = obtenerContextoVariable(variable, lectura, configs);
        if (!ctx.disponible() || ctx.valor() == null) {
            return null;
        }
        Double umbral = toDouble(item.get("umbral"));
        return evaluarCondicionSensor(cond, ctx, umbral);
    }

    private ContextoVariable obtenerContextoVariable(
            String variable,
            TelemetriaLectura lectura,
            Map<String, SensorConfiguracion> configs) {
        Map<String, Object> est = new HashMap<>();
        for (SensorEstado se : sensorEstadoRepo.findByDispositivoId(lectura.getDispositivoId())) {
            est.put(se.getSensor(), se.getEstado());
        }
        return switch (variable) {
            case "ph" -> {
                SensorConfiguracion c = configs.get("ph");
                boolean ok = c != null && c.isActivo() && sensorOperativo(est, "ph") && lectura.getPh() != null;
                yield new ContextoVariable(lectura.getPh(), c != null ? c.getMinNormal() : null, c != null ? c.getMaxNormal() : null, ok);
            }
            case "ec" -> {
                SensorConfiguracion c = configs.get("ec");
                boolean ok = c != null && c.isActivo() && sensorOperativo(est, "tds") && lectura.getEcUsCm() != null;
                yield new ContextoVariable(lectura.getEcUsCm(), c != null ? c.getMinNormal() : null, c != null ? c.getMaxNormal() : null, ok);
            }
            case "tds" -> {
                SensorConfiguracion c = configs.get("ec");
                boolean ok = c != null && c.isActivo() && sensorOperativo(est, "tds") && lectura.getTdsPpm() != null;
                Map<String, Object> p = c != null && c.getParametrosTecnicos() != null ? c.getParametrosTecnicos() : Map.of();
                Double minTds = toDouble(p.get("tdsMin"));
                Double maxTds = toDouble(p.get("tdsMax"));
                if (minTds == null && c != null && c.getMinNormal() != null) minTds = c.getMinNormal() * 0.5;
                if (maxTds == null && c != null && c.getMaxNormal() != null) maxTds = c.getMaxNormal() * 0.5;
                yield new ContextoVariable(lectura.getTdsPpm(), minTds, maxTds, ok);
            }
            case "temp_agua" -> {
                SensorConfiguracion c = configs.get("temp_agua");
                boolean ok = c != null && c.isActivo() && sensorOperativo(est, "ds18b20") && lectura.getTempAguaC() != null;
                yield new ContextoVariable(lectura.getTempAguaC(), c != null ? c.getMinNormal() : null, c != null ? c.getMaxNormal() : null, ok);
            }
            case "temp_aire" -> {
                SensorConfiguracion c = configs.get("dht22");
                boolean ok = c != null && c.isActivo() && sensorOperativo(est, "dht22") && lectura.getTempAmbC() != null;
                Map<String, Object> p = c != null && c.getParametrosTecnicos() != null ? c.getParametrosTecnicos() : Map.of();
                Double minT = toDouble(p.get("tempMin")) != null ? toDouble(p.get("tempMin")) : (c != null ? c.getMinNormal() : null);
                Double maxT = toDouble(p.get("tempMax")) != null ? toDouble(p.get("tempMax")) : (c != null ? c.getMaxNormal() : null);
                yield new ContextoVariable(lectura.getTempAmbC(), minT, maxT, ok);
            }
            case "humedad_aire" -> {
                SensorConfiguracion c = configs.get("dht22");
                boolean ok = c != null && c.isActivo() && sensorOperativo(est, "dht22") && lectura.getHumAmbPct() != null;
                Map<String, Object> p = c != null && c.getParametrosTecnicos() != null ? c.getParametrosTecnicos() : Map.of();
                yield new ContextoVariable(lectura.getHumAmbPct(), toDouble(p.get("humMin")), toDouble(p.get("humMax")), ok);
            }
            case "nivel_agua" -> {
                SensorConfiguracion c = configs.get("nivel_agua");
                boolean ok = c != null && c.isActivo() && sensorOperativo(est, "nivel") && lectura.getNivelPct() != null;
                yield new ContextoVariable(lectura.getNivelPct(), c != null ? c.getMinNormal() : null, c != null ? c.getMaxNormal() : null, ok);
            }
            default -> new ContextoVariable(null, null, null, false);
        };
    }

    private Boolean evaluarCondicionSensor(String cond, ContextoVariable ctx, Double umbral) {
        double v = ctx.valor();
        return switch (cond) {
            case "menor_min" -> ctx.min() != null ? (v < ctx.min()) : null;
            case "menor_igual_min" -> ctx.min() != null ? (v <= ctx.min()) : null;
            case "mayor_max" -> ctx.max() != null ? (v > ctx.max()) : null;
            case "mayor_igual_max" -> ctx.max() != null ? (v >= ctx.max()) : null;
            case "fuera_rango" -> (ctx.min() != null && ctx.max() != null) ? (v < ctx.min() || v > ctx.max()) : null;
            case "dentro_rango", "en_rango" -> (ctx.min() != null && ctx.max() != null) ? (v >= ctx.min() && v <= ctx.max()) : null;
            case "menor_valor" -> umbral != null ? (v < umbral) : null;
            case "menor_igual_valor" -> umbral != null ? (v <= umbral) : null;
            case "mayor_valor" -> umbral != null ? (v > umbral) : null;
            case "mayor_igual_valor" -> umbral != null ? (v >= umbral) : null;
            default -> null;
        };
    }

    private Map<String, Object> extraerMapaSeguro(Object raw) {
        if (!(raw instanceof Map<?, ?> rawMap)) {
            return Map.of();
        }
        Map<String, Object> resultado = new LinkedHashMap<>();
        rawMap.forEach((k, v) -> {
            if (k != null) {
                resultado.put(String.valueOf(k), v);
            }
        });
        return resultado;
    }

    private double obtenerKValueEc() {
        return sensorRepo.findById("ec")
                .map(SensorConfiguracion::getParametrosTecnicos)
                .map(p -> toDouble(p.get("kValue")))
                .filter(v -> v != null && v > 0)
                .orElse(0.5);
    }

    private OffsetDateTime parsearTimestampObligatorio(Object rawTs) {
        OffsetDateTime ahora = OffsetDateTime.now();
        if (rawTs == null) {
            return ahora;
        }
        String texto = String.valueOf(rawTs).trim();
        if (texto.isEmpty()) {
            return ahora;
        }
        try {
            OffsetDateTime parsed = OffsetDateTime.parse(texto);
            // Si el reloj del ESP32 (NTP) y el del servidor difieren más de 5 min, usar la hora del servidor
            // para mantener consistencia en el Dashboard y las gráficas de últimas 24 h.
            long diffSeg = Math.abs(java.time.Duration.between(parsed, ahora).getSeconds());
            return diffSeg > 300 ? ahora : parsed;
        } catch (DateTimeParseException e) {
            return ahora;
        }
    }

    private Double toDouble(Object obj) {
        return obj instanceof Number n ? n.doubleValue() : null;
    }
}
