export default function initController() {
    const __docListeners = [];
    const __winListeners = [];
    const __observers = [];
    const __charts = new Map();
    const __canvasCleanups = [];
    let __reintentoCargaTimer = null;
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
                    critMin: 4.0,
                    critMax: 8.0,
                    label: "pH del Agua",
                    corto: "pH",
                    unidad: "pH",
                    decimales: 2,
                    color: "#10b981",
                    fillColor: "rgba(16, 185, 129, 0.14)"
                },
                ec: {
                    tituloEje: "EC · µS/cm",
                    sugeridoMin: 800,
                    sugeridoMax: 1800,
                    critMin: 0,
                    critMax: 2800,
                    label: "Conductividad Eléctrica",
                    corto: "EC",
                    unidad: "µS/cm",
                    decimales: 0,
                    color: "#f59e0b",
                    fillColor: "rgba(245, 158, 11, 0.12)"
                },
                temp_agua: {
                    tituloEje: "Temperatura del Agua · °C",
                    sugeridoMin: 18,
                    sugeridoMax: 24,
                    critMin: 10,
                    critMax: 32,
                    label: "Temperatura del Agua",
                    corto: "Temp. Agua",
                    unidad: "°C",
                    decimales: 1,
                    color: "#06b6d4",
                    fillColor: "rgba(6, 182, 212, 0.14)"
                },
                temp_ambiente: {
                    tituloEje: "Temperatura Ambiente · °C",
                    sugeridoMin: 18,
                    sugeridoMax: 28,
                    critMin: 8,
                    critMax: 38,
                    label: "Temperatura Ambiente",
                    corto: "Temp. Aire",
                    unidad: "°C",
                    decimales: 1,
                    color: "#f97316",
                    fillColor: "rgba(249, 115, 22, 0.12)"
                },
                humedad_ambiente: {
                    tituloEje: "Humedad Relativa · %",
                    sugeridoMin: 50,
                    sugeridoMax: 80,
                    critMin: 20,
                    critMax: 100,
                    label: "Humedad Relativa",
                    corto: "Humedad",
                    unidad: "%",
                    decimales: 1,
                    color: "#38bdf8",
                    fillColor: "rgba(56, 189, 248, 0.14)"
                },
                nivel_agua: {
                    tituloEje: "Nivel · %",
                    sugeridoMin: 20,
                    sugeridoMax: 90,
                    critMin: 0,
                    critMax: 100,
                    label: "Nivel del Contenedor",
                    corto: "Nivel",
                    unidad: "%",
                    decimales: 0,
                    color: "#22c55e",
                    fillColor: "rgba(34, 197, 94, 0.14)"
                }
            };

            const CLAVE_STORAGE_PERIODOS = "axion_dash_periodos_v1";
            let cacheSeries = {};
            const cacheSeriesPorGrafica = {};
            const periodoPorGrafica = {
                nutritiva: "24h",
                vpd: "24h",
                estabilidad: "24h",
                termica: "24h",
                perfilHorario: "7d"
            };
            const seqPorGrafica = {
                nutritiva: 0,
                vpd: 0,
                estabilidad: 0,
                termica: 0,
                perfilHorario: 0
            };
            let cacheSeriesPrincipal = null;
            let principalSeq = 0;
            let cacheResumen = typeof window !== "undefined" ? window.__axionUltimoResumen || null : null;
            let datosInicialesCargados = false;

            function leerEstadoPeriodosGuardado() {
                try {
                    const raw = localStorage.getItem(CLAVE_STORAGE_PERIODOS);
                    if (!raw) return {};
                    const parsed = JSON.parse(raw);
                    return parsed && typeof parsed === "object" ? parsed : {};
                } catch {
                    return {};
                }
            }

            function guardarEstadoPeriodos() {
                try {
                    const data = {
                        principal: {
                            rango: rangoRapido,
                            variable: selector?.value || "ph",
                            inicio: inputFechaInicio?.value || "",
                            horaIni: inputHoraInicio?.value || "",
                            fin: inputFechaFin?.value || "",
                            horaFin: inputHoraFin?.value || ""
                        }
                    };
                    Object.keys(periodoPorGrafica).forEach((clave) => {
                        data[clave] = {
                            periodo: periodoPorGrafica[clave] || "24h",
                            inicio: document.getElementById(`fecha-inicio-${clave}`)?.value || "",
                            fin: document.getElementById(`fecha-fin-${clave}`)?.value || ""
                        };
                    });
                    localStorage.setItem(CLAVE_STORAGE_PERIODOS, JSON.stringify(data));
                } catch {
                    // ignore
                }
            }
            let errorActual = null;
            let cargaSeq = 0;
            let rangoRapido = "24h";
            let forzarRecreacionCharts = false;
            const HORAS_POR_RANGO = { "1h": 1, "6h": 6, "24h": 24, "7d": 168, "30d": 720 };
            const CLAVES_ZOOM_ACTIVO = new Set(["principal", "nutritiva", "vpd", "termica"]);
            const zoomEstados = new Map();
            const canvasesConZoom = new WeakSet();

            // Plugin para dibujar franjas verticales de horario de iluminación y ciclos de riego
            function parsearMinutosHora(hhmm) {
                if (typeof hhmm !== "string") return null;
                const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
                if (!m) return null;
                const h = Number(m[1]);
                const min = Number(m[2]);
                if (h < 0 || h > 23 || min < 0 || min > 59) return null;
                return h * 60 + min;
            }

            function estaEnHorarioMin(minDia, ini, fin) {
                if (ini === null || fin === null || ini === fin) return false;
                if (ini < fin) return minDia >= ini && minDia < fin;
                return minDia >= ini || minDia < fin;
            }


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
                    ctx.fillStyle = pluginOpts.color || "rgba(143, 209, 79, 0.10)";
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

            // Plugin de línea guía vertical al pasar el cursor
            const crosshairPlugin = {
                id: "crosshair",
                afterDatasetsDraw(chart) {
                    const active = chart.tooltip?.getActiveElements?.();
                    if (!active || !active.length) return;
                    const x = active[0].element?.x;
                    const area = chart.chartArea;
                    if (!Number.isFinite(x) || !area || x < area.left || x > area.right) return;

                    const esClaro = document.body.classList.contains("tema-claro");
                    const ctx = chart.ctx;
                    ctx.save();
                    ctx.strokeStyle = esClaro ? "rgba(15, 23, 42, 0.28)" : "rgba(226, 232, 240, 0.30)";
                    ctx.lineWidth = 1;
                    ctx.setLineDash([3, 3]);
                    ctx.beginPath();
                    ctx.moveTo(x, area.top);
                    ctx.lineTo(x, area.bottom);
                    ctx.stroke();
                    ctx.restore();
                }
            };

            function obtenerColoresTema() {
                const esTemaClaro = document.body.classList.contains("tema-claro");
                const esMovil = window.innerWidth <= 540;
                const esTv = document.body.classList.contains("axion-tv-mode");
                return {
                    esClaro: esTemaClaro,
                    esMovil,
                    esTv,
                    maxTicksX: esMovil ? 4 : 5,
                    mostrarTitulosEje: false, // la unidad va en la leyenda de la cabecera
                    fontTick: 12,
                    texto: esTemaClaro ? "#1e293b" : "#C9D6CD",
                    textoSuave: esTemaClaro ? "#475569" : "#A8BCAF",
                    grid: esTemaClaro ? "rgba(15, 23, 42, 0.11)" : "rgba(168, 188, 175, 0.12)",
                    tooltipBg: esTemaClaro ? "#ffffff" : "#151F1A",
                    tooltipTitle: esTemaClaro ? "#0f172a" : "#EEF5EF",
                    tooltipBody: esTemaClaro ? "#334155" : "#C9D6CD",
                    tooltipBorder: esTemaClaro ? "#cbd5e1" : "#23332B",
                    pointBorder: esTemaClaro ? "#ffffff" : "#0D1411",
                    colores: esTemaClaro
                        ? {
                            ph: "#059669",
                            ec: "#d97706",
                            vpd: "#7e22ce",
                            humedad: "#0284c7",
                            agua: "#0891b2",
                            aire: "#ea580c"
                        }
                        : {
                            ph: "#8FD14F",
                            ec: "#F2B33D",
                            vpd: "#B79CFF",
                            humedad: "#5EB3F6",
                            agua: "#45C4D6",
                            aire: "#FF9F5A"
                        }
                };
            }

            function actualizarBotonResetZoom(clave, canvas) {
                const padre = canvas?.parentElement;
                if (!padre) return;
                const z = zoomEstados.get(clave);
                let btn = padre.querySelector(`.btn-reset-zoom[data-chart="${clave}"]`);
                if (z) {
                    canvas.classList.add("canvas-zoom-activo");
                    if (!btn) {
                        btn = document.createElement("button");
                        btn.type = "button";
                        btn.className = "btn-reset-zoom";
                        btn.dataset.chart = clave;
                        btn.textContent = "Restablecer zoom";
                        btn.addEventListener("click", () => restablecerZoom(clave, canvas));
                        padre.appendChild(btn);
                    }
                } else {
                    canvas.classList.remove("canvas-zoom-activo", "arrastrando");
                    if (btn) btn.remove();
                }
            }

            function aplicarZoomEnChart(clave, chart, canvas) {
                if (!chart || !chart.options?.scales?.x) return;
                const total = Array.isArray(chart.data?.labels) ? chart.data.labels.length : 0;
                const z = zoomEstados.get(clave);
                if (!z || total < 10) {
                    delete chart.options.scales.x.min;
                    delete chart.options.scales.x.max;
                    if (z) zoomEstados.delete(clave);
                } else {
                    const maxIdx = total - 1;
                    const minClamped = Math.max(0, Math.min(z.min, maxIdx - 6));
                    const maxClamped = Math.min(maxIdx, Math.max(z.max, minClamped + 6));
                    if (minClamped <= 0 && maxClamped >= maxIdx) {
                        zoomEstados.delete(clave);
                        delete chart.options.scales.x.min;
                        delete chart.options.scales.x.max;
                    } else {
                        z.min = minClamped;
                        z.max = maxClamped;
                        chart.options.scales.x.min = minClamped;
                        chart.options.scales.x.max = maxClamped;
                    }
                }
                actualizarBotonResetZoom(clave, canvas);
            }

            function restablecerZoom(clave, canvas) {
                zoomEstados.delete(clave);
                const chart = __charts.get(clave);
                if (chart && chart.options?.scales?.x) {
                    delete chart.options.scales.x.min;
                    delete chart.options.scales.x.max;
                    chart.update("none");
                }
                actualizarBotonResetZoom(clave, canvas);
            }

            function instalarZoomPan(clave, canvas) {
                if (!canvas || !CLAVES_ZOOM_ACTIVO.has(clave) || canvasesConZoom.has(canvas)) return;
                canvasesConZoom.add(canvas);

                let arrastrando = false;
                let inicioX = 0;
                let inicioMin = 0;
                let inicioMax = 0;

                const onWheel = (ev) => {
                    const chart = __charts.get(clave);
                    if (!chart || !chart.chartArea) return;
                    const total = Array.isArray(chart.data?.labels) ? chart.data.labels.length : 0;
                    if (total < 10) return;

                    ev.preventDefault();
                    const rect = canvas.getBoundingClientRect();
                    const px = ev.clientX - rect.left;
                    const area = chart.chartArea;
                    const frac = Math.max(0, Math.min(1, (px - area.left) / Math.max(1, area.right - area.left)));

                    const actual = zoomEstados.get(clave) || { min: 0, max: total - 1 };
                    const ventanaActual = Math.max(6, actual.max - actual.min);
                    const factor = ev.deltaY < 0 ? 0.78 : 1.28;
                    const nuevaVentana = Math.max(6, Math.min(total - 1, Math.round(ventanaActual * factor)));

                    if (nuevaVentana >= total - 1) {
                        restablecerZoom(clave, canvas);
                        return;
                    }

                    const centro = actual.min + ventanaActual * frac;
                    let nuevoMin = Math.round(centro - nuevaVentana * frac);
                    let nuevoMax = nuevoMin + nuevaVentana;
                    if (nuevoMin < 0) {
                        nuevoMin = 0;
                        nuevoMax = nuevaVentana;
                    }
                    if (nuevoMax > total - 1) {
                        nuevoMax = total - 1;
                        nuevoMin = Math.max(0, nuevoMax - nuevaVentana);
                    }

                    zoomEstados.set(clave, { min: nuevoMin, max: nuevoMax });
                    aplicarZoomEnChart(clave, chart, canvas);
                    chart.update("none");
                };

                const onPointerDown = (ev) => {
                    if (ev.button !== 0 || !zoomEstados.has(clave)) return;
                    const z = zoomEstados.get(clave);
                    arrastrando = true;
                    inicioX = ev.clientX;
                    inicioMin = z.min;
                    inicioMax = z.max;
                    canvas.classList.add("arrastrando");
                    try {
                        canvas.setPointerCapture(ev.pointerId);
                    } catch {
                        // ignore
                    }
                };

                const onPointerMove = (ev) => {
                    if (!arrastrando) return;
                    const chart = __charts.get(clave);
                    if (!chart || !chart.chartArea) return;
                    const total = Array.isArray(chart.data?.labels) ? chart.data.labels.length : 0;
                    if (total < 10) return;

                    const anchoPx = Math.max(1, chart.chartArea.right - chart.chartArea.left);
                    const ventana = inicioMax - inicioMin;
                    const deltaIdx = Math.round(((inicioX - ev.clientX) / anchoPx) * ventana);

                    let nuevoMin = inicioMin + deltaIdx;
                    let nuevoMax = inicioMax + deltaIdx;
                    if (nuevoMin < 0) {
                        nuevoMin = 0;
                        nuevoMax = ventana;
                    }
                    if (nuevoMax > total - 1) {
                        nuevoMax = total - 1;
                        nuevoMin = Math.max(0, nuevoMax - ventana);
                    }

                    zoomEstados.set(clave, { min: nuevoMin, max: nuevoMax });
                    aplicarZoomEnChart(clave, chart, canvas);
                    chart.update("none");
                };

                const onPointerUp = (ev) => {
                    if (!arrastrando) return;
                    arrastrando = false;
                    canvas.classList.remove("arrastrando");
                    try {
                        canvas.releasePointerCapture(ev.pointerId);
                    } catch {
                        // ignore
                    }
                };

                const onDblClick = () => {
                    if (zoomEstados.has(clave)) restablecerZoom(clave, canvas);
                };

                canvas.addEventListener("wheel", onWheel, { passive: false });
                canvas.addEventListener("pointerdown", onPointerDown);
                canvas.addEventListener("pointermove", onPointerMove);
                canvas.addEventListener("pointerup", onPointerUp);
                canvas.addEventListener("pointercancel", onPointerUp);
                canvas.addEventListener("dblclick", onDblClick);

                __canvasCleanups.push(() => {
                    canvas.removeEventListener("wheel", onWheel);
                    canvas.removeEventListener("pointerdown", onPointerDown);
                    canvas.removeEventListener("pointermove", onPointerMove);
                    canvas.removeEventListener("pointerup", onPointerUp);
                    canvas.removeEventListener("pointercancel", onPointerUp);
                    canvas.removeEventListener("dblclick", onDblClick);
                });
            }

            function crearChart(clave, canvas, config) {
                if (!canvas) return null;
                instalarZoomPan(clave, canvas);

                const previa = __charts.get(clave);
                const canvasVisible = canvas.clientWidth > 0 && canvas.clientHeight > 0;
                const previaTeniaDatos = Array.isArray(previa?.data?.labels) && previa.data.labels.length > 0;
                const nuevoTieneDatos = Array.isArray(config?.data?.labels) && config.data.labels.length > 0;
                if (
                    previa &&
                    !forzarRecreacionCharts &&
                    canvasVisible &&
                    previaTeniaDatos &&
                    nuevoTieneDatos &&
                    previa.canvas === canvas &&
                    previa.config?.type === config.type &&
                    Array.isArray(previa.data?.datasets) &&
                    previa.data.datasets.length === config.data.datasets.length
                ) {
                    previa.data.labels = config.data.labels;
                    config.data.datasets.forEach((dsNuevo, idx) => {
                        const dsPrevio = previa.data.datasets[idx];
                        dsPrevio.data = dsNuevo.data;
                        if (dsNuevo.backgroundColor !== undefined) dsPrevio.backgroundColor = dsNuevo.backgroundColor;
                        if (dsNuevo.borderColor !== undefined) dsPrevio.borderColor = dsNuevo.borderColor;
                        if (dsNuevo.pointRadius !== undefined) dsPrevio.pointRadius = dsNuevo.pointRadius;
                        if (dsNuevo.pointBackgroundColor !== undefined) dsPrevio.pointBackgroundColor = dsNuevo.pointBackgroundColor;
                    });
                    aplicarZoomEnChart(clave, previa, canvas);
                    previa.update("none");
                    return previa;
                }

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
                aplicarZoomEnChart(clave, inst, canvas);
                if (zoomEstados.has(clave)) inst.update("none");
                __charts.set(clave, inst);
                return inst;
            }

            function esPeriodoMultiDia(claveGrafica) {
                if (claveGrafica === "principal") {
                    if (rangoRapido === "7d" || rangoRapido === "30d") return true;
                    return Boolean(inputFechaInicio?.value && inputFechaFin?.value && inputFechaInicio.value !== inputFechaFin.value);
                }
                const p = periodoPorGrafica[claveGrafica] || "24h";
                if (p === "7d" || p === "30d") return true;
                if (p === "custom") {
                    const ini = document.getElementById(`fecha-inicio-${claveGrafica}`)?.value;
                    const fin = document.getElementById(`fecha-fin-${claveGrafica}`)?.value;
                    return Boolean(ini && fin && ini !== fin);
                }
                return false;
            }

            function formatearHora(ts, multiDia = false) {
                const d = new Date(ts);
                if (Number.isNaN(d.getTime())) return String(ts || "");
                if (multiDia) {
                    return d.toLocaleString("es-PE", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        hourCycle: "h23"
                    });
                }
                return d.toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
            }

            function obtenerSerieDeGrafica(claveGrafica, claveVar) {
                if (claveGrafica === "principal") {
                    return (cacheSeriesPrincipal && cacheSeriesPrincipal[claveVar]) ? cacheSeriesPrincipal[claveVar] : (cacheSeries[claveVar] || []);
                }
                const periodo = periodoPorGrafica[claveGrafica] || "24h";
                if (periodo !== "24h" && cacheSeriesPorGrafica[claveGrafica]) {
                    return cacheSeriesPorGrafica[claveGrafica][claveVar] || [];
                }
                return cacheSeries[claveVar] || [];
            }

            function construirQueryRango() {
                const params = new URLSearchParams();
                const dFin = new Date();
                const dIni = new Date(dFin.getTime() - 24 * 3600 * 1000);
                params.set("inicio", dIni.toISOString());
                params.set("fin", dFin.toISOString());
                return params.toString();
            }

            function construirQueryExplorador() {
                const params = new URLSearchParams();
                const tieneCustom = Boolean(inputFechaInicio?.value || inputFechaFin?.value);
                if (tieneCustom) {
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

                const horas = HORAS_POR_RANGO[rangoRapido] || 24;
                const dFin = new Date();
                const dIni = new Date(dFin.getTime() - horas * 3600 * 1000);
                params.set("inicio", dIni.toISOString());
                params.set("fin", dFin.toISOString());
                return params.toString();
            }

            // Valor actual de cada serie en la leyenda de la cabecera, y aviso si la gráfica no tiene datos
            function ponerTexto(id, texto) {
                const el = document.getElementById(id);
                if (el) el.textContent = texto;
            }

            function mostrarVacio(id, vacio) {
                const el = document.getElementById(id);
                if (el) el.hidden = !vacio;
            }

            function actualizarPill(id, texto, nivel) {
                const el = document.getElementById(id);
                if (!el) return;
                el.textContent = texto;
                el.classList.remove("pill-ok", "pill-warn", "pill-crit");
                if (nivel) el.classList.add(nivel);
            }

            function calcularScoreSalud(valor, min, max, critMin, critMax) {
                if (!Number.isFinite(valor) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
                    return 0;
                }
                if (valor >= min && valor <= max) return 100;
                const ancho = Math.max(max - min, 1e-6);
                if (valor < min) {
                    const limiteInf = Number.isFinite(critMin) && critMin < min ? critMin : Math.max(0, min - ancho);
                    if (valor <= limiteInf) return 0;
                    const margenInf = Math.max(min - limiteInf, 1e-6);
                    return Math.max(0, Math.round(((valor - limiteInf) / margenInf) * 100));
                }
                const limiteSup = Number.isFinite(critMax) && critMax > max ? critMax : max + ancho;
                if (valor >= limiteSup) return 0;
                const margenSup = Math.max(limiteSup - max, 1e-6);
                return Math.max(0, Math.round(((limiteSup - valor) / margenSup) * 100));
            }

            function calcularVpdKpa(tempC, humPct) {
                if (!Number.isFinite(tempC) || !Number.isFinite(humPct)) return null;
                const svp = 0.6108 * Math.exp((17.27 * tempC) / (tempC + 237.3));
                return Math.max(0, svp * (1 - humPct / 100));
            }

            function agregarSerieUnicaPorBloques(puntos, maxPuntos = 280) {
                if (!Array.isArray(puntos) || puntos.length <= maxPuntos) return puntos || [];
                const total = puntos.length;
                const paso = total / maxPuntos;
                const res = [];
                for (let b = 0; b < maxPuntos; b++) {
                    const ini = Math.floor(b * paso);
                    const fin = Math.min(total, Math.floor((b + 1) * paso));
                    if (fin <= ini) continue;
                    const mid = Math.floor((ini + fin - 1) / 2);
                    let suma = 0;
                    let n = 0;
                    for (let i = ini; i < fin; i++) {
                        const v = Number(puntos[i].valor);
                        if (Number.isFinite(v)) {
                            suma += v;
                            n++;
                        }
                    }
                    if (n > 0) {
                        res.push({ ts: puntos[mid].ts, valor: Number((suma / n).toFixed(2)) });
                    }
                }
                return res;
            }

            function alinearDosSeries(puntosA, puntosB, multiDia = false, maxPuntos = 240) {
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

                const total = ordenTs.length;
                if (total <= maxPuntos) {
                    return {
                        labels: ordenTs.map((ts) => formatearHora(ts, multiDia)),
                        timestampsMs: ordenTs.map((ts) => new Date(ts).getTime()),
                        serieA: ordenTs.map((k) => (mapA.has(k) ? mapA.get(k) : null)),
                        serieB: ordenTs.map((k) => (mapB.has(k) ? mapB.get(k) : null))
                    };
                }

                const paso = total / maxPuntos;
                const labels = [];
                const timestampsMs = [];
                const serieA = [];
                const serieB = [];
                for (let b = 0; b < maxPuntos; b++) {
                    const ini = Math.floor(b * paso);
                    const fin = Math.min(total, Math.floor((b + 1) * paso));
                    if (fin <= ini) continue;
                    const mid = Math.floor((ini + fin - 1) / 2);
                    labels.push(formatearHora(ordenTs[mid], multiDia));
                    timestampsMs.push(new Date(ordenTs[mid]).getTime());

                    let sA = 0, nA = 0, sB = 0, nB = 0;
                    for (let i = ini; i < fin; i++) {
                        const k = ordenTs[i];
                        if (mapA.has(k) && Number.isFinite(mapA.get(k))) { sA += mapA.get(k); nA++; }
                        if (mapB.has(k) && Number.isFinite(mapB.get(k))) { sB += mapB.get(k); nB++; }
                    }
                    serieA.push(nA > 0 ? Number((sA / nA).toFixed(2)) : null);
                    serieB.push(nB > 0 ? Number((sB / nB).toFixed(2)) : null);
                }

                return { labels, timestampsMs, serieA, serieB };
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

            // La leyenda, que ya avisaba de la falta de lecturas, está oculta en la TV.
            // Sin este aviso el explorador se veía como un recuadro vacío sin explicación.
            function mostrarVacioTendencias(cfg, totalPuntos) {
                const el = document.getElementById("vacio-tendencias");
                if (!el) return;
                el.hidden = totalPuntos !== 0;
                if (totalPuntos !== 0) return;
                const titulo = el.querySelector("b");
                const detalle = el.querySelector("b + span");
                if (errorActual) {
                    if (titulo) titulo.textContent = errorActual;
                    if (detalle) detalle.textContent = "No se pudo leer la serie. Se reintenta solo.";
                } else {
                    if (titulo) titulo.textContent = `Sin lecturas de ${cfg.label}`;
                    if (detalle) detalle.textContent = "El sensor no envió datos en el periodo elegido.";
                }
            }

            function renderizarPrincipal(claveSerie) {
                const cfg = CONFIG_SERIES[claveSerie] || CONFIG_SERIES.ph;
                const puntosBrutos = obtenerSerieDeGrafica("principal", claveSerie);
                mostrarVacioTendencias(cfg, puntosBrutos.length);
                const puntos = agregarSerieUnicaPorBloques(puntosBrutos, 280);
                const multiDia = esPeriodoMultiDia("principal");
                const etiquetas = puntos.map((p) => formatearHora(p.ts, multiDia));
                const valores = puntos.map((p) => Number(p.valor));
                const tema = obtenerColoresTema();

                renderizarLeyendaPrincipal(cfg, puntosBrutos.length, errorActual);

                crearChart("principal", canvasPrincipal, {
                    type: "line",
                    plugins: [crosshairPlugin],
                    data: {
                        labels: etiquetas,
                        datasets: [
                            {
                                label: cfg.label,
                                data: valores,
                                yAxisID: "y",
                                borderColor: cfg.color,
                                backgroundColor: cfg.fillColor,
                                borderWidth: valores.length > 120 ? 1.8 : 2.3,
                                tension: 0.25,
                                fill: true,
                                pointRadius: valores.length > 35 ? 0 : 3,
                                pointHoverRadius: 5.5,
                                pointHitRadius: 10,
                                pointBackgroundColor: cfg.color,
                                pointBorderColor: cfg.color,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2,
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
                                titleColor: tema.tooltipTitle,
                                bodyColor: tema.tooltipBody,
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
                                    display: tema.mostrarTitulosEje,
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
            const COLOR_SPARKLINE = { ec: "ec", ph: "ph", nivel_agua: "agua", temp_agua: "agua", temp_ambiente: "aire" };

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

                    // Color de la serie según el tema y el rango normal como franja
                    const colorSerie = tema.colores[COLOR_SPARKLINE[clave]] || cfg.color;
                    crearChart(id, canvas, {
                        type: "line",
                        plugins: [bandaOptimaPlugin],
                        data: {
                            labels,
                            datasets: [
                                {
                                    data: vals,
                                    borderColor: colorSerie,
                                    backgroundColor: "transparent",
                                    borderWidth: 2,
                                    tension: 0.4,
                                    fill: false,
                                    pointRadius: 0,
                                    pointHoverRadius: 3.5,
                                    pointBackgroundColor: colorSerie
                                }
                            ]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            animation: { duration: 200 },
                            interaction: { mode: "index", intersect: false },
                            layout: { padding: { top: 2, bottom: 2 } },
                            plugins: {
                                legend: { display: false },
                                bandaOptima: {
                                    enabled: true,
                                    min: cfg.sugeridoMin,
                                    max: cfg.sugeridoMax,
                                    yAxisID: "y",
                                    color: tema.esClaro ? "rgba(21, 128, 61, 0.08)" : "rgba(143, 209, 79, 0.10)",
                                    borderColor: "transparent"
                                },
                                tooltip: {
                                    enabled: vals.length > 0,
                                    backgroundColor: tema.tooltipBg,
                                    titleColor: tema.tooltipTitle,
                                    bodyColor: tema.tooltipBody,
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
                                y: { display: false, suggestedMin: cfg.sugeridoMin, suggestedMax: cfg.sugeridoMax }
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
                const { labels, timestampsMs, serieA: phVals, serieB: ecVals } = alinearDosSeries(
                    obtenerSerieDeGrafica("nutritiva", "ph"),
                    obtenerSerieDeGrafica("nutritiva", "ec"),
                    esPeriodoMultiDia("nutritiva")
                );
                const periodoNut = periodoPorGrafica.nutritiva || "24h";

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
                ponerTexto("leyenda-valor-ph", ultPh !== undefined ? ultPh.toFixed(2) : "—");
                ponerTexto("leyenda-valor-ec", ultEc !== undefined ? `${Math.round(ultEc)} µS/cm` : "—");
                mostrarVacio("vacio-nutritiva", ultPh === undefined && ultEc === undefined);

                crearChart("nutritiva", canvas, {
                    type: "line",
                    plugins: [bandaOptimaPlugin, crosshairPlugin],
                    data: {
                        labels,
                        datasets: [
                            {
                                label: "pH del Agua",
                                data: phVals,
                                yAxisID: "yPh",
                                borderColor: tema.colores.ph,
                                backgroundColor: "rgba(143, 209, 79, 0.10)",
                                borderWidth: labels.length > 120 ? 1.8 : 2.3,
                                tension: 0.25,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 0 : 3,
                                pointHoverRadius: 5,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.ph,
                                pointBorderColor: tema.colores.ph,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2
                            },
                            {
                                label: "EC · µS/cm",
                                data: ecVals,
                                yAxisID: "yEc",
                                borderColor: tema.colores.ec,
                                backgroundColor: "rgba(245, 158, 11, 0.08)",
                                borderWidth: labels.length > 120 ? 1.7 : 2.2,
                                borderDash: [5, 3],
                                tension: 0.25,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 0 : 3,
                                pointHoverRadius: 5,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.ec,
                                pointBorderColor: tema.colores.ec,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2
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
                                color: tema.esClaro ? "rgba(16, 185, 129, 0.12)" : "rgba(143, 209, 79, 0.10)",
                                borderColor: "rgba(16, 185, 129, 0.42)"
                            },
                            legend: { display: false },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: tema.tooltipTitle,
                                bodyColor: tema.tooltipBody,
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                padding: 10,
                                cornerRadius: 8
                            }
                        },
                        scales: {
                            x: {
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: tema.maxTicksX, font: { size: tema.fontTick } }
                            },
                            yPh: {
                                type: "linear",
                                position: "left",
                                suggestedMin: Math.max(0, phCfg.sugeridoMin - 0.8),
                                suggestedMax: phCfg.sugeridoMax + 0.8,
                                title: { display: tema.mostrarTitulosEje, text: "pH", color: tema.colores.ph, font: { size: tema.fontTick, weight: "700" } },
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: 5, font: { size: tema.fontTick } }
                            },
                            yEc: {
                                type: "linear",
                                position: "right",
                                suggestedMin: Math.max(0, ecCfg.sugeridoMin - 200),
                                suggestedMax: ecCfg.sugeridoMax + 200,
                                title: { display: tema.mostrarTitulosEje, text: "EC · µS/cm", color: tema.colores.ec, font: { size: tema.fontTick, weight: "700" } },
                                grid: { drawOnChartArea: false },
                                ticks: { color: tema.texto, maxTicksLimit: 5, font: { size: tema.fontTick } }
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
                const espConectado = cacheResumen?.dispositivo ? Boolean(cacheResumen.dispositivo.conectado) : true;
                const estadosSensores = cacheResumen?.estadosSensores || {};

                const mapaEstadoHw = {
                    ph: "ph",
                    ec: "tds",
                    temp_agua: "ds18b20",
                    nivel_agua: "nivel",
                    temp_ambiente: "dht22",
                    humedad_ambiente: "dht22"
                };

                const obtenerEstadoYValorActual = (clave) => {
                    const claveHw = mapaEstadoHw[clave];
                    const estHw = String(estadosSensores[claveHw] || "").toLowerCase();
                    if (!espConectado) return { val: null, motivo: "ESP32 desconectado" };
                    if (estHw === "pausado") return { val: null, motivo: "Pausado" };
                    if (estHw === "desconectado") return { val: null, motivo: "Desconectado" };

                    if (ult) {
                        const mapaCampo = {
                            ph: ult.ph,
                            ec: ult.ecUsCm,
                            temp_agua: ult.tempAguaC,
                            nivel_agua: ult.nivelPct,
                            temp_ambiente: ult.tempAmbC,
                            humedad_ambiente: ult.humAmbPct
                        };
                        const raw = mapaCampo[clave];
                        if (raw !== null && raw !== undefined && Number.isFinite(Number(raw))) {
                            return { val: Number(raw), motivo: null };
                        }
                    }

                    const serie = cacheSeries[clave];
                    if (serie && serie.length) {
                        const v = Number(serie[serie.length - 1].valor);
                        if (Number.isFinite(v)) return { val: v, motivo: null };
                    }
                    return { val: null, motivo: "Sin lectura" };
                };

                const orden = ["ph", "ec", "temp_agua", "nivel_agua", "temp_ambiente", "humedad_ambiente"];
                const etiquetas = orden.map((k) => CONFIG_SERIES[k].corto);
                const scores = [];
                const detallesTooltip = [];
                let suma = 0;
                let activos = 0;

                orden.forEach((k) => {
                    const cfg = CONFIG_SERIES[k];
                    const { val, motivo } = obtenerEstadoYValorActual(k);
                    if (val === null) {
                        scores.push(0);
                        detallesTooltip.push(`${motivo || "Sin datos"} · 0%`);
                    } else {
                        const sc = calcularScoreSalud(val, cfg.sugeridoMin, cfg.sugeridoMax, cfg.critMin, cfg.critMax);
                        scores.push(sc);
                        detallesTooltip.push(`${val.toFixed(cfg.decimales)} ${cfg.unidad} · ${sc}%`);
                        suma += sc;
                        activos++;
                    }
                });

                const promedio = Math.round(suma / orden.length);
                mostrarVacio("vacio-radar-salud", activos === 0);
                let colorLinea = "#22c55e";
                let colorFondo = "rgba(34, 197, 94, 0.20)";

                if (!espConectado) {
                    actualizarPill("badge-salud-global", "Sin señal", "pill-crit");
                    colorLinea = "#ef4444";
                    colorFondo = "rgba(239, 68, 68, 0.18)";
                } else if (activos === 0) {
                    actualizarPill("badge-salud-global", "Sin datos", null);
                    colorLinea = "#94a3b8";
                    colorFondo = "rgba(148, 163, 184, 0.16)";
                } else {
                    const nivel = promedio >= 85 ? "pill-ok" : promedio >= 60 ? "pill-warn" : "pill-crit";
                    actualizarPill("badge-salud-global", `Salud ${promedio}%`, nivel);
                    if (promedio < 60) {
                        colorLinea = "#ef4444";
                        colorFondo = "rgba(239, 68, 68, 0.20)";
                    } else if (promedio < 85) {
                        colorLinea = "#f59e0b";
                        colorFondo = "rgba(245, 158, 11, 0.20)";
                    }
                }

                crearChart("radar-salud", canvas, {
                    type: "radar",
                    data: {
                        labels: etiquetas,
                        datasets: [
                            {
                                label: "Índice de Salud",
                                data: scores,
                                borderColor: colorLinea,
                                backgroundColor: colorFondo,
                                borderWidth: 2.2,
                                pointBackgroundColor: colorLinea,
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
                                titleColor: tema.tooltipTitle,
                                bodyColor: tema.tooltipBody,
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                callbacks: {
                                    label: (ctx) => ` ${detallesTooltip[ctx.dataIndex] || `${ctx.parsed.r}%`}`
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
                const conteos = [];
                const colores = [];
                let suma = 0;
                let conDatos = 0;

                orden.forEach((k) => {
                    const cfg = CONFIG_SERIES[k];
                    const pts = obtenerSerieDeGrafica("estabilidad", k).map((p) => Number(p.valor)).filter(Number.isFinite);
                    if (!pts.length) {
                        porcentajes.push(0);
                        conteos.push(0);
                        colores.push("rgba(148, 163, 184, 0.35)");
                        return;
                    }
                    const ok = pts.filter((v) => v >= cfg.sugeridoMin && v <= cfg.sugeridoMax).length;
                    const pct = Math.round((ok / pts.length) * 100);
                    porcentajes.push(pct);
                    conteos.push(pts.length);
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
                mostrarVacio("vacio-estabilidad", conDatos === 0);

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
                                titleColor: tema.tooltipTitle,
                                bodyColor: tema.tooltipBody,
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                callbacks: {
                                    label: (ctx) => {
                                        const n = conteos[ctx.dataIndex] || 0;
                                        return n > 0
                                            ? ` En rango óptimo: ${ctx.parsed.x}% · ${n} lecturas`
                                            : " Sin lecturas en el periodo";
                                    }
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
                    obtenerSerieDeGrafica("vpd", "temp_ambiente"),
                    obtenerSerieDeGrafica("vpd", "humedad_ambiente"),
                    esPeriodoMultiDia("vpd")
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
                const ultHum = [...hums].reverse().find((v) => v !== null && Number.isFinite(v));
                ponerTexto("leyenda-valor-vpd", ultVpd !== undefined ? `${ultVpd.toFixed(2)} kPa` : "—");
                ponerTexto("leyenda-valor-hum", ultHum !== undefined ? `${Math.round(ultHum)} %` : "—");
                mostrarVacio("vacio-vpd", ultVpd === undefined && ultHum === undefined);

                crearChart("vpd", canvas, {
                    type: "line",
                    plugins: [bandaOptimaPlugin, crosshairPlugin],
                    data: {
                        labels,
                        datasets: [
                            {
                                label: "VPD · kPa",
                                data: vpdVals,
                                yAxisID: "yVpd",
                                borderColor: tema.colores.vpd,
                                backgroundColor: tema.esClaro ? "rgba(126, 34, 206, 0.12)" : "rgba(168, 85, 247, 0.14)",
                                borderWidth: labels.length > 120 ? 1.8 : 2.3,
                                tension: 0.25,
                                fill: true,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 0 : 3,
                                pointHoverRadius: 5,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.vpd,
                                pointBorderColor: tema.colores.vpd,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2
                            },
                            {
                                label: "Humedad · %",
                                data: hums,
                                yAxisID: "yHum",
                                borderColor: tema.colores.humedad,
                                backgroundColor: "transparent",
                                borderWidth: 2,
                                borderDash: [4, 4],
                                tension: 0.35,
                                spanGaps: true,
                                pointRadius: 0,
                                pointHoverRadius: 4,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.humedad,
                                pointBorderColor: tema.colores.humedad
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
                                color: tema.esClaro ? "rgba(16, 185, 129, 0.12)" : "rgba(143, 209, 79, 0.10)",
                                borderColor: "rgba(16, 185, 129, 0.42)"
                            },
                            legend: { display: false },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: tema.tooltipTitle,
                                bodyColor: tema.tooltipBody,
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1
                            }
                        },
                        scales: {
                            x: {
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: tema.maxTicksX, font: { size: tema.fontTick } }
                            },
                            yVpd: {
                                type: "linear",
                                position: "left",
                                suggestedMin: 0.2,
                                suggestedMax: 2.0,
                                title: { display: tema.mostrarTitulosEje, text: "VPD · kPa", color: tema.colores.vpd, font: { size: tema.fontTick, weight: "700" } },
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: 5, font: { size: tema.fontTick } }
                            },
                            yHum: {
                                type: "linear",
                                position: "right",
                                suggestedMin: 30,
                                suggestedMax: 100,
                                title: { display: tema.mostrarTitulosEje, text: "Humedad · %", color: tema.colores.humedad, font: { size: tema.fontTick, weight: "700" } },
                                grid: { drawOnChartArea: false },
                                ticks: { color: tema.texto, maxTicksLimit: 5, font: { size: tema.fontTick } }
                            }
                        }
                    }
                });
            }

            // 6. Comparativa Térmica: Agua en canal (DS18B20) vs Aire en cama (DHT22)
            function renderizarComparativaTermica() {
                const canvas = document.getElementById("grafica-termica");
                if (!canvas) return;
                const tema = obtenerColoresTema();
                const { labels, timestampsMs, serieA: tempAgua, serieB: tempAire } = alinearDosSeries(
                    obtenerSerieDeGrafica("termica", "temp_agua"),
                    obtenerSerieDeGrafica("termica", "temp_ambiente"),
                    esPeriodoMultiDia("termica")
                );
                const periodoTerm = periodoPorGrafica.termica || "24h";

                const ultAgua = [...tempAgua].reverse().find((v) => v !== null && Number.isFinite(v));
                const ultAire = [...tempAire].reverse().find((v) => v !== null && Number.isFinite(v));
                const cfgTempAgua = CONFIG_SERIES.temp_agua;
                const maxCanal = Number.isFinite(cfgTempAgua?.sugeridoMax) ? cfgTempAgua.sugeridoMax : 24.0;
                const minCanal = Number.isFinite(cfgTempAgua?.sugeridoMin) ? cfgTempAgua.sugeridoMin : 18.0;
                if (ultAgua !== undefined && ultAire !== undefined) {
                    const delta = ultAire - ultAgua;
                    const signo = delta >= 0 ? "+" : "";
                    let nivel = "pill-ok";
                    let etiqueta = `ΔT ${signo}${delta.toFixed(1)} °C`;
                    if (ultAgua > maxCanal || ultAgua < minCanal) {
                        nivel = "pill-crit";
                        etiqueta = `Canal ${ultAgua.toFixed(1)} °C · ΔT ${signo}${delta.toFixed(1)} °C`;
                    } else if (ultAgua > maxCanal - 2.0 || delta < -1.5 || Math.abs(delta) > 7.0) {
                        nivel = "pill-warn";
                        etiqueta = `Canal ${ultAgua.toFixed(1)} °C · ΔT ${signo}${delta.toFixed(1)} °C`;
                    }
                    actualizarPill("badge-delta-termico", etiqueta, nivel);
                } else {
                    actualizarPill("badge-delta-termico", "ΔT -- °C", null);
                }
                mostrarVacio("vacio-termica", ultAgua === undefined && ultAire === undefined);

                crearChart("termica", canvas, {
                    type: "line",
                    plugins: [crosshairPlugin],
                    data: {
                        labels,
                        datasets: [
                            {
                                label: "Agua",
                                data: tempAgua,
                                borderColor: tema.colores.agua,
                                backgroundColor: tema.esClaro ? "rgba(8, 145, 178, 0.12)" : "rgba(6, 182, 212, 0.14)",
                                borderWidth: labels.length > 120 ? 1.8 : 2.3,
                                tension: 0.25,
                                fill: true,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 0 : 3,
                                pointHoverRadius: 5,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.agua,
                                pointBorderColor: tema.colores.agua,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2
                            },
                            {
                                label: "Aire",
                                data: tempAire,
                                borderColor: tema.colores.aire,
                                backgroundColor: tema.esClaro ? "rgba(234, 88, 12, 0.08)" : "rgba(249, 115, 22, 0.08)",
                                borderWidth: labels.length > 120 ? 1.7 : 2.2,
                                tension: 0.25,
                                fill: false,
                                spanGaps: true,
                                pointRadius: labels.length > 35 ? 0 : 3,
                                pointHoverRadius: 5,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.aire,
                                pointBorderColor: tema.colores.aire,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2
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
                                titleColor: tema.tooltipTitle,
                                bodyColor: tema.tooltipBody,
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
                                title: { display: true, text: "Temperatura · °C", color: tema.texto, font: { size: 11, weight: "600" } },
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, font: { size: 11 } }
                            }
                        }
                    }
                });
            }

            // 7. Perfil Horario Día frente a Noche: promedio por hora (00h..23h) de canal, cama y VPD
            function renderizarPerfilHorario() {
                const canvas = document.getElementById("grafica-perfil-horario");
                if (!canvas) return;
                const tema = obtenerColoresTema();

                const ptsAgua = obtenerSerieDeGrafica("perfilHorario", "temp_agua");
                const ptsAire = obtenerSerieDeGrafica("perfilHorario", "temp_ambiente");
                const ptsHum = obtenerSerieDeGrafica("perfilHorario", "humedad_ambiente");

                const sumAgua = new Array(24).fill(0);
                const cntAgua = new Array(24).fill(0);
                const sumAire = new Array(24).fill(0);
                const cntAire = new Array(24).fill(0);
                const sumVpd = new Array(24).fill(0);
                const cntVpd = new Array(24).fill(0);

                const acumular = (pts, sumArr, cntArr) => {
                    (pts || []).forEach((p) => {
                        const v = Number(p.valor);
                        const d = new Date(p.ts);
                        if (!Number.isFinite(v) || Number.isNaN(d.getTime())) return;
                        const h = d.getHours();
                        sumArr[h] += v;
                        cntArr[h]++;
                    });
                };

                acumular(ptsAgua, sumAgua, cntAgua);
                acumular(ptsAire, sumAire, cntAire);

                const { timestampsMs: tsClima, serieA: aVals, serieB: hVals } = alinearDosSeries(ptsAire, ptsHum, true);
                for (let i = 0; i < tsClima.length; i++) {
                    const t = aVals[i];
                    const h = hVals[i];
                    const tsMs = tsClima[i];
                    if (t === null || h === null || !Number.isFinite(tsMs)) continue;
                    const vpd = calcularVpdKpa(t, h);
                    if (vpd === null) continue;
                    const hora = new Date(tsMs).getHours();
                    sumVpd[hora] += vpd;
                    cntVpd[hora]++;
                }

                const labels = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
                const promAgua = labels.map((_, h) => (cntAgua[h] > 0 ? Number((sumAgua[h] / cntAgua[h]).toFixed(1)) : null));
                const promAire = labels.map((_, h) => (cntAire[h] > 0 ? Number((sumAire[h] / cntAire[h]).toFixed(1)) : null));
                const promVpd = labels.map((_, h) => (cntVpd[h] > 0 ? Number((sumVpd[h] / cntVpd[h]).toFixed(2)) : null));

                const hayDatos = promAgua.some((v) => v !== null) || promAire.some((v) => v !== null);
                mostrarVacio("vacio-perfil-horario", !hayDatos);

                const promValidos = (arr) => {
                    const vals = arr.filter((v) => v !== null && Number.isFinite(v));
                    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
                };
                const mediaAgua = promValidos(promAgua);
                const mediaAire = promValidos(promAire);
                const mediaVpd = promValidos(promVpd);
                ponerTexto("leyenda-perfil-agua", mediaAgua !== null ? `${mediaAgua.toFixed(1)} °C` : "—");
                ponerTexto("leyenda-perfil-aire", mediaAire !== null ? `${mediaAire.toFixed(1)} °C` : "—");
                ponerTexto("leyenda-perfil-vpd", mediaVpd !== null ? `${mediaVpd.toFixed(2)} kPa` : "—");

                let maxAgua = -Infinity;
                let horaPico = -1;
                promAgua.forEach((v, h) => {
                    if (v !== null && v > maxAgua) {
                        maxAgua = v;
                        horaPico = h;
                    }
                });
                const aguaCfg = CONFIG_SERIES.temp_agua;
                if (horaPico >= 0) {
                    const maxCanal = Number.isFinite(aguaCfg?.sugeridoMax) ? aguaCfg.sugeridoMax : 24.0;
                    const nivel = maxAgua > maxCanal ? "pill-crit" : maxAgua > maxCanal - 2.0 ? "pill-warn" : "pill-ok";
                    actualizarPill("badge-perfil-horario", `Pico canal ${maxAgua.toFixed(1)} °C · ${String(horaPico).padStart(2, "0")}:00`, nivel);
                } else {
                    actualizarPill("badge-perfil-horario", "Pico canal -- °C", null);
                }

                const radioSerie = (arr) => (arr.filter((v) => v !== null).length === 1 ? 3 : 0);

                crearChart("perfilHorario", canvas, {
                    type: "line",
                    plugins: [bandaOptimaPlugin, crosshairPlugin],
                    data: {
                        labels,
                        datasets: [
                            {
                                label: "Agua en canal · °C",
                                data: promAgua,
                                yAxisID: "yTemp",
                                borderColor: tema.colores.agua,
                                backgroundColor: "rgba(6, 182, 212, 0.10)",
                                borderWidth: 2,
                                tension: 0.25,
                                fill: false,
                                spanGaps: true,
                                pointRadius: radioSerie(promAgua),
                                pointHoverRadius: 5,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.agua,
                                pointBorderColor: tema.colores.agua,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2
                            },
                            {
                                label: "Aire en cama · °C",
                                data: promAire,
                                yAxisID: "yTemp",
                                borderColor: tema.colores.aire,
                                backgroundColor: "rgba(249, 115, 22, 0.08)",
                                borderWidth: 1.9,
                                tension: 0.25,
                                fill: false,
                                spanGaps: true,
                                pointRadius: radioSerie(promAire),
                                pointHoverRadius: 5,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.aire,
                                pointBorderColor: tema.colores.aire,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2
                            },
                            {
                                label: "VPD · kPa",
                                data: promVpd,
                                yAxisID: "yVpd",
                                borderColor: tema.colores.vpd,
                                backgroundColor: "rgba(183, 156, 255, 0.08)",
                                borderWidth: 1.8,
                                borderDash: [5, 3],
                                tension: 0.25,
                                fill: false,
                                spanGaps: true,
                                pointRadius: radioSerie(promVpd),
                                pointHoverRadius: 5,
                                pointHitRadius: 10,
                                pointBackgroundColor: tema.colores.vpd,
                                pointBorderColor: tema.colores.vpd,
                                pointBorderWidth: 0,
                                pointHoverBorderColor: tema.pointBorder,
                                pointHoverBorderWidth: 2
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
                                yAxisID: "yTemp",
                                min: aguaCfg.sugeridoMin,
                                max: aguaCfg.sugeridoMax,
                                color: tema.esClaro ? "rgba(8, 145, 178, 0.10)" : "rgba(6, 182, 212, 0.09)",
                                borderColor: "rgba(6, 182, 212, 0.35)"
                            },
                            legend: { display: false },
                            tooltip: {
                                backgroundColor: tema.tooltipBg,
                                titleColor: tema.tooltipTitle,
                                bodyColor: tema.tooltipBody,
                                borderColor: tema.tooltipBorder,
                                borderWidth: 1,
                                padding: 10,
                                cornerRadius: 8
                            }
                        },
                        scales: {
                            x: {
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: tema.maxTicksX, font: { size: tema.fontTick } }
                            },
                            yTemp: {
                                type: "linear",
                                position: "left",
                                suggestedMin: Math.max(0, aguaCfg.sugeridoMin - 2),
                                suggestedMax: aguaCfg.sugeridoMax + 4,
                                title: { display: tema.mostrarTitulosEje, text: "°C", color: tema.colores.agua, font: { size: tema.fontTick, weight: "700" } },
                                grid: { color: tema.grid, drawBorder: false },
                                ticks: { color: tema.texto, maxTicksLimit: 5, font: { size: tema.fontTick } }
                            },
                            yVpd: {
                                type: "linear",
                                position: "right",
                                min: 0,
                                suggestedMax: 2.2,
                                title: { display: tema.mostrarTitulosEje, text: "VPD · kPa", color: tema.colores.vpd, font: { size: tema.fontTick, weight: "700" } },
                                grid: { drawOnChartArea: false },
                                ticks: { color: tema.texto, maxTicksLimit: 5, font: { size: tema.fontTick } }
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
                renderizarPerfilHorario();
            }

            // Pide varias series en UNA petición (una sola consulta en BD). Devuelve { variable: puntos[] | null }.
            // Si el backend aún no tiene /tendencias-multi (404), cae al endpoint antiguo por variable.
            let multiDisponible = true;
            async function obtenerSeries(vars, query) {
                const sufijo = query ? `&${query}` : "";
                if (multiDisponible) {
                    try {
                        const r = await window.AxionApi.get(
                            `/dashboard/tendencias-multi?variables=${encodeURIComponent(vars.join(","))}${sufijo}`
                        );
                        const series = r && r.series && typeof r.series === "object" ? r.series : {};
                        const salida = {};
                        vars.forEach((v) => {
                            salida[v] = Array.isArray(series[v]) ? series[v] : null;
                        });
                        return salida;
                    } catch (err) {
                        if (err && err.status === 404) {
                            multiDisponible = false;
                        } else {
                            const salida = {};
                            vars.forEach((v) => { salida[v] = null; });
                            return salida;
                        }
                    }
                }
                const respuestas = await Promise.all(
                    vars.map((v) =>
                        window.AxionApi.get(`/dashboard/tendencias?variable=${encodeURIComponent(v)}${sufijo}`).catch(() => null)
                    )
                );
                const salida = {};
                vars.forEach((v, idx) => {
                    const r = respuestas[idx];
                    salida[v] = r && Array.isArray(r.puntos) ? r.puntos : null;
                });
                return salida;
            }

            // reutilizarResumen: el polling global (AxionContext) ya trae /dashboard/resumen y lo entrega con
            // "dashboard:actualizarLecturas" justo después de "axion:telemetria"; no hace falta pedirlo otra vez.
            async function cargarYRenderizarTodo({ reutilizarResumen = false } = {}) {
                if (!window.AxionApi) return;
                const seq = ++cargaSeq;
                errorActual = null;
                const rangoQs = construirQueryRango();

                try {
                    const [resumenRemoto, seriesPorVar] = await Promise.all([
                        reutilizarResumen && cacheResumen
                            ? Promise.resolve(null)
                            : window.AxionApi.get("/dashboard/resumen").catch(() => null),
                        obtenerSeries(VARIABLES, rangoQs)
                    ]);

                    if (seq !== cargaSeq) return;
                    const resumen = resumenRemoto || (reutilizarResumen ? cacheResumen : null);
                    const respuestasSeries = VARIABLES.map((v) =>
                        Array.isArray(seriesPorVar[v]) ? { puntos: seriesPorVar[v] } : null
                    );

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
                        if (__reintentoCargaTimer) clearTimeout(__reintentoCargaTimer);
                        __reintentoCargaTimer = setTimeout(() => cargarYRenderizarTodo(), 3000);
                    } else {
                        datosInicialesCargados = true;
                        if (__reintentoCargaTimer) {
                            clearTimeout(__reintentoCargaTimer);
                            __reintentoCargaTimer = null;
                        }
                    }

                    cacheSeries = nuevasSeries;

                    // En la TV el selector de variable está oculto, así que el explorador
                    // se quedaba fijo en pH aunque ese sensor llevara días sin reportar.
                    // Se pasa a la primera variable que sí tenga lecturas y se mantiene
                    // ahí mientras siga teniéndolas, para que no cambie sola a cada rato.
                    if (selector && document.body.classList.contains("axion-tv-mode")) {
                        const actual = selector.value || "ph";
                        if (!(cacheSeries[actual] || []).length) {
                            const conLecturas = VARIABLES.find((v) => (cacheSeries[v] || []).length);
                            if (conLecturas) selector.value = conLecturas;
                        }
                    }
                } catch {
                    if (seq !== cargaSeq) return;
                    errorActual = "No se pudo conectar con el servidor";
                    if (__reintentoCargaTimer) clearTimeout(__reintentoCargaTimer);
                    __reintentoCargaTimer = setTimeout(() => cargarYRenderizarTodo(), 3000);
                }

                renderizarTodasLasGraficas();
            }

            function formatearInputFechaLocal(d) {
                const y = d.getFullYear();
                const m = String(d.getMonth() + 1).padStart(2, "0");
                const day = String(d.getDate()).padStart(2, "0");
                return `${y}-${m}-${day}`;
            }

            function construirQueryPorPeriodo(claveGrafica) {
                const periodo = periodoPorGrafica[claveGrafica] || "24h";
                const ahora = new Date();
                const params = new URLSearchParams();

                if (periodo === "hoy") {
                    const ini = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 0, 0, 0);
                    params.set("inicio", ini.toISOString());
                    params.set("fin", ahora.toISOString());
                    return params.toString();
                }
                if (periodo === "ayer") {
                    const ini = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1, 0, 0, 0);
                    const fin = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1, 23, 59, 59);
                    params.set("inicio", ini.toISOString());
                    params.set("fin", fin.toISOString());
                    return params.toString();
                }
                if (HORAS_POR_RANGO[periodo]) {
                    const ini = new Date(ahora.getTime() - HORAS_POR_RANGO[periodo] * 3600 * 1000);
                    params.set("inicio", ini.toISOString());
                    params.set("fin", ahora.toISOString());
                    return params.toString();
                }
                if (periodo === "custom") {
                    const iniVal = document.getElementById(`fecha-inicio-${claveGrafica}`)?.value;
                    const finVal = document.getElementById(`fecha-fin-${claveGrafica}`)?.value;
                    if (iniVal) {
                        const dIni = new Date(`${iniVal}T00:00:00`);
                        if (!Number.isNaN(dIni.getTime())) params.set("inicio", dIni.toISOString());
                    }
                    if (finVal) {
                        const dFin = new Date(`${finVal}T23:59:59`);
                        if (!Number.isNaN(dFin.getTime())) params.set("fin", dFin.toISOString());
                    }
                    return params.toString();
                }
                return construirQueryRango();
            }

            const CONFIG_TARJETAS_TIEMPO = {
                nutritiva: {
                    vars: ["ph", "ec"],
                    render: renderizarSolucionNutritiva,
                    canvasId: "grafica-nutritiva"
                },
                vpd: {
                    vars: ["temp_ambiente", "humedad_ambiente"],
                    render: renderizarMicroclimaVpd,
                    canvasId: "grafica-vpd"
                },
                estabilidad: {
                    vars: VARIABLES,
                    render: renderizarEstabilidad,
                    canvasId: "grafica-estabilidad"
                },
                termica: {
                    vars: ["temp_agua", "temp_ambiente"],
                    render: renderizarComparativaTermica,
                    canvasId: "grafica-termica"
                },
                perfilHorario: {
                    vars: ["temp_agua", "temp_ambiente", "humedad_ambiente"],
                    render: renderizarPerfilHorario,
                    canvasId: "grafica-perfil-horario"
                }
            };

            async function cargarGraficaIndependiente(claveGrafica, recrear = false) {
                const cfg = CONFIG_TARJETAS_TIEMPO[claveGrafica];
                if (!cfg) return;
                const periodo = periodoPorGrafica[claveGrafica] || "24h";
                const renderConModo = () => {
                    if (recrear) {
                        forzarRecreacionCharts = true;
                        try {
                            cfg.render();
                        } finally {
                            forzarRecreacionCharts = false;
                        }
                    } else {
                        cfg.render();
                    }
                };
                if (periodo === "24h") {
                    delete cacheSeriesPorGrafica[claveGrafica];
                    renderConModo();
                    return;
                }
                if (!window.AxionApi) return;
                const seq = ++seqPorGrafica[claveGrafica];
                const query = construirQueryPorPeriodo(claveGrafica);
                try {
                    const seriesPorVar = await obtenerSeries(cfg.vars, query);
                    if (seq !== seqPorGrafica[claveGrafica]) return;
                    const nuevas = {};
                    cfg.vars.forEach((v) => {
                        nuevas[v] = Array.isArray(seriesPorVar[v]) ? seriesPorVar[v] : [];
                    });
                    cacheSeriesPorGrafica[claveGrafica] = nuevas;
                } catch {
                    if (seq !== seqPorGrafica[claveGrafica]) return;
                }
                renderConModo();
            }

            async function cargarPrincipalIndependiente(recrear = false) {
                const claveVar = selector.value || "ph";
                const renderConModo = () => {
                    if (recrear) {
                        forzarRecreacionCharts = true;
                        try {
                            renderizarPrincipal(claveVar);
                        } finally {
                            forzarRecreacionCharts = false;
                        }
                    } else {
                        renderizarPrincipal(claveVar);
                    }
                };
                const tieneCustom = Boolean(inputFechaInicio?.value || inputFechaFin?.value);
                if (!tieneCustom && rangoRapido === "24h") {
                    cacheSeriesPrincipal = null;
                    renderConModo();
                    return;
                }
                if (!window.AxionApi) return;
                const seq = ++principalSeq;
                const query = construirQueryExplorador();
                const sufijo = query ? `&${query}` : "";
                try {
                    const r = await window.AxionApi.get(
                        `/dashboard/tendencias?variable=${encodeURIComponent(claveVar)}${sufijo}`
                    ).catch(() => null);
                    if (seq !== principalSeq) return;
                    cacheSeriesPrincipal = {
                        ...(cacheSeriesPrincipal || {}),
                        [claveVar]: r && Array.isArray(r.puntos) ? r.puntos : []
                    };
                } catch {
                    if (seq !== principalSeq) return;
                }
                renderConModo();
            }

            function restaurarPeriodosGuardados() {
                const guardado = leerEstadoPeriodosGuardado();
                if (guardado.principal) {
                    const p = guardado.principal;
                    if (typeof p.rango === "string") rangoRapido = p.rango;
                    if (p.variable && CONFIG_SERIES[p.variable] && selector) {
                        selector.value = p.variable;
                    }
                    if (inputFechaInicio && p.inicio) inputFechaInicio.value = p.inicio;
                    if (inputHoraInicio && p.horaIni) inputHoraInicio.value = p.horaIni;
                    if (inputFechaFin && p.fin) inputFechaFin.value = p.fin;
                    if (inputHoraFin && p.horaFin) inputHoraFin.value = p.horaFin;
                }
                Object.keys(CONFIG_TARJETAS_TIEMPO).forEach((claveGrafica) => {
                    const g = guardado[claveGrafica];
                    if (!g || !g.periodo) return;
                    const sel = document.getElementById(`periodo-${claveGrafica}`);
                    const wrap = document.getElementById(`fechas-wrap-${claveGrafica}`);
                    const inpIni = document.getElementById(`fecha-inicio-${claveGrafica}`);
                    const inpFin = document.getElementById(`fecha-fin-${claveGrafica}`);
                    if (sel && Array.from(sel.options).some((o) => o.value === g.periodo)) {
                        sel.value = g.periodo;
                        periodoPorGrafica[claveGrafica] = g.periodo;
                    }
                    if (inpIni && g.inicio) inpIni.value = g.inicio;
                    if (inpFin && g.fin) inpFin.value = g.fin;
                    if (wrap) wrap.hidden = periodoPorGrafica[claveGrafica] !== "custom";
                });
            }

            Object.keys(CONFIG_TARJETAS_TIEMPO).forEach((claveGrafica) => {
                const sel = document.getElementById(`periodo-${claveGrafica}`);
                const wrap = document.getElementById(`fechas-wrap-${claveGrafica}`);
                const inpIni = document.getElementById(`fecha-inicio-${claveGrafica}`);
                const inpFin = document.getElementById(`fecha-fin-${claveGrafica}`);
                const canvasEl = document.getElementById(CONFIG_TARJETAS_TIEMPO[claveGrafica].canvasId);

                if (sel) {
                    sel.addEventListener("change", () => {
                        periodoPorGrafica[claveGrafica] = sel.value || "24h";
                        if (wrap) wrap.hidden = periodoPorGrafica[claveGrafica] !== "custom";
                        if (periodoPorGrafica[claveGrafica] === "custom" && inpIni && inpFin && !inpIni.value && !inpFin.value) {
                            const hoy = new Date();
                            const hace7 = new Date(hoy.getTime() - 6 * 24 * 3600 * 1000);
                            inpIni.value = formatearInputFechaLocal(hace7);
                            inpFin.value = formatearInputFechaLocal(hoy);
                        }
                        guardarEstadoPeriodos();
                        if (canvasEl && CLAVES_ZOOM_ACTIVO.has(claveGrafica)) {
                            restablecerZoom(claveGrafica, canvasEl);
                        }
                        cargarGraficaIndependiente(claveGrafica, true);
                    });
                }

                [inpIni, inpFin].forEach((inp) => {
                    if (inp) {
                        inp.addEventListener("change", () => {
                            if (periodoPorGrafica[claveGrafica] === "custom") {
                                guardarEstadoPeriodos();
                                if (canvasEl && CLAVES_ZOOM_ACTIVO.has(claveGrafica)) {
                                    restablecerZoom(claveGrafica, canvasEl);
                                }
                                cargarGraficaIndependiente(claveGrafica, true);
                            }
                        });
                    }
                });
            });

            selector.addEventListener("change", () => {
                guardarEstadoPeriodos();
                restablecerZoom("principal", canvasPrincipal);
                cargarPrincipalIndependiente(true);
            });

            [inputFechaInicio, inputHoraInicio, inputFechaFin, inputHoraFin].forEach((el) => {
                if (el) {
                    el.addEventListener("change", () => {
                        rangoRapido = "";
                        guardarEstadoPeriodos();
                        restablecerZoom("principal", canvasPrincipal);
                        window.dispatchEvent(new CustomEvent("axion:explorador-rango-custom"));
                        cargarPrincipalIndependiente(true);
                    });
                }
            });

            window.addEventListener("axion:explorador-rango", (ev) => {
                const nuevoRango = String(ev?.detail || "24h");
                if (!HORAS_POR_RANGO[nuevoRango]) return;
                rangoRapido = nuevoRango;
                if (inputFechaInicio) inputFechaInicio.value = "";
                if (inputHoraInicio) inputHoraInicio.value = "";
                if (inputFechaFin) inputFechaFin.value = "";
                if (inputHoraFin) inputHoraFin.value = "";
                guardarEstadoPeriodos();
                restablecerZoom("principal", canvasPrincipal);
                cargarPrincipalIndependiente(true);
            });

            window.addEventListener("axion:telemetria", () => {
                cargarYRenderizarTodo({ reutilizarResumen: true });
                Object.keys(CONFIG_TARJETAS_TIEMPO).forEach((claveGrafica) => {
                    const p = periodoPorGrafica[claveGrafica];
                    if (p && p !== "24h" && p !== "ayer") {
                        cargarGraficaIndependiente(claveGrafica);
                    }
                });
                if (rangoRapido !== "24h" || inputFechaInicio?.value || inputFechaFin?.value) {
                    cargarPrincipalIndependiente();
                }
            });

            document.addEventListener("dashboard:actualizarLecturas", (ev) => {
                if (ev?.detail) {
                    cacheResumen = ev.detail;
                    if (!datosInicialesCargados) {
                        cargarYRenderizarTodo();
                    } else {
                        renderizarRadarSalud();
                    }
                }
            });

            window.addEventListener("axion:dash-tab", () => {
                if (!datosInicialesCargados) return;
                forzarRecreacionCharts = true;
                try {
                    renderizarTodasLasGraficas();
                } finally {
                    forzarRecreacionCharts = false;
                }
            });

            const observadorTema = new MutationObserver(() => {
                forzarRecreacionCharts = true;
                try {
                    renderizarTodasLasGraficas();
                } finally {
                    forzarRecreacionCharts = false;
                }
            });
            observadorTema.observe(document.body, { attributes: true, attributeFilter: ["class"] });

            restaurarPeriodosGuardados();
            cargarYRenderizarTodo({ reutilizarResumen: Boolean(cacheResumen) }).then(() => {
                Object.keys(CONFIG_TARJETAS_TIEMPO).forEach((claveGrafica) => {
                    if ((periodoPorGrafica[claveGrafica] || "24h") !== "24h") {
                        cargarGraficaIndependiente(claveGrafica, true);
                    }
                });
                if (rangoRapido !== "24h" || inputFechaInicio?.value || inputFechaFin?.value) {
                    cargarPrincipalIndependiente(true);
                }
            });
        })();
    } finally {
        document.addEventListener = __origDocAdd;
        window.addEventListener = __origWinAdd;
        window.MutationObserver = __OrigMO;
    }

    return () => {
        if (__reintentoCargaTimer) clearTimeout(__reintentoCargaTimer);
        __docListeners.forEach(([t, fn, opts]) => document.removeEventListener(t, fn, opts));
        __winListeners.forEach(([t, fn, opts]) => window.removeEventListener(t, fn, opts));
        __canvasCleanups.forEach((fn) => fn());
        __canvasCleanups.length = 0;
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
