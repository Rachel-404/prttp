package com.axion.hidroponia.model;

import jakarta.persistence.*;
import java.time.OffsetDateTime;

/** Una TV con el APK en modo pantalla. Se registra sola con su primer latido. */
@Entity
@Table(name = "pantallas_tv")
public class PantallaTv {

    @Id
    @Column(length = 40)
    private String id;

    @Column(nullable = false, length = 60)
    private String nombre = "TV";

    @Column(name = "version_app", length = 40)
    private String versionApp;

    @Column(length = 120)
    private String modelo;

    /** Hora de la última lectura del ESP32 que la TV tenía en pantalla. */
    @Column(name = "ultimo_dato")
    private OffsetDateTime ultimoDato;

    @Column(name = "ultimo_latido", nullable = false)
    private OffsetDateTime ultimoLatido = OffsetDateTime.now();

    @Column(name = "en_linea", nullable = false)
    private boolean enLinea = true;

    @Column(name = "creada_en", nullable = false)
    private OffsetDateTime creadaEn = OffsetDateTime.now();

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getNombre() { return nombre; }
    public void setNombre(String nombre) { this.nombre = nombre; }
    public String getVersionApp() { return versionApp; }
    public void setVersionApp(String versionApp) { this.versionApp = versionApp; }
    public String getModelo() { return modelo; }
    public void setModelo(String modelo) { this.modelo = modelo; }
    public OffsetDateTime getUltimoDato() { return ultimoDato; }
    public void setUltimoDato(OffsetDateTime ultimoDato) { this.ultimoDato = ultimoDato; }
    public OffsetDateTime getUltimoLatido() { return ultimoLatido; }
    public void setUltimoLatido(OffsetDateTime ultimoLatido) { this.ultimoLatido = ultimoLatido; }
    public boolean isEnLinea() { return enLinea; }
    public void setEnLinea(boolean enLinea) { this.enLinea = enLinea; }
    public OffsetDateTime getCreadaEn() { return creadaEn; }
    public void setCreadaEn(OffsetDateTime creadaEn) { this.creadaEn = creadaEn; }
}
