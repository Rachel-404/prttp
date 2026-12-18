package com.axion.hidroponia.controller;

import com.axion.hidroponia.model.ReleCanal;
import com.axion.hidroponia.repository.ReleCanalRepository;
import com.axion.hidroponia.service.AuditService;
import com.axion.hidroponia.service.DeviceCommandService;
import com.axion.hidroponia.service.TelemetryService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/v1/reles")
public class ReleController {

    private final ReleCanalRepository releRepo;
    private final AuditService auditService;
    private final DeviceCommandService commandService;
    private final TelemetryService telemetryService;

    public ReleController(
            ReleCanalRepository releRepo,
            AuditService auditService,
            DeviceCommandService commandService,
            TelemetryService telemetryService) {
        this.releRepo = releRepo;
        this.auditService = auditService;
        this.commandService = commandService;
        this.telemetryService = telemetryService;
    }

    public record EstadoReleRequest(boolean encendido) {}
    public record NombreReleRequest(String nombre) {}
    public record ModoReleRequest(String modoOperacion) {}
    public record CrearReleRequest(String nombre, String pinGpio) {}
    public record ActualizarReleRequest(String nombre, String pinGpio, String modoOperacion, String logicaDisparo,
            Boolean mantenerSinConexion) {}
    public record TecnicoRelesRequest(String logicaDisparo, Map<Integer, String> pines) {}
    public record CondicionReglaRequest(
            String variable,
            String condicion,
            Double umbral,
            String conector) {}
    public record ReglaAutoRequest(
            Boolean activa,
            String tipo,
            Integer encendidoMin,
            Integer apagadoMin,
            String horaInicio,
            String horaFin,
            List<CondicionReglaRequest> encender,
            List<CondicionReglaRequest> apagar,
            String variable,
            String encenderCuando,
            Double umbralEncendido,
            String apagarCuando,
            Double umbralApagado) {}

    private static final Set<String> VARIABLES_REGLA = Set.of(
            "ninguna", "temp_aire", "humedad_aire", "temp_agua", "ph", "ec", "tds", "nivel_agua"
    );
    private static final Set<String> VARIABLES_SENSOR = Set.of(
            "temp_aire", "humedad_aire", "temp_agua", "ph", "ec", "tds", "nivel_agua"
    );
    private static final Set<String> CONDICIONES_ENCENDIDO = Set.of(
            "menor_min", "menor_igual_min", "mayor_max", "mayor_igual_max",
            "fuera_rango", "dentro_rango", "en_rango",
            "menor_valor", "menor_igual_valor", "mayor_valor", "mayor_igual_valor"
    );
    private static final Set<String> CONDICIONES_APAGADO = Set.of(
            "en_rango", "dentro_rango", "fuera_rango", "inverso_encendido",
            "mayor_max", "mayor_igual_max", "menor_min", "menor_igual_min",
            "mayor_valor", "mayor_igual_valor", "menor_valor", "menor_igual_valor"
    );

    @GetMapping
    public List<ReleCanal> listar() {
        return releRepo.findAllByOrderByCanalAsc();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ReleCanal crearRele(@RequestBody CrearReleRequest req) {
        String nombre = req != null && req.nombre() != null ? req.nombre().trim() : "";
        if (nombre.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "El nombre del relé es obligatorio");
        }
        String pinNormalizado = validarYNormalizarGpioEsp32S3(0, req != null ? req.pinGpio() : null);

        List<ReleCanal> existentes = releRepo.findAllByOrderByCanalAsc();
        Set<Integer> canalesUsados = new HashSet<>();
        for (ReleCanal r : existentes) {
            canalesUsados.add(r.getCanal());
            if (pinNormalizado.equals(r.getPinGpio())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "El pin GPIO " + pinNormalizado + " ya está asignado a " + r.getNombre());
            }
        }

        int nuevoCanal = 1;
        while (canalesUsados.contains(nuevoCanal)) {
            nuevoCanal++;
        }

