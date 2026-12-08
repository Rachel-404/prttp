package com.axion.hidroponia.controller;

import com.axion.hidroponia.service.AsistenteVozService;
import com.axion.hidroponia.service.EdgeTtsService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/voz-ia")
public class AsistenteVozController {

    private final AsistenteVozService asistenteVozService;
    private final EdgeTtsService edgeTtsService;

    public AsistenteVozController(AsistenteVozService asistenteVozService, EdgeTtsService edgeTtsService) {
        this.asistenteVozService = asistenteVozService;
        this.edgeTtsService = edgeTtsService;
    }

    public record ConsultaVozRequest(String texto, List<Map<String, String>> historial) {}
    public record HablarRequest(String texto, String voz) {}

    @GetMapping("/estado")
    public Map<String, Object> obtenerEstado() {
        Map<String, Object> estado = asistenteVozService.obtenerEstado();
        estado.put("vozTts", edgeTtsService.getDefaultVoice());
        return estado;
    }

    @PostMapping("/consultar")
    public Map<String, Object> consultar(@RequestBody ConsultaVozRequest req) {
        return asistenteVozService.consultarPorVoz(
                req != null ? req.texto() : "",
                req != null ? req.historial() : List.of()
        );
    }

    @PostMapping("/confirmar-accion")
    public Map<String, Object> confirmarAccion(@RequestBody Map<String, Object> accion) {
        return asistenteVozService.ejecutarAccionConfirmada(accion);
    }

    @PostMapping(value = "/hablar", produces = "audio/mpeg")
    public ResponseEntity<byte[]> hablar(@RequestBody HablarRequest req) {
        byte[] mp3 = edgeTtsService.sintetizarMp3(
                req != null ? req.texto() : "",
                req != null ? req.voz() : null
        );
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("audio/mpeg"))
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(mp3);
    }
}
