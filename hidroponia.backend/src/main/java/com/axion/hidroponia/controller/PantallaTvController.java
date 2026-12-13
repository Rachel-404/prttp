package com.axion.hidroponia.controller;

import com.axion.hidroponia.service.PantallaTvService;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/pantallas")
public class PantallaTvController {

    private final PantallaTvService pantallaService;

    public PantallaTvController(PantallaTvService pantallaService) {
        this.pantallaService = pantallaService;
    }

    /** Público: la TV no inicia sesión. Ver límites en PantallaTvService. */
    @PostMapping("/latido")
    public Map<String, Object> latido(@RequestBody Map<String, Object> cuerpo) {
        return pantallaService.registrarLatido(cuerpo);
    }

    /** Solo administrador. */
    @GetMapping
    public Map<String, Object> listar() {
        List<Map<String, Object>> pantallas = pantallaService.listar();
        return Map.of("pantallas", pantallas, "configuracion", pantallaService.configuracion());
    }

    /** Solo administrador: quitar una TV dada de baja. */
    @DeleteMapping("/{id}")
    public Map<String, Object> eliminar(@PathVariable String id) {
        pantallaService.eliminar(id);
        return Map.of("ok", true);
    }
}
