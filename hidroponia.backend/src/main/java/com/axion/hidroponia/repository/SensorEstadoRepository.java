package com.axion.hidroponia.repository;

import com.axion.hidroponia.model.SensorEstado;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SensorEstadoRepository extends JpaRepository<SensorEstado, String> {
    List<SensorEstado> findByDispositivoId(String dispositivoId);
}
