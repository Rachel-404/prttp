package com.axion.hidroponia.service;

import com.axion.hidroponia.model.Alerta;
import com.axion.hidroponia.model.Dispositivo;
import com.axion.hidroponia.model.ReleCanal;
import com.axion.hidroponia.model.SistemaPreferencias;
import com.axion.hidroponia.model.TelemetriaLectura;
import com.axion.hidroponia.repository.AlertaRepository;
import com.axion.hidroponia.repository.DispositivoRepository;
import com.axion.hidroponia.repository.ReleCanalRepository;
import com.axion.hidroponia.repository.SistemaPreferenciasRepository;
import com.axion.hidroponia.repository.TelemetriaLecturaRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

@Service
public class ScheduledTasksService {

    private static final Logger log = LoggerFactory.getLogger(ScheduledTasksService.class);

    private final DispositivoRepository dispositivoRepo;
    private final AlertaRepository alertaRepo;
    private final TelemetriaLecturaRepository telemetriaRepo;
    private final SistemaPreferenciasRepository prefsRepo;
    private final ReleCanalRepository releRepo;
    private final ReporteExportService exportService;
    private final TelemetryService telemetryService;
    private final AlertEvaluationService alertEvaluationService;

    public ScheduledTasksService(
            DispositivoRepository dispositivoRepo,
            AlertaRepository alertaRepo,
            TelemetriaLecturaRepository telemetriaRepo,
            SistemaPreferenciasRepository prefsRepo,
            ReleCanalRepository releRepo,
            ReporteExportService exportService,
            TelemetryService telemetryService,
            AlertEvaluationService alertEvaluationService) {
        this.dispositivoRepo = dispositivoRepo;
        this.alertaRepo = alertaRepo;
        this.telemetriaRepo = telemetriaRepo;
        this.prefsRepo = prefsRepo;
        this.releRepo = releRepo;
        this.exportService = exportService;
        this.telemetryService = telemetryService;
        this.alertEvaluationService = alertEvaluationService;
    }

    private long obtenerUmbralWatchdogSeg(Dispositivo disp) {
        // El ESP32 consulta comandos y reporta estados cada 3 segundos; 30 s sin respuesta indica desconexión real
        return 30L;
    }

    /**
     * Evalúa cada 10 segundos los relés programados por ciclo (X min ON / Y min OFF) o por horario (ej. 18:00 a 06:00).
     */
    @Scheduled(fixedDelay = 10000)
    public void evaluarProgramacionHorariaReles() {
        List<Dispositivo> dispositivos = dispositivoRepo.findAll();
        for (Dispositivo disp : dispositivos) {
            if (disp.isConectado()) {
                telemetryService.evaluarRelesTemporizados(disp.getId());
            }
        }
    }

    /**
     * Watchdog de conectividad del ESP32-S3 cada 15 segundos (límite dinámico: máx(60s, 3 * envioSeg)).
     */
    @Scheduled(fixedDelay = 15000)
    public void verificarHeartbeatDispositivos() {
        List<Dispositivo> dispositivos = dispositivoRepo.findAll();
        OffsetDateTime ahora = OffsetDateTime.now();

        for (Dispositivo disp : dispositivos) {
            long umbralSeg = obtenerUmbralWatchdogSeg(disp);
            OffsetDateTime limite = ahora.minusSeconds(umbralSeg);
            if (disp.isConectado()
                    && (disp.getUltimoHeartbeat() == null || disp.getUltimoHeartbeat().isBefore(limite))) {
                disp.setConectado(false);
                disp.setActualizadoEn(ahora);
                dispositivoRepo.save(disp);
                telemetryService.marcarSensoresDesconectados(disp.getId());

                List<ReleCanal> reles = releRepo.findAllByOrderByCanalAsc();
                boolean huboCambios = false;
                for (ReleCanal r : reles) {
                    boolean esAuto = "automatico".equalsIgnoreCase(r.getModoOperacion());
                    // Los manuales marcados como "mantener sin conexión" conservan su estado (igual que en el ESP32)
                    if (!esAuto && !r.isMantenerSinConexion() && r.isEncendido()) {
                        r.setEncendido(false);
                        r.setActualizadoEn(ahora);
                        huboCambios = true;
                    }
                }
                if (huboCambios) {
                    releRepo.saveAll(reles);
                    log.warn("[FAIL-SAFE] Relés manuales apagados en BD por pérdida de enlace con {} (automáticos y manuales 'mantener' conservados)", disp.getId());
                }

                alertEvaluationService.registrarCambioEnlaceNodo(disp.getId(), false, (int) umbralSeg);
            }
        }
    }

    /**
     * Depuración automática según política de retención (diario a las 02:00 AM).
     */
    @Scheduled(cron = "0 0 2 * * *")
    public void ejecutarPoliticaRetencion() {
        SistemaPreferencias prefs = prefsRepo.findById(1).orElseGet(SistemaPreferencias::new);
        int dias = prefs.getDiasRetencion() != null ? prefs.getDiasRetencion() : 365;
        String accion = prefs.getAccionVencimiento() != null ? prefs.getAccionVencimiento() : "archivar";
        OffsetDateTime fechaLimite = OffsetDateTime.now().minusDays(dias);

        if ("archivar".equalsIgnoreCase(accion)) {
            try {
                List<TelemetriaLectura> antiguos = telemetriaRepo.findByTsBetweenOrderByTsAsc(
                        OffsetDateTime.now().minusYears(10), fechaLimite);
                if (!antiguos.isEmpty()) {
                    Path dir = Paths.get("respaldos_locales");
                    Files.createDirectories(dir);
                    Path archivo = dir.resolve("axion_archivo_retencion_" + OffsetDateTime.now().toEpochSecond() + ".xlsx");
                    Files.write(archivo, exportService.generarXlsx(antiguos));
                    log.info("Archivadas {} lecturas vencidas en {}", antiguos.size(), archivo);
                }
            } catch (Exception e) {
                log.warn("No se pudo archivar antes de depurar: {}. Se aborta el borrado preventivo.", e.getMessage());
                return;
            }
        }

        int eliminados = telemetriaRepo.deleteOlderThan(fechaLimite);
        if (eliminados > 0) {
            log.info("Política de retención ({} días): {} lecturas depuradas.", dias, eliminados);
        }
    }
}
