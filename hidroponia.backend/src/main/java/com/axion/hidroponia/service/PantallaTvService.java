package com.axion.hidroponia.service;

import com.axion.hidroponia.model.Alerta;
import com.axion.hidroponia.model.PantallaTv;
import com.axion.hidroponia.repository.AlertaRepository;
import com.axion.hidroponia.repository.PantallaTvRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Latido de las TV: cada TV avisa cada minuto que está viva. Si calla más de
 * {@code axion.tv.silencio-min} minutos dentro del horario vigilado, se crea una
 * alerta de advertencia y se envía correo; cuando vuelve, una alerta normal.
 */
@Service
public class PantallaTvService {

    private static final Logger log = LoggerFactory.getLogger(PantallaTvService.class);
    private static final ZoneId ZONA_LOCAL = ZoneId.of("America/Lima");
    private static final Pattern ID_VALIDO = Pattern.compile("^[A-Za-z0-9-]{8,40}$");
    /** El endpoint es público (la TV no inicia sesión): se limita cuántas TV pueden registrarse. */
    private static final int MAX_PANTALLAS = 10;
    /** Latidos más seguidos que esto no se escriben en la base de datos. */
    private static final long LATIDO_MIN_SEG = 20;

    private final PantallaTvRepository pantallaRepo;
    private final AlertaRepository alertaRepo;
    private final EmailAlertService emailAlertService;
    private final int silencioMin;
    private final int vigilarDesde;
    private final int vigilarHasta;

    public PantallaTvService(
            PantallaTvRepository pantallaRepo,
            AlertaRepository alertaRepo,
            EmailAlertService emailAlertService,
            @Value("${axion.tv.silencio-min:10}") int silencioMin,
            @Value("${axion.tv.vigilar-desde:0}") int vigilarDesde,
            @Value("${axion.tv.vigilar-hasta:24}") int vigilarHasta) {
        this.pantallaRepo = pantallaRepo;
        this.alertaRepo = alertaRepo;
        this.emailAlertService = emailAlertService;
        this.silencioMin = Math.max(2, silencioMin);
        this.vigilarDesde = Math.max(0, Math.min(23, vigilarDesde));
        this.vigilarHasta = Math.max(1, Math.min(24, vigilarHasta));
    }

