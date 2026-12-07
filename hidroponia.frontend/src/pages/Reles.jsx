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
      if (typeof c1 === 'function') c1();
    };
  }, []);

  return (
    <>
      <Layout plana>

            <header className="encabezado-modulo">
                <h1>Control de Equipos y Relés</h1>
                <p className="subtitulo-modulo">Activación manual, automatización por sensores, ciclos temporizados, horarios diarios y asignación de pines GPIO.</p>
            </header>
            <div className="reles-columna-unica">

                
                <section className="card card-reles" aria-label="Control manual y modo de operación">
                    <header className="titulo-card encabezado-reles">
                        <h3>Control Manual y Automatización por Sensores</h3>
                    </header>

                    <div className="cuerpo-card">
                        <div className="grid-reles-canales" id="grid-reles-canales" aria-live="polite"></div>
                    </div>
                </section>

                
                <section className="card card-tecnica-abierta" id="bloque-tecnico-reles" aria-label="Configuración técnica de pines">
                    <header className="titulo-card">
                        <h3>Configuración Técnica de Pines</h3>
                    </header>

                    <form id="form-tecnico-reles" className="cuerpo-card" noValidate>

                                <fieldset className="subseccion-tecnica">
                                    <legend className="subtitulo-tecnico">Asignación de Pines GPIO y Lógica de Disparo</legend>

                                    <div className="grid-pines-reles">
                                        {[
                                            [1, 16],
                                            [2, 17],
                                            [3, 18],
                                            [4, 8],
                                            [5, 42],
                                            [6, 41],
                                            [7, 40],
                                            [8, 39]
                                        ].map(([num, gpioDef]) => (
                                            <div className="grupo-campo" key={num}>
                                                <label htmlFor={`pin-rele-${num}`} className="etiqueta-campo">
                                                    Relé {num}
                                                </label>
                                                <div className="campo-gpio-prefijo">
                                                    <span className="prefijo-gpio" aria-hidden="true">GPIO</span>
                                                    <input
                                                        type="number"
                                                        id={`pin-rele-${num}`}
                                                        name={`pinRele${num}`}
                                                        className="campo-control input-gpio-num"
                                                        min="1"
                                                        max="48"
                                                        step="1"
                                                        defaultValue={gpioDef}
                                                        required
                                                    />
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="grupo-campo campo-logica-disparo">
                                        <label htmlFor="tec-rele-logica" className="etiqueta-campo">Lógica de Disparo del Módulo</label>
                                        <select id="tec-rele-logica" name="logicaDisparo" className="campo-control" defaultValue="low">
                                            <option value="low">Activo en Bajo / Low-Level Trigger</option>
                                            <option value="high">Activo en Alto / High-Level Trigger</option>
                                        </select>
                                    </div>
                                </fieldset>

                                <p id="error-tecnico-reles" className="mensaje-error-form" role="alert" hidden></p>

                                <footer className="acciones-card acciones-tecnicas">
                                    <button type="button" id="btn-restaurar-fabrica-reles" className="btn-modal btn-modal-cancelar">
                                        Restaurar valores de fábrica
                                    </button>
                                    <button type="submit" id="btn-guardar-tecnico-reles" className="btn-modal btn-modal-activar">
                                        Guardar Configuración Técnica
                                    </button>
                                </footer>

                            </form>
                </section>

            </div>
        
      </Layout>


    
    <div id="modal-confirmacion-reles" className="modal-overlay" hidden>
        <div className="modal-caja" role="dialog" aria-modal="true" aria-labelledby="modal-reles-titulo" aria-describedby="modal-reles-mensaje" aria-live="polite">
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
