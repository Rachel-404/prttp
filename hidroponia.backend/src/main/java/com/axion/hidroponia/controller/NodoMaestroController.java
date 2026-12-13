package com.axion.hidroponia.controller;

import com.axion.hidroponia.model.Dispositivo;
import com.axion.hidroponia.model.ReleCanal;
import com.axion.hidroponia.model.SensorConfiguracion;
import com.axion.hidroponia.model.SensorEstado;
import com.axion.hidroponia.repository.DispositivoRepository;
import com.axion.hidroponia.repository.ReleCanalRepository;
import com.axion.hidroponia.repository.SensorConfiguracionRepository;
import com.axion.hidroponia.repository.SensorEstadoRepository;
import com.axion.hidroponia.service.AuditService;
import com.axion.hidroponia.service.DeviceCommandService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/nodo-maestro")
public class NodoMaestroController {

    private final DispositivoRepository dispositivoRepo;
    private final SensorConfiguracionRepository sensorRepo;
    private final SensorEstadoRepository sensorEstadoRepo;
    private final ReleCanalRepository releRepo;
    private final AuditService auditService;
    private final DeviceCommandService commandService;

    public NodoMaestroController(
            DispositivoRepository dispositivoRepo,
            SensorConfiguracionRepository sensorRepo,
            SensorEstadoRepository sensorEstadoRepo,
            ReleCanalRepository releRepo,
            AuditService auditService,
            DeviceCommandService commandService) {
        this.dispositivoRepo = dispositivoRepo;
        this.sensorRepo = sensorRepo;
        this.sensorEstadoRepo = sensorEstadoRepo;
        this.releRepo = releRepo;
        this.auditService = auditService;
        this.commandService = commandService;
    }

    @GetMapping("/{dispositivoId}")
    public Dispositivo obtenerEndpoint(@PathVariable String dispositivoId) {
        Dispositivo disp = obtener(dispositivoId);
        Dispositivo copia = new Dispositivo();
        copia.setId(disp.getId());
        copia.setNombre(disp.getNombre());
        copia.setFirmware(disp.getFirmware());
        copia.setConectado(disp.isConectado());
        copia.setRssi(disp.getRssi());
        copia.setAlimentacion(disp.getAlimentacion());
        copia.setConsumoMa(disp.getConsumoMa());
        copia.setPsramOcupadaPct(disp.getPsramOcupadaPct());
        copia.setBufferTramas(disp.getBufferTramas());
        copia.setUltimoHeartbeat(disp.getUltimoHeartbeat());
        copia.setConfigBuffer(disp.getConfigBuffer());
        copia.setPinout(construirPinoutEnVivo(dispositivoId));
        copia.setActualizadoEn(disp.getActualizadoEn());

        if (disp.getConfigRed() != null) {
            Map<String, Object> limpia = new HashMap<>(disp.getConfigRed());
            Object passActual = limpia.get("wifiPassword") != null ? limpia.get("wifiPassword") : limpia.get("password");
            limpia.remove("password");
            if (passActual != null) {
                limpia.put("wifiPassword", passActual);
            }
            limpia.remove("passTransporte");
            limpia.remove("deviceKey");
            limpia.remove("endpoint");
            limpia.remove("habilitarTls");
            if (!limpia.containsKey("serverUrl") && limpia.get("brokerUrl") != null) {
                limpia.put("serverUrl", limpia.get("brokerUrl"));
            }
            limpia.remove("brokerUrl");
            copia.setConfigRed(limpia);
        }
        return copia;
    }

