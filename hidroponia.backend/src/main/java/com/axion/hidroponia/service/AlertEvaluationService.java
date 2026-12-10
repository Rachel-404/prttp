package com.axion.hidroponia.service;

import com.axion.hidroponia.model.Alerta;
import com.axion.hidroponia.model.SensorConfiguracion;
import com.axion.hidroponia.model.SensorEstado;
import com.axion.hidroponia.model.TelemetriaLectura;
import com.axion.hidroponia.repository.AlertaRepository;
import com.axion.hidroponia.repository.SensorConfiguracionRepository;
import com.axion.hidroponia.repository.SensorEstadoRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class AlertEvaluationService {

    private static final Duration ENFRIAMIENTO_CORREO = Duration.ofMinutes(30);

    private final SensorConfiguracionRepository sensorRepo;
    private final SensorEstadoRepository sensorEstadoRepo;
    private final AlertaRepository alertaRepo;
    private final EmailAlertService emailAlertService;
    private final Map<String, Instant> ultimoCorreoPorModulo = new ConcurrentHashMap<>();
    private final Map<String, String> ultimoNivelCorreoPorModulo = new ConcurrentHashMap<>();

    public AlertEvaluationService(
            SensorConfiguracionRepository sensorRepo,
            SensorEstadoRepository sensorEstadoRepo,
            AlertaRepository alertaRepo,
            EmailAlertService emailAlertService) {
        this.sensorRepo = sensorRepo;
        this.sensorEstadoRepo = sensorEstadoRepo;
        this.alertaRepo = alertaRepo;
        this.emailAlertService = emailAlertService;
    }

    @Transactional
    public void evaluarYNotificar(TelemetriaLectura lectura) {
        List<Alerta> loteNuevas = new ArrayList<>();

        Alerta cambioEnlace = crearAlertaCambioEnlaceNodo(lectura.getDispositivoId(), true, 0);
        if (cambioEnlace != null) {
            loteNuevas.add(cambioEnlace);
        }

        Map<String, SensorConfiguracion> configs = sensorRepo.findAll().stream()
                .collect(java.util.stream.Collectors.toMap(SensorConfiguracion::getModulo, s -> s));

        Map<String, Object> estados = new HashMap<>();
        for (SensorEstado se : sensorEstadoRepo.findByDispositivoId(lectura.getDispositivoId())) {
            estados.put(se.getSensor(), se.getEstado());
        }
        if (sensorOperativo(estados, "ph")) {
            evaluarSensor(configs.get("ph"), lectura.getPh(), "pH", "pH", "/sensores/ph", loteNuevas);
        }
        if (sensorOperativo(estados, "tds")) {
            evaluarSensor(configs.get("ec"), lectura.getEcUsCm(), "Conductividad EC", "µS/cm", "/sensores/ec", loteNuevas);
        }
        if (sensorOperativo(estados, "pt100")) {
            evaluarSensor(configs.get("temp_agua"), lectura.getTempAguaC(), "Temperatura del Agua", "°C", "/sensores/nivel-temperatura?tab=temperatura", loteNuevas);
        }
        if (sensorOperativo(estados, "nivel")) {
            evaluarSensor(configs.get("nivel_agua"), lectura.getNivelPct(), "Nivel del Tanque", "%", "/sensores/nivel-temperatura?tab=nivel", loteNuevas);
        }
        if (sensorOperativo(estados, "dht22")) {
            SensorConfiguracion dhtCfg = configs.get("dht22");
            if (dhtCfg != null && dhtCfg.isActivo() && lectura.getTempAmbC() != null
                    && dhtCfg.getMinNormal() != null && dhtCfg.getMaxNormal() != null) {
                evaluarRango("dht22_temp", lectura.getTempAmbC(), dhtCfg.getMinNormal(), dhtCfg.getMaxNormal(),
                        "Temperatura Ambiental", "°C", "/sensores/temperatura-humedad", loteNuevas);
            }
            evaluarHumedadDht22(dhtCfg, lectura.getHumAmbPct(), loteNuevas);
        }

        if (!loteNuevas.isEmpty()) {
            emailAlertService.enviarLoteAlertasAsync(loteNuevas);
        }
    }

    @Transactional
    public void registrarCambioEnlaceNodo(String dispositivoId, boolean conectado, int umbralSeg) {
        Alerta alerta = crearAlertaCambioEnlaceNodo(dispositivoId, conectado, umbralSeg);
        if (alerta != null) {
            emailAlertService.enviarLoteAlertasAsync(List.of(alerta));
        }
    }

    private Alerta crearAlertaCambioEnlaceNodo(String dispositivoId, boolean conectado, int umbralSeg) {
        String ultimoNivel = alertaRepo.findTopByModuloOrderByCreadaEnDesc("nodo_maestro")
                .map(Alerta::getNivel)
                .orElse("normal");

        if (!conectado) {
            if ("critico".equalsIgnoreCase(ultimoNivel)) {
                return null;
            }
            alertaRepo.deleteByModulo("nodo_maestro");
            Alerta alerta = new Alerta();
            alerta.setNivel("critico");
            alerta.setModulo("nodo_maestro");
            alerta.setTitulo("Pérdida de enlace con " + dispositivoId);
            alerta.setDetalle("El nodo maestro ESP32-S3 no ha reportado actividad en los últimos " + umbralSeg + " segundos. Los relés fueron apagados por seguridad.");
            alerta.setUrlDestino("/nodo-maestro");
            alerta.setLeida(false);
            alerta.setCreadaEn(OffsetDateTime.now());
            return alertaRepo.save(alerta);
        } else if ("critico".equalsIgnoreCase(ultimoNivel)) {
            alertaRepo.deleteByModulo("nodo_maestro");
            Alerta alerta = new Alerta();
            alerta.setNivel("normal");
            alerta.setModulo("nodo_maestro");
            alerta.setTitulo("Enlace restablecido con " + dispositivoId);
            alerta.setDetalle("El controlador ESP32-S3 volvió a reportar telemetría con normalidad.");
            alerta.setUrlDestino("/nodo-maestro");
            alerta.setLeida(false);
            alerta.setCreadaEn(OffsetDateTime.now());
            return alertaRepo.save(alerta);
        }
        return null;
    }

    private boolean sensorOperativo(Map<String, Object> estados, String clave) {
        if (estados == null || !estados.containsKey(clave) || estados.get(clave) == null) {
            return true;
        }
        return "ok".equalsIgnoreCase(String.valueOf(estados.get(clave)).trim());
    }

    private void evaluarHumedadDht22(SensorConfiguracion cfg, Double hum, List<Alerta> loteNuevas) {
        if (cfg == null || !cfg.isActivo() || hum == null || cfg.getParametrosTecnicos() == null) {
            return;
        }
        Double humMin = toDouble(cfg.getParametrosTecnicos().get("humMin"));
        Double humMax = toDouble(cfg.getParametrosTecnicos().get("humMax"));
        if (humMin == null || humMax == null || humMin >= humMax) {
            return;
        }
        evaluarRango("dht22_hum", hum, humMin, humMax, "Humedad Ambiental", "%", "/sensores/temperatura-humedad", loteNuevas);
    }

    private Double toDouble(Object obj) {
        return obj instanceof Number n ? n.doubleValue() : null;
    }

    private void evaluarSensor(
            SensorConfiguracion cfg,
            Double valor,
            String nombreSensor,
            String unidad,
            String urlDestino,
            List<Alerta> loteNuevas) {
        if (cfg == null || !cfg.isActivo() || valor == null || cfg.getMinNormal() == null || cfg.getMaxNormal() == null) {
            return;
        }
        evaluarRango(cfg.getModulo(), valor, cfg.getMinNormal(), cfg.getMaxNormal(), nombreSensor, unidad, urlDestino, loteNuevas);
    }

    private void evaluarRango(
            String modulo,
            double valor,
            double min,
            double max,
            String nombreSensor,
            String unidad,
            String urlDestino,
            List<Alerta> loteNuevas) {
        double margen = Math.max(0.0001, max - min) * 0.05;

        String nivelActual;
        if (valor < min || valor > max) {
            nivelActual = "critico";
        } else if (valor <= min + margen || valor >= max - margen) {
            nivelActual = "advertencia";
        } else {
            nivelActual = "normal";
        }

        String ultimoNivel = alertaRepo.findTopByModuloOrderByCreadaEnDesc(modulo)
                .map(Alerta::getNivel)
                .orElse("normal");

        // Si está normal y ya se había notificado normalidad, no enviar alertas ni correos
        if ("normal".equals(nivelActual) && "normal".equalsIgnoreCase(ultimoNivel)) {
            return;
        }

        // Reemplazar la notificación previa de este módulo para mantener la lista actualizada sin duplicados
        alertaRepo.deleteByModulo(modulo);

        String titulo;
        if ("normal".equals(nivelActual)) {
            titulo = nombreSensor + " volvió a rango normal";
        } else if ("advertencia".equals(nivelActual)) {
            titulo = nombreSensor + " cerca del límite";
        } else {
            titulo = nombreSensor + " fuera de umbral";
        }

        Alerta alerta = new Alerta();
        alerta.setNivel(nivelActual);
        alerta.setModulo(modulo);
        alerta.setTitulo(titulo);
        alerta.setDetalle(String.format("Lectura: %.2f %s · Rango: %.2f – %.2f %s", valor, unidad, min, max, unidad));
        alerta.setUrlDestino(urlDestino);
        alerta.setLeida(false);
        alerta.setCreadaEn(OffsetDateTime.now());

        Alerta guardada = alertaRepo.save(alerta);

        if ("normal".equals(nivelActual)) {
            ultimoNivelCorreoPorModulo.put(modulo, "normal");
            ultimoCorreoPorModulo.put(modulo, Instant.now());
            loteNuevas.add(guardada);
            return;
        }

        Instant ahoraInst = Instant.now();
        String nivelCorreoPrevio = ultimoNivelCorreoPorModulo.get(modulo);
        Instant fechaCorreoPrevio = ultimoCorreoPorModulo.get(modulo);
        boolean cambioSeveridad = !nivelActual.equalsIgnoreCase(nivelCorreoPrevio);
        boolean vencioEnfriamiento = fechaCorreoPrevio == null
                || Duration.between(fechaCorreoPrevio, ahoraInst).compareTo(ENFRIAMIENTO_CORREO) >= 0;

        if (cambioSeveridad || vencioEnfriamiento) {
            ultimoNivelCorreoPorModulo.put(modulo, nivelActual);
            ultimoCorreoPorModulo.put(modulo, ahoraInst);
            loteNuevas.add(guardada);
        }
    }
}
