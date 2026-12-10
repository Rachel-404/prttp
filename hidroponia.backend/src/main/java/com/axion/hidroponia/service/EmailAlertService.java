package com.axion.hidroponia.service;

import com.axion.hidroponia.model.AdminCuenta;
import com.axion.hidroponia.model.Alerta;
import com.axion.hidroponia.repository.AdminCuentaRepository;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Service
public class EmailAlertService {

    private static final Logger log = LoggerFactory.getLogger(EmailAlertService.class);
    private static final ZoneId ZONA_LOCAL = ZoneId.of("America/Lima");
    private static final DateTimeFormatter FMT_FECHA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss");
    private final ExecutorService mailExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "axion-smtp-worker");
        t.setDaemon(true);
        return t;
    });

    private final ObjectProvider<JavaMailSender> mailSenderProvider;
    private final AdminCuentaRepository adminRepo;
    private final String smtpUser;
    private final String smtpPass;

    public EmailAlertService(
            ObjectProvider<JavaMailSender> mailSenderProvider,
            AdminCuentaRepository adminRepo,
            @Value("${spring.mail.username:}") String smtpUser,
            @Value("${spring.mail.password:}") String smtpPass) {
        this.mailSenderProvider = mailSenderProvider;
        this.adminRepo = adminRepo;
        this.smtpUser = smtpUser != null ? smtpUser.trim() : "";
        this.smtpPass = smtpPass != null ? smtpPass.trim() : "";
    }

    public boolean estaConfigurado() {
        return !smtpUser.isBlank() && !smtpPass.isBlank() && mailSenderProvider.getIfAvailable() != null;
    }

    public void enviarAlertaAsync(Alerta alerta) {
        if (alerta == null) return;
        enviarLoteAlertasAsync(java.util.List.of(alerta));
    }

    public void enviarLoteAlertasAsync(java.util.List<Alerta> alertas) {
        if (alertas == null || alertas.isEmpty() || !estaConfigurado()) {
            return;
        }

        String destino = obtenerCorreoDestino();
        if (destino.isBlank()) {
            return;
        }

        java.util.List<Alerta> copia = java.util.List.copyOf(alertas);

        mailExecutor.submit(() -> {
            try {
                boolean hayCritico = copia.stream().anyMatch(a -> "critico".equalsIgnoreCase(a.getNivel()));
                boolean hayAdvertencia = copia.stream().anyMatch(a -> "advertencia".equalsIgnoreCase(a.getNivel()));
                String prefijo = hayCritico ? "[CRÍTICO]" : hayAdvertencia ? "[ADVERTENCIA]" : "[NORMAL]";
                String asunto = copia.size() == 1
                        ? prefijo + " AXIÓN-IOT · " + copia.get(0).getTitulo()
                        : prefijo + " AXIÓN-IOT · " + copia.size() + " novedades del sistema";

                StringBuilder filas = new StringBuilder();
                for (Alerta a : copia) {
                    String nivel = a.getNivel() != null ? a.getNivel().toLowerCase() : "normal";
                    boolean esCritico = "critico".equals(nivel);
                    boolean esNormal = "normal".equals(nivel);
                    String colorBadge = esNormal ? "#16a34a" : esCritico ? "#dc2626" : "#d97706";
                    String etiquetaBadge = esNormal ? "NORMALIZADO" : esCritico ? "CRÍTICO" : "ADVERTENCIA";
                    String fecha = a.getCreadaEn() != null ? a.getCreadaEn().atZoneSameInstant(ZONA_LOCAL).format(FMT_FECHA) : "";

                    filas.append("""
                            <div style="padding:14px 16px;margin-bottom:10px;border-radius:10px;background:#162032;border:1px solid #334155;border-left:4px solid %s">
                              <span style="display:inline-block;padding:2px 9px;border-radius:999px;background:%s;color:#ffffff;font-size:10px;font-weight:700;letter-spacing:0.04em">%s</span>
                              <div style="margin-top:8px;font-size:15px;font-weight:700;color:#f8fafc">%s</div>
                              <div style="margin-top:4px;font-size:13px;color:#cbd5e1">%s</div>
                              <div style="margin-top:6px;font-size:11px;color:#94a3b8">%s</div>
                            </div>
                            """.formatted(
                            colorBadge,
                            colorBadge,
                            etiquetaBadge,
                            escaparHtml(a.getTitulo()),
                            escaparHtml(a.getDetalle()),
                            escaparHtml(fecha)
                    ));
                }

                String html = """
                        <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;background:#0f172a;color:#f8fafc;border-radius:12px;overflow:hidden;border:1px solid #334155">
                          <div style="padding:16px 20px;background:#111827;border-bottom:1px solid #1e293b">
                            <div style="font-size:12px;font-weight:700;color:#22c55e;letter-spacing:0.06em">AXIÓN - IOT</div>
                            <h2 style="margin:6px 0 0 0;font-size:18px;color:#f8fafc">%s</h2>
                          </div>
                          <div style="padding:16px 20px 8px 20px">
                            %s
                          </div>
                        </div>
                        """.formatted(
                        copia.size() == 1 ? "Notificación del sistema" : "Resumen de alertas · " + copia.size() + " novedades",
                        filas.toString()
                );

                enviarHtml(destino, asunto, html);
                log.info("Correo consolidado enviado a {} ({} alertas) -> {}", destino, copia.size(), asunto);
            } catch (Exception e) {
                log.warn("No se pudo enviar correo consolidado a {}: {}", destino, e.getMessage());
            }
        });
    }

    public String enviarCorreoPrueba() {
        if (!estaConfigurado()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Falta configurar SMTP_USER y SMTP_PASS en el archivo .env del backend.");
        }
        String destino = obtenerCorreoDestino();
        if (destino.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "No hay un correo de alertas configurado en la cuenta administrativa.");
        }
        String html = """
                <div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;background:#0f172a;color:#f8fafc;border-radius:12px;overflow:hidden;border:1px solid #334155">
                  <div style="padding:16px 20px;background:#111827;border-bottom:1px solid #1e293b">
                    <span style="display:inline-block;padding:3px 10px;border-radius:999px;background:#16a34a;color:#ffffff;font-size:11px;font-weight:700">PRUEBA EXITOSA</span>
                    <h2 style="margin:10px 0 0 0;font-size:18px;color:#f8fafc">Alertas por correo activas en AXIÓN-IOT</h2>
                  </div>
                  <div style="padding:18px 20px">
                    <p style="margin:0;font-size:14px;color:#e2e8f0">Tu sistema hidropónico enviará notificaciones automáticas a este correo cuando algún sensor salga de su rango óptimo.</p>
                  </div>
                </div>
                """;
        try {
            enviarHtml(destino, "AXIÓN-IOT · Prueba de alertas por correo", html);
            return destino;
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Error al enviar correo SMTP: " + e.getMessage());
        }
    }

    private String obtenerCorreoDestino() {
        AdminCuenta admin = adminRepo.findById(1).orElse(null);
        if (admin == null || admin.getCorreo() == null) {
            return "";
        }
        return admin.getCorreo().trim();
    }

    private void enviarHtml(String destino, String asunto, String html) throws Exception {
        JavaMailSender sender = mailSenderProvider.getIfAvailable();
        if (sender == null) {
            throw new IllegalStateException("JavaMailSender no disponible");
        }
        MimeMessage mime = sender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(mime, "UTF-8");
        helper.setFrom(smtpUser, "AXIÓN-IOT");
        helper.setTo(destino);
        helper.setSubject(asunto);
        helper.setText(html, true);
        sender.send(mime);
    }

    private String escaparHtml(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;");
    }
}
