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
import java.util.stream.Collectors;

@Service
public class NvidiaAudioBotService {

    private static final String DISPOSITIVO_DEFAULT = "ESP32_HIDRO_01";

    private final DispositivoRepository dispositivoRepo;
    private final SensorEstadoRepository sensorEstadoRepo;
    private final SensorConfiguracionRepository sensorConfigRepo;
    private final TelemetriaLecturaRepository telemetriaRepo;
    private final ReleCanalRepository releRepo;
    private final AlertaRepository alertaRepo;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final String apiUrl;
    private final String apiKey;
    private final String model;

    public NvidiaAudioBotService(
            DispositivoRepository dispositivoRepo,
            SensorEstadoRepository sensorEstadoRepo,
            SensorConfiguracionRepository sensorConfigRepo,
            TelemetriaLecturaRepository telemetriaRepo,
            ReleCanalRepository releRepo,
            AlertaRepository alertaRepo,
            ObjectMapper objectMapper,
            @Value("${axion.nvidia.api-url:https://integrate.api.nvidia.com/v1/chat/completions}") String apiUrl,
            @Value("${axion.nvidia.api-key:}") String apiKey,
            @Value("${axion.nvidia.model:nvidia/nemotron-3.5-lightning-30b-a3b}") String model) {
        this.dispositivoRepo = dispositivoRepo;
        this.sensorEstadoRepo = sensorEstadoRepo;
        this.sensorConfigRepo = sensorConfigRepo;
        this.telemetriaRepo = telemetriaRepo;
        this.releRepo = releRepo;
        this.alertaRepo = alertaRepo;
        this.objectMapper = objectMapper;
        this.apiUrl = apiUrl != null && !apiUrl.isBlank() ? apiUrl.trim() : "https://integrate.api.nvidia.com/v1/chat/completions";
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.model = model != null && !model.isBlank() ? model.trim() : "nvidia/nemotron-3.5-lightning-30b-a3b";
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
                    "Falta configurar NVIDIA_API_KEY en el servidor backend.");
        }

        String contextoBd = construirContextoCompactoBd();
        String systemPrompt = "Eres el asistente de voz de AXIÓN-IOT, un sistema hidropónico con ESP32-S3. "
                + "Responde siempre en español claro y natural para ser escuchado en audio. "
                + "Usa máximo 2 a 4 oraciones cortas, sin markdown, sin asteriscos, sin emojis ni tablas. "
                + "Basa tu respuesta únicamente en los datos reales del sistema:\n" + contextoBd;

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
        messages.add(Map.of("role", "user", "content", texto));

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("model", model);
        payload.put("messages", messages);
        payload.put("temperature", 0.2);
        payload.put("top_p", 0.7);
        payload.put("max_tokens", 180);
        payload.put("stream", false);
        payload.put("chat_template_kwargs", Map.of("enable_thinking", false));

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
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                String detalle = extraerErrorNvidia(resp.body());
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "Error de NVIDIA NIM (HTTP " + resp.statusCode() + ")" + (detalle.isBlank() ? "" : ": " + detalle));
            }

            JsonNode root = objectMapper.readTree(resp.body());
            String respuesta = root.path("choices").path(0).path("message").path("content").asText("").trim();
            if (respuesta.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "NVIDIA NIM devolvió una respuesta vacía.");
            }
            // Limpiar posibles restos de markdown para lectura limpia en voz alta
            respuesta = respuesta.replaceAll("[*_`#]+", "").replaceAll("\\s+", " ").trim();

            int tokensUsados = root.path("usage").path("total_tokens").asInt(0);

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("respuesta", respuesta);
            out.put("modelo", model);
            out.put("tokensUsados", tokensUsados);
            return out;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "No se pudo conectar con la API de NVIDIA NIM.");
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
            String relTxt = reles.stream()
                    .map(r -> r.getNombre() + "(" + (r.isEncendido() ? "ON" : "OFF") + "," + r.getModoOperacion() + ")")
                    .collect(Collectors.joining(", "));
            sb.append("Equipos: ").append(relTxt).append(".\n");
        }

        List<Alerta> alertas = alertaRepo.findTop20ByOrderByCreadaEnDesc().stream()
                .filter(a -> !a.isLeida())
                .limit(3)
                .toList();
        if (alertas.isEmpty()) {
            sb.append("Alertas sin leer: ninguna.");
        } else {
            String alTxt = alertas.stream()
                    .map(a -> a.getNivel() + ": " + a.getTitulo())
                    .collect(Collectors.joining("; "));
            sb.append("Alertas sin leer: ").append(alTxt).append(".");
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

    private String extraerErrorNvidia(String body) {
        if (body == null || body.isBlank()) return "";
        try {
            JsonNode n = objectMapper.readTree(body);
            if (n.has("detail")) return n.get("detail").asText();
            if (n.has("error") && n.get("error").has("message")) return n.get("error").get("message").asText();
            if (n.has("message")) return n.get("message").asText();
        } catch (Exception ignored) {}
        return "";
    }
}