    private Dispositivo obtener(String dispositivoId) {
        return dispositivoRepo.findById(dispositivoId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Dispositivo no encontrado"));
    }

    private List<Map<String, Object>> construirPinoutEnVivo(String dispositivoId) {
        Map<String, SensorConfiguracion> sensores = new HashMap<>();
        for (SensorConfiguracion s : sensorRepo.findAll()) {
            sensores.put(s.getModulo(), s);
        }
        Map<String, String> estadosHw = new HashMap<>();
        for (SensorEstado se : sensorEstadoRepo.findByDispositivoId(dispositivoId)) {
            estadosHw.put(se.getSensor(), se.getEstado());
        }

        List<Map<String, Object>> pinout = new ArrayList<>();

        agregarFilaSensor(pinout, sensores.get("ph"), estadosHw.get("ph"), "gpioAdc", "4", "ADC1_CH3", "Sensor de pH Industrial");
        agregarFilaSensor(pinout, sensores.get("ec"), estadosHw.get("tds"), "gpioAdc", "5", "ADC1_CH4", "Sensor EC / TDS");
        agregarFilaSensor(pinout, sensores.get("dht22"), estadosHw.get("dht22"), "pinGpio", "6", "Digital 1-Wire", "DHT22 · Temperatura y humedad del aire");
        agregarFilaSensor(pinout, sensores.get("nivel_agua"), estadosHw.get("nivel"), "pinAdc420", "7", "ADC1_CH6 · 4-20 mA", "Nivel Sumergible LMP633");

        SensorConfiguracion pt100 = sensores.get("temp_agua");
        String csPin = extraerPinSensor(pt100, "pinCs", "10");
        Map<String, Object> filaPt100 = new LinkedHashMap<>();
        filaPt100.put("gpio", "GPIO " + csPin + ", 11, 12, 13");
        filaPt100.put("interfaz", "Bus SPI");
        filaPt100.put("modulo", "Sonda PT100 + MAX31865");
        filaPt100.put("estado", resolverEstadoSensor(pt100, estadosHw.get("pt100")));
        pinout.add(filaPt100);

        for (ReleCanal r : releRepo.findAllByOrderByCanalAsc()) {
            boolean esAuto = "automatico".equalsIgnoreCase(r.getModoOperacion());
            boolean deshabilitado = esAuto && r.getReglaAuto() != null
                    && Boolean.TRUE.equals(r.getReglaAuto().get("deshabilitadoManual"));
            String logica = "high".equalsIgnoreCase(r.getLogicaDisparo()) ? "Alto" : "Bajo";
            Map<String, Object> filaRele = new LinkedHashMap<>();
            filaRele.put("gpio", "GPIO " + (r.getPinGpio() != null ? r.getPinGpio() : "--"));
            filaRele.put("interfaz", "Salida Digital · " + (esAuto ? "Automático" : "Manual") + " · " + logica);
            filaRele.put("modulo", r.getNombre() != null ? r.getNombre() : "Relé " + r.getCanal());
            filaRele.put("estado", deshabilitado ? "Deshabilitado" : (r.isEncendido() ? "Encendido" : "Apagado"));
            pinout.add(filaRele);
        }

        return pinout;
    }

    private void agregarFilaSensor(
            List<Map<String, Object>> destino,
            SensorConfiguracion cfg,
            String hw,
            String clavePin,
            String pinDefecto,
            String interfaz,
            String nombreModulo) {
        Map<String, Object> fila = new LinkedHashMap<>();
        fila.put("gpio", "GPIO " + extraerPinSensor(cfg, clavePin, pinDefecto));
        fila.put("interfaz", interfaz);
        fila.put("modulo", nombreModulo);
        fila.put("estado", resolverEstadoSensor(cfg, hw));
        destino.add(fila);
    }

    private String extraerPinSensor(SensorConfiguracion cfg, String clave, String defecto) {
        if (cfg != null && cfg.getParametrosTecnicos() != null && cfg.getParametrosTecnicos().get(clave) != null) {
            String limpio = String.valueOf(cfg.getParametrosTecnicos().get(clave)).replaceAll("[^0-9]", "");
            if (!limpio.isEmpty()) return limpio;
        }
        return defecto;
    }

    private String resolverEstadoSensor(SensorConfiguracion cfg, String hw) {
        if (cfg != null && !cfg.isActivo()) return "Pausado";
        String st = hw != null ? hw.trim().toLowerCase() : "desconectado";
        if ("ok".equals(st)) return "Normal";
        if ("pausado".equals(st) || "inactivo".equals(st)) return "Pausado";
        if ("pendiente".equals(st)) return "Pendiente";
        return "Desconectado";
    }

    @PutMapping("/{dispositivoId}/conectividad")
    public Dispositivo actualizarConectividad(
            @PathVariable String dispositivoId,
            @RequestBody Map<String, Object> body) {
        Dispositivo disp = obtener(dispositivoId);
        Map<String, Object> merged = new HashMap<>(disp.getConfigRed() != null ? disp.getConfigRed() : Map.of());
        Object serverUrlActual = merged.get("serverUrl");
        Object deviceKeyActual = merged.get("deviceKey");
        merged.putAll(body);
        if (serverUrlActual != null) {
            merged.put("serverUrl", serverUrlActual);
        } else {
            merged.remove("serverUrl");
        }

        String wifiPass = extraerSecreto(merged.remove("password"));
        if (wifiPass == null) {
            wifiPass = extraerSecreto(merged.remove("wifiPassword"));
        } else {
            merged.remove("wifiPassword");
        }

        // La clave del dispositivo no es personalizable desde el frontend
        merged.remove("passTransporte");
        merged.remove("deviceKey");
        if (deviceKeyActual != null) {
            merged.put("deviceKey", deviceKeyActual);
        }

        merged.remove("endpoint");
        merged.remove("brokerUrl");
        merged.remove("habilitarTls");
        merged.put("protocolo", "http");
        if (wifiPass != null) {
            merged.put("wifiPassword", wifiPass);
        }

        disp.setConfigRed(merged);
        disp.setActualizadoEn(OffsetDateTime.now());
        dispositivoRepo.save(disp);

        Map<String, Object> cmdParams = new HashMap<>(merged);
        cmdParams.remove("deviceKey");
        cmdParams.remove("passTransporte");
        if (wifiPass != null) {
            cmdParams.put("password", wifiPass);
        }

        auditService.registrar("Nodo ESP32-S3", "Conectividad Wi-Fi / HTTP", "Anterior", String.valueOf(merged.getOrDefault("ssid", "Actualizado")));
        commandService.encolarComando(dispositivoId, "CONFIG_CONECTIVIDAD", cmdParams);
        return obtenerEndpoint(dispositivoId);
    }

    private String extraerSecreto(Object raw) {
        if (raw == null) return null;
        String val = String.valueOf(raw).trim();
        if (val.isEmpty() || "********".equals(val)) return null;
        return val;
    }

    @PostMapping("/{dispositivoId}/wifi/escanear")
    public Map<String, Object> escanearRedesWifi(@PathVariable String dispositivoId) {
        obtener(dispositivoId);
        commandService.encolarComando(dispositivoId, "ESCANEAR_WIFI", Map.of("dispositivoId", dispositivoId));
        return Map.of("mensaje", "Solicitud de escaneo Wi-Fi enviada al ESP32-S3.");
    }

    @GetMapping("/{dispositivoId}/wifi/redes")
    public Map<String, Object> listarRedesWifi(@PathVariable String dispositivoId) {
        obtener(dispositivoId);
        return commandService.obtenerRedesWifi(dispositivoId);
    }

    @PutMapping("/{dispositivoId}/buffer")
    public Dispositivo actualizarBuffer(
            @PathVariable String dispositivoId,
            @RequestBody Map<String, Object> body) {
        Dispositivo disp = obtener(dispositivoId);
        Map<String, Object> merged = new HashMap<>();

        Object rawIntervalo = (body != null && body.get("muestreoSeg") != null)
                ? body.get("muestreoSeg")
                : (body != null && body.get("envioSeg") != null
                        ? body.get("envioSeg")
                        : (disp.getConfigBuffer() != null ? disp.getConfigBuffer().getOrDefault("muestreoSeg", 300) : 300));

        Integer intervaloSeg = parsearEnteroPositivo(rawIntervalo);
        int acotado = intervaloSeg != null ? Math.min(900, Math.max(180, intervaloSeg)) : 300;
        merged.put("muestreoSeg", acotado);
        merged.put("envioSeg", acotado);

        disp.setConfigBuffer(merged);
        disp.setActualizadoEn(OffsetDateTime.now());
        Dispositivo guardado = dispositivoRepo.save(disp);

        auditService.registrar("Nodo ESP32-S3", "Cadencia de Muestreo HTTP", "Anterior", (acotado / 60) + " min");
        commandService.encolarComando(dispositivoId, "CONFIG_BUFFER", merged);
        return guardado;
    }

    private Integer parsearEnteroPositivo(Object raw) {
        if (raw instanceof Number n) {
            return n.intValue();
        }
        if (raw instanceof String s) {
            try {
                return Integer.parseInt(s.trim());
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    @PostMapping("/{dispositivoId}/sincronizar")
    public Map<String, Object> forzarSincronizacion(@PathVariable String dispositivoId) {
        obtener(dispositivoId);
        commandService.encolarComando(dispositivoId, "FORZAR_SYNC_BUFFER", Map.of("dispositivoId", dispositivoId));
        return Map.of("mensaje", "Orden de sincronización de buffer enviada al ESP32-S3.");
    }

    @PostMapping("/{dispositivoId}/ota")
    public Map<String, Object> iniciarActualizacionOta(
            @PathVariable String dispositivoId,
            @RequestBody Map<String, Object> body) {
        obtener(dispositivoId);
        String url = body != null && body.get("url") != null ? String.valueOf(body.get("url")).trim() : "";
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Indica una URL válida http:// o https:// del archivo .bin");
        }
        var cmd = commandService.encolarComando(dispositivoId, "ACTUALIZAR_FIRMWARE", Map.of("url", url));
        auditService.registrar("Nodo ESP32-S3", "Actualización OTA Remota", "Anterior", url);
        return Map.of("ok", true, "comandoId", cmd.getId(), "url", url);
    }
}
