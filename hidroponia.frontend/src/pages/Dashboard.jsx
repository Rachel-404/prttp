import React, { useEffect, useState } from "react";
import Icono from "../components/Icono";
import Layout from "../components/Layout";
import usePageStyles from "../components/usePageStyles";
import { TarjetasKpi, EstadoEquipos, useResumenDashboard } from "./dashboard/TarjetasKpi";
import FranjaAlertas from "./dashboard/FranjaAlertas";
import initCtrl2 from "../controllers/dashboard_charts.js";

const PAGE_CSS = ["/css/dashboard.css"];

const VISTAS_ORDEN = ["operacion", "salud", "historial"];
const RANGOS_EXPLORADOR = ["1h", "6h", "24h", "7d", "30d"];

function SelectorTiempoGrafica({ id, opciones }) {
  return (
    <>
      <label htmlFor={`periodo-${id}`} className="sr-only">Periodo de la gráfica</label>
      <select id={`periodo-${id}`} className="grafica-select-tiempo" defaultValue="24h">
        {opciones.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    </>
  );
}

function BarraFechasGrafica({ id }) {
  return (
    <div id={`fechas-wrap-${id}`} className="grafica-fechas-bar" hidden>
      <label className="grafica-fecha-campo">
        <span>Desde</span>
        <input type="date" id={`fecha-inicio-${id}`} className="grafica-fecha-input" />
      </label>
      <label className="grafica-fecha-campo">
        <span>Hasta</span>
        <input type="date" id={`fecha-fin-${id}`} className="grafica-fecha-input" />
      </label>
    </div>
  );
}

function EstadoVacioGrafica({ id, titulo, texto }) {
  return (
    <div id={id} className="grafica-vacia" hidden>
      <Icono nombre="circle-alert" />
      <b>{titulo}</b>
      <span>{texto}</span>
    </div>
  );
}

const OPCIONES_TIEMPO_SERIE = [
  { value: "1h", label: "1 h" },
  { value: "6h", label: "6 h" },
  { value: "24h", label: "24 h" },
  { value: "7d", label: "7 días" },
  { value: "30d", label: "30 días" },
  { value: "custom", label: "Entre fechas" }
];

export default function Dashboard() {
  usePageStyles(PAGE_CSS);
  const modelo = useResumenDashboard();
  const [pestanaActiva, setPestanaActiva] = useState("operacion");
  const [autoRotar, setAutoRotar] = useState(() => {
    if (typeof document === "undefined") return false;
    return (
      document.documentElement.classList.contains("axion-tv-mode") ||
      document.body.classList.contains("axion-tv-mode")
    );
  });
  const [rangoExplorador, setRangoExplorador] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("axion_dash_periodos_v1") || "{}");
      if (saved?.principal && typeof saved.principal.rango === "string") {
        return saved.principal.rango;
      }
    } catch {
      // ignore
    }
    return "24h";
  });

  useEffect(() => {
    const c2 = initCtrl2();
    return () => {
      if (typeof c2 === "function") c2();
    };
  }, []);

  useEffect(() => {
    if (!autoRotar) return undefined;
    const id = window.setInterval(() => {
      setPestanaActiva((prev) => {
        const idx = VISTAS_ORDEN.indexOf(prev);
        return VISTAS_ORDEN[(idx + 1) % VISTAS_ORDEN.length];
      });
    }, 15000);
    return () => window.clearInterval(id);
  }, [autoRotar]);

  const seleccionarPestana = (id) => {
    setAutoRotar(false);
    setPestanaActiva(id);
  };

  const seleccionarRangoExplorador = (rango) => {
    setRangoExplorador(rango);
    window.dispatchEvent(new CustomEvent("axion:explorador-rango", { detail: rango }));
  };

  useEffect(() => {
    const onRangoCustom = () => setRangoExplorador("");
    window.addEventListener("axion:explorador-rango-custom", onRangoCustom);
    return () => window.removeEventListener("axion:explorador-rango-custom", onRangoCustom);
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent("axion:dash-tab", { detail: pestanaActiva }));
    });
    return () => cancelAnimationFrame(raf);
  }, [pestanaActiva]);

  return (
    <>
      <Layout>
        <FranjaAlertas />

        <TarjetasKpi modelo={modelo} />

        <EstadoEquipos reles={modelo.reles} />

        <div className="dash-tabs-header">
          <nav className="dash-tabs-bar" role="tablist" aria-label="Vistas del panel de monitoreo">
            <button
              type="button"
              role="tab"
              aria-selected={pestanaActiva === "operacion"}
              className={`dash-tab-btn${pestanaActiva === "operacion" ? " activo" : ""}`}
              onClick={() => seleccionarPestana("operacion")}
            >
              <Icono nombre="activity" className="dash-tab-icon" />
              <span>Nutrientes y clima</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={pestanaActiva === "salud"}
              className={`dash-tab-btn${pestanaActiva === "salud" ? " activo" : ""}`}
              onClick={() => seleccionarPestana("salud")}
            >
              <Icono nombre="heart-pulse" className="dash-tab-icon" />
              <span>Térmica y salud</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={pestanaActiva === "historial"}
              className={`dash-tab-btn${pestanaActiva === "historial" ? " activo" : ""}`}
              onClick={() => seleccionarPestana("historial")}
            >
              <Icono nombre="chart-line" className="dash-tab-icon" />
              <span>Análisis e historial</span>
            </button>
          </nav>

          <button
            type="button"
            className={`dash-autorotate-btn${autoRotar ? " activo" : ""}`}
            aria-pressed={autoRotar}
            title="Alternar rotación automática cada 15 segundos"
            onClick={() => setAutoRotar((prev) => !prev)}
          >
            <Icono nombre={autoRotar ? "circle-pause" : "circle-play"} className="dash-tab-icon" />
            <span className="dash-autorotate-label">
              {autoRotar ? "Rotando cada 15 s" : "Presentación"}
            </span>
          </button>
        </div>

        {/* VISTA 1: NUTRIENTES Y CLIMA */}
        <div
          role="tabpanel"
          className={`dash-tab-panel${pestanaActiva === "operacion" ? " activo" : ""}`}
          hidden={pestanaActiva !== "operacion"}
        >
          <section className="analytics-grid" aria-label="Nutrientes y clima en tiempo real">
            <article className="card card-analitica card-analitica-mitad grafica-ligera">
              <header className="titulo-card encabezado-analitica">
                <h3>pH y EC · Canal</h3>
                <div className="controles-grafica-card">
                  <span className="leyenda-serie"><i className="punto-serie serie-ph" />pH <b id="leyenda-valor-ph">—</b></span>
                  <span className="leyenda-serie"><i className="punto-serie serie-ec" /><abbr title="Conductividad eléctrica">EC</abbr> <b id="leyenda-valor-ec">—</b></span>
                  <SelectorTiempoGrafica id="nutritiva" opciones={OPCIONES_TIEMPO_SERIE} />
                  <span id="badge-nutritiva" className="pill-analitica" hidden>Sin lecturas</span>
                </div>
              </header>
              <div className="cuerpo-analitica">
                <BarraFechasGrafica id="nutritiva" />
                <div className="canvas-analitica-wrap protagonista">
                  <canvas id="grafica-nutritiva" role="img" aria-label="pH y conductividad eléctrica en el canal de cultivo"></canvas>
                  <EstadoVacioGrafica id="vacio-nutritiva" titulo="Sin lecturas de pH ni EC" texto="No llegaron datos en este periodo. Revisa los sensores en Sensores y equipos." />
                </div>
              </div>
            </article>

            <article className="card card-analitica card-analitica-mitad grafica-ligera">
              <header className="titulo-card encabezado-analitica">
                <h3>Humedad y VPD · Cama</h3>
                <div className="controles-grafica-card">
                  <span className="leyenda-serie"><i className="punto-serie serie-vpd" /><abbr title="Déficit de presión de vapor">VPD</abbr> <b id="leyenda-valor-vpd">—</b></span>
                  <span className="leyenda-serie"><i className="punto-serie serie-humedad" />Humedad <b id="leyenda-valor-hum">—</b></span>
                  <SelectorTiempoGrafica id="vpd" opciones={OPCIONES_TIEMPO_SERIE} />
                  <span id="badge-vpd" className="pill-analitica" hidden>VPD -- kPa</span>
                </div>
              </header>
              <div className="cuerpo-analitica">
                <BarraFechasGrafica id="vpd" />
                <div className="canvas-analitica-wrap protagonista">
                  <canvas id="grafica-vpd" role="img" aria-label="Déficit de presión de vapor y humedad relativa en la cama de lechugas"></canvas>
                  <EstadoVacioGrafica id="vacio-vpd" titulo="Sin datos del sensor de aire" texto="El DHT22 no envía lecturas en este periodo. Revisa su conexión en la página del sensor." />
                </div>
              </div>
            </article>
          </section>
        </div>

        {/* VISTA 2: TÉRMICA Y SALUD */}
        <div
          role="tabpanel"
          className={`dash-tab-panel${pestanaActiva === "salud" ? " activo" : ""}`}
          hidden={pestanaActiva !== "salud"}
        >
          <section className="analytics-grid" aria-label="Balance térmico y salud del cultivo">
            <article className="card card-analitica card-analitica-mitad grafica-ligera">
              <header className="titulo-card encabezado-analitica">
                <h3>Agua vs Aire</h3>
                <div className="controles-grafica-card">
                  <SelectorTiempoGrafica id="termica" opciones={OPCIONES_TIEMPO_SERIE} />
                  <span id="badge-delta-termico" className="pill-analitica" title="Diferencia de temperatura entre el aire de la cama y el agua del canal">ΔT -- °C</span>
                </div>
              </header>
              <div className="cuerpo-analitica">
                <BarraFechasGrafica id="termica" />
                <div className="canvas-analitica-wrap protagonista">
                  <canvas id="grafica-termica" role="img" aria-label="Comparativa de temperatura del agua en canal y del aire en cama"></canvas>
                  <EstadoVacioGrafica id="vacio-termica" titulo="Sin lecturas de temperatura" texto="No llegaron datos térmicos del canal ni de la cama en este periodo." />
                </div>
              </div>
            </article>

            <article className="card card-analitica card-analitica-mitad grafica-ligera">
              <header className="titulo-card encabezado-analitica">
                <div>
                  <h3>Radar de Salud</h3>
                  <p className="subtitulo-analitica">Estado actual por variable</p>
                </div>
                <span id="badge-salud-global" className="pill-analitica">-- %</span>
              </header>
              <div className="cuerpo-analitica">
                <div className="canvas-analitica-wrap protagonista">
                  <canvas id="grafica-radar-salud" role="img" aria-label="Radar de salud global del cultivo"></canvas>
                  <EstadoVacioGrafica id="vacio-radar-salud" titulo="Sin lecturas activas" texto="Conecta los sensores en Sensores y equipos para calcular la salud del cultivo." />
                </div>
              </div>
            </article>
          </section>
        </div>

        {/* VISTA 3: ANÁLISIS E HISTORIAL */}
        <div
          role="tabpanel"
          className={`dash-tab-panel${pestanaActiva === "historial" ? " activo" : ""}`}
          hidden={pestanaActiva !== "historial"}
        >
          <section className="analytics-grid" aria-label="Estabilidad y perfil horario">
            <article className="card card-analitica card-analitica-mitad grafica-ligera">
              <header className="titulo-card encabezado-analitica">
                <h3>Estabilidad en Rango</h3>
                <div className="controles-grafica-card">
                  <SelectorTiempoGrafica id="estabilidad" opciones={OPCIONES_TIEMPO_SERIE} />
                  <span id="badge-estabilidad" className="pill-analitica">-- % prom.</span>
                </div>
              </header>
              <div className="cuerpo-analitica">
                <BarraFechasGrafica id="estabilidad" />
                <div className="canvas-analitica-wrap protagonista">
                  <canvas id="grafica-estabilidad" role="img" aria-label="Porcentaje de estabilidad en rango óptimo por sensor"></canvas>
                  <EstadoVacioGrafica id="vacio-estabilidad" titulo="Sin historial en este periodo" texto="No se registraron lecturas para calcular la estabilidad en rango." />
                </div>
              </div>
            </article>

            <article className="card card-analitica card-analitica-mitad grafica-ligera">
              <header className="titulo-card encabezado-analitica">
                <h3>Perfil horario</h3>
                <div className="controles-grafica-card">
                  <span className="leyenda-serie"><i className="punto-serie serie-agua" />Agua <b id="leyenda-perfil-agua">—</b></span>
                  <span className="leyenda-serie"><i className="punto-serie serie-aire" />Aire <b id="leyenda-perfil-aire">—</b></span>
                  <span className="leyenda-serie"><i className="punto-serie serie-vpd" />VPD <b id="leyenda-perfil-vpd">—</b></span>
                  <SelectorTiempoGrafica id="perfilHorario" opciones={OPCIONES_TIEMPO_SERIE} />
                  <span id="badge-perfil-horario" className="pill-analitica" hidden>Pico canal -- °C</span>
                </div>
              </header>
              <div className="cuerpo-analitica">
                <BarraFechasGrafica id="perfilHorario" />
                <div className="canvas-analitica-wrap protagonista">
                  <canvas id="grafica-perfil-horario" role="img" aria-label="Promedio por hora del día de temperatura del canal, aire de la cama y VPD"></canvas>
                  <EstadoVacioGrafica id="vacio-perfil-horario" titulo="Sin datos para perfil horario" texto="Aún no hay suficientes muestras en este periodo para agrupar por hora del día." />
                </div>
              </div>
            </article>
          </section>

          <section className="card card-tendencias" aria-label="Tendencias rápidas">
            <header className="titulo-card encabezado-tendencias">
              <h3>Explorador por Variable</h3>
              <div className="controles-tendencias">
                <div className="tendencia-rangos-bar" role="group" aria-label="Ventana de tiempo del explorador">
                  {RANGOS_EXPLORADOR.map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={`tendencia-rango-btn${rangoExplorador === r ? " activo" : ""}`}
                      aria-pressed={rangoExplorador === r}
                      onClick={() => seleccionarRangoExplorador(r)}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <label htmlFor="selector-tendencia" className="sr-only">Variable a graficar</label>
                <select id="selector-tendencia" className="selector-tendencia" defaultValue="ph">
                  <option value="ph">pH del Agua</option>
                  <option value="ec">Conductividad Eléctrica</option>
                  <option value="temp_agua">Temperatura del Agua</option>
                  <option value="temp_ambiente">Temperatura Ambiente</option>
                  <option value="humedad_ambiente">Humedad Relativa</option>
                  <option value="nivel_agua">Nivel del Contenedor</option>
                </select>
              </div>
            </header>

            <div className="cuerpo-tendencias">
              <div className="tendencias-layout">
                <div className="tendencias-grafica-col">
                  <div className="contenedor-canvas-tendencias">
                    <canvas id="grafica-tendencias" role="img" aria-label="Gráfica de tendencia histórica"></canvas>
                  </div>

                  <div id="leyenda-tendencias" className="leyenda-tendencias" aria-label="Leyenda de la gráfica"></div>
                </div>

                <aside className="tendencias-filtros-panel" aria-label="Filtros de fecha y hora para tendencias">
                  <h4 className="titulo-filtros-tendencia">Intervalo</h4>

                  <div className="campo-filtro-minimal">
                    <label htmlFor="tendencia-fecha-inicio" className="etiqueta-filtro-minimal">Fecha inicial</label>
                    <input type="date" id="tendencia-fecha-inicio" name="fechaInicioTendencia" className="input-filtro-minimal" />
                  </div>

                  <div className="campo-filtro-minimal">
                    <label htmlFor="tendencia-hora-inicio" className="etiqueta-filtro-minimal">Hora inicial</label>
                    <input type="time" id="tendencia-hora-inicio" name="horaInicioTendencia" className="input-filtro-minimal" defaultValue="00:00" />
                  </div>

                  <div className="campo-filtro-minimal">
                    <label htmlFor="tendencia-fecha-fin" className="etiqueta-filtro-minimal">Fecha final</label>
                    <input type="date" id="tendencia-fecha-fin" name="fechaFinTendencia" className="input-filtro-minimal" />
                  </div>

                  <div className="campo-filtro-minimal">
                    <label htmlFor="tendencia-hora-fin" className="etiqueta-filtro-minimal">Hora final</label>
                    <input type="time" id="tendencia-hora-fin" name="horaFinTendencia" className="input-filtro-minimal" defaultValue="23:59" />
                  </div>
                </aside>
              </div>
            </div>
          </section>
        </div>
      </Layout>
    </>
  );
}
