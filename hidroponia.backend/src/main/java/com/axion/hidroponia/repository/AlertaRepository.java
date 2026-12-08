package com.axion.hidroponia.repository;

import com.axion.hidroponia.model.Alerta;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface AlertaRepository extends JpaRepository<Alerta, Long> {
    List<Alerta> findTop20ByOrderByCreadaEnDesc();
    Optional<Alerta> findTopByModuloOrderByCreadaEnDesc(String modulo);
    void deleteByModulo(String modulo);
}
