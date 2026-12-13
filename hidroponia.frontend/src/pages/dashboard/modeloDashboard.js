// Convierte la respuesta de /dashboard/resumen en lo que muestran las tarjetas KPI y el estado de equipos.
// Funciones puras: misma entrada -> misma salida, sin tocar el DOM.

const UNIDADES_NIVEL = {
  pct: { sufijo: "%", decimales: 0 },
  cm: { sufijo: "cm", decimales: 1 },
  L: { sufijo: "L", decimales: 0 },
  kPa: { sufijo: "kPa", decimales: 2 },
  MPa: { sufijo: "MPa", decimales: 4 },
  mH2O: { sufijo: "mH2O", decimales: 2 },
  m: { sufijo: "m", decimales: 2 }
};

const CLASES_VALOR = { 0: "valor-normal", 1: "valor-advertencia", 2: "valor-critico" };

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function convertirPctAUnidadNivel(pct, unidadKey, capacidadLitros = 350, nivelCmReal = null) {
  const p = num(pct);
  if (p === null) return null;
  const cmReal = num(nivelCmReal);
  const cm = cmReal !== null ? cmReal : p;
  switch (unidadKey) {
    case "cm":
      return Number(cm.toFixed(1));
    case "L":
      return Math.round((p / 100) * (capacidadLitros || 350));
    case "kPa":
      return Number((cm * 0.0980665).toFixed(2));
    case "MPa":
      return Number((cm * 0.0000980665).toFixed(4));
    case "mH2O":
    case "m":
      return Number((cm / 100).toFixed(2));
    default:
      return Math.round(p);
  }
}

function formatearNumero(valor, decimales) {
  return decimales > 0 ? Number(valor).toFixed(decimales) : String(Math.round(valor));
}

// 0 = normal, 1 = advertencia (dentro del 5 % cercano a un límite), 2 = crítico (fuera de rango)
function nivelEnRango(valor, min, max) {
  if (!Number.isFinite(valor) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) return 0;
  if (valor < min || valor > max) return 2;
  const margen = (max - min) * 0.05;
  if (valor <= min + margen || valor >= max - margen) return 1;
  return 0;
}

function estadoHwDe(estados, clave) {
  if (!estados) return "ok";
  return String(estados[clave] || "desconectado").toLowerCase();
}

function esPausado(hw) {
  return hw === "pausado" || hw === "inactivo";
}

function esDesconectado(hw) {
  return hw === "desconectado" || hw === "pendiente" || hw === "error";
}

const BADGE = {
  pausado: { clase: "sin-senal", texto: "Pausado" },
  desconectado: { clase: "sin-senal", texto: "Desconectado" },
  sinDatos: { clase: "sin-senal", texto: "Sin datos" }
};

function vistaSensor({ valor, min, max, unidad, decimales, enLinea, hw, prefijoRef = "Rango normal" }) {
  const ref = `${prefijoRef}: ${formatearNumero(min, decimales)} - ${formatearNumero(max, decimales)} ${unidad}`;
  const tieneValor = !esPausado(hw) && !esDesconectado(hw) && Number.isFinite(valor);

  let badge;
  if (!enLinea || esPausado(hw)) badge = BADGE.pausado;
  else if (esDesconectado(hw)) badge = BADGE.desconectado;
  else if (!tieneValor) badge = BADGE.sinDatos;
  else {
    const nivel = valor < min || valor > max ? 2 : nivelEnRango(valor, min, max);
    badge = [
      { clase: "conectado", texto: "Normal" },
      { clase: "advertencia", texto: "Advertencia" },
      { clase: "critico", texto: "Crítico" }
    ][nivel];
  }

  const mostrarValor = enLinea && tieneValor;
  const nivelValor = mostrarValor ? nivelEnRango(valor, min, max) : null;
  return {
    ref,
    badge,
    mostrarValor,
    texto: mostrarValor ? `${formatearNumero(valor, decimales)} ${unidad}` : `-- ${unidad}`,
    claseValor: mostrarValor ? CLASES_VALOR[nivelValor] : "",
    // Vista aligerada: número, unidad, estado en una palabra y una nota de una línea
    numero: mostrarValor ? formatearNumero(valor, decimales) : "—",
    unidad: mostrarValor ? unidad : "",
    chip: chipDe(badge, valor, min, max),
    nota: mostrarValor
      ? `normal ${formatearNumero(min, decimales)}–${formatearNumero(max, decimales)} ${unidad}`
      : NOTA_SIN_VALOR[badge.texto] || "sin lecturas recientes"
  };
}

