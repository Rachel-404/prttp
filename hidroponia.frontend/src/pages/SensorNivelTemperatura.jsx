import React, { useEffect } from "react";
import Icono from "../components/Icono";
import Layout from "../components/Layout";
import usePageStyles from "../components/usePageStyles";
import initCtrl1 from "../controllers/nivel-agua.js";
import initCtrl2 from "../controllers/temperatura.js";
import initCtrl3 from "../controllers/nivel_temperatura_tabs.js";

const PAGE_CSS = ["/css/reportes.css", "/css/nivel-agua.css", "/css/temperatura.css"];

export default function SensorNivelTemperatura() {
  usePageStyles(PAGE_CSS);

  useEffect(() => {
    const c1 = initCtrl1();
    const c2 = initCtrl2();
    const c3 = initCtrl3();
    return () => {
      if (typeof c1 === "function") c1();
      if (typeof c2 === "function") c2();
      if (typeof c3 === "function") c3();
    };
  }, []);

  return (
    <>
      <Layout plana>
        <div className="modulo-reportes">
          <header className="encabezado-reportes">
            <div className="titulo-modulo-reportes">
              <h1>Nivel y Temperatura del Agua</h1>
              <p className="subtitulo-modulo">Contenedor de retorno y canal de cultivo.</p>
            </div>

            <nav className="barra-pestanas" role="tablist" aria-label="Sensores Físicos del Agua">
              <button type="button" id="tab-nivel-agua" className="btn-pestana activa" role="tab" aria-selected="true" aria-controls="panel-nivel-agua" data-tab="nivel">
                <Icono nombre="nivel" />
                <span>Nivel de Agua</span>
              </button>

              <button type="button" id="tab-temperatura" className="btn-pestana" role="tab" aria-selected="false" aria-controls="panel-temperatura" data-tab="temperatura">
                <Icono nombre="temp" />
                <span>Temperatura del Agua</span>
              </button>
            </nav>
          </header>

          {/* PESTAÑA 1: NIVEL DE AGUA LMP633 */}
          <section id="panel-nivel-agua" className="contenido-pestana" role="tabpanel" aria-labelledby="tab-nivel-agua">
            <div className="ordenar-div">
              <div className="card">
                <header className="titulo-card">
                  <h3>Rango del contenedor</h3>
                  <button type="button" id="btn-estado-na" className="txt-descr activo" aria-pressed="true" aria-live="polite">
                    <span id="estado-na">Activo</span>
                  </button>
                </header>

                <form id="form-control-na" className="cuerpo-card" noValidate>
                  <div className="grupo-campo">
                    <label htmlFor="unidad-principal-na" className="etiqueta-campo">Unidad</label>
                    <select id="unidad-principal-na" name="unidadPrincipal" className="campo-control" defaultValue="pct">
                      <option value="pct">Porcentaje</option>
                      <option value="cm">Centímetros</option>
                      <option value="L">Litros</option>
                      <option value="kPa">Kilopascales</option>
                      <option value="MPa">Megapascales</option>
                      <option value="mH2O">Metros columna de agua</option>
                      <option value="m">Metros</option>
                    </select>
                  </div>

                  <div className="fila-dos-cols">
                    <div className="grupo-campo">
                      <label htmlFor="nivel-minimo-na" className="etiqueta-campo">Nivel mínimo · cm</label>
                      <input type="number" id="nivel-minimo-na" name="nivelMinimoCm" className="campo-control" min="0" step="0.5" defaultValue="15" required />
                    </div>

                    <div className="grupo-campo">
                      <label htmlFor="nivel-maximo-na" className="etiqueta-campo">Nivel máximo · cm</label>
                      <input type="number" id="nivel-maximo-na" name="nivelMaximoCm" className="campo-control" min="0" step="0.5" defaultValue="90" required />
                    </div>
                  </div>

                  <p id="error-control-na" className="mensaje-error-form" role="alert" hidden></p>

                  <footer className="acciones-card">
                    <button type="submit" id="btn-guardar-control-na" className="btn-modal btn-modal-activar">
                      Guardar
                    </button>
                  </footer>
                </form>
              </div>

              <div className="card">
                <header className="titulo-card">
                  <h3>Calibración de cero</h3>
                </header>

                <div className="cuerpo-card">
                  <div className="paso-calibracion">
                    <div className="paso-info">
                      <div className="grupo-campo">
                        <label htmlFor="offset_cm" className="etiqueta-campo">Offset · cm</label>
                        <input type="number" id="offset_cm" name="offsetCm" className="campo-control" min="-100" max="100" step="0.1" defaultValue="0.0" required />
                      </div>
                    </div>
                    <div className="paso-accion">
                      <button type="button" id="btn-fijar-cero" className="btn-modal btn-modal-activar">
                        Fijar cero actual
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <details className="card card-tecnica-colapsable" id="bloque-tecnico-na">
                <summary className="titulo-card resumen-tecnico">
                  <h3>Conexión LMP633</h3>
                  <span className="etiqueta-avanzado">Avanzado</span>
                </summary>

                <form id="form-tecnico-na" className="cuerpo-card" noValidate>
                  <fieldset className="subseccion-tecnica">
                    <legend className="subtitulo-tecnico">Lazo 4–20 mA</legend>

                    <div className="fila-tres-cols">
                      <div className="grupo-campo">
                        <label htmlFor="tec-na-url" className="etiqueta-campo">Cápsula</label>
                        <select id="tec-na-url" name="rangoNominal" className="campo-control" defaultValue="C203G">
                          <option value="C203G">C203G · 0–20 kPa</option>
                          <option value="C403G">C403G · 0–40 kPa</option>
                          <option value="C104G">C104G · 0–100 kPa</option>
                        </select>
                      </div>

                      <div className="grupo-campo">
                        <label htmlFor="tec-na-shunt" className="etiqueta-campo">Shunt · Ω</label>
                        <input type="number" id="tec-na-shunt" name="resistenciaShunt" className="campo-control" min="10" max="165" step="1" defaultValue="150" required />
                      </div>

                      <div className="grupo-campo">
                        <label htmlFor="tec-na-adc-420" className="etiqueta-campo">Pin GPIO</label>
                        <div className="campo-gpio-prefijo">
                          <span className="prefijo-gpio" aria-hidden="true">GPIO</span>
                          <input
                            type="number"
                            id="tec-na-adc-420"
                            name="pinAdc420"
                            className="campo-control input-gpio-num"
                            min="1"
                            max="10"
                            step="1"
                            defaultValue="9"
                            required
                          />
                        </div>
                      </div>
                    </div>
                  </fieldset>

                  <p id="error-tecnico-na" className="mensaje-error-form" role="alert" hidden></p>

                  <footer className="acciones-card acciones-tecnicas">
                    <button type="button" id="btn-restaurar-fabrica-na" className="btn-modal btn-modal-cancelar">
                      Restaurar
                    </button>
                    <button type="submit" id="btn-guardar-tecnico-na" className="btn-modal btn-modal-activar">
                      Guardar
                    </button>
                  </footer>
                </form>
              </details>
            </div>
          </section>

          {/* PESTAÑA 2: TEMPERATURA DEL AGUA DS18B20 */}
          <section id="panel-temperatura" className="contenido-pestana" role="tabpanel" aria-labelledby="tab-temperatura" hidden>
            <div className="ordenar-div">
              <div className="card">
                <header className="titulo-card">
                  <h3>Rango del canal</h3>
                  <button type="button" id="btn-estado-temp" className="txt-descr activo" aria-pressed="true" aria-live="polite">
                    <span id="estado-temp">Activo</span>
                  </button>
                </header>

                <form id="form-control-temp" className="cuerpo-card" noValidate>
                  <div className="fila-dos-cols">
                    <div className="grupo-campo">
                      <label htmlFor="temp-minimo-agua" className="etiqueta-campo">Mínima · °C</label>
                      <input type="number" id="temp-minimo-agua" name="tempMinimaAgua" className="campo-control" min="-55.0" max="125.0" step="0.1" defaultValue="18.0" required />
                    </div>

                    <div className="grupo-campo">
                      <label htmlFor="temp-maximo-agua" className="etiqueta-campo">Máxima · °C</label>
                      <input type="number" id="temp-maximo-agua" name="tempMaximaAgua" className="campo-control" min="-55.0" max="125.0" step="0.1" defaultValue="24.0" required />
                    </div>
                  </div>

                  <div className="fila-switch">
                    <label htmlFor="btn-compensar-otros" className="etiqueta-campo">Compensar conductividad EC</label>
                    <button type="button" id="btn-compensar-otros" className="txt-descr activo" aria-pressed="true" aria-live="polite">
                      <span id="texto-compensar-otros">Activada</span>
                    </button>
                  </div>

                  <p id="error-control-temp" className="mensaje-error-form" role="alert" hidden></p>

                  <footer className="acciones-card">
                    <button type="submit" id="btn-guardar-control-temp" className="btn-modal btn-modal-activar">
                      Guardar
                    </button>
                  </footer>
                </form>
              </div>

              <div className="card">
                <header className="titulo-card">
                  <h3>Ajuste de lectura</h3>
                </header>

                <div className="cuerpo-card">
                  <div className="paso-calibracion">
                    <div className="paso-info">
                      <div className="fila-calibracion-temp">
                        <div className="grupo-campo campo-calibracion-temp">
                          <label htmlFor="offset-temp-calibracion" className="etiqueta-campo">Offset · °C</label>
                          <input type="number" id="offset-temp-calibracion" name="offsetTemperatura" className="campo-control" min="-20.0" max="20.0" step="0.1" defaultValue="0.0" required />
                        </div>
                        <div className="paso-accion">
                          <button type="button" id="btn-aplicar-ajuste-temp" className="btn-modal btn-modal-activar">
                            Aplicar
                          </button>
                        </div>
                      </div>

                      <p id="error-calibracion-temp" className="mensaje-error-form" role="alert" hidden></p>
                    </div>
                  </div>
                </div>
              </div>

              <details className="card card-tecnica-colapsable" id="bloque-tecnico-temp">
                <summary className="titulo-card resumen-tecnico">
                  <h3>Conexión DS18B20</h3>
                  <span className="etiqueta-avanzado">Avanzado</span>
                </summary>

                <form id="form-tecnico-temp" className="cuerpo-card" noValidate>
                  <fieldset className="subseccion-tecnica">
                    <legend className="subtitulo-tecnico">Bus 1-Wire</legend>

                    <div className="fila-dos-cols">
                      <div className="grupo-campo">
                        <label htmlFor="tec-temp-pin-data" className="etiqueta-campo">Pin DATA</label>
                        <div className="campo-gpio-prefijo">
                          <span className="prefijo-gpio" aria-hidden="true">GPIO</span>
                          <input
                            type="number"
                            id="tec-temp-pin-data"
                            name="pinData"
                            className="campo-control input-gpio-num"
                            min="1"
                            max="48"
                            step="1"
                            defaultValue="7"
                            required
                          />
                        </div>
                      </div>

                      <div className="grupo-campo">
                        <label htmlFor="tec-temp-resolucion" className="etiqueta-campo">Resolución</label>
                        <select id="tec-temp-resolucion" name="resolucionBits" className="campo-control" defaultValue="12">
                          <option value="12">12 bits · 0.0625 °C</option>
                          <option value="11">11 bits · 0.125 °C</option>
                          <option value="10">10 bits · 0.25 °C</option>
                          <option value="9">9 bits · 0.5 °C</option>
                        </select>
                      </div>
                    </div>
                  </fieldset>

                  <p id="error-tecnico-temp" className="mensaje-error-form" role="alert" hidden></p>

                  <footer className="acciones-card acciones-tecnicas">
                    <button type="button" id="btn-restaurar-fabrica-temp" className="btn-modal btn-modal-cancelar">
                      Restaurar
                    </button>
                    <button type="submit" id="btn-guardar-tecnico-temp" className="btn-modal btn-modal-activar">
                      Guardar
                    </button>
                  </footer>
                </form>
              </details>
            </div>
          </section>
        </div>
      </Layout>

      <div id="modal-confirmacion-na" className="modal-overlay" hidden>
        <div className="modal-caja" role="dialog" aria-modal="true" aria-labelledby="modal-na-titulo" aria-describedby="modal-na-mensaje" aria-live="polite">
          <h4 id="modal-na-titulo" className="modal-titulo"></h4>
          <p id="modal-na-mensaje" className="modal-mensaje"></p>
          <div className="modal-acciones">
            <button type="button" id="btn-modal-cancelar-na" className="btn-modal btn-modal-cancelar">Cancelar</button>
            <button type="button" id="btn-modal-aceptar-na" className="btn-modal btn-modal-pausar">Aceptar</button>
          </div>
        </div>
      </div>

      <div id="toast-na" className="toast-notificacion" role="status" aria-live="polite" hidden></div>

      <div id="modal-confirmacion-temp" className="modal-overlay" hidden>
        <div className="modal-caja" role="dialog" aria-modal="true" aria-live="polite" aria-labelledby="modal-temp-titulo" aria-describedby="modal-temp-mensaje">
          <h4 id="modal-temp-titulo" className="modal-titulo"></h4>
          <p id="modal-temp-mensaje" className="modal-mensaje"></p>
          <footer className="modal-acciones">
            <button type="button" id="btn-modal-cancelar-temp" className="btn-modal btn-modal-cancelar">Cancelar</button>
            <button type="button" id="btn-modal-aceptar-temp" className="btn-modal btn-modal-pausar">Aceptar</button>
          </footer>
        </div>
      </div>

      <div id="toast-temp" className="toast-notificacion" role="status" aria-live="polite" hidden></div>
    </>
  );
}