        ReleCanal nuevo = new ReleCanal();
        nuevo.setCanal(nuevoCanal);
        nuevo.setNombre(nombre);
        nuevo.setPinGpio(pinNormalizado);
        nuevo.setEncendido(false);
        nuevo.setModoOperacion("manual");
        nuevo.setLogicaDisparo("low");
        nuevo.setReglaAuto(new LinkedHashMap<>(Map.of("activa", false)));
        nuevo.setActualizadoEn(OffsetDateTime.now());
        ReleCanal guardado = releRepo.save(nuevo);

        auditService.registrar("Control de Equipos", "Nuevo Relé " + nuevoCanal, "Ninguno",
                nombre + " · GPIO " + pinNormalizado);
        return guardado;
    }

    @PatchMapping("/{canal}/config")
    public ReleCanal actualizarConfigCanal(@PathVariable Integer canal, @RequestBody ActualizarReleRequest req) {
        ReleCanal rele = releRepo.findById(canal)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));
        if (req == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Solicitud vacía");
        }

        boolean cambioModo = false;
        if (req.nombre() != null) {
            String nombreLimpio = req.nombre().trim();
            if (nombreLimpio.isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "El nombre del relé no puede estar vacío");
            }
            rele.setNombre(nombreLimpio);
        }

        if (req.pinGpio() != null && !req.pinGpio().isBlank()) {
            String pinNormalizado = validarYNormalizarGpioEsp32S3(canal, req.pinGpio());
            List<ReleCanal> existentes = releRepo.findAllByOrderByCanalAsc();
            for (ReleCanal otro : existentes) {
                if (!otro.getCanal().equals(canal) && pinNormalizado.equals(otro.getPinGpio())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "El pin GPIO " + pinNormalizado + " ya está asignado a " + otro.getNombre());
                }
            }
            rele.setPinGpio(pinNormalizado);
        }

        if (req.logicaDisparo() != null && !req.logicaDisparo().isBlank()) {
            rele.setLogicaDisparo("high".equalsIgnoreCase(req.logicaDisparo()) ? "high" : "low");
        }

        if (req.modoOperacion() != null && !req.modoOperacion().isBlank()) {
            String nuevoModo = "automatico".equalsIgnoreCase(req.modoOperacion()) ? "automatico" : "manual";
            if (!nuevoModo.equalsIgnoreCase(rele.getModoOperacion())) {
                rele.setModoOperacion(nuevoModo);
                rele.setEncendido(false);
                cambioModo = true;
            }
        }

        if (req.mantenerSinConexion() != null) {
            rele.setMantenerSinConexion(req.mantenerSinConexion());
        }

        rele.setActualizadoEn(OffsetDateTime.now());
        ReleCanal guardado = releRepo.save(rele);

        if (cambioModo) {
            commandService.encolarComando("SET_MODO_RELES", Map.of("canal", canal, "modo", guardado.getModoOperacion()));
            commandService.encolarComando("SET_RELE", Map.of("canal", canal, "encendido", false));
        }

        auditService.registrar("Control de Equipos", "Configuración Relé " + canal, "Anterior",
                guardado.getNombre() + " · GPIO " + guardado.getPinGpio() + " · " + guardado.getModoOperacion() + " · " + guardado.getLogicaDisparo()
                        + ("manual".equalsIgnoreCase(guardado.getModoOperacion())
                            ? " · sin conexión: " + (guardado.isMantenerSinConexion() ? "mantener" : "apagar") : ""));
        return guardado;
    }

    @DeleteMapping("/{canal}")
    public Map<String, Object> eliminarRele(@PathVariable Integer canal) {
        ReleCanal rele = releRepo.findById(canal)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));
        String nombrePrevio = rele.getNombre();
        String pinPrevio = rele.getPinGpio();

        commandService.encolarComando("SET_RELE", Map.of("canal", canal, "encendido", false));
        releRepo.deleteById(canal);

        auditService.registrar("Control de Equipos", "Eliminar Relé " + canal,
                nombrePrevio + " · GPIO " + pinPrevio, "Eliminado");
        return Map.of("ok", true, "canal", canal);
    }

    @PatchMapping("/{canal}/estado")
    public ReleCanal cambiarEstado(@PathVariable Integer canal, @RequestBody EstadoReleRequest req) {
        ReleCanal rele = releRepo.findById(canal)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));

        if ("automatico".equalsIgnoreCase(rele.getModoOperacion())) {
            Map<String, Object> regla = new LinkedHashMap<>(rele.getReglaAuto() != null ? rele.getReglaAuto() : Map.of());
            boolean habilitar = req.encendido();
            regla.put("deshabilitadoManual", !habilitar);
            rele.setReglaAuto(regla);
            if (!habilitar) {
                rele.setEncendido(false);
            }
            rele.setActualizadoEn(OffsetDateTime.now());
            releRepo.save(rele);

            if (!habilitar) {
                commandService.encolarComando("SET_RELE", Map.of("canal", canal, "encendido", false));
                auditService.registrar("Control de Equipos", "Funcionamiento Relé " + canal + " · " + rele.getNombre(),
                        "Habilitado", "Deshabilitado");
            } else {
                auditService.registrar("Control de Equipos", "Funcionamiento Relé " + canal + " · " + rele.getNombre(),
                        "Deshabilitado", "Habilitado");
                telemetryService.evaluarRelesTemporizados("ESP32_HIDRO_01");
                telemetryService.recalcularModoAutomaticoReles("ESP32_HIDRO_01");
            }
            return releRepo.findById(canal).orElse(rele);
        }

        boolean previo = rele.isEncendido();
        rele.setEncendido(req.encendido());
        rele.setActualizadoEn(OffsetDateTime.now());
        ReleCanal guardado = releRepo.save(rele);

        auditService.registrar("Control de Equipos", "Relé " + canal + " · " + rele.getNombre(),
                previo ? "Encendido" : "Apagado", req.encendido() ? "Encendido" : "Apagado");
        commandService.encolarComando("SET_RELE", Map.of("canal", canal, "encendido", req.encendido()));
        return guardado;
    }

    @PatchMapping("/{canal}/nombre")
    public ReleCanal cambiarNombre(@PathVariable Integer canal, @RequestBody NombreReleRequest req) {
        ReleCanal rele = releRepo.findById(canal)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));
        String nuevoNombre = req.nombre() != null ? req.nombre().trim() : "";
        if (nuevoNombre.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "El nombre del equipo no puede estar vacío");
        }
        String previo = rele.getNombre();
        rele.setNombre(nuevoNombre);
        rele.setActualizadoEn(OffsetDateTime.now());
        ReleCanal guardado = releRepo.save(rele);

        auditService.registrar("Control de Equipos", "Nombre Relé " + canal, previo, nuevoNombre);
        return guardado;
    }

    @PatchMapping("/{canal}/modo")
    public ReleCanal cambiarModoCanal(@PathVariable Integer canal, @RequestBody ModoReleRequest req) {
        ReleCanal rele = releRepo.findById(canal)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));
        String previo = rele.getModoOperacion() != null ? rele.getModoOperacion() : "manual";
        String modo = (req != null && "automatico".equalsIgnoreCase(req.modoOperacion())) ? "automatico" : "manual";

        rele.setModoOperacion(modo);
        rele.setEncendido(false);
        rele.setActualizadoEn(OffsetDateTime.now());
        ReleCanal guardado = releRepo.save(rele);

        commandService.encolarComando("SET_MODO_RELES", Map.of("canal", canal, "modo", modo));
        commandService.encolarComando("SET_RELE", Map.of("canal", canal, "encendido", false));
        auditService.registrar("Control de Equipos", "Modo Relé " + canal + " · " + rele.getNombre(),
                previo, modo + " (apagado por cambio de modo)");
        return guardado;
    }

    @PutMapping("/modo")
    public List<ReleCanal> cambiarModo(@RequestBody ModoReleRequest req) {
        String modo = "automatico".equalsIgnoreCase(req.modoOperacion()) ? "automatico" : "manual";
        List<ReleCanal> todos = releRepo.findAllByOrderByCanalAsc();
        todos.forEach(r -> {
            r.setModoOperacion(modo);
            r.setEncendido(false);
            r.setActualizadoEn(OffsetDateTime.now());
            commandService.encolarComando("SET_RELE", Map.of("canal", r.getCanal(), "encendido", false));
        });
        releRepo.saveAll(todos);

        auditService.registrar("Control de Equipos", "Modo de Operación", "Anterior", modo);
        commandService.encolarComando("SET_MODO_RELES", Map.of("modo", modo));
        return releRepo.findAllByOrderByCanalAsc();
    }

    private List<Map<String, Object>> validarCondiciones(
            List<CondicionReglaRequest> lista,
            Set<String> condicionesPermitidas,
            String etiquetaBloque) {
        if (lista == null || lista.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Debe definir al menos una condición para " + etiquetaBloque);
        }
        if (lista.size() > 8) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Máximo 8 condiciones permitidas en " + etiquetaBloque);
        }
        List<Map<String, Object>> resultado = new java.util.ArrayList<>();
        for (int i = 0; i < lista.size(); i++) {
            CondicionReglaRequest item = lista.get(i);
            if (item == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Condición inválida en " + etiquetaBloque);
            }
            String cond = item.condicion() != null ? item.condicion().trim() : "";
            if (!condicionesPermitidas.contains(cond)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Condición no válida en " + etiquetaBloque + ": " + cond);
            }
            boolean esInverso = "inverso_encendido".equals(cond);
            String var = item.variable() != null ? item.variable().trim().toLowerCase() : "";
            if (!esInverso && !VARIABLES_SENSOR.contains(var)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Variable de sensor no válida en " + etiquetaBloque + ": " + var);
            }
            boolean usaValor = cond.endsWith("_valor");
            if (usaValor && (item.umbral() == null || !Double.isFinite(item.umbral()))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Indica un valor numérico válido para " + etiquetaBloque);
            }
            Map<String, Object> mapa = new LinkedHashMap<>();
            if (!esInverso) {
                mapa.put("variable", var);
            }
            mapa.put("condicion", cond);
            if (usaValor) {
                mapa.put("umbral", item.umbral());
            }
            if (i > 0) {
                String con = item.conector() != null ? item.conector().trim().toUpperCase() : "OR";
                if (!"AND".equals(con) && !"OR".equals(con)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "Conector lógico no válido en " + etiquetaBloque + ": " + con);
                }
                mapa.put("conector", con);
            }
            resultado.add(mapa);
        }
        return resultado;
    }

    @PutMapping("/{canal}/regla")
    public ReleCanal actualizarRegla(@PathVariable Integer canal, @RequestBody ReglaAutoRequest req) {
        ReleCanal rele = releRepo.findById(canal)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));

        Map<String, Object> regla = new LinkedHashMap<>();
        String resumenAuditoria;

        boolean esFormatoCompuesto = req != null
                && (req.activa() != null || req.tipo() != null || req.encender() != null || req.apagar() != null);
        if (esFormatoCompuesto) {
            boolean activa = Boolean.TRUE.equals(req.activa());
            if (!activa) {
                regla.put("activa", false);
                regla.put("tipo", "ninguna");
                regla.put("variable", "ninguna");
                regla.put("encender", List.of());
                regla.put("apagar", List.of());
                resumenAuditoria = "Sin regla";
            } else {
                String tipo = req.tipo() != null ? req.tipo().trim().toLowerCase() : "sensores";
                if ("ciclo".equals(tipo)) {
                    int onMin = req.encendidoMin() != null ? req.encendidoMin() : 0;
                    int offMin = req.apagadoMin() != null ? req.apagadoMin() : 0;
                    if (onMin < 1 || onMin > 1440 || offMin < 1 || offMin > 1440) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                "Los tiempos de encendido y apagado deben estar entre 1 y 1440 minutos.");
                    }
                    regla.put("activa", true);
                    regla.put("tipo", "ciclo");
                    regla.put("encendidoMin", onMin);
                    regla.put("apagadoMin", offMin);
                    regla.put("inicioCicloEpochSeg", OffsetDateTime.now().toEpochSecond());
                    resumenAuditoria = "Ciclo: " + onMin + " min ON / " + offMin + " min OFF";
                } else if ("horario".equals(tipo)) {
                    String hIni = req.horaInicio() != null ? req.horaInicio().trim() : "";
                    String hFin = req.horaFin() != null ? req.horaFin().trim() : "";
                    if (!hIni.matches("^([01]\\d|2[0-3]):[0-5]\\d$") || !hFin.matches("^([01]\\d|2[0-3]):[0-5]\\d$")) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                "Las horas de inicio y fin deben tener formato HH:mm (ej. 18:00 y 06:00).");
                    }
                    if (hIni.equals(hFin)) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                "La hora de inicio y la hora de fin no pueden ser iguales.");
                    }
                    regla.put("activa", true);
                    regla.put("tipo", "horario");
                    regla.put("horaInicio", hIni);
                    regla.put("horaFin", hFin);
                    resumenAuditoria = "Horario: " + hIni + " a " + hFin;
                } else {
                    List<Map<String, Object>> encList = validarCondiciones(req.encender(), CONDICIONES_ENCENDIDO, "encender");
                    List<Map<String, Object>> apaList = validarCondiciones(req.apagar(), CONDICIONES_APAGADO, "apagar");
                    regla.put("activa", true);
                    regla.put("tipo", "sensores");
                    regla.put("encender", encList);
                    regla.put("apagar", apaList);
                    if (req.encendidoMin() != null || req.apagadoMin() != null) {
                        int onMin = req.encendidoMin() != null ? req.encendidoMin() : 0;
                        int offMin = req.apagadoMin() != null ? req.apagadoMin() : 0;
                        if (onMin > 0 || offMin > 0) {
                            if (onMin < 1 || onMin > 1440 || offMin < 1 || offMin > 1440) {
                                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                        "Los tiempos de ciclo al encender deben estar entre 1 y 1440 minutos.");
                            }
                            regla.put("encendidoMin", onMin);
                            regla.put("apagadoMin", offMin);
                            regla.put("inicioCicloEpochSeg", OffsetDateTime.now().toEpochSecond());
                            resumenAuditoria = encList.size() + " cond. encender / " + apaList.size()
                                    + " cond. apagar · Ciclo " + onMin + "/" + offMin + " min";
                        } else {
                            resumenAuditoria = encList.size() + " cond. encender / " + apaList.size() + " cond. apagar";
                        }
                    } else {
                        resumenAuditoria = encList.size() + " cond. encender / " + apaList.size() + " cond. apagar";
                    }
                }
            }
        } else {
            String variable = (req != null && req.variable() != null) ? req.variable().trim().toLowerCase() : "ninguna";
            if (!VARIABLES_REGLA.contains(variable)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Variable de sensor no válida: " + variable);
            }

            regla.put("variable", variable);
            if (!"ninguna".equals(variable)) {
                String enc = (req.encenderCuando() != null) ? req.encenderCuando().trim() : "";
                String apa = (req.apagarCuando() != null) ? req.apagarCuando().trim() : "";
                if (!CONDICIONES_ENCENDIDO.contains(enc)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Condición de encendido no válida");
                }
                if (!CONDICIONES_APAGADO.contains(apa)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Condición de apagado no válida");
                }

                boolean usaValorEnc = enc.endsWith("_valor");
                boolean usaValorApa = apa.endsWith("_valor");
                if (usaValorEnc && (req.umbralEncendido() == null || !Double.isFinite(req.umbralEncendido()))) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Indica un valor numérico válido para encender");
                }
                if (usaValorApa && (req.umbralApagado() == null || !Double.isFinite(req.umbralApagado()))) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Indica un valor numérico válido para apagar");
                }

                regla.put("activa", true);
                regla.put("encenderCuando", enc);
                if (usaValorEnc) {
                    regla.put("umbralEncendido", req.umbralEncendido());
                }
                regla.put("apagarCuando", apa);
                if (usaValorApa) {
                    regla.put("umbralApagado", req.umbralApagado());
                }
                resumenAuditoria = variable;
            } else {
                regla.put("activa", false);
                resumenAuditoria = "Sin regla";
            }
        }

        boolean deshabilitadoPrevio = rele.getReglaAuto() != null
                && Boolean.TRUE.equals(rele.getReglaAuto().get("deshabilitadoManual"));
        if (deshabilitadoPrevio && Boolean.TRUE.equals(regla.get("activa"))) {
            regla.put("deshabilitadoManual", true);
        }
        rele.setReglaAuto(regla);
        rele.setActualizadoEn(OffsetDateTime.now());
        releRepo.save(rele);

        auditService.registrar("Control de Equipos", "Regla Automática Relé " + canal,
                "Anterior", resumenAuditoria);

        if ("automatico".equalsIgnoreCase(rele.getModoOperacion()) && !deshabilitadoPrevio) {
            telemetryService.evaluarRelesTemporizados("ESP32_HIDRO_01");
            telemetryService.recalcularModoAutomaticoReles("ESP32_HIDRO_01");
        }
        return releRepo.findById(canal).orElse(rele);
    }

    // Debe coincidir con esGpioSeguroEsp32S3() del firmware: strapping/USB/UART0, flash/PSRAM,
    // LED RGB (48) y pines ocupados por sensores (pH 4, TDS 5, DHT 6, DS18B20 7, nivel 9).
    private static final Set<Integer> GPIOS_RESERVADOS_ESP32_S3 = Set.of(
            0, 3, 4, 5, 6, 7, 9,
            19, 20, 22, 23, 24, 25,
            26, 27, 28, 29, 30, 31, 32,
            33, 34, 35, 36, 37,
            43, 44, 45, 46, 48
    );

    private String validarYNormalizarGpioEsp32S3(Integer canal, String rawPin) {
        if (rawPin == null || rawPin.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Pin GPIO vacío para el canal " + canal);
        }
        String limpio = rawPin.trim().toUpperCase();
        String soloNumero = limpio.startsWith("GPIO") ? limpio.substring(4).trim() : limpio;
        if (!soloNumero.matches("^\\d+$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Formato de pin GPIO inválido para el canal " + canal + ": \"" + rawPin + "\"");
        }
        int gpio = Integer.parseInt(soloNumero);
        if (gpio < 1 || gpio > 48 || GPIOS_RESERVADOS_ESP32_S3.contains(gpio)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "El pin GPIO " + gpio + " está reservado en el ESP32-S3-WROOM-1, lo usa un sensor o está fuera de rango");
        }
        return String.valueOf(gpio);
    }

    @PutMapping("/tecnico")
    public List<ReleCanal> actualizarTecnico(@RequestBody TecnicoRelesRequest req) {
        if (req == null || req.pines() == null || req.pines().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Debe especificar los pines GPIO de los relés.");
        }

        Map<Integer, String> pinesLimpios = new LinkedHashMap<>();
        Set<String> pinesUsados = new HashSet<>();
        for (Map.Entry<Integer, String> entry : req.pines().entrySet()) {
            Integer canal = entry.getKey();
            if (canal == null || canal < 1 || canal > 8) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Canal de relé fuera de rango: " + canal);
            }
            String pinNormalizado = validarYNormalizarGpioEsp32S3(canal, entry.getValue());
            if (!pinesUsados.add(pinNormalizado)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "El pin GPIO \"" + pinNormalizado + "\" está duplicado entre canales.");
            }
            pinesLimpios.put(canal, pinNormalizado);
        }

        String logica = "high".equalsIgnoreCase(req.logicaDisparo()) ? "high" : "low";
        List<ReleCanal> todos = releRepo.findAllByOrderByCanalAsc();
        for (ReleCanal r : todos) {
            r.setLogicaDisparo(logica);
            if (pinesLimpios.containsKey(r.getCanal())) {
                r.setPinGpio(pinesLimpios.get(r.getCanal()));
            }
            r.setActualizadoEn(OffsetDateTime.now());
        }
        List<ReleCanal> guardados = releRepo.saveAll(todos);

        Map<String, Object> cmdParams = new LinkedHashMap<>();
        cmdParams.put("logica", logica);
        cmdParams.put("pines", pinesLimpios);

        auditService.registrar("Control de Equipos", "Configuración de Pines", "Anterior", "Actualizado");
        commandService.encolarComando("CONFIG_RELES_TECNICO", cmdParams);
        return guardados;
    }
}
