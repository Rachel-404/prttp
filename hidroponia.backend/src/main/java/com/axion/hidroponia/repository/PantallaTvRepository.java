package com.axion.hidroponia.repository;

import com.axion.hidroponia.model.PantallaTv;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface PantallaTvRepository extends JpaRepository<PantallaTv, String> {
    List<PantallaTv> findAllByOrderByCreadaEnAsc();
}
