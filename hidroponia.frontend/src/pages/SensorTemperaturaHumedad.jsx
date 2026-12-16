import React, { useEffect } from "react";
import Layout from "../components/Layout";
import usePageStyles from "../components/usePageStyles";
import initCtrl1 from "../controllers/temperatura_humedad.js";

const PAGE_CSS = ["/css/temperatura_humedad.css"];

export default function SensorTemperaturaHumedad() {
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
          <h1>Temperatura y humedad del aire</h1>
          <p className="subtitulo-modulo">Temperatura y humedad del aire, medidas con el sensor DHT22: alertas, ajuste de desviación y conexión GPIO.</p>
        </header>

        <div className="ordenar-div">
          <div className="card">
            <header className="titulo-card">
              <h3>Alertas de temperatura y humedad del aire</h3>
              <button type="button" id="btn-estado-dht22" className="txt-descr activo" aria-pressed="true" aria-live="polite">
                <span id="estado-dht22">Activo</span>
              </button>
            </header>

            <form id="form-control-dht22" className="cuerpo-card" noValidate>
              <div className="fila-dos-cols">
                <div className="grupo-campo">
                  <label htmlFor="temp-min-aire" className="etiqueta-campo">Temperatura Mínima Aire °C</label>
                  <input type="number" id="temp-min-aire" name="tempMinimaAire" className="campo-control" min="-40.0" max="80.0" step="0.1" defaultValue="18.0" required />
                </div>

                <div className="grupo-campo">
                  <label htmlFor="temp-max-aire" className="etiqueta-campo">Temperatura Máxima Aire °C</label>
                  <input type="number" id="temp-max-aire" name="tempMaximaAire" className="campo-control" min="-40.0" max="80.0" step="0.1" defaultValue="28.0" required />
                </div>
              </div>

              <div className="fila-dos-cols">
                <div className="grupo-campo">
                  <label htmlFor="humedad-min-aire" className="etiqueta-campo">Humedad Relativa Mínima %</label>
                  <input type="number" id="humedad-min-aire" name="humedadMinima" className="campo-control" min="0" max="100" step="1" defaultValue="50" required />
                </div>

                <div className="grupo-campo">
                  <label htmlFor="humedad-max-aire" className="etiqueta-campo">Humedad Relativa Máxima %</label>
                  <input type="number" id="humedad-max-aire" name="humedadMaxima" className="campo-control" min="0" max="100" step="1" defaultValue="80" required />
                </div>
              </div>

              <p id="error-control-dht22" className="mensaje-error-form" role="alert" hidden></p>

              <footer className="acciones-card">
                <button type="submit" id="btn-guardar-control-dht22" className="btn-modal btn-modal-activar">
                  Guardar Configuración
                </button>
              </footer>
            </form>
          </div>

          <div className="card">
            <header className="titulo-card">
              <h3>Ajuste de desviación del sensor</h3>
            </header>

            <div className="cuerpo-card">
              <div className="paso-calibracion">
                <div className="paso-info">
                  <p className="texto-guia">
                    Si al comparar con un termohigrómetro patrón notas una diferencia constante, ingresa el valor de corrección correspondiente.
                  </p>

                  <div className="fila-dos-cols">
                    <div className="grupo-campo">
                      <label htmlFor="offset-temp-dht22" className="etiqueta-campo">Offset Temperatura °C</label>
                      <input type="number" id="offset-temp-dht22" name="offsetTemperatura" className="campo-control" min="-20.0" max="20.0" step="0.1" defaultValue="0.0" required />
                    </div>

                    <div className="grupo-campo">
                      <label htmlFor="offset-humedad-dht22" className="etiqueta-campo">Offset Humedad %</label>
                      <input type="number" id="offset-humedad-dht22" name="offsetHumedad" className="campo-control" min="-30.0" max="30.0" step="0.1" defaultValue="0.0" required />
                    </div>
                  </div>

                  <p id="error-calibracion-dht22" className="mensaje-error-form" role="alert" hidden></p>

                  <div className="acciones-card">
                    <button type="button" id="btn-aplicar-ajuste-dht22" className="btn-modal btn-modal-activar">
                      Aplicar Ajuste
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <details className="card card-tecnica-colapsable" id="bloque-tecnico-dht22">
            <summary className="titulo-card resumen-tecnico">
              <h3>Configuración Técnica y Conexión</h3>
              <span className="etiqueta-avanzado">Modo avanzado</span>
            </summary>

            <form id="form-tecnico-dht22" className="cuerpo-card" noValidate>
              <fieldset className="subseccion-tecnica">
                <legend className="subtitulo-tecnico">Pin Digital One-Wire</legend>

                <div className="grupo-campo">
                  <label htmlFor="tec-dht22-gpio" className="etiqueta-campo">Pin Digital de Datos</label>
                  <div className="campo-gpio-prefijo">
                    <span className="prefijo-gpio" aria-hidden="true">GPIO</span>
                    <input
                      type="number"
                      id="tec-dht22-gpio"
                      name="pinGpio"
                      className="campo-control input-gpio-num"
                      min="1"
                      max="48"
                      step="1"
                      defaultValue="6"
                      required
                    />
                  </div>
                </div>
              </fieldset>

              <p id="error-tecnico-dht22" className="mensaje-error-form" role="alert" hidden></p>

              <footer className="acciones-card acciones-tecnicas">
                <button type="button" id="btn-restaurar-fabrica-dht22" className="btn-modal btn-modal-cancelar">
                  Restaurar valores de fábrica
                </button>
                <button type="submit" id="btn-guardar-tecnico-dht22" className="btn-modal btn-modal-activar">
                  Guardar Configuración Técnica
                </button>
              </footer>
            </form>
          </details>
        </div>
      </Layout>

      <div id="modal-confirmacion-dht22" className="modal-overlay" hidden>
        <div className="modal-caja" role="dialog" aria-modal="true" aria-labelledby="modal-dht22-titulo" aria-describedby="modal-dht22-mensaje" aria-live="polite">
          <h4 id="modal-dht22-titulo" className="modal-titulo"></h4>
          <p id="modal-dht22-mensaje" className="modal-mensaje"></p>
          <div className="modal-acciones">
            <button type="button" id="btn-modal-cancelar-dht22" className="btn-modal btn-modal-cancelar">Cancelar</button>
            <button type="button" id="btn-modal-aceptar-dht22" className="btn-modal btn-modal-pausar">Aceptar</button>
          </div>
        </div>
      </div>

      <div id="toast-dht22" className="toast-notificacion" role="status" aria-live="polite" hidden></div>
    </>
  );
}
