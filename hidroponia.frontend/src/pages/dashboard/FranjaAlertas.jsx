import React, { useCallback, useEffect, useState } from "react";
import { apiGet } from "../../services/apiClient";
import Icono from "../../components/Icono";

// Franja de alertas para la TV: una alerta a la vez, rota cada 6 s.
// En la TV nadie abre la campana, así que las alertas activas se muestran aquí.
// Se ve solo en modo TV (clase axion-tv-mode, ver apk-mobile-tv.css).
const ROTAR_MS = 6000;
const REFRESCAR_MS = 60000;

function alertasActivas(lista) {
  const vistos = new Set();
  const activas = [];
  for (const a of Array.isArray(lista) ? lista : []) {
    const nivel = String(a.nivel || "normal").toLowerCase();
    if (nivel === "normal") continue;
    const clave = a.modulo || a.id;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    activas.push({ id: String(a.id), nivel, titulo: a.titulo || "Alerta", detalle: a.detalle || "" });
  }
  return activas;
}

export default function FranjaAlertas() {
  const [alertas, setAlertas] = useState([]);
  const [indice, setIndice] = useState(0);

  const cargar = useCallback(async () => {
    try {
      setAlertas(alertasActivas(await apiGet("/alertas")));
    } catch {
      // Mantener la última lista si el servidor no responde
    }
  }, []);

  useEffect(() => {
    cargar();
    const id = window.setInterval(cargar, REFRESCAR_MS);
    window.addEventListener("axion:alertasActualizadas", cargar);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("axion:alertasActualizadas", cargar);
    };
  }, [cargar]);

  useEffect(() => {
    if (alertas.length < 2) return undefined;
    const id = window.setInterval(() => setIndice((i) => (i + 1) % alertas.length), ROTAR_MS);
    return () => window.clearInterval(id);
  }, [alertas.length]);

  if (alertas.length === 0) {
    return (
      <div className="franja-alertas franja-ok" role="status">
        <Icono nombre="circle-check" />
        <span className="franja-texto">Sin alertas activas</span>
      </div>
    );
  }

  const actual = alertas[indice % alertas.length];
  const critica = actual.nivel === "critico" || actual.nivel === "crítico" || actual.nivel === "critica";
  return (
    <div className={`franja-alertas ${critica ? "franja-critica" : "franja-aviso"}`} role="alert">
      <Icono nombre="triangle-alert" />
      <span className="franja-texto" key={actual.id}>
        <b>{actual.titulo}</b>
        {actual.detalle && <span>{actual.detalle}</span>}
      </span>
      {alertas.length > 1 && (
        <span className="franja-contador">{`${(indice % alertas.length) + 1} de ${alertas.length} alertas`}</span>
      )}
    </div>
  );
}
