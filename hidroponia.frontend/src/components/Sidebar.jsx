import React, { useEffect, useState } from "react";
import Icono from "./Icono";
import { Link, useLocation } from "react-router-dom";
import { useAxion } from "../context/AxionContext";

const SUBMENU_CONFIG = [
  {
    ruta: "/sensores/ph",
    icono: "ph",
    texto: "Sensor de pH"
  },
  {
    ruta: "/sensores/ec",
    icono: "ec",
    texto: "Sensor de EC"
  },
  {
    ruta: "/sensores/nivel-temperatura",
    icono: "nivel",
    texto: "Nivel y temperatura"
  },
  {
    ruta: "/sensores/temperatura-humedad",
    icono: "humedad",
    texto: "Temperatura y humedad"
  },
  {
    ruta: "/reles",
    icono: "power",
    texto: "Control de equipos"
  }
];

export default function Sidebar() {
  const { esAdministrador, sidebarOculto } = useAxion();
  const location = useLocation();
  const p = location.pathname;

  const coincideItem = (item) =>
    p.startsWith(item.ruta) ||
    (item.ruta === "/sensores/nivel-temperatura" && p.startsWith("/sensores/temperatura"));

  const enRutaSubmenu = SUBMENU_CONFIG.some(coincideItem);
  const [configAbierto, setConfigAbierto] = useState(enRutaSubmenu);

  useEffect(() => {
    if (enRutaSubmenu) {
      setConfigAbierto(true);
    }
  }, [enRutaSubmenu]);

  const esDashboard = p === "/";
  const esNodo = p.startsWith("/nodo-maestro");
  const esReportes = p.startsWith("/reportes");
  const esConfigGeneral = p.startsWith("/configuracion");

  return (
    <aside
      id="contenedor-sidebar"
      className={sidebarOculto ? "oculto" : ""}
      style={{ overflow: sidebarOculto ? "hidden" : "" }}
    >
      <nav className="sidebar-nav" aria-label="Navegación principal">
        <ul className="sidebar-lista">
          <li className="sidebar-item">
            <Link to="/" className={`contenedor-opcion${esDashboard ? " activo" : ""}`}>
              <Icono nombre="layout-dashboard" />
              <span>Dashboard principal</span>
            </Link>
          </li>

          {esAdministrador && (
            <li className="sidebar-item" data-solo-admin="true">
              <button
                type="button"
                id="btn-toggle-config-nav"
                className="contenedor-opcion btn-submenu-sidebar"
                aria-expanded={configAbierto}
                aria-controls="submenu-sensores"
                onClick={() => setConfigAbierto(!configAbierto)}
              >
                <Icono nombre="sliders-horizontal" />
                <span className="texto-opcion-sidebar">Configuración</span>
                <Icono nombre="chevron-down" className="icono-chevron-sidebar" />
              </button>

              {configAbierto && (
                <ul id="submenu-sensores" className="submenu-sensores">
                  {SUBMENU_CONFIG.map((item) => {
                    const activo = coincideItem(item);
                    return (
                      <li key={item.ruta} className={`opcionII${activo ? " activo" : ""}`}>
                        <Link to={item.ruta}>
                          <Icono nombre={item.icono} />
                          <span>{item.texto}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          )}

          {esAdministrador && (
            <li className="sidebar-item" data-solo-admin="true">
              <Link
                to="/nodo-maestro"
                className={`contenedor-opcion${esNodo ? " activo" : ""}`}
              >
                <Icono nombre="chip" />
                <span>Controlador</span>
              </Link>
            </li>
          )}

          <li className="sidebar-item">
            <Link
              to="/reportes"
              className={`contenedor-opcion${esReportes ? " activo" : ""}`}
            >
              <Icono nombre="chart-column" />
              <span id="sidebar-label-reportes">
                {esAdministrador ? "Reportes y respaldos" : "Reportes e investigación"}
              </span>
            </Link>
          </li>

          {esAdministrador && (
            <li className="sidebar-item" data-solo-admin="true">
              <Link
                to="/configuracion"
                className={`contenedor-opcion${esConfigGeneral ? " activo" : ""}`}
              >
                <Icono nombre="user" />
                <span>Configuración general</span>
              </Link>
            </li>
          )}
        </ul>
      </nav>
    </aside>
  );
}
