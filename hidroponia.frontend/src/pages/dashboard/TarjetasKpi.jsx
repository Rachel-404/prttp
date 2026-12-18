import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiGet } from "../../services/apiClient";
import { useAxion } from "../../context/AxionContext";
import { evaluarSenalWifi, renderIconoWifiSvg } from "../../utils/wifiSignal.js";
import Icono from "../../components/Icono";
import { construirModelo, formatearHaceCorto } from "./modeloDashboard.js";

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

// Estado en una palabra: el color nunca va solo
function ChipEstado({ id, chip }) {
  return (
    <span id={`badge-${id}`} className={`chip-estado chip-${chip.tipo}`} role="status" aria-live="polite">
      {chip.texto}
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

// Tres cosas: qué mide, cuánto marca y en qué estado está. Debajo, 24 h con el rango normal como franja.
function TarjetaSensor({ id, sufijo, titulo, icono, ruta, vista, esAdmin, medio }) {
  const apagado = vista.chip.tipo === "apagado";
  const clases = `card card-sensor kpi${apagado ? " kpi-apagado" : ""}`;
  return (
    <TarjetaKpi id={`card-${sufijo}`} ruta={ruta} titulo={titulo} esAdmin={esAdmin} className={clases}>
      <header className="kpi-cabecera">
        <h3 className="kpi-nombre"><Icono nombre={icono} />{titulo}</h3>
        <ChipEstado id={sufijo} chip={vista.chip} />
      </header>
      <p id={`valor-${sufijo}`} className={`kpi-valor ${vista.claseValor || ""}`.trim()} aria-live="polite">
        <span className="kpi-dato">{vista.numero}</span>
        {vista.unidad && <span className="kpi-unidad">{vista.unidad}</span>}
      </p>
      {medio || (
        <div className="kpi-chispa" aria-hidden="true">
          <canvas id={`sparkline-${id}`} className="sparkline-canvas"></canvas>
        </div>
      )}
      <p className="kpi-nota">{vista.nota}</p>
    </TarjetaKpi>
  );
}

function WifiResumen({ esp32 }) {
  // El SVG se genera solo a partir de números y constantes.
  const icono = <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: renderIconoWifiSvg(esp32.rssi, esp32.conectado, 16) }} />;
  const texto = esp32.conectado ? `Wi-Fi ${evaluarSenalWifi(esp32.rssi, true).etiqueta.toLowerCase()}` : "Wi-Fi sin conexión";
  return (
    <div id="wifi-esp32" className="kpi-medio-wifi">
      {icono}
      <span>{texto}</span>
    </div>
  );
}

function formatearHoraExacta(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString("es-PE", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    });
  } catch {
    return "";
  }
}

export function TarjetasKpi({ modelo }) {
  const { esAdministrador } = useAxion();
  const esAdmin = Boolean(esAdministrador);
  const ahora = useAhora(5000);
  const { ec, ph, nivel, tempAgua, dht22, esp32 } = modelo;
  const horaUltima = formatearHoraExacta(esp32.ultimoTs);
  const vistaEsp32 = {
    numero: esp32.ultimoTs ? formatearHaceCorto(esp32.ultimoTs, ahora) : "—",
    unidad: "",
    claseValor: "",
    chip: esp32.conectado ? { tipo: "ok", texto: "En línea" } : { tipo: "apagado", texto: "Sin señal" },
    nota: horaUltima ? `Última lectura · ${horaUltima}` : "sin registros"
  };

  return (
    <section className="dashboard-grid" aria-label="Monitoreo del cultivo en tiempo real">
      <TarjetaSensor id="ec" sufijo="ec" titulo="EC" icono="ec" ruta="/sensores/ec" esAdmin={esAdmin} vista={ec} />
      <TarjetaSensor id="ph" sufijo="ph" titulo="pH" icono="ph" ruta="/sensores/ph" esAdmin={esAdmin} vista={ph} />
      <TarjetaSensor id="nivel" sufijo="nivel" titulo="Nivel" icono="nivel" ruta="/sensores/nivel-temperatura?tab=nivel" esAdmin={esAdmin} vista={nivel} />
      <TarjetaSensor id="temp-agua" sufijo="temp-agua" titulo="Agua" icono="temp" ruta="/sensores/nivel-temperatura?tab=temperatura" esAdmin={esAdmin} vista={tempAgua} />
      <TarjetaSensor id="dht22" sufijo="dht22" titulo="Aire" icono="aire" ruta="/sensores/temperatura-humedad" esAdmin={esAdmin} vista={dht22} />
      <TarjetaSensor
        id="esp32" sufijo="esp32" titulo="ESP32-S3" icono="chip" ruta="/nodo-maestro" esAdmin={esAdmin}
        vista={vistaEsp32} medio={<WifiResumen esp32={esp32} />}
      />
    </section>
  );
}

export function EstadoEquipos({ reles }) {
  const { esAdministrador } = useAxion();
  return (
    <section className="card card-equipos card-equipos-barra" aria-label="Estado de equipos y actuadores">
      <div className="barra-equipos-interior">
        <span className="etiqueta-barra-equipos">Relés</span>
        <div className="lista-equipos-barra" id="grid-equipos-dashboard" aria-live="polite">
          {reles.length === 0 ? (
            <span className="rango-referencia">Sin relés configurados</span>
          ) : (
            reles.map((r) => (
              <div
                key={r.canal}
                className="item-equipo item-equipo-chip"
                data-canal={r.canal}
                title={r.pinGpio ? `Canal ${r.canal} · GPIO ${r.pinGpio}` : `Canal ${r.canal}`}
              >
                <span className="nombre-equipo">
                  {r.nombre}
                  {r.automatico ? <span className="detalle-equipo"> · Auto</span> : null}
                </span>
                <span id={`dash-estado-rele-${r.canal}`} className={`estado-equipo ${r.encendido ? "encendido" : "apagado"}`}>
                  <span className="punto-estado-equipo" aria-hidden="true"></span>
                  <span className="texto-estado-equipo">{r.encendido ? "Encendido" : "Apagado"}</span>
                </span>
              </div>
            ))
          )}
        </div>
        {esAdministrador && (
          <Link to="/reles" className="enlace-gestionar-equipos">
            <span>Gestionar</span>
          </Link>
        )}
      </div>
    </section>
  );
}
