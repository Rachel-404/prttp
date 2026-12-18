import React, { useEffect, useState } from "react";
import Icono from "../components/Icono";
import Layout from "../components/Layout";
import PantallasTv from "./nodo/PantallasTv";
import usePageStyles from "../components/usePageStyles";
import initCtrl1 from "../controllers/nodo_maestro.js";

const PAGE_CSS = ["/css/reportes.css"];

export default function NodoMaestro() {
  usePageStyles(PAGE_CSS);
  const [verWifiPass, setVerWifiPass] = useState(false);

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
                <h1>Controlador ESP32-S3</h1>
                <p className="subtitulo-modulo">Red Wi-Fi, frecuencia de lectura y pines.</p>
            </header>

            
            <section className="grid-tecnico-cuatro telemetria-nodo-grid" aria-label="Telemetría de salud del controlador">
                <div className="tarjeta-metrica-contraste">
                    <span className="etiqueta-metrica-contraste">Estado de Red</span>
                    <strong id="nodo-estado-red" className="valor-metrica-contraste">--</strong>
                </div>

                <div className="tarjeta-metrica-contraste">
                    <span className="etiqueta-metrica-contraste">IP Local</span>
                    <strong id="nodo-ip-actual" className="valor-metrica-contraste">--</strong>
                </div>

                <div className="tarjeta-metrica-contraste">
                    <span className="etiqueta-metrica-contraste">Firmware</span>
                    <strong id="nodo-firmware" className="valor-metrica-contraste">--</strong>
                </div>

                <div className="tarjeta-metrica-contraste">
                    <span className="etiqueta-metrica-contraste">Memoria PSRAM</span>
                    <strong id="nodo-psram" className="valor-metrica-contraste">--</strong>
                </div>
            </section>

            <div className="ordenar-div">

                
                <div className="card">
                    <header className="titulo-card">
                        <h3>Red Wi-Fi y Servidor</h3>
                    </header>

                    <form id="form-conectividad-nodo" className="cuerpo-card" noValidate>
                        <fieldset className="subseccion-tecnica">
                            <legend className="subtitulo-tecnico">Wi-Fi</legend>

                            <div className="grupo-campo" style={{ marginBottom: "12px" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                                    <button type="button" id="btn-escanear-wifi" className="btn-modal btn-modal-cancelar">
                                        Buscar redes Wi-Fi
                                    </button>
                                    <button type="button" id="btn-cerrar-redes-wifi" className="btn-modal btn-modal-cancelar" hidden>
                                        Ocultar redes
                                    </button>
                                    <span id="estado-escaneo-wifi" className="texto-guia"></span>
                                </div>
                                <div
                                    id="lista-redes-wifi"
                                    hidden
                                    style={{
                                        marginTop: "10px",
                                        display: "grid",
                                        gap: "8px",
                                        maxHeight: "220px",
                                        overflowY: "auto"
                                    }}
                                ></div>
                            </div>

                            <div className="fila-dos-cols">
                                <div className="grupo-campo">
                                    <label htmlFor="nodo-ssid" className="etiqueta-campo">Red Wi-Fi</label>
                                    <input type="text" id="nodo-ssid" name="ssid" className="campo-control" defaultValue="AXION_LAB_HIDROPONIA" required />
                                </div>

                                <div className="grupo-campo">
                                    <label htmlFor="nodo-wifi-pass" className="etiqueta-campo">Contraseña</label>
                                    <div className="campo-password-wrapper">
                                        <input
                                            type={verWifiPass ? "text" : "password"}
                                            id="nodo-wifi-pass"
                                            name="wifiPassword"
                                            className="campo-control campo-password"
                                            defaultValue=""
                                            placeholder="Dejar vacío para mantener actual"
                                        />
                                        <button
                                            type="button"
                                            className="btn-ver-password"
                                            aria-label={verWifiPass ? "Ocultar contraseña Wi-Fi" : "Mostrar contraseña Wi-Fi"}
                                            aria-pressed={verWifiPass}
                                            onClick={() => setVerWifiPass((v) => !v)}
                                        >
                                            <Icono nombre={verWifiPass ? "eye-off" : "eye"} />
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="nodo-asignacion-ip" className="etiqueta-campo">Asignación IP</label>
                                <select id="nodo-asignacion-ip" name="asignacionIp" className="campo-control" defaultValue="dhcp">
                                    <option value="dhcp">DHCP Automático</option>
                                    <option value="estatica">IP Estática</option>
                                </select>
                            </div>

                            <div id="grupo-ip-estatica" className="fila-dos-cols">
                                <div className="grupo-campo">
                                    <label htmlFor="nodo-ip-local" className="etiqueta-campo">IP Local</label>
                                    <input type="text" id="nodo-ip-local" name="ipLocal" className="campo-control campo-solo-lectura" defaultValue="--" readOnly disabled />
                                </div>
                                <div className="grupo-campo">
                                    <label htmlFor="nodo-mascara" className="etiqueta-campo">Máscara de Subred</label>
                                    <input type="text" id="nodo-mascara" name="mascara" className="campo-control campo-solo-lectura" defaultValue="255.255.255.0" readOnly disabled />
                                </div>
                                <div className="grupo-campo">
                                    <label htmlFor="nodo-gateway" className="etiqueta-campo">Gateway</label>
                                    <input type="text" id="nodo-gateway" name="gateway" className="campo-control campo-solo-lectura" defaultValue="--" readOnly disabled />
                                </div>
                                <div className="grupo-campo">
                                    <label htmlFor="nodo-dns" className="etiqueta-campo">DNS</label>
                                    <input type="text" id="nodo-dns" name="dns" className="campo-control campo-solo-lectura" defaultValue="8.8.8.8" readOnly disabled />
                                </div>
                            </div>
                        </fieldset>

                        <fieldset className="subseccion-tecnica">
                            <legend className="subtitulo-tecnico">Servidor</legend>

                            <div className="grupo-campo">
                                <label htmlFor="nodo-server-url" className="etiqueta-campo">URL del servidor</label>
                                <input type="text" id="nodo-server-url" name="serverUrl" className="campo-control campo-solo-lectura" defaultValue="--" readOnly disabled />
                            </div>

                            <div className="grupo-campo">
                                <label htmlFor="nodo-usuario" className="etiqueta-campo">ID del dispositivo</label>
                                <input type="text" id="nodo-usuario" name="usuario" className="campo-control campo-solo-lectura" defaultValue="ESP32_HIDRO_01" readOnly disabled />
                            </div>
                        </fieldset>

                        <footer className="acciones-card">
                            <button type="submit" className="btn-modal btn-modal-activar">
                                Guardar
                            </button>
                        </footer>
                    </form>
                </div>

                
                <div className="card">
                    <header className="titulo-card">
                        <h3>Frecuencia de Lectura</h3>
                    </header>

                    <form id="form-buffer-nodo" className="cuerpo-card" noValidate>
                        <div className="grupo-campo">
                            <label htmlFor="nodo-muestreo" className="etiqueta-campo">Intervalo · min</label>
                            <input type="number" id="nodo-muestreo" name="muestreoMin" className="campo-control" min="3" max="15" step="1" defaultValue="5" required />
                        </div>

                        <div className="paso-calibracion">
                            <div className="paso-info">
                                <span className="etiqueta-campo">Lectura inmediata</span>
                            </div>
                            <div className="paso-accion">
                                <button type="button" id="btn-forzar-sync" className="btn-modal btn-modal-cancelar">
                                    Leer ahora
                                </button>
                            </div>
                        </div>

                        <footer className="acciones-card">
                            <button type="submit" className="btn-modal btn-modal-activar">
                                Guardar
                            </button>
                        </footer>
                    </form>
                </div>

                
                <div className="card">
                    <header className="titulo-card">
                        <h3>Mapa de Pines</h3>
                    </header>

                    <div id="panel-pinout-nodo" className="cuerpo-card">
                        <div className="contenedor-tabla-registros">
                            <table className="tabla-historial" aria-label="Pines GPIO del ESP32-S3">
                                <thead>
                                    <tr>
                                        <th>GPIO</th>
                                        <th>Interfaz</th>
                                        <th>Función</th>
                                        <th>Estado</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr>
                                        <td colSpan={4} className="texto-guia">
                                            Cargando pines…
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

            </div>

            {/* Va al final y a todo el ancho para no cambiar el orden de las tarjetas de arriba */}
            <PantallasTv />
        
      </Layout>


    <div id="toast-nodo-maestro" className="toast-notificacion" role="status" aria-live="polite" hidden></div>

    
    </>
  );
}
