package com.axion.hidroponia.controller;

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
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.*;

@RestController
@RequestMapping("/api/v1/dashboard")
public class DashboardController {

    private final DispositivoRepository dispositivoRepo;
    private final SensorConfiguracionRepository sensorRepo;
    private final SensorEstadoRepository sensorEstadoRepo;
    private final TelemetriaLecturaRepository telemetriaRepo;
    private final ReleCanalRepository releRepo;

    public DashboardController(
            DispositivoRepository dispositivoRepo,
            SensorConfiguracionRepository sensorRepo,
            SensorEstadoRepository sensorEstadoRepo,
            TelemetriaLecturaRepository telemetriaRepo,
            ReleCanalRepository releRepo) {
        this.dispositivoRepo = dispositivoRepo;
        this.sensorRepo = sensorRepo;
        this.sensorEstadoRepo = sensorEstadoRepo;
        this.telemetriaRepo = telemetriaRepo;
        this.releRepo = releRepo;
    }

    @GetMapping("/resumen")
    public Map<String, Object> obtenerResumen(@RequestParam(defaultValue = "ESP32_HIDRO_01") String dispositivoId) {
        Dispositivo disp = dispositivoRepo.findById(dispositivoId).orElse(null);
        TelemetriaLectura ultima = telemetriaRepo.findTopByDispositivoIdOrderByIdDesc(dispositivoId).orElse(null);
        List<SensorConfiguracion> sensores = sensorRepo.findAll();
        List<ReleCanal> reles = releRepo.findAllByOrderByCanalAsc();
        List<SensorEstado> listaEstados = sensorEstadoRepo.findByDispositivoId(dispositivoId);

        Map<String, String> estadosSensores = new LinkedHashMap<>();
        boolean espConectado = disp != null && disp.isConectado();
        for (String clave : List.of("ph", "tds", "ds18b20", "dht22", "nivel")) {
            estadosSensores.put(clave, "desconectado");
        }
        if (espConectado) {
            for (SensorEstado se : listaEstados) {
                estadosSensores.put(se.getSensor(), se.getEstado());
            }
        }

        Map<String, Object> dispositivoResumen = null;
        if (disp != null) {
            dispositivoResumen = new LinkedHashMap<>();
            dispositivoResumen.put("id", disp.getId());
            dispositivoResumen.put("nombre", disp.getNombre());
            dispositivoResumen.put("firmware", disp.getFirmware());
            dispositivoResumen.put("conectado", disp.isConectado());
            dispositivoResumen.put("rssi", disp.getRssi());
            dispositivoResumen.put("ssid", disp.getConfigRed() != null ? disp.getConfigRed().get("ssid") : null);
            dispositivoResumen.put("ipLocal", disp.getConfigRed() != null ? disp.getConfigRed().get("ipLocal") : null);
            dispositivoResumen.put("alimentacion", disp.getAlimentacion());
            dispositivoResumen.put("consumoMa", disp.getConsumoMa());
            dispositivoResumen.put("psramOcupadaPct", disp.getPsramOcupadaPct());
            dispositivoResumen.put("bufferTramas", disp.getBufferTramas());
            dispositivoResumen.put("ultimoHeartbeat", disp.getUltimoHeartbeat());
            dispositivoResumen.put("configBuffer", disp.getConfigBuffer());
            dispositivoResumen.put("actualizadoEn", disp.getActualizadoEn());
        }

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("dispositivo", dispositivoResumen);
        resp.put("ultimaLectura", ultima);
        resp.put("sensores", sensores);
        resp.put("estadosSensores", estadosSensores);
        resp.put("reles", reles);
        return resp;
    }

    @GetMapping("/tendencias")
    public Map<String, Object> obtenerTendencias(
            @RequestParam(defaultValue = "ph") String variable,
            @RequestParam(required = false) OffsetDateTime inicio,
            @RequestParam(required = false) OffsetDateTime fin) {

        OffsetDateTime fechaFin = fin != null ? fin : OffsetDateTime.now();
        OffsetDateTime fechaInicio = inicio != null ? inicio : fechaFin.minusHours(24);

        List<TelemetriaLectura> lecturas = telemetriaRepo.findByTsBetweenOrderByTsAsc(fechaInicio, fechaFin);

        return Map.of(
                "variable", variable,
                "inicio", fechaInicio.toString(),
                "fin", fechaFin.toString(),
                "puntos", extraerSerie(lecturas, variable)
        );
    }

    /**
     * Varias series en una sola consulta a BD (antes el dashboard hacía una petición y una consulta por variable).
     * Ej: /dashboard/tendencias-multi?variables=ph,ec,temp_agua&inicio=...&fin=...
     */
    @GetMapping("/tendencias-multi")
    public Map<String, Object> obtenerTendenciasMulti(
            @RequestParam String variables,
            @RequestParam(required = false) OffsetDateTime inicio,
            @RequestParam(required = false) OffsetDateTime fin) {

        OffsetDateTime fechaFin = fin != null ? fin : OffsetDateTime.now();
        OffsetDateTime fechaInicio = inicio != null ? inicio : fechaFin.minusHours(24);

        Set<String> solicitadas = new LinkedHashSet<>();
        for (String v : variables.split(",")) {
            String limpia = v.trim();
            if (VARIABLES_SERIE.contains(limpia)) {
                solicitadas.add(limpia);
            }
        }
        if (solicitadas.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Indica al menos una variable válida: " + VARIABLES_SERIE);
        }

        List<TelemetriaLectura> lecturas = telemetriaRepo.findByTsBetweenOrderByTsAsc(fechaInicio, fechaFin);
        Map<String, Object> series = new LinkedHashMap<>();
        for (String v : solicitadas) {
            series.put(v, extraerSerie(lecturas, v));
        }

        return Map.of(
                "inicio", fechaInicio.toString(),
                "fin", fechaFin.toString(),
                "series", series
        );
    }

    private static final Set<String> VARIABLES_SERIE = Set.of(
            "ph", "ec", "temp_agua", "temp_ambiente", "humedad_ambiente", "nivel_agua"
    );

    private static final int MAX_PUNTOS_SERIE = 1500;

    private static List<Map<String, Object>> extraerSerie(List<TelemetriaLectura> lecturas, String variable) {
        List<Map<String, Object>> serie = new ArrayList<>();
        for (TelemetriaLectura l : lecturas) {
            Double valor = switch (variable) {
                case "ec" -> l.getEcUsCm();
                case "temp_agua" -> l.getTempAguaC();
                case "temp_ambiente" -> l.getTempAmbC();
                case "humedad_ambiente" -> l.getHumAmbPct();
                case "nivel_agua" -> l.getNivelPct();
                default -> l.getPh();
            };
            if (valor != null) {
                serie.add(Map.of("ts", l.getTs().toString(), "valor", valor));
            }
        }
        int total = serie.size();
        if (total <= MAX_PUNTOS_SERIE) {
            return serie;
        }
        List<Map<String, Object>> reducida = new ArrayList<>(MAX_PUNTOS_SERIE);
        double paso = (double) (total - 1) / (MAX_PUNTOS_SERIE - 1);
        for (int i = 0; i < MAX_PUNTOS_SERIE - 1; i++) {
            reducida.add(serie.get((int) Math.round(i * paso)));
        }
        reducida.add(serie.get(total - 1));
        return reducida;
    }
}
