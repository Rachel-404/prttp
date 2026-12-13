import React, { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet } from "../../services/apiClient";
import { formatearHaceCorto } from "../dashboard/modeloDashboard";

// Estado de las TV con el APK: cada una envía un latido por minuto (apk-bridge.js).
// El servidor marca «Sin señal» y avisa por correo si una calla más de silencioMin minutos.
const REFRESCAR_MS = 30000;
// Si la TV está viva pero el dato que muestra es más viejo que esto, se avisa en la fila.
const DATO_VIEJO_SEG = 5 * 60;

function segundosDesde(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 1000)) : null;
}

function hace(iso) {
  return segundosDesde(iso) === null ? "—" : `hace ${formatearHaceCorto(iso)}`;
}

export default function PantallasTv() {
  const [estado, setEstado] = useState({ cargando: true, pantallas: [], configuracion: null, error: false });

  const cargar = useCallback(async () => {
    try {
      const r = await apiGet("/pantallas");
      setEstado({ cargando: false, pantallas: r?.pantallas || [], configuracion: r?.configuracion || null, error: false });
    } catch {
      setEstado((e) => ({ ...e, cargando: false, error: true }));
    }
  }, []);

  useEffect(() => {
    cargar();
    const id = window.setInterval(cargar, REFRESCAR_MS);
    return () => window.clearInterval(id);
  }, [cargar]);

  const quitar = async (tv) => {
    if (!window.confirm(`¿Quitar «${tv.nombre}» de la lista? Si vuelve a encenderse, aparecerá de nuevo sola.`)) return;
    try {
      await apiDelete(`/pantallas/${encodeURIComponent(tv.id)}`);
      cargar();
    } catch {
      window.alert("No se pudo quitar la pantalla. Intenta de nuevo.");
    }
  };

  const cfg = estado.configuracion;
  const guia = cfg
    ? `Avisa por correo si una TV calla más de ${cfg.silencioMin} min` +
      (cfg.vigilarDesde === 0 && cfg.vigilarHasta === 24 ? "" : `, entre las ${cfg.vigilarDesde}:00 y las ${cfg.vigilarHasta}:00`)
    : "Cada TV avisa cada minuto que está encendida";

  return (
    <div className="card card-pantallas-tv">
      <header className="titulo-card">
        <h3>Pantallas TV</h3>
        <span className="texto-guia">{guia}</span>
      </header>
      <div className="cuerpo-card">
        {estado.cargando ? (
          <p className="texto-guia">Cargando pantallas…</p>
        ) : estado.error ? (
          <p className="texto-guia">No se pudo consultar el estado de las pantallas.</p>
        ) : estado.pantallas.length === 0 ? (
          <p className="texto-guia">
            Todavía no hay ninguna TV registrada. Aparece sola cuando abre el APK con esta versión.
          </p>
        ) : (
          <div className="contenedor-tabla-registros">
            <table className="tabla-historial" aria-label="Estado de las pantallas TV">
              <thead>
                <tr>
                  <th>Pantalla</th>
                  <th>Estado</th>
                  <th>Último latido</th>
                  <th>Dato en pantalla</th>
                  <th>Versión</th>
                  <th aria-label="Acciones"></th>
                </tr>
              </thead>
              <tbody>
                {estado.pantallas.map((tv) => {
                  const datoSeg = segundosDesde(tv.ultimoDato);
                  const datoViejo = tv.enLinea && datoSeg !== null && datoSeg > DATO_VIEJO_SEG;
                  return (
                    <tr key={tv.id}>
                      <td>
                        <strong>{tv.nombre}</strong>
                        {tv.modelo && <span className="texto-guia pantalla-modelo">{tv.modelo}</span>}
                      </td>
                      <td>
                        <span className={`chip-estado ${tv.enLinea ? "chip-ok" : "chip-critico"}`}>
                          {tv.enLinea ? "En línea" : "Sin señal"}
                        </span>
                      </td>
                      <td>{hace(tv.ultimoLatido)}</td>
                      <td className={datoViejo ? "pantalla-dato-viejo" : undefined}>
                        {hace(tv.ultimoDato)}
                        {datoViejo && <span className="texto-guia pantalla-modelo">la TV muestra datos viejos</span>}
                      </td>
                      <td>{tv.versionApp || "—"}</td>
                      <td>
                        <button type="button" className="btn-texto-pantalla" onClick={() => quitar(tv)}>
                          Quitar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
