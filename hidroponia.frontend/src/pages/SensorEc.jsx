import React, { useEffect } from "react";
import Layout from "../components/Layout";
import usePageStyles from "../components/usePageStyles";
import initCtrl1 from "../controllers/ec.js";

const PAGE_CSS = ["/css/ec.css"];

export default function SensorEc() {
  usePageStyles(PAGE_CSS);

  useEffect(() => {
    const c1 = initCtrl1();
    return () => {
      if (typeof c1 === "function") c1();
    };
  }, []);

  return (
    <>
      <Layout plana>
        <header className="encabezado-modulo">
          <h1>Conductividad EC y TDS</h1>
          <p className="subtitulo-modulo">Rango de nutrientes y calibración del canal.</p>
        </header>

        <div className="ordenar-div">
          <div className="card">
            <header className="titulo-card">
              <h3>Rango de nutrientes</h3>
              <button type="button" id="btn-estado-ec" className="txt-descr activo" aria-pressed="true" aria-live="polite">
                <span id="estado-ec">Activo</span>
              </button>
            </header>

            <form id="form-control-ec" className="cuerpo-card" noValidate>
              <div className="fila-umbrales-ec">
                <div className="grupo-campo">
                  <label htmlFor="ec-minimo" className="etiqueta-campo">EC mínima · mS/cm</label>
                  <input type="number" id="ec-minimo" name="ecMinimo" className="campo-control" min="0.0" max="2.0" step="0.01" defaultValue="0.80" required />
                </div>

                <div className="grupo-campo">
                  <label htmlFor="ec-maximo" className="etiqueta-campo">EC máxima · mS/cm</label>
                  <input type="number" id="ec-maximo" name="ecMaximo" className="campo-control" min="0.0" max="2.0" step="0.01" defaultValue="1.80" required />
                </div>

                <div className="grupo-campo">
                  <label htmlFor="tds-minimo" className="etiqueta-campo">TDS mínimo · ppm</label>
                  <input type="number" id="tds-minimo" name="tdsMinimo" className="campo-control" min="0" max="1000" step="1" defaultValue="400" required />
                </div>

                <div className="grupo-campo">
                  <label htmlFor="tds-maximo" className="etiqueta-campo">TDS máximo · ppm</label>
                  <input type="number" id="tds-maximo" name="tdsMaximo" className="campo-control" min="0" max="1000" step="1" defaultValue="900" required />
                </div>
              </div>

              <div className="fila-switch">
                <label htmlFor="btn-compensacion-ec" className="etiqueta-campo">Compensación térmica</label>
                <button type="button" id="btn-compensacion-ec" className="txt-descr activo" aria-pressed="true">
                  <span id="texto-compensacion-ec">Activada</span>
                </button>
              </div>

              <div className="grupo-campo">
                <label htmlFor="sonda-temp-asociada" className="etiqueta-campo">Fuente de temperatura</label>
                <select id="sonda-temp-asociada" name="sondaTempAsociada" className="campo-control" defaultValue="ds18b20">
                  <option value="ds18b20">Sonda DS18B20</option>
                  <option value="fijo25">Manual fija</option>
                </select>
              </div>

              <div id="grupo-ec-temp-manual" className="grupo-campo" hidden>
                <label htmlFor="ec-temp-manual" className="etiqueta-campo">Temperatura fija · °C</label>
                <input type="number" id="ec-temp-manual" name="tempManualAtc" className="campo-control" min="0" max="50" step="0.1" defaultValue="25.0" />
              </div>

              <p id="estado-atc-ec" className="celda-estado estado-normal" aria-live="polite">
                <span className="punto-estado" aria-hidden="true"></span>
                <span id="texto-estado-atc-ec">Compensación activa desde DS18B20</span>
              </p>

              <p id="error-control-ec" className="mensaje-error-form" role="alert" hidden></p>

              <footer className="acciones-card">
                <button type="submit" id="btn-guardar-control-ec" className="btn-modal btn-modal-activar">
                  Guardar
                </button>
              </footer>
            </form>
          </div>

          <div className="card">
            <header className="titulo-card">
              <h3>Calibración</h3>
            </header>

            <div className="cuerpo-card">
              <div className="paso-calibracion">
                <div className="paso-info">
                  <p className="texto-guia">Sumerge la sonda en la solución patrón y espera 1 minuto.</p>

                  <div className="fila-calibracion-ec">
                    <div className="grupo-campo campo-calibracion-ec">
                      <label htmlFor="valor-solucion-estandar" className="etiqueta-campo">Solución patrón · mS/cm</label>
                      <input type="number" id="valor-solucion-estandar" name="solucionEstandar" className="campo-control" min="0.01" max="20.00" step="0.01" defaultValue="1.41" required />
                    </div>
                    <div className="paso-accion">
                      <button type="button" id="btn-calibrar-ec" className="btn-modal btn-modal-activar">
                        Calibrar
                      </button>
                    </div>
                  </div>

                  <p id="error-calibracion-ec" className="mensaje-error-form" role="alert" hidden></p>
                </div>
              </div>
            </div>
          </div>

          <details className="card card-tecnica-colapsable" id="bloque-tecnico-ec">
            <summary className="titulo-card resumen-tecnico">
              <h3>Conexión y factores</h3>
              <span className="etiqueta-avanzado">Avanzado</span>
            </summary>

            <form id="form-tecnico-ec" className="cuerpo-card" noValidate>
              <fieldset className="subseccion-tecnica">
                <legend className="subtitulo-tecnico">Entrada analógica y conversión</legend>

                <div className="grid-tecnico-adc">
                  <div className="grupo-campo">
                    <label htmlFor="tec-ec-gpio" className="etiqueta-campo">Pin GPIO</label>
                    <div className="campo-gpio-prefijo">
                      <span className="prefijo-gpio" aria-hidden="true">GPIO</span>
                      <input
                        type="number"
                        id="tec-ec-gpio"
                        name="gpioAdc"
                        className="campo-control input-gpio-num"
                        min="1"
                        max="10"
                        step="1"
                        defaultValue="5"
                        required
                      />
                    </div>
                  </div>

                  <div className="grupo-campo">
                    <label htmlFor="tec-ec-atenuacion" className="etiqueta-campo">Atenuación</label>
                    <select id="tec-ec-atenuacion" name="atenuacionAdc" className="campo-control" defaultValue="11db">
                      <option value="11db">11 dB · Recomendado</option>
                      <option value="6db">6 dB</option>
                      <option value="2.5db">2.5 dB</option>
                      <option value="0db">0 dB</option>
                    </select>
                  </div>

                  <div className="grupo-campo">
                    <label htmlFor="ec-factor-k" className="etiqueta-campo">Factor de sonda k</label>
                    <input type="number" id="ec-factor-k" name="factorCalibracionK" className="campo-control" min="0.10" max="5.00" step="0.01" defaultValue="1.00" required />
                  </div>

                  <div className="grupo-campo">
                    <label htmlFor="tec-ec-kvalue" className="etiqueta-campo">Factor TDS</label>
                    <input type="number" id="tec-ec-kvalue" name="kValue" className="campo-control" min="0.10" max="1.00" step="0.01" defaultValue="0.50" required />
                  </div>

                  <div className="grupo-campo">
                    <label htmlFor="tec-ec-alpha" className="etiqueta-campo">Coeficiente térmico α</label>
                    <input type="number" id="tec-ec-alpha" name="coeficienteTermico" className="campo-control" min="0.001" max="0.100" step="0.001" defaultValue="0.02" required />
                  </div>
                </div>
              </fieldset>

              <p id="error-tecnico-ec" className="mensaje-error-form" role="alert" hidden></p>

              <footer className="acciones-card acciones-tecnicas">
                <button type="button" id="btn-restaurar-fabrica-ec" className="btn-modal btn-modal-cancelar">
                  Restaurar
                </button>
                <button type="submit" id="btn-guardar-tecnico-ec" className="btn-modal btn-modal-activar">
                  Guardar
                </button>
              </footer>
            </form>
          </details>
        </div>
      </Layout>

      <div id="modal-confirmacion-ec" className="modal-overlay" hidden>
        <div className="modal-caja" role="dialog" aria-modal="true" aria-labelledby="modal-ec-titulo" aria-describedby="modal-ec-mensaje" aria-live="polite">
          <h4 id="modal-ec-titulo" className="modal-titulo"></h4>
          <p id="modal-ec-mensaje" className="modal-mensaje"></p>
          <div className="modal-acciones">
            <button type="button" id="btn-modal-cancelar-ec" className="btn-modal btn-modal-cancelar">Cancelar</button>
            <button type="button" id="btn-modal-aceptar-ec" className="btn-modal btn-modal-pausar">Aceptar</button>
          </div>
        </div>
      </div>

      <div id="toast-ec" className="toast-notificacion" role="status" aria-live="polite" hidden></div>
    </>
  );
}
