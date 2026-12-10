import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiGet } from "../../services/apiClient";
import { useAxion } from "../../context/AxionContext";
import { evaluarSenalWifi, renderIconoWifiSvg } from "../../utils/wifiSignal.js";
import { construirModelo, formatearTiempoRelativo } from "./modeloDashboard.js";

// Último /dashboard/resumen: carga inicial + lo que publica el polling global de AxionContext.
export function useResumenDashboard() {
  const [resumen, setResumen] = useState(() => (typeof window !== "undefined" ? window.__axionUltimoResumen || null : null));

  useEffect(() => {
    let activo = true;
    const cargar = () =>
      apiGet("/dashboard/resumen")
        .then((r) => {
          if (activo && r) {
            window.__axionUltimoResumen = r;
            setResumen(r);
          }
        })
        .catch(() => {
          // Mantener el último estado si el backend no responde
        });

    const onActualizar = (e) => {
      if (e?.detail && e.detail.dispositivo !== undefined) setResumen(e.detail);
      else cargar();
    };

    if (!window.__axionUltimoResumen) {
      cargar();
    }
    document.addEventListener("dashboard:actualizarLecturas", onActualizar);
    return () => {
      activo = false;
      document.removeEventListener("dashboard:actualizarLecturas", onActualizar);
    };
  }, []);

  return useMemo(() => construirModelo(resumen), [resumen]);
}

// Re-render periódico para que "Hace X segundos" avance aunque no lleguen datos nuevos.
function useAhora(intervaloMs) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), intervaloMs);
    return () => clearInterval(id);
  }, [intervaloMs]);
  return ahora;
}

function BadgeEstado({ id, badge, titulo }) {
  return (
    <span id={`badge-${id}`} className={`badge-conexion ${badge.clase}`} role="status" aria-live="polite" title={titulo}>
      <span className="punto-estado" aria-hidden="true"></span>
      <span id={`texto-badge-${id}`}>{badge.texto}</span>
    </span>
  );
}

// Tarjeta clicable (solo administrador) que también se abre con Enter/Espacio.
function TarjetaKpi({ id, ruta, titulo, esAdmin, className = "card card-sensor", children }) {
  const navigate = useNavigate();
  if (!esAdmin) {
    return <article className={className} id={id}>{children}</article>;
  }
  const abrir = () => navigate(ruta);
  return (
    <article
      className={className}
      id={id}
      style={{ cursor: "pointer" }}
      tabIndex={0}
      role="link"
      aria-label={`Abrir configuración de ${titulo}`}
      onClick={(e) => {
        if (!e.target.closest("a")) abrir();
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          abrir();
        }
      }}
    >
      {children}
    </article>
  );
}

function TarjetaSensor({ id, sufijo, titulo, ruta, vista, diag, extra, esAdmin, tituloBadge }) {
  return (
    <TarjetaKpi id={`card-${sufijo}`} ruta={ruta} titulo={titulo} esAdmin={esAdmin}>
      <header className="titulo-card">
        <h3>{titulo}</h3>
        <BadgeEstado id={sufijo} badge={vista.badge} titulo={tituloBadge} />
      </header>

      <div className="cuerpo-sensor" aria-live="polite">
        <p id={`valor-${sufijo}`} className={`valor-principal ${vista.claseValor}`.trim()}>{vista.texto}</p>
        <p id={`ref-${sufijo}`} className="rango-referencia">{vista.ref}</p>
        <p id={`diag-${sufijo}`} className="submetricas-tecnicas" aria-label="Métricas de diagnóstico">{diag}</p>
        <div className="sparkline-wrap" aria-hidden="true">
          <canvas id={`sparkline-${id}`} className="sparkline-canvas"></canvas>
        </div>
      </div>

      <footer className="pie-sensor">
        <span id={`extra-${sufijo}`} className="dato-inferior">{extra}</span>
      </footer>
    </TarjetaKpi>
  );
}

function IndicadorWifi({ esp32 }) {
  // El SVG se genera solo a partir de números y constantes; el SSID se pinta como texto (React lo escapa).
  const icono = <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: renderIconoWifiSvg(esp32.rssi, esp32.conectado, 15) }} />;
  if (!esp32.conectado) {
    return (
      <span className="wifi-indicador">
        {icono}
        <span>Sin conexión</span>
      </span>
    );
  }
  const info = evaluarSenalWifi(esp32.rssi, true);
  return (
    <span className="wifi-indicador" title={`Señal ${info.etiqueta}`}>
      {icono}
      <span className="wifi-texto-truncado">{esp32.ssid || info.etiqueta}</span>
    </span>
  );
}