    @Transactional
    public Map<String, Object> registrarLatido(Map<String, Object> cuerpo) {
        String id = texto(cuerpo.get("id"), 40);
        if (id == null || !ID_VALIDO.matcher(id).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "id de pantalla inválido");
        }
        OffsetDateTime ahora = OffsetDateTime.now();
        PantallaTv tv = pantallaRepo.findById(id).orElse(null);
        if (tv == null) {
            if (pantallaRepo.count() >= MAX_PANTALLAS) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "límite de pantallas alcanzado");
            }
            tv = new PantallaTv();
            tv.setId(id);
            tv.setCreadaEn(ahora);
            tv.setNombre("TV " + (pantallaRepo.count() + 1));
            log.info("[TV] Pantalla nueva registrada: {}", id);
        } else if (tv.isEnLinea() && tv.getUltimoLatido() != null
                && tv.getUltimoLatido().isAfter(ahora.minusSeconds(LATIDO_MIN_SEG))) {
            return Map.of("ok", true, "intervaloSeg", 60);
        }

        boolean volvio = !tv.isEnLinea();
        tv.setUltimoLatido(ahora);
        tv.setEnLinea(true);
        String version = texto(cuerpo.get("version"), 40);
        if (version != null) tv.setVersionApp(version);
        String modelo = texto(cuerpo.get("modelo"), 120);
        if (modelo != null) tv.setModelo(modelo);
        OffsetDateTime ultimoDato = fecha(cuerpo.get("ultimoDato"));
        if (ultimoDato != null) tv.setUltimoDato(ultimoDato);
        pantallaRepo.save(tv);

        if (volvio) {
            Alerta alerta = guardarAlerta(tv, "normal",
                    tv.getNombre() + " en línea de nuevo",
                    "La pantalla volvió a enviar su latido y muestra el dashboard.");
            emailAlertService.enviarLoteAlertasAsync(List.of(alerta));
        }
        return Map.of("ok", true, "intervaloSeg", 60);
    }

    /** Revisa cada minuto qué TV dejaron de enviar su latido. */
    @Scheduled(fixedDelay = 60000, initialDelay = 90000)
    @Transactional
    public void vigilarPantallas() {
        OffsetDateTime ahora = OffsetDateTime.now();
        if (!dentroDeHorario(ahora)) return;
        OffsetDateTime limite = ahora.minusMinutes(silencioMin);
        List<Alerta> nuevas = new ArrayList<>();
        for (PantallaTv tv : pantallaRepo.findAll()) {
            if (tv.isEnLinea() && tv.getUltimoLatido().isBefore(limite)) {
                tv.setEnLinea(false);
                pantallaRepo.save(tv);
                log.warn("[TV] {} sin latido desde {}", tv.getId(), tv.getUltimoLatido());
                nuevas.add(guardarAlerta(tv, "advertencia",
                        tv.getNombre() + " sin señal",
                        "La pantalla no envía su latido hace más de " + silencioMin
                                + " min. Puede estar apagada, sin Wi-Fi o con la app cerrada."));
            }
        }
        if (!nuevas.isEmpty()) emailAlertService.enviarLoteAlertasAsync(nuevas);
    }

    public List<Map<String, Object>> listar() {
        OffsetDateTime ahora = OffsetDateTime.now();
        List<Map<String, Object>> lista = new ArrayList<>();
        for (PantallaTv tv : pantallaRepo.findAllByOrderByCreadaEnAsc()) {
            Map<String, Object> fila = new java.util.LinkedHashMap<>();
            fila.put("id", tv.getId());
            fila.put("nombre", tv.getNombre());
            fila.put("versionApp", tv.getVersionApp());
            fila.put("modelo", tv.getModelo());
            fila.put("ultimoDato", tv.getUltimoDato());
            fila.put("ultimoLatido", tv.getUltimoLatido());
            fila.put("segundosSinLatido", java.time.Duration.between(tv.getUltimoLatido(), ahora).getSeconds());
            fila.put("enLinea", tv.isEnLinea());
            lista.add(fila);
        }
        return lista;
    }

    @Transactional
    public void eliminar(String id) {
        if (!pantallaRepo.existsById(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "pantalla no encontrada");
        }
        pantallaRepo.deleteById(id);
        alertaRepo.deleteByModulo(modulo(id));
    }

    public Map<String, Object> configuracion() {
        return Map.of("silencioMin", silencioMin, "vigilarDesde", vigilarDesde, "vigilarHasta", vigilarHasta);
    }

    private boolean dentroDeHorario(OffsetDateTime ahora) {
        int hora = ahora.atZoneSameInstant(ZONA_LOCAL).getHour();
        return vigilarDesde < vigilarHasta
                ? hora >= vigilarDesde && hora < vigilarHasta
                : hora >= vigilarDesde || hora < vigilarHasta;
    }

    private Alerta guardarAlerta(PantallaTv tv, String nivel, String titulo, String detalle) {
        alertaRepo.deleteByModulo(modulo(tv.getId()));
        Alerta alerta = new Alerta();
        alerta.setNivel(nivel);
        alerta.setModulo(modulo(tv.getId()));
        alerta.setTitulo(titulo);
        alerta.setDetalle(detalle);
        alerta.setUrlDestino("/nodo-maestro");
        alerta.setLeida(false);
        alerta.setCreadaEn(OffsetDateTime.now());
        return alertaRepo.save(alerta);
    }

    private static String modulo(String id) {
        return "pantalla_tv_" + id;
    }

    private static String texto(Object valor, int max) {
        if (valor == null) return null;
        String s = String.valueOf(valor).replaceAll("[\\p{Cntrl}]", "").trim();
        if (s.isEmpty()) return null;
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static OffsetDateTime fecha(Object valor) {
        String s = texto(valor, 40);
        if (s == null) return null;
        try {
            return OffsetDateTime.parse(s);
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
