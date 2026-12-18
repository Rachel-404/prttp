package com.axion.hidroponia.controller;

import com.axion.hidroponia.config.JwtService;
import com.axion.hidroponia.model.AdminCuenta;
import com.axion.hidroponia.model.AuditoriaCambio;
import com.axion.hidroponia.model.SensorConfiguracion;
import com.axion.hidroponia.model.SistemaPreferencias;
import com.axion.hidroponia.repository.AdminCuentaRepository;
import com.axion.hidroponia.repository.AlertaRepository;
import com.axion.hidroponia.repository.AuditoriaCambioRepository;
import com.axion.hidroponia.repository.SensorConfiguracionRepository;
import com.axion.hidroponia.repository.SistemaPreferenciasRepository;
import org.springframework.transaction.annotation.Transactional;
import com.axion.hidroponia.service.AuditService;
import com.axion.hidroponia.service.EmailAlertService;
import com.axion.hidroponia.service.ReporteExportService;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1")
public class ConfiguracionController {

    private final AdminCuentaRepository adminRepo;
    private final SistemaPreferenciasRepository prefsRepo;
    private final AuditoriaCambioRepository auditoriaRepo;
    private final SensorConfiguracionRepository sensorRepo;
    private final AlertaRepository alertaRepo;
    private final PasswordEncoder passwordEncoder;
    private final AuditService auditService;
    private final JwtService jwtService;
    private final EmailAlertService emailAlertService;
    private final ReporteExportService reporteExportService;

    public ConfiguracionController(
            AdminCuentaRepository adminRepo,
            SistemaPreferenciasRepository prefsRepo,
            AuditoriaCambioRepository auditoriaRepo,
            SensorConfiguracionRepository sensorRepo,
            AlertaRepository alertaRepo,
            PasswordEncoder passwordEncoder,
            AuditService auditService,
            JwtService jwtService,
            EmailAlertService emailAlertService,
            ReporteExportService reporteExportService) {
        this.adminRepo = adminRepo;
        this.prefsRepo = prefsRepo;
        this.auditoriaRepo = auditoriaRepo;
        this.sensorRepo = sensorRepo;
        this.alertaRepo = alertaRepo;
        this.passwordEncoder = passwordEncoder;
        this.auditService = auditService;
        this.jwtService = jwtService;
        this.emailAlertService = emailAlertService;
        this.reporteExportService = reporteExportService;
    }

    public record CuentaRequest(
            String nombreVisible,
            String correoAlertas,
            Integer expiracionMinutos,
            String passwordActual,
            String passwordNueva) {}

    @GetMapping("/configuracion/cuenta")
    public Map<String, Object> obtenerCuenta() {
        AdminCuenta admin = adminRepo.findById(1)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Cuenta no encontrada"));
        return Map.of(
                "correo", admin.getCorreo(),
                "nombreVisible", admin.getNombreVisible(),
                "expiracionMinutos", admin.getExpiracionMinutos(),
                "actualizadoEn", admin.getActualizadoEn().toString()
        );
    }

