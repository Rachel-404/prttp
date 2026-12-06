export default function initController() {
    const __docListeners = [];
    const __winListeners = [];
    const __observers = [];
    const __charts = new Map();
    const __origDocAdd = document.addEventListener.bind(document);
    const __origWinAdd = window.addEventListener.bind(window);
    const __OrigMO = window.MutationObserver;

    const __docProxy = (type, fn, opts) => {
        __docListeners.push([type, fn, opts]);
        return __origDocAdd(type, fn, opts);
    };
    const __winProxy = (type, fn, opts) => {
        __winListeners.push([type, fn, opts]);
        return __origWinAdd(type, fn, opts);
    };
    class __TrackedMO extends __OrigMO {
        constructor(cb) {
            super(cb);
            __observers.push(this);
        }
    }

    document.addEventListener = __docProxy;
    window.addEventListener = __winProxy;
    window.MutationObserver = __TrackedMO;

    try {
        (function () {
            const canvasPrincipal = document.getElementById("grafica-tendencias");
            const selector = document.getElementById("selector-tendencia");
            const contenedorLeyenda = document.getElementById("leyenda-tendencias");
            const inputFechaInicio = document.getElementById("tendencia-fecha-inicio");
            const inputHoraInicio = document.getElementById("tendencia-hora-inicio");
            const inputFechaFin = document.getElementById("tendencia-fecha-fin");
            const inputHoraFin = document.getElementById("tendencia-hora-fin");

            if (!canvasPrincipal || !selector || typeof Chart === "undefined") return;

            const VARIABLES = ["ph", "ec", "temp_agua", "temp_ambiente", "humedad_ambiente", "nivel_agua"];

            const CONFIG_SERIES = {
                ph: {
                    tituloEje: "pH",
                    sugeridoMin: 5.5,
                    sugeridoMax: 6.5,
                    label: "pH del Agua",
                    corto: "pH",
                    unidad: "pH",
                    decimales: 2,
                    color: "#10b981",
                    fillColor: "rgba(16, 185, 129, 0.14)"
                },
                ec: {
                    tituloEje: "EC (µS/cm)",
                    sugeridoMin: 800,
                    sugeridoMax: 1800,
                    label: "Conductividad Eléctrica",
                    corto: "EC",
                    unidad: "µS/cm",
                    decimales: 0,
                    color: "#f59e0b",
                    fillColor: "rgba(245, 158, 11, 0.12)"
                },
                temp_agua: {
                    tituloEje: "Temperatura del Agua (°C)",
                    sugeridoMin: 18,
                    sugeridoMax: 24,
                    label: "Temperatura del Agua",
                    corto: "Temp. Agua",
                    unidad: "°C",
                    decimales: 1,
                    color: "#06b6d4",
                    fillColor: "rgba(6, 182, 212, 0.14)"
                },
                temp_ambiente: {
                    tituloEje: "Temperatura Ambiente (°C)",
                    sugeridoMin: 18,
                    sugeridoMax: 28,
                    label: "Temperatura Ambiente",
                    corto: "Temp. Aire",
                    unidad: "°C",
                    decimales: 1,
                    color: "#f97316",
                    fillColor: "rgba(249, 115, 22, 0.12)"
                },
                humedad_ambiente: {
                    tituloEje: "Humedad Relativa (%)",
                    sugeridoMin: 50,
                    sugeridoMax: 80,
                    label: "Humedad Relativa",
                    corto: "Humedad",
                    unidad: "%",
                    decimales: 1,
                    color: "#38bdf8",
                    fillColor: "rgba(56, 189, 248, 0.14)"
                },
                nivel_agua: {
                    tituloEje: "Nivel (%)",
                    sugeridoMin: 20,
                    sugeridoMax: 90,
                    label: "Nivel del Tanque",
                    corto: "Nivel",
                    unidad: "%",
                    decimales: 0,
                    color: "#22c55e",
                    fillColor: "rgba(34, 197, 94, 0.14)"
                }
            };

            let cacheSeries = {};
            let cacheResumen = null;
            let errorActual = null;
            let cargaSeq = 0;

            // Plugin liviano para dibujar banda horizontal de rango óptimo en un eje Y
            const bandaOptimaPlugin = {
                id: "bandaOptima",
                beforeDatasetsDraw(chart, _args, pluginOpts) {
                    if (!pluginOpts || !pluginOpts.enabled) return;
                    const yScale = chart.scales[pluginOpts.yAxisID || "y"];
                    const area = chart.chartArea;
                    if (!yScale || !area) return;

                    const yTop = Math.max(area.top, Math.min(area.bottom, yScale.getPixelForValue(pluginOpts.max)));
                    const yBottom = Math.max(area.top, Math.min(area.bottom, yScale.getPixelForValue(pluginOpts.min)));
                    if (yBottom <= yTop) return;

                    const ctx = chart.ctx;
                    ctx.save();
                    ctx.fillStyle = pluginOpts.color || "rgba(16, 185, 129, 0.10)";
                    ctx.fillRect(area.left, yTop, area.right - area.left, yBottom - yTop);
                    ctx.strokeStyle = pluginOpts.borderColor || "rgba(16, 185, 129, 0.35)";
                    ctx.setLineDash([4, 4]);
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(area.left, yTop);
                    ctx.lineTo(area.right, yTop);
                    ctx.moveTo(area.left, yBottom);
                    ctx.lineTo(area.right, yBottom);
                    ctx.stroke();
                    ctx.restore();
                }
            };

            function obtenerColoresTema() {
                const esTemaClaro = document.body.classList.contains("tema-claro");
                return {
                    esClaro: esTemaClaro,
                    texto: esTemaClaro ? "#334155" : "#cbd5e1",
                    textoSuave: esTemaClaro ? "#64748b" : "#94a3b8",
                    grid: esTemaClaro ? "rgba(15, 23, 42, 0.08)" : "rgba(148, 163, 184, 0.12)",
                    tooltipBg: esTemaClaro ? "#1e293b" : "#0f172a",
                    tooltipBorder: esTemaClaro ? "#475569" : "#334155",
                    pointBorder: esTemaClaro ? "#ffffff" : "#0f172a"
                };
            }

            function crearChart(clave, canvas, config) {
                if (!canvas) return null;
                const previa = __charts.get(clave);
                if (previa) {
                    try {
                        previa.destroy();
                    } catch {
                        // ignore
                    }
                }
                if (typeof Chart.getChart === "function") {
                    const existente = Chart.getChart(canvas);
                    if (existente) {
                        try {
                            existente.destroy();
                        } catch {
                            // ignore
                        }
                    }
                }
                const inst = new Chart(canvas, config);
                __charts.set(clave, inst);
                return inst;
            }

            function formatearHora(ts) {
                const d = new Date(ts);
                return Number.isNaN(d.getTime())
                    ? String(ts || "")
                    : d.toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" });
            }

            function construirQueryRango() {
                const params = new URLSearchParams();
                if (inputFechaInicio && inputFechaInicio.value) {
                    const horaIni = inputHoraInicio?.value || "00:00";
                    const dIni = new Date(`${inputFechaInicio.value}T${horaIni}:00`);
                    if (!Number.isNaN(dIni.getTime())) params.set("inicio", dIni.toISOString());
                }
                if (inputFechaFin && inputFechaFin.value) {
                    const horaFin = inputHoraFin?.value || "23:59";
                    const dFin = new Date(`${inputFechaFin.value}T${horaFin}:59`);
                    if (!Number.isNaN(dFin.getTime())) params.set("fin", dFin.toISOString());
                }
                return params.toString();
            }

            function actualizarPill(id, texto, nivel) {
                const el = document.getElementById(id);
                if (!el) return;
                el.textContent = texto;
                el.classList.remove("pill-ok", "pill-warn", "pill-crit");
                if (nivel) el.classList.add(nivel);
            }

            function calcularScoreSalud(valor, min, max) {
                if (!Number.isFinite(valor) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
                    return 0;
                }
                if (valor >= min && valor <= max) return 100;
                const ancho = Math.max(max - min, 1e-6);
                const exceso = valor < min ? min - valor : valor - max;
                const penalizacion = (exceso / ancho) * 100;
                return Math.max(0, Math.round(100 - penalizacion));
            }

            function calcularVpdKpa(tempC, humPct) {
                if (!Number.isFinite(tempC) || !Number.isFinite(humPct)) return null;
                const svp = 0.6108 * Math.exp((17.27 * tempC) / (tempC + 237.3));
                return Math.max(0, svp * (1 - humPct / 100));
            }

            function alinearDosSeries(puntosA, puntosB) {
                const mapA = new Map();
                const mapB = new Map();
                const ordenTs = [];
                const vistos = new Set();

                (puntosA || []).forEach((p) => {
                    const k = String(p.ts);
                    mapA.set(k, Number(p.valor));
                    if (!vistos.has(k)) {
                        vistos.add(k);
                        ordenTs.push(k);
                    }
                });
                (puntosB || []).forEach((p) => {
                    const k = String(p.ts);
                    mapB.set(k, Number(p.valor));
                    if (!vistos.has(k)) {
                        vistos.add(k);
                        ordenTs.push(k);
                    }
                });

                ordenTs.sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

                return {
                    labels: ordenTs.map(formatearHora),
                    serieA: ordenTs.map((k) => (mapA.has(k) ? mapA.get(k) : null)),
                    serieB: ordenTs.map((k) => (mapB.has(k) ? mapB.get(k) : null))
                };
            }

            function renderizarLeyendaPrincipal(cfg, totalPuntos, errorMsg) {
                if (!contenedorLeyenda) return;
                contenedorLeyenda.innerHTML = "";

                const item = document.createElement("div");
                item.className = "item-leyenda";

                const punto = document.createElement("span");
                punto.className = "indicador-leyenda";
                punto.style.backgroundColor = cfg.color;
                punto.setAttribute("aria-hidden", "true");

                const texto = document.createElement("span");
                if (errorMsg) {
                    texto.textContent = `${cfg.label} · ${errorMsg}`;
                } else if (totalPuntos === 0) {
                    texto.textContent = `${cfg.label} · Sin lecturas en el rango seleccionado`;
                } else {
                    texto.textContent = `${cfg.label} (${totalPuntos} lecturas)`;
                }

                item.appendChild(punto);
                item.appendChild(texto);
                contenedorLeyenda.appendChild(item);
            }

            function renderizarPrincipal(claveSerie) {
                const cfg = CONFIG_SERIES[claveSerie] || CONFIG_SERIES.ph;
                const puntos = cacheSeries[claveSerie] || [];
                const etiquetas = puntos.map((p) => formatearHora(p.ts));
                const valores = puntos.map((p) => Number(p.valor));
                const tema = obtenerColoresTema();

                renderizarLeyendaPrincipal(cfg, valores.length, errorActual);

                crearChart("principal", canvasPrincipal, {
                    type: "line",
                    data: {
                        labels: etiquetas,
                        datasets: [
                            {
                                label: cfg.label,
                                data: valores,
                                yAxisID: "y",
                                borderColor: cfg.color,
                                backgroundColor: cfg.fillColor,
                                borderWidth: 2.5,
                                tension: 0.35,
                                fill: true,
                                pointRadius: valores.length > 40 ? 1.5 : 3,
                                pointHoverRadius: 6,
                                pointBackgroundColor: cfg.color,
                                pointBorderColor: tema.pointBorder,
                                pointBorderWidth: 1.5,
                                unidad: cfg.unidad,
                                decimales: cfg.decimales
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: { duration: 240 },
                        interaction: { mode: "index", intersect: false },
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: "#f8fafc",
                                bodyColor: "#e2e8f0",
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                padding: 12,
                                cornerRadius: 8,
                                displayColors: true,
                                callbacks: {
                                    title: (items) => (items.length ? `Hora: ${items[0].label}` : ""),
                                    label: (ctx) => {
                                        const ds = ctx.dataset;
                                        const val = Number(ctx.parsed.y);
                                        const valFmt = ds.decimales > 0 ? val.toFixed(ds.decimales) : String(Math.round(val));
                                        return ` ${ds.label}: ${valFmt} ${ds.unidad}`;
                                    }
                                }
                            }
                        },
                        scales: {
                            x: {
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: 10, font: { size: 12, weight: "500" } }
                            },
                            y: {
                                type: "linear",
                                position: "left",
                                suggestedMin: cfg.sugeridoMin,
                                suggestedMax: cfg.sugeridoMax,
                                title: {
                                    display: true,
                                    text: cfg.tituloEje,
                                    color: tema.texto,
                                    font: { size: 12, weight: "600" }
                                },
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, font: { size: 12 } }
                            }
                        }
                    }
                });
            }

            // 1. Mini Sparklines dentro de cada tarjeta de sensor
            function renderizarSparklines() {
                const mapa = [
                    { id: "sparkline-ec", clave: "ec" },
                    { id: "sparkline-ph", clave: "ph" },
                    { id: "sparkline-nivel", clave: "nivel_agua" },
                    { id: "sparkline-temp-agua", clave: "temp_agua" },
                    { id: "sparkline-dht22", clave: "temp_ambiente" }
                ];
                const tema = obtenerColoresTema();

                mapa.forEach(({ id, clave }) => {
                    const canvas = document.getElementById(id);
                    if (!canvas) return;
                    const cfg = CONFIG_SERIES[clave];
                    const puntos = (cacheSeries[clave] || []).slice(-24);
                    const vals = puntos.map((p) => Number(p.valor)).filter(Number.isFinite);
                    const labels = puntos.map((p) => formatearHora(p.ts));

                    crearChart(id, canvas, {
                        type: "line",
                        data: {
                            labels,
                            datasets: [
                                {
                                    data: vals,
                                    borderColor: cfg.color,
                                    backgroundColor: cfg.fillColor,
                                    borderWidth: 2,
                                    tension: 0.4,
                                    fill: true,
                                    pointRadius: 0,
                                    pointHoverRadius: 3.5,
                                    pointBackgroundColor: cfg.color
                                }
                            ]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            animation: { duration: 200 },
                            interaction: { mode: "index", intersect: false },
                            plugins: {
                                legend: { display: false },
                                tooltip: {
                                    enabled: vals.length > 0,
                                    backgroundColor: tema.tooltipBg,
                                    titleColor: "#f8fafc",
                                    bodyColor: "#e2e8f0",
                                    borderColor: tema.tooltipBorder,
                                    borderWidth: 1,
                                    padding: 6,
                                    displayColors: false,
                                    callbacks: {
                                        label: (ctx) => {
                                            const v = Number(ctx.parsed.y);
                                            const f = cfg.decimales > 0 ? v.toFixed(cfg.decimales) : String(Math.round(v));
                                            return `${f} ${cfg.unidad}`;
                                        }
                                    }
                                }
                            },
                            scales: {
                                x: { display: false },
                                y: { display: false }
                            }
                        }
                    });
                });
            }

            // 2. Solución Nutritiva: pH vs EC (Doble Eje + Banda Óptima pH)
            function renderizarSolucionNutritiva() {
                const canvas = document.getElementById("grafica-nutritiva");
                if (!canvas) return;
                const tema = obtenerColoresTema();
                const phCfg = CONFIG_SERIES.ph;
                const ecCfg = CONFIG_SERIES.ec;
                const { labels, serieA: phVals, serieB: ecVals } = alinearDosSeries(cacheSeries.ph, cacheSeries.ec);

                const ultPh = [...phVals].reverse().find((v) => v !== null && Number.isFinite(v));
                const ultEc = [...ecVals].reverse().find((v) => v !== null && Number.isFinite(v));
                if (ultPh !== undefined || ultEc !== undefined) {
                    const txtPh = ultPh !== undefined ? `pH ${ultPh.toFixed(2)}` : "pH --";
                    const txtEc = ultEc !== undefined ? `EC ${Math.round(ultEc)} µS/cm` : "EC --";
                    const enRangoPh = ultPh === undefined || (ultPh >= phCfg.sugeridoMin && ultPh <= phCfg.sugeridoMax);
                    const enRangoEc = ultEc === undefined || (ultEc >= ecCfg.sugeridoMin && ultEc <= ecCfg.sugeridoMax);
                    actualizarPill("badge-nutritiva", `${txtPh} · ${txtEc}`, enRangoPh && enRangoEc ? "pill-ok" : "pill-warn");
                } else {
                    actualizarPill("badge-nutritiva", "Sin lecturas", null);
                }

                crearChart("nutritiva", canvas, {
                    type: "line",
                    plugins: [bandaOptimaPlugin],
                    data: {
                        labels,
                        datasets: [
                            {
                                label: "pH del Agua",
                                data: phVals,
                                yAxisID: "yPh",
                                borderColor: phCfg.color,
                                backgroundColor: "rgba(16, 185, 129, 0.10)",
                                borderWidth: 2.4,
                                tension: 0.35,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 1.5 : 3,
                                pointHoverRadius: 5,
                                pointBackgroundColor: phCfg.color,
                                pointBorderColor: tema.pointBorder
                            },
                            {
                                label: "EC (µS/cm)",
                                data: ecVals,
                                yAxisID: "yEc",
                                borderColor: ecCfg.color,
                                backgroundColor: "rgba(245, 158, 11, 0.08)",
                                borderWidth: 2.2,
                                borderDash: [5, 3],
                                tension: 0.35,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 1.5 : 3,
                                pointHoverRadius: 5,
                                pointBackgroundColor: ecCfg.color,
                                pointBorderColor: tema.pointBorder
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: { duration: 240 },
                        interaction: { mode: "index", intersect: false },
                        plugins: {
                            bandaOptima: {
                                enabled: true,
                                yAxisID: "yPh",
                                min: phCfg.sugeridoMin,
                                max: phCfg.sugeridoMax,
                                color: tema.esClaro ? "rgba(16, 185, 129, 0.12)" : "rgba(16, 185, 129, 0.10)",
                                borderColor: "rgba(16, 185, 129, 0.42)"
                            },
                            legend: {
                                display: true,
                                position: "bottom",
                                labels: { color: tema.texto, boxWidth: 12, usePointStyle: true, padding: 14, font: { size: 12 } }
                            },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: "#f8fafc",
                                bodyColor: "#e2e8f0",
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                padding: 10,
                                cornerRadius: 8
                            }
                        },
                        scales: {
                            x: {
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: 10, font: { size: 11 } }
                            },
                            yPh: {
                                type: "linear",
                                position: "left",
                                suggestedMin: Math.max(0, phCfg.sugeridoMin - 0.8),
                                suggestedMax: phCfg.sugeridoMax + 0.8,
                                title: { display: true, text: "pH", color: phCfg.color, font: { size: 11, weight: "700" } },
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, font: { size: 11 } }
                            },
                            yEc: {
                                type: "linear",
                                position: "right",
                                suggestedMin: Math.max(0, ecCfg.sugeridoMin - 200),
                                suggestedMax: ecCfg.sugeridoMax + 200,
                                title: { display: true, text: "EC (µS/cm)", color: ecCfg.color, font: { size: 11, weight: "700" } },
                                grid: { drawOnChartArea: false },
                                ticks: { color: tema.texto, font: { size: 11 } }
                            }
                        }
                    }
                });
            }

            // 3. Radar de Salud Global del Cultivo (0–100%)
            function renderizarRadarSalud() {
                const canvas = document.getElementById("grafica-radar-salud");
                if (!canvas) return;
                const tema = obtenerColoresTema();
                const ult = cacheResumen?.ultimaLectura || null;

                const obtenerValorActual = (clave) => {
                    const serie = cacheSeries[clave];
                    if (serie && serie.length) {
                        const v = Number(serie[serie.length - 1].valor);
                        if (Number.isFinite(v)) return v;
                    }
                    if (!ult) return null;
                    const mapaCampo = {
                        ph: ult.ph,
                        ec: ult.ecUsCm,
                        temp_agua: ult.tempAguaC,
                        nivel_agua: ult.nivelPct,
                        temp_ambiente: ult.tempAmbC,
                        humedad_ambiente: ult.humAmbPct
                    };
                    const raw = Number(mapaCampo[clave]);
                    return Number.isFinite(raw) ? raw : null;
                };

                const orden = ["ph", "ec", "temp_agua", "nivel_agua", "temp_ambiente", "humedad_ambiente"];
                const etiquetas = orden.map((k) => CONFIG_SERIES[k].corto);
                const scores = [];
                let suma = 0;
                let cont = 0;

                orden.forEach((k) => {
                    const val = obtenerValorActual(k);
                    if (val === null) {
                        scores.push(0);
                    } else {
                        const sc = calcularScoreSalud(val, CONFIG_SERIES[k].sugeridoMin, CONFIG_SERIES[k].sugeridoMax);
                        scores.push(sc);
                        suma += sc;
                        cont++;
                    }
                });

                if (cont > 0) {
                    const promedio = Math.round(suma / cont);
                    const nivel = promedio >= 85 ? "pill-ok" : promedio >= 60 ? "pill-warn" : "pill-crit";
                    actualizarPill("badge-salud-global", `Salud ${promedio}%`, nivel);
                } else {
                    actualizarPill("badge-salud-global", "Sin datos", null);
                }

                crearChart("radar-salud", canvas, {
                    type: "radar",
                    data: {
                        labels: etiquetas,
                        datasets: [
                            {
                                label: "Índice de Salud (%)",
                                data: scores,
                                borderColor: "#22c55e",
                                backgroundColor: "rgba(34, 197, 94, 0.20)",
                                borderWidth: 2.2,
                                pointBackgroundColor: "#22c55e",
                                pointBorderColor: tema.pointBorder,
                                pointRadius: 4,
                                pointHoverRadius: 6
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: { duration: 240 },
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: "#f8fafc",
                                bodyColor: "#e2e8f0",
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                callbacks: {
                                    label: (ctx) => ` Equilibrio: ${ctx.parsed.r}%`
                                }
                            }
                        },
                        scales: {
                            r: {
                                min: 0,
                                max: 100,
                                ticks: {
                                    stepSize: 25,
                                    color: tema.textoSuave,
                                    backdropColor: "transparent",
                                    font: { size: 10 }
                                },
                                grid: { color: tema.grid },
                                angleLines: { color: tema.grid },
                                pointLabels: {
                                    color: tema.texto,
                                    font: { size: 11, weight: "600" }
                                }
                            }
                        }
                    }
                });
            }

            // 4. Estabilidad en Rango Óptimo (% del periodo)
            function renderizarEstabilidad() {
                const canvas = document.getElementById("grafica-estabilidad");
                if (!canvas) return;
                const tema = obtenerColoresTema();

                const orden = ["ph", "ec", "temp_agua", "nivel_agua", "temp_ambiente", "humedad_ambiente"];
                const labels = orden.map((k) => CONFIG_SERIES[k].corto);
                const porcentajes = [];
                const colores = [];
                let suma = 0;
                let conDatos = 0;

                orden.forEach((k) => {
                    const cfg = CONFIG_SERIES[k];
                    const pts = (cacheSeries[k] || []).map((p) => Number(p.valor)).filter(Number.isFinite);
                    if (!pts.length) {
                        porcentajes.push(0);
                        colores.push("rgba(148, 163, 184, 0.35)");
                        return;
                    }
                    const ok = pts.filter((v) => v >= cfg.sugeridoMin && v <= cfg.sugeridoMax).length;
                    const pct = Math.round((ok / pts.length) * 100);
                    porcentajes.push(pct);
                    suma += pct;
                    conDatos++;
                    if (pct >= 85) colores.push("#22c55e");
                    else if (pct >= 60) colores.push("#f59e0b");
                    else colores.push("#ef4444");
                });

                if (conDatos > 0) {
                    const prom = Math.round(suma / conDatos);
                    const nivel = prom >= 85 ? "pill-ok" : prom >= 60 ? "pill-warn" : "pill-crit";
                    actualizarPill("badge-estabilidad", `${prom}% prom.`, nivel);
                } else {
                    actualizarPill("badge-estabilidad", "Sin lecturas", null);
                }

                crearChart("estabilidad", canvas, {
                    type: "bar",
                    data: {
                        labels,
                        datasets: [
                            {
                                label: "% en rango óptimo",
                                data: porcentajes,
                                backgroundColor: colores,
                                borderRadius: 6,
                                barThickness: 18
                            }
                        ]
                    },
                    options: {
                        indexAxis: "y",
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: { duration: 240 },
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: "#f8fafc",
                                bodyColor: "#e2e8f0",
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                callbacks: {
                                    label: (ctx) => ` En rango óptimo: ${ctx.parsed.x}%`
                                }
                            }
                        },
                        scales: {
                            x: {
                                min: 0,
                                max: 100,
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: {
                                    color: tema.texto,
                                    font: { size: 11 },
                                    callback: (v) => `${v}%`
                                }
                            },
                            y: {
                                grid: { display: false },
                                ticks: { color: tema.texto, font: { size: 11, weight: "600" } }
                            }
                        }
                    }
                });
            }

            // 5. Microclima y VPD (Déficit de Presión de Vapor)
            function renderizarMicroclimaVpd() {
                const canvas = document.getElementById("grafica-vpd");
                if (!canvas) return;
                const tema = obtenerColoresTema();
                const { labels, serieA: temps, serieB: hums } = alinearDosSeries(
                    cacheSeries.temp_ambiente,
                    cacheSeries.humedad_ambiente
                );

                const vpdVals = labels.map((_, i) => {
                    const t = temps[i];
                    const h = hums[i];
                    if (t === null || h === null) return null;
                    const vpd = calcularVpdKpa(t, h);
                    return vpd !== null ? Number(vpd.toFixed(2)) : null;
                });

                const ultVpd = [...vpdVals].reverse().find((v) => v !== null && Number.isFinite(v));
                if (ultVpd !== undefined) {
                    const nivel = ultVpd >= 0.8 && ultVpd <= 1.2 ? "pill-ok" : ultVpd >= 0.4 && ultVpd <= 1.6 ? "pill-warn" : "pill-crit";
                    const estadoTxt = ultVpd >= 0.8 && ultVpd <= 1.2 ? "Óptimo" : ultVpd < 0.8 ? "Bajo" : "Alto";
                    actualizarPill("badge-vpd", `VPD ${ultVpd.toFixed(2)} kPa · ${estadoTxt}`, nivel);
                } else {
                    actualizarPill("badge-vpd", "VPD -- kPa", null);
                }

                crearChart("vpd", canvas, {
                    type: "line",
                    plugins: [bandaOptimaPlugin],
                    data: {
                        labels,
                        datasets: [
                            {
                                label: "VPD (kPa)",
                                data: vpdVals,
                                yAxisID: "yVpd",
                                borderColor: "#a855f7",
                                backgroundColor: "rgba(168, 85, 247, 0.14)",
                                borderWidth: 2.4,
                                tension: 0.35,
                                fill: true,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 1.5 : 3,
                                pointBackgroundColor: "#a855f7",
                                pointBorderColor: tema.pointBorder
                            },
                            {
                                label: "Humedad (%)",
                                data: hums,
                                yAxisID: "yHum",
                                borderColor: "#38bdf8",
                                backgroundColor: "transparent",
                                borderWidth: 2,
                                borderDash: [4, 4],
                                tension: 0.35,
                                spanGaps: true,
                                pointRadius: 0,
                                pointHoverRadius: 4
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: { duration: 240 },
                        interaction: { mode: "index", intersect: false },
                        plugins: {
                            bandaOptima: {
                                enabled: true,
                                yAxisID: "yVpd",
                                min: 0.8,
                                max: 1.2,
                                color: tema.esClaro ? "rgba(16, 185, 129, 0.12)" : "rgba(16, 185, 129, 0.10)",
                                borderColor: "rgba(16, 185, 129, 0.42)"
                            },
                            legend: {
                                display: true,
                                position: "bottom",
                                labels: { color: tema.texto, boxWidth: 12, usePointStyle: true, padding: 12, font: { size: 11 } }
                            },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: "#f8fafc",
                                bodyColor: "#e2e8f0",
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1
                            }
                        },
                        scales: {
                            x: {
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: 8, font: { size: 11 } }
                            },
                            yVpd: {
                                type: "linear",
                                position: "left",
                                suggestedMin: 0.2,
                                suggestedMax: 2.0,
                                title: { display: true, text: "VPD (kPa)", color: "#a855f7", font: { size: 11, weight: "700" } },
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, font: { size: 11 } }
                            },
                            yHum: {
                                type: "linear",
                                position: "right",
                                suggestedMin: 30,
                                suggestedMax: 100,
                                title: { display: true, text: "Humedad (%)", color: "#38bdf8", font: { size: 11, weight: "700" } },
                                grid: { drawOnChartArea: false },
                                ticks: { color: tema.texto, font: { size: 11 } }
                            }
                        }
                    }
                });
            }

            // 6. Comparativa Térmica: Agua (PT100) vs Aire (DHT22)
            function renderizarComparativaTermica() {
                const canvas = document.getElementById("grafica-termica");
                if (!canvas) return;
                const tema = obtenerColoresTema();
                const { labels, serieA: tempAgua, serieB: tempAire } = alinearDosSeries(
                    cacheSeries.temp_agua,
                    cacheSeries.temp_ambiente
                );

                const ultAgua = [...tempAgua].reverse().find((v) => v !== null && Number.isFinite(v));
                const ultAire = [...tempAire].reverse().find((v) => v !== null && Number.isFinite(v));
                if (ultAgua !== undefined && ultAire !== undefined) {
                    const delta = ultAire - ultAgua;
                    const signo = delta >= 0 ? "+" : "";
                    const nivel = Math.abs(delta) <= 4 ? "pill-ok" : Math.abs(delta) <= 7 ? "pill-warn" : "pill-crit";
                    actualizarPill("badge-delta-termico", `ΔT ${signo}${delta.toFixed(1)} °C`, nivel);
                } else {
                    actualizarPill("badge-delta-termico", "ΔT -- °C", null);
                }

                crearChart("termica", canvas, {
                    type: "line",
                    data: {
                        labels,
                        datasets: [
                            {
                                label: "Agua (PT100)",
                                data: tempAgua,
                                borderColor: "#06b6d4",
                                backgroundColor: "rgba(6, 182, 212, 0.14)",
                                borderWidth: 2.4,
                                tension: 0.35,
                                fill: true,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 1.5 : 3,
                                pointBackgroundColor: "#06b6d4",
                                pointBorderColor: tema.pointBorder
                            },
                            {
                                label: "Aire (DHT22)",
                                data: tempAire,
                                borderColor: "#f97316",
                                backgroundColor: "rgba(249, 115, 22, 0.08)",
                                borderWidth: 2.2,
                                tension: 0.35,
                                fill: false,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 1.5 : 3,
                                pointBackgroundColor: "#f97316",
                                pointBorderColor: tema.pointBorder
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: { duration: 240 },
                        interaction: { mode: "index", intersect: false },
                        plugins: {
                            legend: {
                                display: true,
                                position: "bottom",
                                labels: { color: tema.texto, boxWidth: 12, usePointStyle: true, padding: 12, font: { size: 11 } }
                            },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: "#f8fafc",
                                bodyColor: "#e2e8f0",
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                callbacks: {
                                    label: (ctx) => ` ${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(1)} °C`
                                }
                            }
                        },
                        scales: {
                            x: {
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: 8, font: { size: 11 } }
                            },
                            y: {
                                suggestedMin: 16,
                                suggestedMax: 30,
                                title: { display: true, text: "Temperatura (°C)", color: tema.texto, font: { size: 11, weight: "600" } },
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, font: { size: 11 } }
                            }
                        }
                    }
                });
            }

            function renderizarTodasLasGraficas() {
                renderizarPrincipal(selector.value);
                renderizarSparklines();
                renderizarSolucionNutritiva();
                renderizarRadarSalud();
                renderizarEstabilidad();
                renderizarMicroclimaVpd();
                renderizarComparativaTermica();
            }

            async function cargarYRenderizarTodo() {
                if (!window.AxionApi) return;
                const seq = ++cargaSeq;
                errorActual = null;
                const rangoQs = construirQueryRango();

                try {
                    const [resumen, ...respuestasSeries] = await Promise.all([
                        window.AxionApi.get("/dashboard/resumen").catch(() => null),
                        ...VARIABLES.map((v) =>
                            window.AxionApi.get(
                                `/dashboard/tendencias?variable=${encodeURIComponent(v)}${rangoQs ? `&${rangoQs}` : ""}`
                            ).catch(() => null)
                        )
                    ]);

                    if (seq !== cargaSeq) return;

                    if (resumen) {
                        cacheResumen = resumen;
                        const sensores = Array.isArray(resumen.sensores) ? resumen.sensores : [];
                        sensores.forEach((s) => {
                            const mod = String(s.modulo || "").toLowerCase();
                            const minVal = Number(s.minNormal);
                            const maxVal = Number(s.maxNormal);
                            const tec = s.parametrosTecnicos && typeof s.parametrosTecnicos === "object" ? s.parametrosTecnicos : {};

                            if (mod === "dht22") {
                                const tMin = Number.isFinite(Number(tec.tempMin)) ? Number(tec.tempMin) : minVal;
                                const tMax = Number.isFinite(Number(tec.tempMax)) ? Number(tec.tempMax) : maxVal;
                                if (Number.isFinite(tMin) && Number.isFinite(tMax)) {
                                    CONFIG_SERIES.temp_ambiente.sugeridoMin = tMin;
                                    CONFIG_SERIES.temp_ambiente.sugeridoMax = tMax;
                                }
                                const hMin = Number(tec.humMin);
                                const hMax = Number(tec.humMax);
                                if (Number.isFinite(hMin) && Number.isFinite(hMax)) {
                                    CONFIG_SERIES.humedad_ambiente.sugeridoMin = hMin;
                                    CONFIG_SERIES.humedad_ambiente.sugeridoMax = hMax;
                                }
                            } else if (CONFIG_SERIES[mod] && Number.isFinite(minVal) && Number.isFinite(maxVal)) {
                                CONFIG_SERIES[mod].sugeridoMin = minVal;
                                CONFIG_SERIES[mod].sugeridoMax = maxVal;
                            }
                        });
                    }

                    const nuevasSeries = {};
                    let algunaRespuesta = false;
                    VARIABLES.forEach((v, idx) => {
                        const r = respuestasSeries[idx];
                        if (r && Array.isArray(r.puntos)) {
                            nuevasSeries[v] = r.puntos;
                            algunaRespuesta = true;
                        } else {
                            nuevasSeries[v] = [];
                        }
                    });

                    if (!algunaRespuesta && !resumen) {
                        errorActual = "No se pudo conectar con el servidor";
                    }

                    cacheSeries = nuevasSeries;
                } catch {
                    if (seq !== cargaSeq) return;
                    errorActual = "No se pudo conectar con el servidor";
                }

                renderizarTodasLasGraficas();
            }

            selector.addEventListener("change", () => renderizarPrincipal(selector.value));

            [inputFechaInicio, inputHoraInicio, inputFechaFin, inputHoraFin].forEach((el) => {
                if (el) el.addEventListener("change", () => cargarYRenderizarTodo());
            });

            window.addEventListener("axion:telemetria", () => {
                cargarYRenderizarTodo();
            });

            window.addEventListener("axion:dash-tab", () => {
                renderizarTodasLasGraficas();
            });

            const observadorTema = new MutationObserver(() => {
                renderizarTodasLasGraficas();
            });
            observadorTema.observe(document.body, { attributes: true, attributeFilter: ["class"] });

            cargarYRenderizarTodo();
        })();
    } finally {
        document.addEventListener = __origDocAdd;
        window.addEventListener = __origWinAdd;
        window.MutationObserver = __OrigMO;
    }

    return () => {
        __docListeners.forEach(([t, fn, opts]) => document.removeEventListener(t, fn, opts));
        __winListeners.forEach(([t, fn, opts]) => window.removeEventListener(t, fn, opts));
        __observers.forEach((obs) => obs.disconnect());
        __charts.forEach((chart) => {
            try {
                chart.destroy();
            } catch {
                // ignore
            }
        });
        __charts.clear();
    };
}
