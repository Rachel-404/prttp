package com.axion.hidroponia.service;

import com.axion.hidroponia.model.Alerta;
import com.axion.hidroponia.model.SensorConfiguracion;
import com.axion.hidroponia.model.SensorEstado;
import com.axion.hidroponia.model.TelemetriaLectura;
import com.axion.hidroponia.repository.AlertaRepository;
import com.axion.hidroponia.repository.SensorConfiguracionRepository;
import com.axion.hidroponia.repository.SensorEstadoRepository;
import com.axion.hidroponia.repository.SistemaPreferenciasRepository;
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

    private static final int INTERVALO_CORREO_DEFECTO_MIN = 120;
    private static final String MODULO_DHT22_TEMP = "dht22_temp";
    private static final String MODULO_DHT22_HUM = "dht22_hum";
    /**
     * Alertas de umbral que depende de cada sensor del nodo. Cuando el sensor se declara
     * caído hay que retirarlas: la última trama antes de la avería suele traer un valor
     * basura que genera un aviso de "fuera de umbral", y al dejar de evaluarse el sensor
     * ese aviso se queda colgado anunciando una lectura que ya no existe. Pasó con el pH,
     * que estuvo cuatro días mostrando 8,32 en el panel. La avería real ya la informa la
     * alerta de sensor desconectado, que es la correcta.
     */
    private static final Map<String, List<String>> MODULOS_RANGO_POR_SENSOR = Map.of(
            "ph", List.of("ph"),
            "tds", List.of("ec"),
            "ds18b20", List.of("temp_agua"),
            "nivel", List.of("nivel_agua"),
            "dht22", List.of(MODULO_DHT22_TEMP, MODULO_DHT22_HUM));
    /** Tiempo que un sensor debe seguir caído (o recuperado) antes de avisar, para no avisar por parpadeos. */
    private static final Duration ESPERA_CAMBIO_SENSOR = Duration.ofMinutes(3);
    /** Si el nodo dejó de reportar más que esto, la observación pendiente se reinicia. */
    private static final Duration HUECO_MAXIMO_OBSERVACION = Duration.ofSeconds(90);

    private static final Map<String, String[]> SENSORES_FISICOS = new java.util.LinkedHashMap<>();
    static {
        // clave del firmware -> { nombre visible, url de la vista }
        SENSORES_FISICOS.put("ph", new String[] {"Sensor de pH", "/sensores/ph"});
        SENSORES_FISICOS.put("tds", new String[] {"Sensor de conductividad (TDS/EC)", "/sensores/ec"});
        SENSORES_FISICOS.put("ds18b20", new String[] {"Sensor de temperatura del agua DS18B20", "/sensores/nivel-temperatura?tab=temperatura"});
        SENSORES_FISICOS.put("dht22", new String[] {"Sensor de temperatura y humedad del aire (DHT22)", "/sensores/temperatura-humedad"});
        SENSORES_FISICOS.put("nivel", new String[] {"Sensor de nivel del contenedor", "/sensores/nivel-temperatura?tab=nivel"});
    }

    private record CambioPendiente(String objetivo, Instant desde, Instant ultimaVista) {}
    private record ConfigAlertaSensor(boolean activas, boolean enviarCorreo, boolean soloCriticas, double margenPct) {}

    private static final Map<String, String> MODULO_CONFIG_POR_SENSOR_HW = Map.of(
            "ph", "ph",
            "tds", "ec",
            "ds18b20", "temp_agua",
            "nivel", "nivel_agua",
            "dht22", "dht22");

    private ConfigAlertaSensor leerConfigAlerta(SensorConfiguracion cfg) {
        if (cfg == null || cfg.getParametrosTecnicos() == null) {
            return new ConfigAlertaSensor(true, true, false, 5.0);
        }
        Object raw = cfg.getParametrosTecnicos().get("alertasConfig");
        if (!(raw instanceof Map<?, ?> m)) {
            return new ConfigAlertaSensor(true, true, false, 5.0);
        }
        boolean activas = m.get("activas") instanceof Boolean b ? b : true;
        boolean enviarCorreo = m.get("enviarCorreo") instanceof Boolean b ? b : true;
        boolean soloCriticas = m.get("soloCriticas") instanceof Boolean b ? b : false;
        double margen = m.get("margenAdvertenciaPct") instanceof Number n ? n.doubleValue() : 5.0;
        if (!Double.isFinite(margen) || margen < 0.0 || margen > 25.0) {
            margen = 5.0;
        }
        return new ConfigAlertaSensor(activas, enviarCorreo, soloCriticas, margen);
    }

    private final SensorConfiguracionRepository sensorRepo;
    private final SensorEstadoRepository sensorEstadoRepo;
    private final AlertaRepository alertaRepo;
    private final SistemaPreferenciasRepository prefsRepo;
    private final EmailAlertService emailAlertService;
    private final Map<String, String> ultimoNivelCorreoPorModulo = new ConcurrentHashMap<>();
    private volatile Instant ultimoCorreoResumen = null;
    private final Map<String, CambioPendiente> cambiosSensorPendientes = new ConcurrentHashMap<>();

    public AlertEvaluationService(
            SensorConfiguracionRepository sensorRepo,
            SensorEstadoRepository sensorEstadoRepo,
            AlertaRepository alertaRepo,
            SistemaPreferenciasRepository prefsRepo,
            EmailAlertService emailAlertService) {
        this.sensorRepo = sensorRepo;
        this.sensorEstadoRepo = sensorEstadoRepo;
        this.alertaRepo = alertaRepo;
        this.prefsRepo = prefsRepo;
        this.emailAlertService = emailAlertService;
    }

    /** Cada cuánto se repite el correo de una alerta que sigue con la misma severidad. */
    private Duration intervaloRepeticionCorreo() {
        int min = prefsRepo.findById(1)
                .map(p -> p.getIntervaloCorreoMin())
                .orElse(INTERVALO_CORREO_DEFECTO_MIN);
        if (min < 15 || min > 1440) {
            min = INTERVALO_CORREO_DEFECTO_MIN;
        }
        return Duration.ofMinutes(min);
    }

    /**
     * Avisa cuando el firmware reporta un sensor como desconectado durante más de
     * {@link #ESPERA_CAMBIO_SENSOR}, y cuando vuelve a "ok". "pausado" (apagado a propósito
     * desde el panel) cierra la alerta sin enviar correo.
     */
    @Transactional
    public void evaluarEstadosSensores(Map<String, Object> estados) {
        if (estados == null || estados.isEmpty()) {
            return;
        }
        Instant ahora = Instant.now();
        List<Alerta> loteNuevas = new ArrayList<>();
        Map<String, SensorConfiguracion> configs = sensorRepo.findAll().stream()
                .collect(java.util.stream.Collectors.toMap(SensorConfiguracion::getModulo, s -> s));

        for (Map.Entry<String, String[]> sensor : SENSORES_FISICOS.entrySet()) {
            String clave = sensor.getKey();
            Object crudo = estados.get(clave);
            if (crudo == null) {
                continue;
            }
            String estado = String.valueOf(crudo).trim().toLowerCase();
            boolean ok = "ok".equals(estado);
            boolean pausado = "pausado".equals(estado);
            String modulo = "sensor_" + clave;
            ConfigAlertaSensor cfgAlerta = leerConfigAlerta(configs.get(MODULO_CONFIG_POR_SENSOR_HW.get(clave)));

            if (!cfgAlerta.activas()) {
                alertaRepo.deleteByModulo(modulo);
                cambiosSensorPendientes.remove(clave);
                continue;
            }

            if (!ok) {
                for (String moduloRango : MODULOS_RANGO_POR_SENSOR.getOrDefault(clave, List.of())) {
                    alertaRepo.deleteByModulo(moduloRango);
                }
            }

            boolean alertaActiva = alertaRepo.findTopByModuloOrderByCreadaEnDesc(modulo)
                    .map(a -> "critico".equalsIgnoreCase(a.getNivel()))
                    .orElse(false);

            if (pausado && alertaActiva) {
                alertaRepo.deleteByModulo(modulo);
                cambiosSensorPendientes.remove(clave);
                continue;
            }

            String objetivo = null;
            if (!ok && !pausado && !alertaActiva) {
                objetivo = "caido";
            } else if (ok && alertaActiva) {
                objetivo = "recuperado";
            }
            if (objetivo == null) {
                cambiosSensorPendientes.remove(clave);
                continue;
            }

            CambioPendiente p = cambiosSensorPendientes.get(clave);
            if (p == null || !p.objetivo().equals(objetivo)
                    || Duration.between(p.ultimaVista(), ahora).compareTo(HUECO_MAXIMO_OBSERVACION) > 0) {
                cambiosSensorPendientes.put(clave, new CambioPendiente(objetivo, ahora, ahora));
                continue;
            }
            if (Duration.between(p.desde(), ahora).compareTo(ESPERA_CAMBIO_SENSOR) < 0) {
                cambiosSensorPendientes.put(clave, new CambioPendiente(objetivo, p.desde(), ahora));
                continue;
            }
            cambiosSensorPendientes.remove(clave);

            String nombre = sensor.getValue()[0];
            alertaRepo.deleteByModulo(modulo);
            Alerta alerta = new Alerta();
            alerta.setModulo(modulo);
            alerta.setUrlDestino(sensor.getValue()[1]);
            alerta.setLeida(false);
            alerta.setCreadaEn(OffsetDateTime.now());
            if ("caido".equals(objetivo)) {
                alerta.setNivel("critico");
                alerta.setTitulo(nombre + " desconectado");
                alerta.setDetalle("El nodo ESP32-S3 reporta el sensor como \"" + estado
                        + "\" desde hace más de " + ESPERA_CAMBIO_SENSOR.toMinutes()
                        + " minutos. Sus lecturas no se registran ni se evalúan hasta que vuelva. Revisa el cableado y la alimentación.");
            } else {
                alerta.setNivel("normal");
                alerta.setTitulo(nombre + " reconectado");
                alerta.setDetalle("El sensor volvió a reportar lecturas válidas.");
            }
            Alerta guardada = alertaRepo.save(alerta);
            if (cfgAlerta.enviarCorreo()) {
                loteNuevas.add(guardada);
            }
        }

        if (!loteNuevas.isEmpty()) {
            emailAlertService.enviarLoteAlertasAsync(loteNuevas);
        }
    }

    @Transactional
    public void evaluarYNotificar(TelemetriaLectura lectura) {
        List<Alerta> loteInmediatas = new ArrayList<>();
        List<Alerta> alertasActivasConCorreo = new ArrayList<>();

        Alerta cambioEnlace = crearAlertaCambioEnlaceNodo(lectura.getDispositivoId(), true, 0);
        if (cambioEnlace != null) {
            loteInmediatas.add(cambioEnlace);
        }

        Map<String, SensorConfiguracion> configs = sensorRepo.findAll().stream()
                .collect(java.util.stream.Collectors.toMap(SensorConfiguracion::getModulo, s -> s));

        Map<String, Object> estados = new HashMap<>();
        for (SensorEstado se : sensorEstadoRepo.findByDispositivoId(lectura.getDispositivoId())) {
            estados.put(se.getSensor(), se.getEstado());
        }
        if (sensorOperativo(estados, "ph")) {
            evaluarSensor(configs.get("ph"), lectura.getPh(), "pH", "pH", "/sensores/ph", loteInmediatas, alertasActivasConCorreo);
        }
        if (sensorOperativo(estados, "tds")) {
            evaluarSensor(configs.get("ec"), lectura.getEcUsCm(), "Conductividad EC", "µS/cm", "/sensores/ec", loteInmediatas, alertasActivasConCorreo);
        }
        if (sensorOperativo(estados, "ds18b20")) {
            evaluarSensor(configs.get("temp_agua"), lectura.getTempAguaC(), "Temperatura del Agua", "°C", "/sensores/nivel-temperatura?tab=temperatura", loteInmediatas, alertasActivasConCorreo);
        }
        if (sensorOperativo(estados, "nivel")) {
            evaluarSensor(configs.get("nivel_agua"), lectura.getNivelPct(), "Nivel del Contenedor", "%", "/sensores/nivel-temperatura?tab=nivel", loteInmediatas, alertasActivasConCorreo);
        }
        if (sensorOperativo(estados, "dht22")) {
            evaluarDht22(configs.get("dht22"), lectura.getTempAmbC(), lectura.getHumAmbPct(), loteInmediatas, alertasActivasConCorreo);
        }

        Instant ahoraInst = Instant.now();
        boolean vencioResumen = ultimoCorreoResumen == null
                || Duration.between(ultimoCorreoResumen, ahoraInst).compareTo(intervaloRepeticionCorreo()) >= 0;

        List<Alerta> loteFinal = new ArrayList<>();
        if (!loteInmediatas.isEmpty()) {
            java.util.LinkedHashMap<String, Alerta> porModulo = new java.util.LinkedHashMap<>();
            for (Alerta a : loteInmediatas) porModulo.put(a.getModulo(), a);
            for (Alerta a : alertasActivasConCorreo) porModulo.putIfAbsent(a.getModulo(), a);
            loteFinal.addAll(porModulo.values());
        } else if (vencioResumen && !alertasActivasConCorreo.isEmpty()) {
            loteFinal.addAll(alertasActivasConCorreo);
        }

        if (!loteFinal.isEmpty()) {
            ultimoCorreoResumen = ahoraInst;
            emailAlertService.enviarLoteAlertasAsync(loteFinal);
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

    private void evaluarDht22(
            SensorConfiguracion cfg,
            Double temp,
            Double hum,
            List<Alerta> loteInmediatas,
            List<Alerta> alertasActivasConCorreo) {
        ConfigAlertaSensor cfgAlerta = leerConfigAlerta(cfg);
        if (!cfgAlerta.activas()) {
            alertaRepo.deleteByModulo(MODULO_DHT22_TEMP);
            alertaRepo.deleteByModulo(MODULO_DHT22_HUM);
            return;
        }
        // Una trama del DHT22 con todos sus bytes en cero pasa la suma de comprobación.
        boolean tramaEnCeros = temp != null && hum != null && temp == 0.0 && hum == 0.0;
        if (temp == null || !Double.isFinite(temp) || tramaEnCeros) {
            alertaRepo.deleteByModulo(MODULO_DHT22_TEMP);
        } else if (cfg != null && cfg.isActivo() && cfg.getMinNormal() != null && cfg.getMaxNormal() != null) {
            evaluarRango(MODULO_DHT22_TEMP, temp, cfg.getMinNormal(), cfg.getMaxNormal(),
                    "Temperatura del aire", "°C", "/sensores/temperatura-humedad", cfgAlerta, loteInmediatas, alertasActivasConCorreo);
        }

        if (hum == null || !Double.isFinite(hum) || tramaEnCeros) {
            alertaRepo.deleteByModulo(MODULO_DHT22_HUM);
            return;
        }
        if (cfg == null || !cfg.isActivo() || cfg.getParametrosTecnicos() == null) {
            return;
        }
        Double humMin = toDouble(cfg.getParametrosTecnicos().get("humMin"));
        Double humMax = toDouble(cfg.getParametrosTecnicos().get("humMax"));
        if (humMin == null || humMax == null || humMin >= humMax) {
            return;
        }
        evaluarRango(MODULO_DHT22_HUM, hum, humMin, humMax, "Humedad del aire", "%", "/sensores/temperatura-humedad", cfgAlerta, loteInmediatas, alertasActivasConCorreo);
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
            List<Alerta> loteInmediatas,
            List<Alerta> alertasActivasConCorreo) {
        if (cfg == null || !cfg.isActivo() || valor == null || cfg.getMinNormal() == null || cfg.getMaxNormal() == null) {
            return;
        }
        ConfigAlertaSensor cfgAlerta = leerConfigAlerta(cfg);
        if (!cfgAlerta.activas()) {
            alertaRepo.deleteByModulo(cfg.getModulo());
            return;
        }
        evaluarRango(cfg.getModulo(), valor, cfg.getMinNormal(), cfg.getMaxNormal(), nombreSensor, unidad, urlDestino, cfgAlerta, loteInmediatas, alertasActivasConCorreo);
    }

    private void evaluarRango(
            String modulo,
            double valor,
            double min,
            double max,
            String nombreSensor,
            String unidad,
            String urlDestino,
            ConfigAlertaSensor cfgAlerta,
            List<Alerta> loteInmediatas,
            List<Alerta> alertasActivasConCorreo) {
        double margen = Math.max(0.0001, max - min) * (cfgAlerta.margenPct() / 100.0);

        String nivelActual;
        if (valor < min || valor > max) {
            nivelActual = "critico";
        } else if (!cfgAlerta.soloCriticas() && cfgAlerta.margenPct() > 0.0
                && (valor <= min + margen || valor >= max - margen)) {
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
            if (cfgAlerta.enviarCorreo()) {
                loteInmediatas.add(guardada);
            }
            return;
        }

        if (!cfgAlerta.enviarCorreo()) {
            return;
        }

        alertasActivasConCorreo.add(guardada);
        String nivelCorreoPrevio = ultimoNivelCorreoPorModulo.get(modulo);
        boolean cambioSeveridad = !nivelActual.equalsIgnoreCase(nivelCorreoPrevio);
        if (cambioSeveridad) {
            ultimoNivelCorreoPorModulo.put(modulo, nivelActual);
            loteInmediatas.add(guardada);
        }
    }
}
