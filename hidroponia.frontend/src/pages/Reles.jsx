import React, { useEffect } from "react";
import Layout from "../components/Layout";
import usePageStyles from "../components/usePageStyles";
import initCtrl1 from "../controllers/reles.js";

const PAGE_CSS = ["/css/reles.css"];

export default function Reles() {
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
          <h1>Control de Equipos y Relés</h1>
          <p className="subtitulo-modulo">
            Agrega relés dinámicos al ESP32-S3, personaliza su lógica de disparo y configura su operación manual o automática.
          </p>
        </header>

        <div className="reles-columna-unica">
          <section className="card card-reles" aria-label="Control manual y automatización por sensores">
            <header className="titulo-card encabezado-reles">
              <h3>Control Manual y Automatización por Sensores</h3>
            </header>

            <div className="cuerpo-card">
              <form id="form-agregar-rele" className="barra-crear-rele" noValidate>
                <div className="grupo-campo campo-crear-nombre">
                  <label htmlFor="nuevo-rele-nombre" className="etiqueta-campo">Nombre del relé</label>
                  <input
                    type="text"
                    id="nuevo-rele-nombre"
                    className="campo-control"
                    placeholder="Ej. Electrobomba 1"
                    maxLength={120}
                    required
                  />
                </div>

                <div className="grupo-campo campo-crear-pin">
                  <label htmlFor="nuevo-rele-pin" className="etiqueta-campo">Pin del ESP32-S3</label>
                  <div className="campo-gpio-prefijo">
                    <span className="prefijo-gpio" aria-hidden="true">GPIO</span>
                    <input
                      type="number"
                      id="nuevo-rele-pin"
                      className="campo-control input-gpio-num"
                      min="1"
                      max="48"
                      step="1"
                      placeholder="16"
                      required
                    />
                  </div>
                </div>

                <div className="accion-crear-rele">
                  <button type="submit" id="btn-agregar-rele" className="btn-modal btn-modal-activar">
                    + Agregar relé
                  </button>
                </div>
              </form>

              <p id="error-crear-rele" className="mensaje-error-form" role="alert" hidden></p>

              <div className="tabla-reles-wrap" id="contenedor-tabla-reles" aria-live="polite"></div>

              <footer className="acciones-card acciones-tecnicas">
                <button type="button" id="btn-guardar-config-reles" className="btn-modal btn-modal-activar">
                  Guardar configuración
                </button>
              </footer>
            </div>
          </section>
        </div>
      </Layout>

      <div id="modal-confirmacion-reles" className="modal-overlay" hidden>
        <div
          className="modal-caja"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reles-titulo"
          aria-describedby="modal-reles-mensaje"
          aria-live="polite"
        >
          <h4 id="modal-reles-titulo" className="modal-titulo"></h4>
          <p id="modal-reles-mensaje" className="modal-mensaje"></p>
          <div className="modal-acciones">
            <button type="button" id="btn-modal-cancelar-reles" className="btn-modal btn-modal-cancelar">Cancelar</button>
            <button type="button" id="btn-modal-aceptar-reles" className="btn-modal btn-modal-activar">Aceptar</button>
          </div>
        </div>
      </div>

      <div id="toast-reles" className="toast-notificacion" role="status" aria-live="polite" hidden></div>
    </>
  );
}