export function TarjetasKpi({ modelo }) {
  const { esAdministrador } = useAxion();
  const esAdmin = Boolean(esAdministrador);
  const ahora = useAhora(15000);
  const { ec, ph, nivel, tempAgua, dht22, esp32 } = modelo;

  return (
    <section className="dashboard-grid" aria-label="Monitoreo del cultivo en tiempo real">
      <TarjetaSensor
        id="ec" sufijo="ec" titulo="EC" ruta="/sensores/ec" esAdmin={esAdmin}
        vista={ec} diag={ec.diag} extra={ec.extra} tituloBadge="Estado de Conductividad"
      />
      <TarjetaSensor
        id="ph" sufijo="ph" titulo="pH" ruta="/sensores/ph" esAdmin={esAdmin}
        vista={ph} diag="Analógico ADC1 · GPIO 4" extra="Sonda DFRobot Gravity V2.0"
      />
      <TarjetaSensor
        id="nivel" sufijo="nivel" titulo="Nivel" ruta="/sensores/nivel-temperatura?tab=nivel" esAdmin={esAdmin}
        vista={nivel} diag="Transmisor 4–20 mA" extra={nivel.extra} tituloBadge="Estado de Nivel de agua"
      />
      <TarjetaSensor
        id="temp-agua" sufijo="temp-agua" titulo="Temp. Agua" ruta="/sensores/nivel-temperatura?tab=temperatura" esAdmin={esAdmin}
        vista={tempAgua} diag={tempAgua.diag} extra={tempAgua.extra}
      />

      <TarjetaKpi id="card-dht22" ruta="/sensores/temperatura-humedad" titulo="Microclima" esAdmin={esAdmin}>
        <header className="titulo-card">
          <h3>Microclima</h3>
          <BadgeEstado id="dht22" badge={dht22.badge} />
        </header>

        <div className="cuerpo-sensor" aria-live="polite">
          <p id="val-temp-amb" className={`valor-principal ${dht22.temp.clase}`.trim()}>{dht22.temp.texto}</p>
          <p id="ref-dht22" className="rango-referencia">
            Humedad: <strong id="val-hum-amb" className={dht22.hum.clase || undefined}>{dht22.hum.texto}</strong>
          </p>
          <p className="submetricas-tecnicas" aria-label="Métricas de diagnóstico">DHT22 · Aire y Humedad</p>
          <div className="sparkline-wrap" aria-hidden="true">
            <canvas id="sparkline-dht22" className="sparkline-canvas"></canvas>
          </div>
        </div>

        <footer className="pie-sensor">
          <span id="extra-dht22" className="dato-inferior">{dht22.extra}</span>
        </footer>
      </TarjetaKpi>

      <TarjetaKpi id="card-microcontrolador" ruta="/nodo-maestro" titulo="ESP32-S3" esAdmin={esAdmin} className="card card-sensor card-sistema">
        <header className="titulo-card">
          <h3>ESP32-S3</h3>
          <BadgeEstado
            id="esp32"
            badge={esp32.conectado ? { clase: "conectado", texto: "Conectado" } : { clase: "sin-senal", texto: "Sin señal" }}
          />
        </header>

        <ul className="lista-estado-sistema" aria-live="polite">
          <li className="item-estado-sistema">
            <span className="etiqueta-sistema">Wi-Fi:</span>
            <strong id="wifi-esp32" className="valor-sistema"><IndicadorWifi esp32={esp32} /></strong>
          </li>
          <li className="item-estado-sistema">
            <span className="etiqueta-sistema">IP:</span>
            <strong id="ip-esp32" className="valor-sistema">{esp32.ip}</strong>
          </li>
          <li className="item-estado-sistema">
            <span className="etiqueta-sistema">Lectura:</span>
            <strong id="actualizacion-esp32" className="valor-sistema">{formatearTiempoRelativo(esp32.ultimoTs, ahora)}</strong>
          </li>
        </ul>

        <p className="submetricas-tecnicas submetricas-sistema" aria-label="Métricas de diagnóstico del microcontrolador">
          {esp32.submetrica}
        </p>
      </TarjetaKpi>
    </section>
  );
}

export function EstadoEquipos({ reles }) {
  const { esAdministrador } = useAxion();
  return (
    <section className="card card-equipos" aria-label="Estado de equipos y actuadores">
      <header className="titulo-card encabezado-equipos">
        <h3>Estado de Equipos</h3>
        {esAdministrador && (
          <Link to="/reles" className="enlace-gestionar-equipos">
            <span>Gestionar equipos</span>
          </Link>
        )}
      </header>

      <div className="grid-equipos-dashboard" id="grid-equipos-dashboard" aria-live="polite">
        {reles.length === 0 ? (
          <p className="rango-referencia" style={{ gridColumn: "1/-1", margin: "4px 0" }}>Sin relés configurados.</p>
        ) : (
          reles.map((r) => (
            <div key={r.canal} className="item-equipo" data-canal={r.canal}>
              <span className="nombre-equipo">
                {`${r.nombre} · GPIO ${r.pinGpio || "--"}${r.automatico ? " · Auto" : ""}`}
              </span>
              <span id={`dash-estado-rele-${r.canal}`} className={`estado-equipo ${r.encendido ? "encendido" : "apagado"}`}>
                <span className="punto-estado-equipo" aria-hidden="true"></span>
                <span className="texto-estado-equipo">{r.encendido ? "Encendido" : "Apagado"}</span>
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
