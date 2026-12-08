package com.axion.hidroponia.controller;

import com.axion.hidroponia.model.Alerta;
import com.axion.hidroponia.repository.AlertaRepository;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/alertas")
public class AlertaController {

    private final AlertaRepository alertaRepo;

    public AlertaController(AlertaRepository alertaRepo) {
        this.alertaRepo = alertaRepo;
    }

    @GetMapping
    public List<Alerta> listarAlertas() {
        return alertaRepo.findTop20ByOrderByCreadaEnDesc();
    }
}
