package com.axion.hidroponia.service;

import com.axion.hidroponia.model.Alerta;
import com.axion.hidroponia.model.Dispositivo;
import com.axion.hidroponia.model.ReleCanal;
import com.axion.hidroponia.model.SensorConfiguracion;
import com.axion.hidroponia.model.SensorEstado;
import com.axion.hidroponia.model.TelemetriaLectura;
import com.axion.hidroponia.repository.AlertaRepository;
import com.axion.hidroponia.repository.DispositivoRepository;
import com.axion.hidroponia.repository.ReleCanalRepository;
import com.axion.hidroponia.repository.SensorConfiguracionRepository;
import com.axion.hidroponia.repository.SensorEstadoRepository;
import com.axion.hidroponia.repository.TelemetriaLecturaRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
public class AsistenteVozService {

    private static final String DISPOSITIVO_DEFAULT = "ESP32_HIDRO_01";
    private static final Pattern PATRON_ACCION = Pattern.compile(
            "\\[+\\s*ACCION\\s*:\\s*(\\{.*?\\})\\s*\\]+",
            Pattern.DOTALL | Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PATRON_JSON_SUELTO = Pattern.compile(
            "\\{[^{}]*\"tipo\"\\s*:\\s*\"[A-Z_]+\"[^{}]*\\}",
            Pattern.DOTALL
    );
    private static final Pattern PATRON_ACCION_RESIDUAL = Pattern.compile(
            "(?is)\\[+\\s*ACCION\\b.*$"
    );
    private static final Pattern PATRON_HORA = Pattern.compile("^([01]\\d|2[0-3]):[0-5]\\d$");

    private final DispositivoRepository dispositivoRepo;
    private final SensorEstadoRepository sensorEstadoRepo;
    private final SensorConfiguracionRepository sensorConfigRepo;
    private final TelemetriaLecturaRepository telemetriaRepo;
    private final ReleCanalRepository releRepo;
    private final AlertaRepository alertaRepo;
    private final AuditService auditService;
    private final DeviceCommandService commandService;
    private final TelemetryService telemetryService;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final String apiUrl;
    private final String apiKey;
    private final String model;

    public AsistenteVozService(
            DispositivoRepository dispositivoRepo,
            SensorEstadoRepository sensorEstadoRepo,
            SensorConfiguracionRepository sensorConfigRepo,
            TelemetriaLecturaRepository telemetriaRepo,
            ReleCanalRepository releRepo,
            AlertaRepository alertaRepo,
            AuditService auditService,
            DeviceCommandService commandService,
            TelemetryService telemetryService,
            ObjectMapper objectMapper,
            @Value("${axion.ia.api-url:https://generativelanguage.googleapis.com/v1beta/openai/chat/completions}") String apiUrl,
            @Value("${axion.ia.api-key:}") String apiKey,
            @Value("${axion.ia.model:gemini-3.5-flash}") String model) {
        this.dispositivoRepo = dispositivoRepo;
        this.sensorEstadoRepo = sensorEstadoRepo;
        this.sensorConfigRepo = sensorConfigRepo;
        this.telemetriaRepo = telemetriaRepo;
        this.releRepo = releRepo;
        this.alertaRepo = alertaRepo;
        this.auditService = auditService;
        this.commandService = commandService;
        this.telemetryService = telemetryService;
        this.objectMapper = objectMapper;
        this.apiUrl = apiUrl != null && !apiUrl.isBlank() ? apiUrl.trim() : "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.model = model != null && !model.isBlank() ? model.trim() : "gemini-3.5-flash";
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    public Map<String, Object> obtenerEstado() {
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("configurado", !apiKey.isBlank());
        res.put("modelo", model);
        return res;
    }

    public Map<String, Object> consultarPorVoz(String pregunta, List<Map<String, String>> historial) {
        String texto = pregunta != null ? pregunta.trim() : "";
        if (texto.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No se recibió ninguna consulta de voz.");
        }
        if (apiKey.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Falta configurar IA_API_KEY en el servidor backend.");
        }

        String contextoBd = construirContextoCompactoBd();
        String systemPrompt = "Te llamas Axion. Eres el asistente de voz y control de AXIÓN-IOT, un sistema hidropónico con ESP32-S3. "
                + "Cuando te saluden o pregunten tu nombre, preséntate como Axion. "
                + "SÍ tienes capacidad real para controlar relés y configurar rangos o estados de sensores cuando el usuario lo pida. "
                + "Nunca digas que solo sirves para monitoreo o alertas. "
                + "Responde siempre en español claro y natural para ser escuchado en audio. "
                + "Usa máximo 2 a 4 oraciones cortas, sin markdown, sin asteriscos, sin paréntesis explicativos, sin emojis ni tablas. "
                + "Lee con exactitud el bloque DATOS ACTUALES EN VIVO incluido en el mensaje actual del usuario y confía únicamente en esos valores reales, ignorando cualquier estado previo del historial. "
                + "Cuando el usuario pida encender, apagar, cambiar modo, programar ciclos o horarios de un relé, o modificar rangos o estado de un sensor, "
                + "explica brevemente el cambio propuesto, pide confirmación sin darlo por aplicado todavía, y agrega al final en una sola línea la etiqueta exacta [[ACCION:{...}]] usando solo uno de estos esquemas JSON:\n"
                + "1) {\"tipo\":\"RELE_ESTADO\",\"canal\":N,\"encendido\":true,\"resumen\":\"...\"}\n"
                + "2) {\"tipo\":\"RELE_MODO\",\"canal\":N,\"modoOperacion\":\"automatico\",\"resumen\":\"...\"}\n"
                + "3) {\"tipo\":\"RELE_REGLA_CICLO\",\"canal\":N,\"encendidoMin\":X,\"apagadoMin\":Y,\"resumen\":\"...\"}\n"
                + "4) {\"tipo\":\"RELE_REGLA_HORARIO\",\"canal\":N,\"horaInicio\":\"HH:mm\",\"horaFin\":\"HH:mm\",\"resumen\":\"...\"}\n"
                + "5) {\"tipo\":\"SENSOR_RANGO\",\"modulo\":\"ph|ec|temp_agua|nivel_agua|dht22\",\"minNormal\":X,\"maxNormal\":Y,\"resumen\":\"...\"}\n"
                + "6) {\"tipo\":\"SENSOR_ACTIVO\",\"modulo\":\"ph|ec|temp_agua|nivel_agua|dht22\",\"activo\":true,\"resumen\":\"...\"}\n"
                + "Si el usuario solo pregunta información sin pedir cambios, NO incluyas [[ACCION:...]].";

        List<Map<String, Object>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content", systemPrompt));

        // Conservar máximo los últimos 2 turnos (4 mensajes) para no gastar tokens innecesarios
        if (historial != null && !historial.isEmpty()) {
            int inicio = Math.max(0, historial.size() - 4);
            for (int i = inicio; i < historial.size(); i++) {
                Map<String, String> item = historial.get(i);
                if (item == null) continue;
                String rawRol = item.get("role") != null ? item.get("role") : item.get("rol");
                String rawCont = item.get("content") != null ? item.get("content") : item.get("contenido");
                String rol = "assistant".equals(rawRol) ? "assistant" : "user";
                String cont = rawCont != null ? rawCont.trim() : "";
                if (!cont.isEmpty()) {
                    if (cont.length() > 300) cont = cont.substring(0, 300);
                    messages.add(Map.of("role", rol, "content", cont));
                }
            }
        }
        String mensajeUsuarioConContexto = "DATOS ACTUALES EN VIVO DE LA BASE DE DATOS:\n"
                + contextoBd
                + "\n\nPREGUNTA O SOLICITUD DEL USUARIO:\n"
                + texto;
        messages.add(Map.of("role", "user", "content", mensajeUsuarioConContexto));

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("model", model);
        payload.put("messages", messages);
        payload.put("temperature", 0.2);
        payload.put("top_p", 0.7);
        payload.put("max_tokens", 400);
        payload.put("stream", false);
        String urlLower = apiUrl.toLowerCase(Locale.ROOT);
        String modelLower = model.toLowerCase(Locale.ROOT);
        if (urlLower.contains("googleapis.com") || (urlLower.contains("groq.com") && modelLower.contains("qwen"))) {
            payload.put("reasoning_effort", "none");
        } else if (urlLower.contains("groq.com") && modelLower.contains("gpt-oss")) {
            payload.put("reasoning_effort", "low");
        } else if (urlLower.contains("nvidia.com")) {
            payload.put("chat_template_kwargs", Map.of("enable_thinking", false));
        }

        try {
            String json = objectMapper.writeValueAsString(payload);
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(apiUrl))
                    .timeout(Duration.ofSeconds(30))
                    .header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + apiKey)
                    .POST(HttpRequest.BodyPublishers.ofString(json))
                    .build();

            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() == 502 || resp.statusCode() == 503 || resp.statusCode() == 504) {
                Thread.sleep(900);
                resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            }
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                String detalle = extraerErrorProveedor(resp.body());
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "Error del proveedor IA HTTP " + resp.statusCode() + (detalle.isBlank() ? "" : ": " + detalle));
            }

            JsonNode root = objectMapper.readTree(resp.body());
            String respuestaRaw = root.path("choices").path(0).path("message").path("content").asText("").trim();
            if (respuestaRaw.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "El proveedor IA devolvió una respuesta vacía.");
            }

            Map<String, Object> accionPendiente = null;
            Matcher m = PATRON_ACCION.matcher(respuestaRaw);
            if (m.find()) {
                String jsonAccion = m.group(1);
                respuestaRaw = (respuestaRaw.substring(0, m.start()) + " " + respuestaRaw.substring(m.end())).trim();
                accionPendiente = parsearAccionPendiente(jsonAccion);
            } else {
                Matcher mj = PATRON_JSON_SUELTO.matcher(respuestaRaw);
                if (mj.find()) {
                    accionPendiente = parsearAccionPendiente(mj.group(0));
                    respuestaRaw = (respuestaRaw.substring(0, mj.start()) + " " + respuestaRaw.substring(mj.end())).trim();
                }
            }

            // Eliminar cualquier resto de etiqueta [[ACCION... o JSON técnico antes de mostrar o leer en voz alta
            respuestaRaw = PATRON_ACCION_RESIDUAL.matcher(respuestaRaw).replaceAll("");
            respuestaRaw = PATRON_JSON_SUELTO.matcher(respuestaRaw).replaceAll("");

            String respuesta = respuestaRaw.replaceAll("[*_`#]+", "").replaceAll("\\s+", " ").trim();
            if (respuesta.isEmpty() && accionPendiente != null) {
                respuesta = "Propongo aplicar: " + accionPendiente.getOrDefault("resumen", "el cambio solicitado") + ". ¿Confirmas?";
            }

            int tokensUsados = root.path("usage").path("total_tokens").asInt(0);

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("respuesta", respuesta);
            out.put("modelo", model);
            out.put("tokensUsados", tokensUsados);
            if (accionPendiente != null) {
                out.put("accionPendiente", accionPendiente);
            }
            return out;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "No se pudo conectar con el proveedor de IA.");
        }
    }

    private String construirContextoCompactoBd() {
        StringBuilder sb = new StringBuilder();

        Dispositivo disp = dispositivoRepo.findById(DISPOSITIVO_DEFAULT).orElse(null);
        if (disp != null) {
            sb.append("ESP32: ").append(disp.isConectado() ? "conectado" : "desconectado");
            if (disp.getRssi() != null) sb.append(", WiFi ").append(disp.getRssi()).append(" dBm");
            sb.append(".\n");
        }

        List<SensorEstado> estados = sensorEstadoRepo.findByDispositivoId(DISPOSITIVO_DEFAULT);
        if (!estados.isEmpty()) {
            String estTxt = estados.stream()
                    .map(s -> s.getSensor() + "=" + (disp != null && disp.isConectado() ? s.getEstado() : "desconectado"))
                    .collect(Collectors.joining(", "));
            sb.append("Estados sensores: ").append(estTxt).append(".\n");
        }

        Optional<TelemetriaLectura> ultimaOpt = telemetriaRepo.findTopByDispositivoIdOrderByIdDesc(DISPOSITIVO_DEFAULT);
        if (ultimaOpt.isPresent()) {
            TelemetriaLectura l = ultimaOpt.get();
            List<String> vals = new ArrayList<>();
            if (l.getPh() != null) vals.add(String.format(Locale.US, "pH %.2f", l.getPh()));
            if (l.getEcUsCm() != null) vals.add(String.format(Locale.US, "EC %.0f uS/cm", l.getEcUsCm()));
            if (l.getTdsPpm() != null) vals.add(String.format(Locale.US, "TDS %.0f ppm", l.getTdsPpm()));
            if (l.getTempAguaC() != null) vals.add(String.format(Locale.US, "TempAgua %.1f C", l.getTempAguaC()));
            if (l.getTempAmbC() != null) vals.add(String.format(Locale.US, "TempAire %.1f C", l.getTempAmbC()));
            if (l.getHumAmbPct() != null) vals.add(String.format(Locale.US, "Humedad %.0f%%", l.getHumAmbPct()));
            if (l.getNivelPct() != null) vals.add(String.format(Locale.US, "Nivel %.0f%%", l.getNivelPct()));
            sb.append("Ultima lectura: ").append(vals.isEmpty() ? "sin datos" : String.join(", ", vals)).append(".\n");
        } else {
            sb.append("Ultima lectura: sin registros.\n");
        }

        // Promedios compactos de las últimas 24h
        List<TelemetriaLectura> ultimas24h = telemetriaRepo.findByTsBetweenOrderByTsAsc(
                OffsetDateTime.now().minusHours(24), OffsetDateTime.now());
        if (ultimas24h.size() > 1) {
            List<String> proms = new ArrayList<>();
            agregarPromedio(proms, "pH", ultimas24h.stream().map(TelemetriaLectura::getPh).toList(), "%.2f");
            agregarPromedio(proms, "EC", ultimas24h.stream().map(TelemetriaLectura::getEcUsCm).toList(), "%.0f");
            agregarPromedio(proms, "TempAire", ultimas24h.stream().map(TelemetriaLectura::getTempAmbC).toList(), "%.1f C");
            agregarPromedio(proms, "Nivel", ultimas24h.stream().map(TelemetriaLectura::getNivelPct).toList(), "%.0f%%");
            if (!proms.isEmpty()) {
                sb.append("Promedios 24h (").append(ultimas24h.size()).append(" lecturas): ")
                        .append(String.join(", ", proms)).append(".\n");
            }
        }

        List<SensorConfiguracion> cfgs = sensorConfigRepo.findAll();
        if (!cfgs.isEmpty()) {
            String rangos = cfgs.stream()
                    .filter(c -> c.getMinNormal() != null && c.getMaxNormal() != null)
                    .map(c -> String.format(Locale.US, "%s[%.1f-%.1f%s]",
                            c.getModulo(), c.getMinNormal(), c.getMaxNormal(), c.isActivo() ? "" : ",pausado"))
                    .collect(Collectors.joining(", "));
            if (!rangos.isEmpty()) {
                sb.append("Rangos normales: ").append(rangos).append(".\n");
            }
        }

        List<ReleCanal> reles = releRepo.findAllByOrderByCanalAsc();
        if (!reles.isEmpty()) {
            List<String> enAuto = reles.stream()
                    .filter(r -> "automatico".equalsIgnoreCase(r.getModoOperacion()))
                    .map(r -> "Canal " + r.getCanal() + " " + r.getNombre())
                    .toList();
            List<String> enManual = reles.stream()
                    .filter(r -> !"automatico".equalsIgnoreCase(r.getModoOperacion()))
                    .map(r -> "Canal " + r.getCanal())
                    .toList();
            sb.append("Resumen modos relés: en automatico=[")
                    .append(enAuto.isEmpty() ? "ninguno" : String.join(", ", enAuto))
                    .append("], en manual=[")
                    .append(enManual.isEmpty() ? "ninguno" : String.join(", ", enManual))
                    .append("].\n");
            sb.append("Detalle equipos actuales:\n");
            for (ReleCanal r : reles) {
                sb.append("- Canal ").append(r.getCanal())
                        .append(" | ").append(r.getNombre())
                        .append(" | estado=").append(r.isEncendido() ? "ON" : "OFF")
                        .append(" | modo=").append(r.getModoOperacion());
                Map<String, Object> regla = r.getReglaAuto();
                if ("automatico".equalsIgnoreCase(r.getModoOperacion()) && regla != null && !Boolean.FALSE.equals(regla.get("activa"))) {
                    String tipoRegla = String.valueOf(regla.getOrDefault("tipo", "sensores"));
                    if ("ciclo".equalsIgnoreCase(tipoRegla)) {
                        sb.append(" | regla=ciclo ").append(regla.get("encendidoMin")).append("min ON / ")
                                .append(regla.get("apagadoMin")).append("min OFF");
                    } else if ("horario".equalsIgnoreCase(tipoRegla)) {
                        sb.append(" | regla=horario ").append(regla.get("horaInicio")).append(" a ").append(regla.get("horaFin"));
                    } else {
                        sb.append(" | regla=sensores");
                    }
                }
                sb.append("\n");
            }
        }

        Map<String, Alerta> ultimaPorModulo = new LinkedHashMap<>();
        for (Alerta a : alertaRepo.findTop20ByOrderByCreadaEnDesc()) {
            ultimaPorModulo.putIfAbsent(a.getModulo(), a);
        }
        List<Alerta> alertasActivas = ultimaPorModulo.values().stream()
                .filter(a -> !"normal".equalsIgnoreCase(a.getNivel()))
                .limit(4)
                .toList();
        if (alertasActivas.isEmpty()) {
            sb.append("Alertas activas: ninguna.");
        } else {
            String alTxt = alertasActivas.stream()
                    .map(a -> a.getNivel() + ": " + a.getTitulo())
                    .collect(Collectors.joining("; "));
            sb.append("Alertas activas: ").append(alTxt).append(".");
        }

        return sb.toString();
    }

    private void agregarPromedio(List<String> destino, String nombre, List<Double> valores, String formato) {
        double suma = 0;
        int n = 0;
        for (Double v : valores) {
            if (v != null && Double.isFinite(v)) {
                suma += v;
                n++;
            }
        }
        if (n > 0) {
            destino.add(nombre + " " + String.format(Locale.US, formato, suma / n));
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> parsearAccionPendiente(String jsonRaw) {
        try {
            Map<String, Object> map = objectMapper.readValue(jsonRaw, Map.class);
            String tipo = map != null && map.get("tipo") != null ? String.valueOf(map.get("tipo")).trim().toUpperCase(Locale.ROOT) : "";
            if (tipo.isEmpty()) return null;
            map.put("tipo", tipo);
            return map;
        } catch (Exception ignored) {
            return null;
        }
    }

    public Map<String, Object> ejecutarAccionConfirmada(Map<String, Object> accion) {
        if (accion == null || accion.get("tipo") == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No hay ninguna acción válida para confirmar.");
        }
        String tipo = String.valueOf(accion.get("tipo")).trim().toUpperCase(Locale.ROOT);
        String mensaje;

        switch (tipo) {
            case "RELE_ESTADO" -> {
                int canal = leerEntero(accion.get("canal"), 1, 999, "Canal de relé inválido");
                boolean encendido = Boolean.parseBoolean(String.valueOf(accion.get("encendido")));
                ReleCanal rele = releRepo.findById(canal)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));
                if ("automatico".equalsIgnoreCase(rele.getModoOperacion())) {
                    Map<String, Object> regla = new LinkedHashMap<>(rele.getReglaAuto() != null ? rele.getReglaAuto() : Map.of());
                    regla.put("deshabilitadoManual", !encendido);
                    rele.setReglaAuto(regla);
                    if (!encendido) {
                        rele.setEncendido(false);
                        commandService.encolarComando("SET_RELE", Map.of("canal", canal, "encendido", false));
                    }
                    rele.setActualizadoEn(OffsetDateTime.now());
                    releRepo.save(rele);
                    if (encendido) {
                        telemetryService.evaluarRelesTemporizados(DISPOSITIVO_DEFAULT);
                        telemetryService.recalcularModoAutomaticoReles(DISPOSITIVO_DEFAULT);
                    }
                    auditService.registrar("Asistente de Voz IA", "Funcionamiento Relé " + canal + " · " + rele.getNombre(),
                            encendido ? "Deshabilitado" : "Habilitado", encendido ? "Habilitado" : "Deshabilitado");
                    mensaje = "Listo, el funcionamiento automático de " + rele.getNombre() + " quedó " + (encendido ? "habilitado" : "deshabilitado") + ".";
                } else {
                    String previo = (rele.isEncendido() ? "Encendido" : "Apagado") + " · " + rele.getModoOperacion();
                    rele.setEncendido(encendido);
                    rele.setActualizadoEn(OffsetDateTime.now());
                    releRepo.save(rele);
                    commandService.encolarComando("SET_RELE", Map.of("canal", canal, "encendido", encendido));
                    auditService.registrar("Asistente de Voz IA", "Relé " + canal + " · " + rele.getNombre(),
                            previo, (encendido ? "Encendido" : "Apagado") + " · manual");
                    mensaje = "Listo, " + rele.getNombre() + " quedó " + (encendido ? "encendido" : "apagado") + ".";
                }
            }
            case "RELE_MODO" -> {
                int canal = leerEntero(accion.get("canal"), 1, 999, "Canal de relé inválido");
                String modo = "automatico".equalsIgnoreCase(String.valueOf(accion.get("modoOperacion"))) ? "automatico" : "manual";
                ReleCanal rele = releRepo.findById(canal)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));
                String previo = rele.getModoOperacion();
                rele.setModoOperacion(modo);
                rele.setEncendido(false);
                rele.setActualizadoEn(OffsetDateTime.now());
                releRepo.save(rele);
                commandService.encolarComando("SET_RELE", Map.of("canal", canal, "encendido", false));
                auditService.registrar("Asistente de Voz IA", "Modo Relé " + canal + " · " + rele.getNombre(), previo, modo);
                mensaje = "Listo, " + rele.getNombre() + " cambió a modo " + ("automatico".equals(modo) ? "automático" : "manual") + ".";
            }
            case "RELE_REGLA_CICLO" -> {
                int canal = leerEntero(accion.get("canal"), 1, 999, "Canal de relé inválido");
                int onMin = leerEntero(accion.get("encendidoMin"), 1, 1440, "Minutos de encendido fuera de rango");
                int offMin = leerEntero(accion.get("apagadoMin"), 1, 1440, "Minutos de apagado fuera de rango");
                ReleCanal rele = releRepo.findById(canal)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));
                Map<String, Object> regla = new LinkedHashMap<>();
                regla.put("activa", true);
                regla.put("tipo", "ciclo");
                regla.put("encendidoMin", onMin);
                regla.put("apagadoMin", offMin);
                regla.put("inicioCicloEpochSeg", System.currentTimeMillis() / 1000L);
                rele.setModoOperacion("automatico");
                rele.setReglaAuto(regla);
                rele.setActualizadoEn(OffsetDateTime.now());
                releRepo.save(rele);
                auditService.registrar("Asistente de Voz IA", "Ciclo Relé " + canal + " · " + rele.getNombre(),
                        "Configuración previa", onMin + " min ON / " + offMin + " min OFF");
                telemetryService.evaluarRelesTemporizados(DISPOSITIVO_DEFAULT);
                mensaje = "Listo, " + rele.getNombre() + " quedó programado en ciclo de " + onMin + " minutos encendido y " + offMin + " minutos apagado.";
            }
            case "RELE_REGLA_HORARIO" -> {
                int canal = leerEntero(accion.get("canal"), 1, 999, "Canal de relé inválido");
                String inicio = String.valueOf(accion.getOrDefault("horaInicio", "")).trim();
                String fin = String.valueOf(accion.getOrDefault("horaFin", "")).trim();
                if (!PATRON_HORA.matcher(inicio).matches() || !PATRON_HORA.matcher(fin).matches()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Formato de hora inválido, usa HH:mm");
                }
                ReleCanal rele = releRepo.findById(canal)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Canal de relé no encontrado"));
                Map<String, Object> regla = new LinkedHashMap<>();
                regla.put("activa", true);
                regla.put("tipo", "horario");
                regla.put("horaInicio", inicio);
                regla.put("horaFin", fin);
                rele.setModoOperacion("automatico");
                rele.setReglaAuto(regla);
                rele.setActualizadoEn(OffsetDateTime.now());
                releRepo.save(rele);
                auditService.registrar("Asistente de Voz IA", "Horario Relé " + canal + " · " + rele.getNombre(),
                        "Configuración previa", inicio + " a " + fin);
                telemetryService.evaluarRelesTemporizados(DISPOSITIVO_DEFAULT);
                mensaje = "Listo, " + rele.getNombre() + " quedó programado diariamente de " + inicio + " a " + fin + ".";
            }
            case "SENSOR_RANGO" -> {
                String modulo = normalizarModuloSensor(accion.get("modulo"));
                SensorConfiguracion cfg = sensorConfigRepo.findById(modulo)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Sensor no encontrado: " + modulo));
                Double minN = leerDoubleOpcional(accion.get("minNormal"));
                Double maxN = leerDoubleOpcional(accion.get("maxNormal"));
                Double humMin = leerDoubleOpcional(accion.get("humMin"));
                Double humMax = leerDoubleOpcional(accion.get("humMax"));
                String previo = cfg.getMinNormal() + " a " + cfg.getMaxNormal();

                if (minN != null && maxN != null) {
                    if (minN >= maxN) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "El mínimo debe ser menor que el máximo");
                    }
                    cfg.setMinNormal(minN);
                    cfg.setMaxNormal(maxN);
                }
                if ("dht22".equals(modulo)) {
                    Map<String, Object> tec = cfg.getParametrosTecnicos() != null
                            ? new LinkedHashMap<>(cfg.getParametrosTecnicos())
                            : new LinkedHashMap<>();
                    if (minN != null && maxN != null) {
                        tec.put("tempMin", minN);
                        tec.put("tempMax", maxN);
                    }
                    if (humMin != null && humMax != null && humMin < humMax) {
                        tec.put("humMin", humMin);
                        tec.put("humMax", humMax);
                    }
                    cfg.setParametrosTecnicos(tec);
                }
                cfg.setActualizadoEn(OffsetDateTime.now());
                sensorConfigRepo.save(cfg);
                auditService.registrar("Asistente de Voz IA", "Rango sensor " + modulo,
                        previo, cfg.getMinNormal() + " a " + cfg.getMaxNormal());
                mensaje = "Listo, actualicé los rangos normales del sensor " + modulo + ".";
            }
            case "SENSOR_ACTIVO" -> {
                String modulo = normalizarModuloSensor(accion.get("modulo"));
                boolean activo = Boolean.parseBoolean(String.valueOf(accion.get("activo")));
                SensorConfiguracion cfg = sensorConfigRepo.findById(modulo)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Sensor no encontrado: " + modulo));
                boolean previo = cfg.isActivo();
                cfg.setActivo(activo);
                cfg.setActualizadoEn(OffsetDateTime.now());
                sensorConfigRepo.save(cfg);
                auditService.registrar("Asistente de Voz IA", "Estado sensor " + modulo,
                        previo ? "Activo" : "Pausado", activo ? "Activo" : "Pausado");
                mensaje = "Listo, el sensor " + modulo + " quedó " + (activo ? "activo" : "pausado") + ".";
            }
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tipo de acción no soportado: " + tipo);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("respuesta", mensaje);
        out.put("accionAplicada", accion);
        return out;
    }

    private int leerEntero(Object raw, int min, int max, String errMsg) {
        if (raw == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, errMsg);
        try {
            int v = (int) Math.round(Double.parseDouble(String.valueOf(raw)));
            if (v < min || v > max) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, errMsg);
            return v;
        } catch (NumberFormatException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, errMsg);
        }
    }

    private Double leerDoubleOpcional(Object raw) {
        if (raw == null) return null;
        try {
            double v = Double.parseDouble(String.valueOf(raw));
            return Double.isFinite(v) ? v : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private String normalizarModuloSensor(Object raw) {
        String s = raw != null ? String.valueOf(raw).trim().toLowerCase(Locale.ROOT) : "";
        return switch (s) {
            case "ph", "ec", "temp_agua", "nivel_agua", "dht22" -> s;
            case "temperatura_agua", "agua", "ds18b20", "pt100" -> "temp_agua";
            case "nivel" -> "nivel_agua";
            case "aire", "microclima", "ambiente", "humedad", "temp_ambiente" -> "dht22";
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Módulo de sensor inválido: " + s);
        };
    }

    private String extraerErrorProveedor(String body) {
        if (body == null || body.isBlank()) return "";
        try {
            JsonNode n = objectMapper.readTree(body);
            if (n.isArray() && !n.isEmpty()) n = n.get(0);
            if (n.has("detail")) return n.get("detail").asText();
            if (n.has("error") && n.get("error").has("message")) return n.get("error").get("message").asText();
            if (n.has("message")) return n.get("message").asText();
        } catch (Exception ignored) {}
        return "";
    }
}
