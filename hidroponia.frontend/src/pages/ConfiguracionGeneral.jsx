import React, { useEffect, useState } from "react";
import Layout from "../components/Layout";
import usePageStyles from "../components/usePageStyles";
import initCtrl1 from "../controllers/configuracion.js";
import initNotificaciones from "../controllers/notificaciones_correo.js";

const PAGE_CSS = ["/css/configuracion.css"];

const PESTANAS_CONFIG = [
  { id: "cuenta", etiqueta: "Cuenta" },
  { id: "notificaciones", etiqueta: "Notificaciones" },
  { id: "apariencia", etiqueta: "Apariencia" },
  { id: "auditoria", etiqueta: "Auditoría" }
];

export default function ConfiguracionGeneral() {
  usePageStyles(PAGE_CSS);
  const [tabActiva, setTabActiva] = useState("cuenta");

  useEffect(() => {
    const c1 = initCtrl1();
    const c2 = initNotificaciones();
    return () => {
      if (typeof c1 === 'function') c1();
      if (typeof c2 === 'function') c2();
    };
  }, []);

  return (
    <>
      <Layout plana>

            <header className="encabezado-config">
                <h1>Configuración General</h1>
                <p className="subtitulo-pagina">Gestiona la cuenta administrativa, notificaciones, apariencia y auditoría del sistema.</p>
                <nav className="barra-pestanas-config" role="tablist" aria-label="Secciones de Configuración General">
                    {PESTANAS_CONFIG.map((tab) => {
                        const activa = tabActiva === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={activa}
                                className={`btn-pestana-config${activa ? " activa" : ""}`}
                                onClick={() => setTabActiva(tab.id)}
                            >
                                {tab.etiqueta}
                            </button>
                        );
                    })}
                </nav>
            </header>

            <div className="config-dos-columnas">

                
                <article className="card card-config-ancha" hidden={tabActiva !== "cuenta"}>
                    <header className="titulo-card">
                        <h3>Cuenta Administrativa</h3>
                    </header>

                    <form id="form-cuenta-admin" className="cuerpo-card" noValidate>
                        
                        <div className="perfil-admin">
                            <div id="perfil-avatar-display" className="avatar-admin" aria-hidden="true">AU</div>
                            <div className="datos-perfil-admin">
                                <p id="perfil-nombre-display" className="rol-admin">Administrador Único</p>
                                <p id="perfil-correo-display" className="correo-admin">admin@universidad.edu</p>
                            </div>
                        </div>

                        
                        <div className="grid-cuenta-campos">
                            <div className="grupo-campo">
                                <label htmlFor="nombre-visible" className="etiqueta-campo">Nombre Visible</label>
                                <input type="text" id="nombre-visible" name="nombreVisible" className="campo-control" defaultValue="Ing. Soporte Principal" required />
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="correo-alertas" className="etiqueta-campo">Correo de Alertas</label>
                                <input type="email" id="correo-alertas" name="correoAlertas" className="campo-control" defaultValue="admin@universidad.edu" required />
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="password-actual" className="etiqueta-campo">Contraseña Actual</label>
                                <input type="password" id="password-actual" name="passwordActual" className="campo-control" autoComplete="current-password" />
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="password-nueva" className="etiqueta-campo">Nueva Contraseña</label>
                                <input type="password" id="password-nueva" name="passwordNueva" className="campo-control" autoComplete="new-password" />
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="password-confirmar" className="etiqueta-campo">Confirmar Nueva Contraseña</label>
                                <input type="password" id="password-confirmar" name="passwordConfirmar" className="campo-control" autoComplete="new-password" />
                            </div>
                        </div>

                        <p id="error-cuenta-admin" className="mensaje-error-form" role="alert" hidden></p>

                        
                        <footer className="acciones-card acciones-cuenta">
                            <a href="#" id="enlace-regenerar-seguridad" className="enlace-seguridad">
                                <svg className="icono-llave-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
                                </svg>
                                <span>Regenerar Token / Cambiar Contraseña</span>
                            </a>

                            <button type="submit" id="btn-guardar-cuenta" className="btn-modal btn-modal-activar">
                                Guardar Cambios
                            </button>
                        </footer>
                    </form>
                </article>

                <article className="card card-config-ancha" hidden={tabActiva !== "notificaciones"}>
                    <header className="titulo-card">
                        <h3>Notificaciones por Correo</h3>
                    </header>

                    <form id="form-notificaciones" className="cuerpo-card" noValidate>
                        <p id="estado-smtp" className="texto-guia">Cargando configuración de correo…</p>

                        <div className="grid-cuenta-campos">
                            <div className="grupo-campo">
                                <label htmlFor="correo-principal-alertas" className="etiqueta-campo">Correo Principal</label>
                                <input type="email" id="correo-principal-alertas" className="campo-control" disabled />
                                <small className="texto-guia">Corresponde al correo de la cuenta administrativa. Se edita en la pestaña Cuenta.</small>
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="intervalo-correo" className="etiqueta-campo">Repetir aviso si la alerta sigue activa</label>
                                <select id="intervalo-correo" className="campo-control" defaultValue="120">
                                    <option value="30">Cada 30 minutos</option>
                                    <option value="60">Cada hora</option>
                                    <option value="120">Cada 2 horas</option>
                                    <option value="180">Cada 3 horas</option>
                                    <option value="360">Cada 6 horas</option>
                                    <option value="720">Cada 12 horas</option>
                                    <option value="1440">Una vez al día</option>
                                </select>
                                <small className="texto-guia">Los cambios de severidad, la vuelta a la normalidad y la desconexión de un sensor se avisan siempre al momento.</small>
                            </div>

                            <div className="grupo-campo" style={{ gridColumn: "1 / -1" }}>
                                <label htmlFor="correos-extra" className="etiqueta-campo">Destinatarios Adicionales</label>
                                <textarea id="correos-extra" className="campo-control" rows="3" placeholder={"uno por línea, por ejemplo:\ncompanero@gmail.com"}></textarea>
                                <small id="guia-correos-extra" className="texto-guia">Hasta 9 correos, uno por línea o separados por comas. Todos reciben las mismas alertas.</small>
                            </div>
                        </div>

                        <p id="error-notificaciones" className="mensaje-error-form" role="alert" hidden></p>

                        <footer className="acciones-card" style={{ gap: "10px", flexWrap: "wrap" }}>
                            <button type="button" id="btn-probar-correo" className="btn-modal btn-modal-cancelar">
                                Enviar Correo de Prueba
                            </button>
                            <button type="submit" id="btn-guardar-notificaciones" className="btn-modal btn-modal-activar">
                                Guardar Notificaciones
                            </button>
                        </footer>
                    </form>
                </article>

                <article className="card card-config-ancha" hidden={tabActiva !== "notificaciones"}>
                    <header className="titulo-card">
                        <h3>Alertas por Sensor</h3>
                    </header>

                    <form id="form-alertas-sensores" className="cuerpo-card" noValidate>
                        <p className="texto-guia">
                            Controla de forma independiente qué sensores emiten alertas, envían correo, omiten avisos preventivos o ajustan su margen de advertencia antes de llegar al límite.
                        </p>

                        <div className="tabla-scroll">
                            <table className="tabla-alertas-sensores" aria-label="Personalización de alertas por sensor">
                                <thead>
                                    <tr>
                                        <th>Sensor</th>
                                        <th>Alertas</th>
                                        <th>Correo</th>
                                        <th>Solo críticas</th>
                                        <th>Margen aviso %</th>
                                    </tr>
                                </thead>
                                <tbody id="tbody-alertas-sensores">
                                    <tr>
                                        <td colSpan="5" className="texto-guia">Cargando sensores…</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        <p id="error-alertas-sensores" className="mensaje-error-form" role="alert" hidden></p>

                        <footer className="acciones-card">
                            <button type="submit" id="btn-guardar-alertas-sensores" className="btn-modal btn-modal-activar">
                                Guardar Reglas por Sensor
                            </button>
                        </footer>
                    </form>
                </article>


                <article className="card card-config-ancha" hidden={tabActiva !== "apariencia"}>
                    <header className="titulo-card">
                        <h3>Apariencia y Accesibilidad</h3>
                    </header>

                    <form id="form-apariencia" className="cuerpo-card" noValidate>
                        <div className="grupo-campo campo-tema-limitado">
                            <label htmlFor="select-tema-general" className="etiqueta-campo">Tema de la Interfaz</label>
                            <select id="select-tema-general" name="tema" className="campo-control" defaultValue="oscuro">
                                <option value="oscuro">Modo Oscuro</option>
                                <option value="claro">Modo Claro</option>
                                <option value="sistema">Sincronizar con el Sistema</option>
                            </select>
                        </div>

                        <div className="subgrupo-tipografia">
                            <h4 className="subtitulo-bloque">Configuración Tipográfica</h4>

                            <div className="grid-tipografia-tres">
                                <div className="grupo-campo">
                                    <span id="label-font-title" className="etiqueta-campo">Tamaño de Títulos Principales</span>
                                    <div className="stepper-control" role="group" aria-labelledby="label-font-title" data-stepper="titlePx" data-min="24" data-max="56" data-step="2">
                                        <button type="button" className="btn-modal btn-modal-cancelar stepper-btn" data-accion="decrementar" aria-label="Disminuir tamaño de títulos principales">-</button>
                                        <span id="valor-font-title" className="stepper-valor" aria-live="polite">24 px</span>
                                        <button type="button" className="btn-modal btn-modal-cancelar stepper-btn" data-accion="incrementar" aria-label="Aumentar tamaño de títulos principales">+</button>
                                    </div>
                                    <small className="texto-guia">Rango: 24 – 56 px</small>
                                </div>

                                <div className="grupo-campo">
                                    <span id="label-font-subtitle" className="etiqueta-campo">Tamaño de Subtítulos</span>
                                    <div className="stepper-control" role="group" aria-labelledby="label-font-subtitle" data-stepper="subtitlePx" data-min="18" data-max="36" data-step="2">
                                        <button type="button" className="btn-modal btn-modal-cancelar stepper-btn" data-accion="decrementar" aria-label="Disminuir tamaño de subtítulos">-</button>
                                        <span id="valor-font-subtitle" className="stepper-valor" aria-live="polite">18 px</span>
                                        <button type="button" className="btn-modal btn-modal-cancelar stepper-btn" data-accion="incrementar" aria-label="Aumentar tamaño de subtítulos">+</button>
                                    </div>
                                    <small className="texto-guia">Rango: 18 – 36 px</small>
                                </div>

                                <div className="grupo-campo">
                                    <span id="label-font-base" className="etiqueta-campo">Tamaño del Texto General</span>
                                    <div className="stepper-control" role="group" aria-labelledby="label-font-base" data-stepper="basePx" data-min="12" data-max="24" data-step="1">
                                        <button type="button" className="btn-modal btn-modal-cancelar stepper-btn" data-accion="decrementar" aria-label="Disminuir tamaño del texto general">-</button>
                                        <span id="valor-font-base" className="stepper-valor" aria-live="polite">14 px</span>
                                        <button type="button" className="btn-modal btn-modal-cancelar stepper-btn" data-accion="incrementar" aria-label="Aumentar tamaño del texto general">+</button>
                                    </div>
                                    <small className="texto-guia">Rango: 12 – 24 px</small>
                                </div>
                            </div>
                        </div>

                        <footer className="acciones-card">
                            <button type="submit" id="btn-aplicar-apariencia" className="btn-modal btn-modal-activar">
                                Aplicar Apariencia
                            </button>
                        </footer>
                    </form>
                </article>

                
                <section className="card card-config-ancha" aria-label="Bitácora de Auditoría de Configuración" hidden={tabActiva !== "auditoria"}>
                    <header className="titulo-card">
                        <h3>Bitácora de Auditoría de Configuración</h3>
                    </header>

                    <div className="cuerpo-card">
                        <p className="texto-guia">Registro cronológico inmutable de modificaciones realizadas sobre parámetros críticos, umbrales y hardware.</p>

                        <div className="barra-filtros-auditoria-grid">
                            <div className="grupo-campo campo-busqueda-auditoria">
                                <label htmlFor="filtro-auditoria-busqueda" className="etiqueta-campo">Buscar</label>
                                <input
                                    type="search"
                                    id="filtro-auditoria-busqueda"
                                    className="campo-control"
                                    placeholder="Parámetro, valor o responsable..."
                                    autoComplete="off"
                                />
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="filtro-auditoria-modulo" className="etiqueta-campo">Módulo</label>
                                <select id="filtro-auditoria-modulo" className="campo-control" defaultValue="todos">
                                    <option value="todos">Todos los módulos</option>
                                    <option value="pH">Sensor de pH</option>
                                    <option value="Conductividad">Conductividad / TDS</option>
                                    <option value="Nivel">Nivel de Agua</option>
                                    <option value="Temperatura del Agua">Temperatura del Agua</option>
                                    <option value="aire">Sensor del Aire</option>
                                    <option value="Control de Equipos">Control de Equipos</option>
                                    <option value="Asistente Voz">Asistente Axion</option>
                                    <option value="Nodo ESP32-S3">Controlador Maestro</option>
                                    <option value="Cuenta Administrativa">Cuenta Administrativa</option>
                                    <option value="Notificaciones">Notificaciones por Correo</option>
                                    <option value="Respaldos y Retención">Respaldos y Retención</option>
                                    <option value="Sistema y Tipografía">Sistema y Tipografía</option>
                                </select>
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="filtro-auditoria-desde" className="etiqueta-campo">Desde</label>
                                <input type="date" id="filtro-auditoria-desde" className="campo-control campo-fecha-auditoria" />
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="filtro-auditoria-hasta" className="etiqueta-campo">Hasta</label>
                                <input type="date" id="filtro-auditoria-hasta" className="campo-control campo-fecha-auditoria" />
                            </div>

                            <div className="acciones-filtros-auditoria">
                                <button type="button" id="btn-limpiar-auditoria" className="btn-modal btn-modal-cancelar">
                                    Limpiar
                                </button>
                                <button type="button" id="btn-exportar-auditoria-csv" className="btn-modal btn-modal-activar">
                                    Exportar PDF
                                </button>
                            </div>
                        </div>

                        <div className="contenedor-tabla-registros">
                            <table className="tabla-historial" aria-label="Bitácora de auditoría de configuración">
                                <thead>
                                    <tr>
                                        <th>Fecha y Hora</th>
                                        <th>Módulo</th>
                                        <th>Parámetro Modificado</th>
                                        <th>Detalle del Cambio</th>
                                        <th>Responsable</th>
                                    </tr>
                                </thead>
                                <tbody id="tbody-auditoria-sistema" aria-live="polite"></tbody>
                            </table>
                        </div>

                        <div className="paginacion-auditoria">
                            <span id="resumen-auditoria" className="texto-guia">0 registros</span>
                            <div className="controles-paginacion-auditoria">
                                <label htmlFor="tamano-pagina-auditoria" className="sr-only">Registros por página</label>
                                <select id="tamano-pagina-auditoria" className="campo-control select-tamano-auditoria" defaultValue="15">
                                    <option value="15">15 por página</option>
                                    <option value="30">30 por página</option>
                                    <option value="50">50 por página</option>
                                </select>
                                <button type="button" id="btn-auditoria-anterior" className="btn-modal btn-modal-cancelar" disabled>
                                    Anterior
                                </button>
                                <span id="info-pagina-auditoria" className="info-pagina-auditoria">Página 1 de 1</span>
                                <button type="button" id="btn-auditoria-siguiente" className="btn-modal btn-modal-cancelar" disabled>
                                    Siguiente
                                </button>
                            </div>
                        </div>
                    </div>
                </section>

            </div>
        
      </Layout>


    
    <div id="modal-config-general" className="modal-overlay" hidden>
        <div className="modal-caja" role="dialog" aria-modal="true" aria-labelledby="modal-config-titulo" aria-describedby="modal-config-mensaje" aria-live="polite">
            <h4 id="modal-config-titulo" className="modal-titulo"></h4>
            <p id="modal-config-mensaje" className="modal-mensaje"></p>
            <div className="modal-acciones">
                <button type="button" id="btn-modal-cerrar-config" className="btn-modal btn-modal-activar">Aceptar</button>
            </div>
        </div>
    </div>

    
    <div id="toast-config" className="toast-notificacion" role="status" aria-live="polite" hidden></div>

    
    </>
  );
}