const NOTA_SIN_VALOR = {
  Pausado: "sensor pausado",
  Desconectado: "sin lectura del sensor",
  "Sin datos": "sin lecturas recientes"
};

// Estado en una palabra para el chip de la tarjeta (el color nunca va solo)
function chipDe(badge, valor, min, max) {
  if (badge.clase === "sin-senal") {
    return { tipo: "apagado", texto: badge.texto === "Desconectado" ? "Sin señal" : badge.texto };
  }
  if (badge.clase === "critico") {
    return { tipo: "critico", texto: Number.isFinite(valor) && valor < min ? "Baja" : Number.isFinite(valor) && valor > max ? "Alta" : "Crítico" };
  }
  if (badge.clase === "advertencia") return { tipo: "aviso", texto: "Atención" };
  return { tipo: "ok", texto: "Normal" };
}

// "3 s", "12 min", "2 h": cabe en el dato grande de la tarjeta del controlador
export function formatearHaceCorto(isoTs, ahora = Date.now()) {
  if (!isoTs) return "—";
  const seg = Math.max(0, Math.floor((ahora - new Date(isoTs).getTime()) / 1000));
  if (!Number.isFinite(seg)) return "—";
  if (seg < 60) return `${seg} s`;
  const min = Math.floor(seg / 60);
  if (min < 60) return `${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 48) return `${horas} h`;
  return `${Math.floor(horas / 24)} d`;
}

function buscarSensor(sensores, modulo) {
  return (Array.isArray(sensores) ? sensores : []).find((s) => s.modulo === modulo) || null;
}

export function construirModelo(res) {
  const sensores = res?.sensores;
  const estados = res?.estadosSensores || null;
  const lectura = res?.ultimaLectura || null;
  const disp = res?.dispositivo || null;

  // ---- EC ----
  const sEc = buscarSensor(sensores, "ec");
  const pEc = sEc?.parametrosTecnicos || {};
  const kValue = num(pEc.kValue) ?? 0.5;
  const ecValor = num(lectura?.ecUsCm);
  const ecEnLinea = sEc ? Boolean(sEc.activo) : true;
  const ec = vistaSensor({
    valor: ecValor,
    min: num(sEc?.minNormal) ?? 800,
    max: num(sEc?.maxNormal) ?? 1800,
    unidad: "µS/cm",
    decimales: 0,
    enLinea: ecEnLinea,
    hw: estadoHwDe(estados, "tds")
  });
  ec.extra = ec.mostrarValor ? `TDS Estimado: ${Math.round(ecValor * (kValue || 0.5))} ppm` : "TDS Estimado: -- ppm";

  // ---- pH ----
  const sPh = buscarSensor(sensores, "ph");
  const ph = vistaSensor({
    valor: num(lectura?.ph),
    min: num(sPh?.minNormal) ?? 5.5,
    max: num(sPh?.maxNormal) ?? 6.5,
    unidad: "pH",
    decimales: 2,
    enLinea: sPh ? Boolean(sPh.activo) : true,
    hw: estadoHwDe(estados, "ph")
  });

  // ---- Temperatura del agua (PT100) ----
  const sTa = buscarSensor(sensores, "temp_agua");
  const pTa = sTa?.parametrosTecnicos || {};
  const taValor = num(lectura?.tempAguaC);
  const taEnLinea = sTa ? Boolean(sTa.activo) : true;
  const taHw = estadoHwDe(estados, "pt100");
  const tempAgua = vistaSensor({
    valor: taValor,
    min: num(sTa?.minNormal) ?? 18,
    max: num(sTa?.maxNormal) ?? 24,
    unidad: "°C",
    decimales: 1,
    enLinea: taEnLinea,
    hw: taHw
  });
  const hilos = String(pTa.tipoConexion || "3_hilos").replace("_", " ");
  tempAgua.diag = `PT100 / MAX31865 · ${hilos}`;
  tempAgua.extra = (typeof pTa.compensarOtros === "boolean" ? pTa.compensarOtros : true)
    ? "Compensando pH y EC"
    : "Compensación externa desactivada";

  const tempRef = taEnLinea && taHw === "ok" && Number.isFinite(taValor) ? `${taValor.toFixed(1)} °C` : "-- °C";
  ec.diag = `ATC ${(pEc.sondaTempAsociada || "pt100") === "fijo25" ? "Fijo" : "PT100"} · ${tempRef}`;

  // ---- Nivel de agua ----
  const sNv = buscarSensor(sensores, "nivel_agua");
  const pNv = sNv?.parametrosTecnicos || {};
  const capacidad = num(pNv.litros) ?? 350;
  const unidadKey = pNv.unidadPrincipal && UNIDADES_NIVEL[pNv.unidadPrincipal] ? pNv.unidadPrincipal : "pct";
  const uNv = UNIDADES_NIVEL[unidadKey];
  const nvMinPct = num(sNv?.minNormal);
  const nvMaxPct = num(sNv?.maxNormal);
  const nvMinCm = num(pNv.nivelMinCm) ?? nvMinPct;
  const nvMaxCm = num(pNv.nivelMaxCm) ?? nvMaxPct;
  const nvHw = estadoHwDe(estados, "nivel");
  const nivelPct = num(lectura?.nivelPct);
  const nivel = vistaSensor({
    valor: nivelPct !== null ? convertirPctAUnidadNivel(nivelPct, unidadKey, capacidad, lectura?.nivelCm) : null,
    min: nvMinPct !== null ? convertirPctAUnidadNivel(nvMinPct, unidadKey, capacidad, nvMinCm) : 20,
    max: nvMaxPct !== null ? convertirPctAUnidadNivel(nvMaxPct, unidadKey, capacidad, nvMaxCm) : 90,
    unidad: uNv.sufijo,
    decimales: uNv.decimales,
    enLinea: sNv ? Boolean(sNv.activo) : true,
    hw: nvHw,
    prefijoRef: "Nivel normal"
  });
  const litros = nvHw === "ok" && nivelPct !== null
    ? (num(lectura?.volumenL) ?? (nivelPct / 100) * capacidad)
    : null;
  if (!nivel.mostrarValor) nivel.extra = "Volumen estimado: --";
  else if (Number.isFinite(litros)) nivel.extra = `Volumen estimado: ${Math.round(litros)} Litros`;
  else nivel.extra = `Nivel relativo: ${Math.round(nivelPct)} %`;

  // ---- DHT22 (microclima) ----
  const sDht = buscarSensor(sensores, "dht22");
  const pDht = sDht?.parametrosTecnicos || {};
  const tMin = num(pDht.tempMin ?? sDht?.minNormal) ?? 18;
  const tMax = num(pDht.tempMax ?? sDht?.maxNormal) ?? 28;
  const hMin = num(pDht.humMin) ?? 50;
  const hMax = num(pDht.humMax) ?? 80;
  const dhtHw = estadoHwDe(estados, "dht22");
  const tAmb = num(lectura?.tempAmbC);
  const hAmb = num(lectura?.humAmbPct);
  const dht22 = {
    extra: `Aire: ${tMin.toFixed(1)} – ${tMax.toFixed(1)} °C · Humedad: ${Math.round(hMin)} – ${Math.round(hMax)} %`,
    temp: { texto: "-- °C", clase: "" },
    hum: { texto: "-- %", clase: "" }
  };
  if ((sDht && !sDht.activo) || esPausado(dhtHw)) dht22.badge = BADGE.pausado;
  else if (esDesconectado(dhtHw)) dht22.badge = BADGE.desconectado;
  else if (tAmb === null || hAmb === null) dht22.badge = BADGE.sinDatos;
  else {
    const nT = nivelEnRango(tAmb, tMin, tMax);
    const nH = nivelEnRango(hAmb, hMin, hMax);
    const peor = Math.max(nT, nH);
    dht22.badge = [
      { clase: "conectado", texto: "Óptimo" },
      { clase: "advertencia", texto: "Advertencia" },
      { clase: "critico", texto: "Crítico" }
    ][peor];
    dht22.temp = { texto: `${tAmb.toFixed(1)} °C`, clase: CLASES_VALOR[nT] };
    dht22.hum = { texto: `${hAmb.toFixed(1)} %`, clase: CLASES_VALOR[nH] };
  }
  dht22.numero = tAmb !== null && dht22.badge.clase !== "sin-senal" ? tAmb.toFixed(1) : "—";
  dht22.unidad = dht22.numero === "—" ? "" : "°C";
  dht22.claseValor = dht22.temp.clase;
  dht22.chip = dht22.badge.clase === "sin-senal"
    ? chipDe(dht22.badge)
    : { tipo: { conectado: "ok", advertencia: "aviso", critico: "critico" }[dht22.badge.clase], texto: dht22.badge.texto === "Crítico" ? "Fuera de rango" : dht22.badge.texto === "Advertencia" ? "Atención" : "Normal" };
  dht22.nota = dht22.numero === "—"
    ? (NOTA_SIN_VALOR[dht22.badge.texto] || "sin lecturas recientes")
    : `humedad ${Math.round(hAmb)} % · normal ${Math.round(tMin)}–${Math.round(tMax)} °C`;

  // ---- ESP32 ----
  const conectado = Boolean(disp?.conectado);
  const muestreoSeg = num(disp?.configBuffer?.muestreoSeg) || 300;
  const esp32 = {
    conectado,
    rssi: disp?.rssi ?? null,
    ssid: disp?.ssid || disp?.configRed?.ssid || null,
    ip: conectado ? (disp?.ipLocal || disp?.configRed?.ipLocal || "--") : "--",
    ultimoTs: disp?.ultimoHeartbeat || lectura?.ts || null,
    submetrica: `${disp?.consumoMa != null ? `${disp.consumoMa} mA` : "-- mA"} · Muestreo HTTP ${muestreoSeg}s · Memoria NVS`
  };

  // ---- Relés ----
  const reles = (Array.isArray(res?.reles) ? res.reles : []).map((r) => ({
    canal: r.canal,
    nombre: String(r.nombre || `Canal ${r.canal}`).replace(/\s*\([^()]+\)/g, ""),
    pinGpio: r.pinGpio != null ? String(r.pinGpio).replace(/\D+/g, "") : "",
    automatico: r.modoOperacion === "automatico",
    encendido: Boolean(r.encendido)
  }));

  return { ec, ph, nivel, tempAgua, dht22, esp32, reles };
}

export function formatearTiempoRelativo(isoTs, ahora = Date.now()) {
  if (!isoTs) return "Sin registros";
  const ms = ahora - new Date(isoTs).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "Hace instantes";
  const seg = Math.floor(ms / 1000);
  if (seg < 60) return seg === 1 ? "Hace 1 segundo" : `Hace ${seg} segundos`;
  const min = Math.floor(seg / 60);
  if (min < 60) return min === 1 ? "Hace 1 minuto" : `Hace ${min} minutos`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return horas === 1 ? "Hace 1 hora" : `Hace ${horas} horas`;
  return new Date(isoTs).toLocaleString("es-PE");
}
