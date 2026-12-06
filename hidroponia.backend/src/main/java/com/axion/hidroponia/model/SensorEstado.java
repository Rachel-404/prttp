package com.axion.hidroponia.model;

import jakarta.persistence.*;
import java.time.OffsetDateTime;

@Entity
@Table(name = "sensor_estados")
public class SensorEstado {

    @Id
    @Column(length = 32)
    private String sensor;

    @Column(name = "dispositivo_id", nullable = false, length = 64)
    private String dispositivoId = "ESP32_HIDRO_01";

    @Column(nullable = false, length = 32)
    private String estado = "desconectado";

    @Column(name = "actualizado_en", nullable = false)
    private OffsetDateTime actualizadoEn = OffsetDateTime.now();

    public String getSensor() { return sensor; }
    public void setSensor(String sensor) { this.sensor = sensor; }
    public String getDispositivoId() { return dispositivoId; }
    public void setDispositivoId(String dispositivoId) { this.dispositivoId = dispositivoId; }
    public String getEstado() { return estado; }
    public void setEstado(String estado) { this.estado = estado; }
    public OffsetDateTime getActualizadoEn() { return actualizadoEn; }
    public void setActualizadoEn(OffsetDateTime actualizadoEn) { this.actualizadoEn = actualizadoEn; }
}