    @PutMapping("/configuracion/cuenta")
    public Map<String, Object> actualizarCuenta(@RequestBody CuentaRequest req) {
        AdminCuenta admin = adminRepo.findById(1)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Cuenta no encontrada"));

        if (req.passwordActual() == null || !passwordEncoder.matches(req.passwordActual(), admin.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "La contraseña actual es incorrecta");
        }

        if (req.nombreVisible() != null && !req.nombreVisible().isBlank()) {
            admin.setNombreVisible(req.nombreVisible().trim());
        }
        if (req.correoAlertas() != null && !req.correoAlertas().isBlank()) {
            admin.setCorreo(req.correoAlertas().trim().toLowerCase());
        }
        if (req.expiracionMinutos() != null && req.expiracionMinutos() >= 1 && req.expiracionMinutos() <= 1440) {
            admin.setExpiracionMinutos(req.expiracionMinutos());
        }

        boolean cambioPass = false;
        if (req.passwordNueva() != null && !req.passwordNueva().isBlank()) {
            if (req.passwordNueva().trim().length() < 6) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "La nueva contraseña debe tener al menos 6 caracteres");
            }
            admin.setPasswordHash(passwordEncoder.encode(req.passwordNueva().trim()));
            admin.setTokenVersion(admin.getTokenVersion() + 1);
            cambioPass = true;
        }

        admin.setActualizadoEn(OffsetDateTime.now());
        adminRepo.save(admin);

        auditService.registrar("Cuenta Administrativa", cambioPass ? "Perfil y Contraseña" : "Perfil y Sesión",
                "Anterior", admin.getExpiracionMinutos() + " min");
        String nuevoJwt = jwtService.generarToken(admin.getCorreo(), admin.getTokenVersion());
        return Map.of("mensaje", "Cuenta administrativa actualizada correctamente.", "token", nuevoJwt);
    }

    @PostMapping("/configuracion/probar-correo")
    public Map<String, Object> probarCorreoAlertas() {
        String destino = emailAlertService.enviarCorreoPrueba();
        return Map.of(
                "ok", true,
                "destino", destino,
                "mensaje", "Correo de prueba enviado a " + destino
        );
    }

    public static final int MAX_CORREOS_EXTRA = 9;
    public static final int INTERVALO_MIN = 15;
    public static final int INTERVALO_MAX = 1440;

    public record NotificacionesRequest(Object correosExtra, Integer intervaloMin) {}
    public record ReglaAlertaSensorItem(
            String modulo,
            Boolean activas,
            Boolean enviarCorreo,
            Boolean soloCriticas,
            Double margenAdvertenciaPct) {}
    public record ReglasAlertasSensoresRequest(List<ReglaAlertaSensorItem> sensores) {}

    private static final List<String> ORDEN_SENSORES_ALERTA = List.of("ph", "ec", "temp_agua", "nivel_agua", "dht22");

    private List<Map<String, Object>> listarReglasAlertasSensores() {
        Map<String, SensorConfiguracion> mapa = new LinkedHashMap<>();
        for (SensorConfiguracion s : sensorRepo.findAll()) {
            mapa.put(s.getModulo(), s);
        }
        List<Map<String, Object>> salida = new ArrayList<>();
        for (String mod : ORDEN_SENSORES_ALERTA) {
            SensorConfiguracion cfg = mapa.get(mod);
            if (cfg == null) continue;
            Map<String, Object> pt = cfg.getParametrosTecnicos() != null ? cfg.getParametrosTecnicos() : Map.of();
            Map<?, ?> ac = pt.get("alertasConfig") instanceof Map<?, ?> m ? m : Map.of();
            boolean activas = ac.get("activas") instanceof Boolean b ? b : true;
            boolean enviarCorreo = ac.get("enviarCorreo") instanceof Boolean b ? b : true;
            boolean soloCriticas = ac.get("soloCriticas") instanceof Boolean b ? b : false;
            double margen = ac.get("margenAdvertenciaPct") instanceof Number n ? n.doubleValue() : 5.0;

            Map<String, Object> fila = new LinkedHashMap<>();
            fila.put("modulo", cfg.getModulo());
            fila.put("nombre", cfg.getNombre());
            fila.put("minNormal", cfg.getMinNormal());
            fila.put("maxNormal", cfg.getMaxNormal());
            fila.put("activas", activas);
            fila.put("enviarCorreo", enviarCorreo);
            fila.put("soloCriticas", soloCriticas);
            fila.put("margenAdvertenciaPct", margen);
            salida.add(fila);
        }
        return salida;
    }

    @GetMapping("/configuracion/notificaciones")
    public Map<String, Object> obtenerNotificaciones() {
        SistemaPreferencias prefs = prefsRepo.findById(1).orElseGet(SistemaPreferencias::new);
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("correoPrincipal", emailAlertService.obtenerCorreoPrincipal());
        res.put("correosExtra", EmailAlertService.parsearCorreos(prefs.getCorreosAlertasExtra()));
        res.put("intervaloMin", prefs.getIntervaloCorreoMin());
        res.put("smtpConfigurado", emailAlertService.estaConfigurado());
        res.put("maxCorreosExtra", MAX_CORREOS_EXTRA);
        res.put("sensores", listarReglasAlertasSensores());
        return res;
    }

    @PutMapping("/configuracion/notificaciones/sensores")
    @Transactional
    public Map<String, Object> actualizarReglasAlertasSensores(@RequestBody ReglasAlertasSensoresRequest req) {
        if (req == null || req.sensores() == null || req.sensores().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Debes enviar al menos una configuración de sensor.");
        }
        OffsetDateTime ahora = OffsetDateTime.now();
        for (ReglaAlertaSensorItem item : req.sensores()) {
            if (item == null || item.modulo() == null || !ORDEN_SENSORES_ALERTA.contains(item.modulo())) {
                continue;
            }
            SensorConfiguracion cfg = sensorRepo.findById(item.modulo()).orElse(null);
            if (cfg == null) continue;

            double margen = item.margenAdvertenciaPct() != null ? item.margenAdvertenciaPct() : 5.0;
            if (!Double.isFinite(margen) || margen < 0.0 || margen > 25.0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "El margen de advertencia para " + cfg.getNombre() + " debe estar entre 0% y 25%.");
            }
            boolean activas = item.activas() == null || item.activas();
            boolean enviarCorreo = item.enviarCorreo() == null || item.enviarCorreo();
            boolean soloCriticas = Boolean.TRUE.equals(item.soloCriticas());

            Map<String, Object> pt = new LinkedHashMap<>(cfg.getParametrosTecnicos() != null ? cfg.getParametrosTecnicos() : Map.of());
            Map<String, Object> ac = new LinkedHashMap<>();
            ac.put("activas", activas);
            ac.put("enviarCorreo", enviarCorreo);
            ac.put("soloCriticas", soloCriticas);
            ac.put("margenAdvertenciaPct", Math.round(margen * 10.0) / 10.0);
            pt.put("alertasConfig", ac);
            cfg.setParametrosTecnicos(pt);
            cfg.setActualizadoEn(ahora);
            sensorRepo.save(cfg);

            if (!activas) {
                if ("dht22".equals(cfg.getModulo())) {
                    alertaRepo.deleteByModulo("dht22_temp");
                    alertaRepo.deleteByModulo("dht22_hum");
                    alertaRepo.deleteByModulo("sensor_dht22");
                } else {
                    alertaRepo.deleteByModulo(cfg.getModulo());
                    String hw = switch (cfg.getModulo()) {
                        case "ec" -> "sensor_tds";
                        case "temp_agua" -> "sensor_ds18b20";
                        case "nivel_agua" -> "sensor_nivel";
                        default -> "sensor_" + cfg.getModulo();
                    };
                    alertaRepo.deleteByModulo(hw);
                }
            }
        }
        auditService.registrar("Notificaciones", "Reglas por sensor", "Anterior", "Actualizado");
        return Map.of(
                "ok", true,
                "mensaje", "Reglas de alertas por sensor guardadas.",
                "sensores", listarReglasAlertasSensores()
        );
    }

    @PutMapping("/configuracion/notificaciones")
    public Map<String, Object> actualizarNotificaciones(@RequestBody NotificacionesRequest req) {
        SistemaPreferencias prefs = prefsRepo.findById(1).orElseGet(SistemaPreferencias::new);
        String anteriorCorreos = prefs.getCorreosAlertasExtra();
        Integer anteriorIntervalo = prefs.getIntervaloCorreoMin();

        if (req.correosExtra() != null) {
            List<String> crudos = new ArrayList<>();
            if (req.correosExtra() instanceof List<?> lista) {
                lista.forEach(o -> { if (o != null) crudos.add(String.valueOf(o)); });
            } else {
                crudos.add(String.valueOf(req.correosExtra()));
            }
            List<String> correos = new ArrayList<>();
            for (String bloque : crudos) {
                for (String parte : bloque.split("[,;\\s]+")) {
                    String c = parte.trim().toLowerCase();
                    if (c.isEmpty()) continue;
                    if (!EmailAlertService.esCorreoValido(c)) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Correo no válido: " + c);
                    }
                    if (!correos.contains(c)) correos.add(c);
                }
            }
            correos.remove(emailAlertService.obtenerCorreoPrincipal());
            if (correos.size() > MAX_CORREOS_EXTRA) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Máximo " + MAX_CORREOS_EXTRA + " correos adicionales.");
            }
            prefs.setCorreosAlertasExtra(String.join(",", correos));
        }
        if (req.intervaloMin() != null) {
            if (req.intervaloMin() < INTERVALO_MIN || req.intervaloMin() > INTERVALO_MAX) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "El intervalo debe estar entre " + INTERVALO_MIN + " y " + INTERVALO_MAX + " minutos.");
            }
            prefs.setIntervaloCorreoMin(req.intervaloMin());
        }
        prefs.setActualizadoEn(OffsetDateTime.now());
        prefsRepo.save(prefs);

        if (!java.util.Objects.equals(anteriorCorreos, prefs.getCorreosAlertasExtra())) {
            auditService.registrar("Notificaciones", "Destinatarios adicionales",
                    EmailAlertService.parsearCorreos(anteriorCorreos).size() + " correos",
                    EmailAlertService.parsearCorreos(prefs.getCorreosAlertasExtra()).size() + " correos");
        }
        if (!java.util.Objects.equals(anteriorIntervalo, prefs.getIntervaloCorreoMin())) {
            auditService.registrar("Notificaciones", "Repetición de alertas",
                    anteriorIntervalo + " min", prefs.getIntervaloCorreoMin() + " min");
        }

        Map<String, Object> resp = new LinkedHashMap<>(obtenerNotificaciones());
        resp.put("mensaje", "Notificaciones por correo actualizadas.");
        return resp;
    }

    @PostMapping("/configuracion/regenerar-token")
    public Map<String, Object> regenerarToken() {
        AdminCuenta admin = adminRepo.findById(1)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Cuenta no encontrada"));
        String nuevoToken = "axn_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        admin.setTokenRecuperacion(passwordEncoder.encode(nuevoToken));
        admin.setTokenVersion(admin.getTokenVersion() + 1);
        admin.setActualizadoEn(OffsetDateTime.now());
        adminRepo.save(admin);

        auditService.registrar("Cuenta Administrativa", "Token de Emergencia", "Anterior", "Regenerado");
        String nuevoJwt = jwtService.generarToken(admin.getCorreo(), admin.getTokenVersion());
        return Map.of("tokenRecuperacion", nuevoToken, "token", nuevoJwt);
    }

    @GetMapping("/configuracion/apariencia")
    public SistemaPreferencias obtenerApariencia() {
        return prefsRepo.findById(1).orElseGet(SistemaPreferencias::new);
    }

    @PutMapping("/configuracion/apariencia")
    public SistemaPreferencias actualizarApariencia(@RequestBody Map<String, Object> body) {
        SistemaPreferencias prefs = prefsRepo.findById(1).orElseGet(SistemaPreferencias::new);
        if (body.get("tema") != null) prefs.setTema(String.valueOf(body.get("tema")));
        if (body.get("titlePx") instanceof Number n) prefs.setTitlePx(n.intValue());
        if (body.get("subtitlePx") instanceof Number n) prefs.setSubtitlePx(n.intValue());
        if (body.get("basePx") instanceof Number n) prefs.setBasePx(n.intValue());
        prefs.setActualizadoEn(OffsetDateTime.now());

        SistemaPreferencias guardado = prefsRepo.save(prefs);
        auditService.registrar("Sistema y Tipografía", "Escala Tipográfica", "Anterior",
                guardado.getTitlePx() + "/" + guardado.getSubtitlePx() + "/" + guardado.getBasePx() + " px");
        return guardado;
    }

    private Specification<AuditoriaCambio> construirFiltroAuditoria(
            String modulo,
            String q,
            OffsetDateTime desde,
            OffsetDateTime hasta) {
        return (root, query, cb) -> {
            List<Predicate> preds = new ArrayList<>();
            if (modulo != null && !modulo.isBlank() && !"todos".equalsIgnoreCase(modulo.trim())) {
                String m = modulo.trim().toLowerCase();
                if ("aire".equals(m) || "microclima".equals(m)) {
                    // El DHT22 se llamó «Microclima Ambiental» hasta 2026-12; el historial guarda ambos nombres
                    preds.add(cb.or(
                            cb.like(cb.lower(root.get("modulo")), "%microclima%"),
                            cb.like(cb.lower(root.get("modulo")), "%del aire%")));
                } else {
                    preds.add(cb.like(cb.lower(root.get("modulo")), "%" + m + "%"));
                }
            }
            if (q != null && !q.isBlank()) {
                String patron = "%" + q.trim().toLowerCase() + "%";
                preds.add(cb.or(
                        cb.like(cb.lower(cb.coalesce(root.get("modulo"), "")), patron),
                        cb.like(cb.lower(cb.coalesce(root.get("parametro"), "")), patron),
                        cb.like(cb.lower(cb.coalesce(root.get("valorAnterior"), "")), patron),
                        cb.like(cb.lower(cb.coalesce(root.get("valorNuevo"), "")), patron),
                        cb.like(cb.lower(cb.coalesce(root.get("usuario"), "")), patron)
                ));
            }
            if (desde != null) {
                preds.add(cb.greaterThanOrEqualTo(root.get("fechaHora"), desde));
            }
            if (hasta != null) {
                preds.add(cb.lessThanOrEqualTo(root.get("fechaHora"), hasta));
            }
            return cb.and(preds.toArray(new Predicate[0]));
        };
    }

    @GetMapping("/auditoria")
    public Map<String, Object> listarAuditoria(
            @RequestParam(defaultValue = "todos") String modulo,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) OffsetDateTime desde,
            @RequestParam(required = false) OffsetDateTime hasta,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "15") int size) {
        int paginaSegura = Math.max(0, page);
        int tamanoSeguro = Math.max(1, Math.min(100, size));
        PageRequest pageable = PageRequest.of(paginaSegura, tamanoSeguro, Sort.by(Sort.Direction.DESC, "fechaHora"));
        Page<AuditoriaCambio> resultado = auditoriaRepo.findAll(construirFiltroAuditoria(modulo, q, desde, hasta), pageable);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("content", resultado.getContent());
        out.put("page", resultado.getNumber());
        out.put("size", resultado.getSize());
        out.put("totalElements", resultado.getTotalElements());
        out.put("totalPages", resultado.getTotalPages());
        return out;
    }

    @GetMapping("/auditoria/exportar")
    public ResponseEntity<byte[]> exportarAuditoriaPdf(
            @RequestParam(defaultValue = "todos") String modulo,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) OffsetDateTime desde,
            @RequestParam(required = false) OffsetDateTime hasta) {
        PageRequest pageable = PageRequest.of(0, 2000, Sort.by(Sort.Direction.DESC, "fechaHora"));
        List<AuditoriaCambio> registros = auditoriaRepo
                .findAll(construirFiltroAuditoria(modulo, q, desde, hasta), pageable)
                .getContent();

        List<String> partesFiltro = new ArrayList<>();
        partesFiltro.add("todos".equalsIgnoreCase(modulo) ? "Todos los módulos" : "Módulo: " + modulo.trim());
        if (q != null && !q.isBlank()) partesFiltro.add("Búsqueda: " + q.trim());
        if (desde != null) partesFiltro.add("Desde: " + desde.toLocalDate());
        if (hasta != null) partesFiltro.add("Hasta: " + hasta.toLocalDate());

        byte[] pdfBytes = reporteExportService.generarPdfAuditoria(registros, String.join(" · ", partesFiltro));
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=axion_bitacora_auditoria.pdf")
                .contentType(MediaType.APPLICATION_PDF)
                .body(pdfBytes);
    }

    private String csvEscape(String val) {
        if (val == null) return "\"\"";
        return "\"" + val.replace("\"", "\"\"") + "\"";
    }
}
