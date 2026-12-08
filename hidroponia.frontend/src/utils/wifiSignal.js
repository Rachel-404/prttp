export function evaluarSenalWifi(rssi, conectado = true) {
  if (!conectado) {
    return { barras: 0, nivel: "sin-senal", color: "#ef4444", etiqueta: "Sin conexión" };
  }
  const n = Number(rssi);
  if (rssi == null || !Number.isFinite(n)) {
    return { barras: 3, nivel: "buena", color: "#22c55e", etiqueta: "Conectado" };
  }
  if (n >= -55) {
    return { barras: 3, nivel: "excelente", color: "#22c55e", etiqueta: "Excelente" };
  }
  if (n >= -67) {
    return { barras: 2, nivel: "buena", color: "#4ade80", etiqueta: "Buena" };
  }
  if (n >= -78) {
    return { barras: 1, nivel: "regular", color: "#f59e0b", etiqueta: "Regular" };
  }
  return { barras: 0, nivel: "debil", color: "#ef4444", etiqueta: "Débil" };
}

export function renderIconoWifiSvg(rssi, conectado = true, size = 16) {
  const { barras, color, etiqueta } = evaluarSenalWifi(rssi, conectado);
  const tenue = "rgba(148, 163, 184, 0.28)";

  if (!conectado) {
    return `<svg class="wifi-svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-label="${etiqueta}" role="img">
      <path d="M5 12.55a11 11 0 0 1 14.08 0" stroke="${tenue}"/>
      <path d="M8.53 16.11a6 6 0 0 1 6.95 0" stroke="${tenue}"/>
      <line x1="12" y1="20" x2="12.01" y2="20" stroke="${tenue}" stroke-width="2.8"/>
      <line x1="3" y1="3" x2="21" y2="21" stroke="${color}"/>
    </svg>`;
  }

  const c3 = barras >= 3 ? color : tenue;
  const c2 = barras >= 2 ? color : tenue;
  const c1 = barras >= 1 ? color : tenue;

  return `<svg class="wifi-svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-label="Señal ${etiqueta}" role="img">
    <path d="M1.42 9a16 16 0 0 1 21.16 0" stroke="${c3}"/>
    <path d="M5 12.55a11 11 0 0 1 14.08 0" stroke="${c2}"/>
    <path d="M8.53 16.11a6 6 0 0 1 6.95 0" stroke="${c1}"/>
    <line x1="12" y1="20" x2="12.01" y2="20" stroke="${color}" stroke-width="3"/>
  </svg>`;
}
