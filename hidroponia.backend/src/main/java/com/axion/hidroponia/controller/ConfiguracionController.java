package com.axion.hidroponia.controller;

import com.axion.hidroponia.config.JwtService;
import com.axion.hidroponia.model.AdminCuenta;
import com.axion.hidroponia.model.AuditoriaCambio;
import com.axion.hidroponia.model.SistemaPreferencias;
import com.axion.hidroponia.repository.AdminCuentaRepository;
import com.axion.hidroponia.repository.AuditoriaCambioRepository;
import com.axion.hidroponia.repository.SistemaPreferenciasRepository;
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
    private final PasswordEncoder passwordEncoder;
    private final AuditService auditService;
    private final JwtService jwtService;
    private final EmailAlertService emailAlertService;
    private final ReporteExportService reporteExportService;

    public ConfiguracionController(
            AdminCuentaRepository adminRepo,
            SistemaPreferenciasRepository prefsRepo,
            AuditoriaCambioRepository auditoriaRepo,
            PasswordEncoder passwordEncoder,
            AuditService auditService,
            JwtService jwtService,
            EmailAlertService emailAlertService,
            ReporteExportService reporteExportService) {
        this.adminRepo = adminRepo;
        this.prefsRepo = prefsRepo;
        this.auditoriaRepo = auditoriaRepo;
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
                preds.add(cb.like(cb.lower(root.get("modulo")), "%" + modulo.trim().toLowerCase() + "%"));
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
