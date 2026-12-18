export default function initController() {
    const __docListeners = [];
    const __winListeners = [];
    const __observers = [];
    let pollingRelesTimer = null;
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
            // Debe coincidir con esGpioSeguroEsp32S3() del firmware y con el backend:
            // strapping/USB/UART0, flash/PSRAM, LED RGB (48) y pines de sensores (pH 4, TDS 5, DHT 6, DS18B20 7, nivel 9).
            const GPIOS_RESERVADOS_S3 = new Set([
                0, 3, 4, 5, 6, 7, 9,
                19, 20, 22, 23, 24, 25,
                26, 27, 28, 29, 30, 31, 32,
                33, 34, 35, 36, 37, 43, 44, 45, 46, 48
            ]);

            const OPCIONES_SENSORES = [
                { valor: "temp_aire", texto: "Temperatura del Aire" },
                { valor: "humedad_aire", texto: "Humedad Relativa" },
                { valor: "temp_agua", texto: "Temperatura del Agua" },
                { valor: "ph", texto: "pH de Solución" },
                { valor: "ec", texto: "Conductividad Eléctrica" },
                { valor: "tds", texto: "TDS" },
                { valor: "nivel_agua", texto: "Nivel de Agua" }
            ];

            const OPCIONES_ENCENDER = [
                { valor: "mayor_max", texto: "Mayor al máximo" },
                { valor: "mayor_igual_max", texto: "Mayor o igual al máximo" },
                { valor: "menor_min", texto: "Menor al mínimo" },
                { valor: "menor_igual_min", texto: "Menor o igual al mínimo" },
                { valor: "fuera_rango", texto: "Fuera de rango" },
                { valor: "dentro_rango", texto: "En rango" },
                { valor: "mayor_valor", texto: "Mayor que" },
                { valor: "mayor_igual_valor", texto: "Mayor o igual que" },
                { valor: "menor_valor", texto: "Menor que" },
                { valor: "menor_igual_valor", texto: "Menor o igual que" }
            ];

            const OPCIONES_APAGAR = [
                { valor: "en_rango", texto: "En rango" },
                { valor: "inverso_encendido", texto: "Al dejar de cumplirse" },
                { valor: "fuera_rango", texto: "Fuera de rango" },
                { valor: "menor_min", texto: "Menor al mínimo" },
                { valor: "menor_igual_min", texto: "Menor o igual al mínimo" },
                { valor: "mayor_max", texto: "Mayor al máximo" },
                { valor: "mayor_igual_max", texto: "Mayor o igual al máximo" },
                { valor: "menor_valor", texto: "Menor que" },
                { valor: "menor_igual_valor", texto: "Menor o igual que" },
                { valor: "mayor_valor", texto: "Mayor que" },
                { valor: "mayor_igual_valor", texto: "Mayor o igual que" }
            ];

            let estadoOperacionReles = { canales: [] };

            const formAgregar = document.getElementById("form-agregar-rele");
            const inputNuevoNombre = document.getElementById("nuevo-rele-nombre");
            const inputNuevoPin = document.getElementById("nuevo-rele-pin");
            const errorCrear = document.getElementById("error-crear-rele");
            const contTablaReles = document.getElementById("contenedor-tabla-reles");
            const btnGuardarConfigReles = document.getElementById("btn-guardar-config-reles");

            const modal = document.getElementById("modal-confirmacion-reles");
            const modalTitulo = document.getElementById("modal-reles-titulo");
            const modalMensaje = document.getElementById("modal-reles-mensaje");
            const btnCancelar = document.getElementById("btn-modal-cancelar-reles");
            const btnAceptar = document.getElementById("btn-modal-aceptar-reles");
            const toast = document.getElementById("toast-reles");

            if (!contTablaReles || !modal) return;

            let accionConfirmarPendiente = null;
            let accionCancelarPendiente = null;
            let toastTimer = null;
            let operacionReleEnCurso = false;

            const filasExpandidas = new Set();
            const canalesConBorrador = new Set();
            const borradoresPorCanal = new Map();

            function mostrarToast(texto) {
                if (!toast) return;
                toast.textContent = texto;
                toast.hidden = false;
                if (toastTimer) clearTimeout(toastTimer);
                toastTimer = setTimeout(() => {
                    toast.hidden = true;
                }, 3200);
            }

            function mostrarErrorCrear(msg) {
                if (!errorCrear) return;
                errorCrear.textContent = msg;
                errorCrear.hidden = false;
            }

            function limpiarErrorCrear() {
                if (!errorCrear) return;
                errorCrear.textContent = "";
                errorCrear.hidden = true;
            }

            function escaparAttr(texto) {
                return String(texto ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
            }

            function escaparHtml(texto) {
                return String(texto ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            }

            function abrirModalConfirmacion({ titulo, mensaje, claseBoton, onAceptar, onCancelar }) {
                accionConfirmarPendiente = onAceptar || null;
                accionCancelarPendiente = onCancelar || null;
                modalTitulo.textContent = titulo;
                modalMensaje.textContent = mensaje;
                btnAceptar.className = `btn-modal ${claseBoton || "btn-modal-activar"}`;
                modal.hidden = false;
                btnCancelar.focus();
            }

            function cerrarModal(ejecutadoAceptar = false) {
                modal.hidden = true;
                if (!ejecutadoAceptar && typeof accionCancelarPendiente === "function") {
                    accionCancelarPendiente();
                }
                accionConfirmarPendiente = null;
                accionCancelarPendiente = null;
            }

            function construirOpcionesHtml(opciones, seleccionada) {
                return opciones
                    .map((op) => `<option value="${op.valor}"${op.valor === seleccionada ? " selected" : ""}>${op.texto}</option>`)
                    .join("");
            }

            function normalizarReglaCanal(reglaRaw) {
                if (reglaRaw && typeof reglaRaw === "object" && reglaRaw.activa) {
                    if (reglaRaw.tipo === "ciclo") {
                        return {
                            activa: true,
                            tipo: "ciclo",
                            usarCiclo: false,
                            encendidoMin: String(reglaRaw.encendidoMin ?? 5),
                            apagadoMin: String(reglaRaw.apagadoMin ?? 10),
                            horaInicio: "18:00",
                            horaFin: "08:00",
                            encender: [],
                            apagar: []
                        };
                    }
                    if (reglaRaw.tipo === "horario") {
                        return {
                            activa: true,
                            tipo: "horario",
                            usarCiclo: false,
                            encendidoMin: "5",
                            apagadoMin: "10",
                            horaInicio: String(reglaRaw.horaInicio || "18:00"),
                            horaFin: String(reglaRaw.horaFin || "08:00"),
                            encender: [],
                            apagar: []
                        };
                    }
                    const tieneCiclo = Number(reglaRaw.encendidoMin) >= 1 && Number(reglaRaw.apagadoMin) >= 1;
                    const encender = Array.isArray(reglaRaw.encender) && reglaRaw.encender.length > 0
                        ? reglaRaw.encender.map((c, idx) => ({
                            variable: c.variable || "temp_aire",
                            condicion: c.condicion || "mayor_max",
                            umbral: c.umbral != null ? String(c.umbral) : "",
                            conector: idx === 0 ? null : (String(c.conector || "OR").toUpperCase() === "AND" ? "AND" : "OR")
                        }))
                        : [{ variable: "temp_aire", condicion: "mayor_max", umbral: "", conector: null }];
                    const apagarRaw = Array.isArray(reglaRaw.apagar) && reglaRaw.apagar.length > 0
                        ? reglaRaw.apagar
                        : [{ variable: encender[0].variable, condicion: "en_rango", umbral: null }];
                    const apagar = apagarRaw.map((c, idx) => ({
                        variable: c.variable || encender[0].variable || "temp_aire",
                        condicion: c.condicion || "en_rango",
                        umbral: c.umbral != null ? String(c.umbral) : "",
                        conector: idx === 0 ? null : (String(c.conector || "OR").toUpperCase() === "AND" ? "AND" : "OR")
                    }));
                    return {
                        activa: true,
                        tipo: "sensores",
                        usarCiclo: tieneCiclo,
                        encendidoMin: String(reglaRaw.encendidoMin ?? 5),
                        apagadoMin: String(reglaRaw.apagadoMin ?? 10),
                        horaInicio: "18:00",
                        horaFin: "08:00",
                        encender,
                        apagar
                    };
                }
                return {
                    activa: false,
                    tipo: "sensores",
                    usarCiclo: false,
                    encendidoMin: "5",
                    apagadoMin: "10",
                    horaInicio: "18:00",
                    horaFin: "08:00",
                    encender: [],
                    apagar: []
                };
            }

            function crearBorradorCanal(canalObj) {
                return {
                    nombre: canalObj.nombre,
                    pinGpio: canalObj.pinGpio,
                    modoOperacion: canalObj.modoOperacion,
                    logicaDisparo: canalObj.logicaDisparo,
                    mantenerSinConexion: Boolean(canalObj.mantenerSinConexion),
                    regla: normalizarReglaCanal(canalObj.reglaAuto),
                    reglaModificada: false
                };
            }

            function calcularFirmaEstadoActual() {
                return estadoOperacionReles.canales
                    .map((c) => `${c.canal}|${c.modoOperacion}|${Boolean(c.encendido)}|${c.nombre}|${c.pinGpio}|${c.logicaDisparo}|${Boolean(c.mantenerSinConexion)}|${JSON.stringify(c.reglaAuto || {})}`)
                    .join(";");
            }

            function calcularFirmaListaRemota(lista) {
                return lista
                    .map((r) => {
                        const modo = r.modoOperacion === "automatico" ? "automatico" : "manual";
                        const logica = r.logicaDisparo === "high" ? "high" : "low";
                        const nombre = String(r.nombre || `Relé ${r.canal}`);
                        const pin = String(r.pinGpio || "").replace(/\D+/g, "");
                        return `${r.canal}|${modo}|${Boolean(r.encendido)}|${nombre}|${pin}|${logica}|${Boolean(r.mantenerSinConexion)}|${JSON.stringify(r.reglaAuto || {})}`;
                    })
                    .join(";");
            }

            function actualizarBadgesSilencioso(lista) {
                if (!modal.hidden || operacionReleEnCurso) return;
                pintarBadges(lista);
            }

            function pintarBadges(lista) {
                lista.forEach((r) => {
                    const encendido = Boolean(r.encendido);
                    const enAuto = r.modoOperacion === "automatico";
                    const deshabilitadoAuto = Boolean(enAuto && r.reglaAuto && r.reglaAuto.deshabilitadoManual === true);
                    const canalObj = estadoOperacionReles.canales.find((c) => c.canal === r.canal);
                    if (canalObj) {
                        canalObj.encendido = encendido;
                        if (r.reglaAuto && typeof r.reglaAuto === "object") {
                            canalObj.reglaAuto = { ...r.reglaAuto };
                        }
                    }
                    const badge = document.getElementById(`badge-rele-${r.canal}`);
                    if (badge) {
                        badge.className = `estado-rele-badge ${encendido ? "encendido" : "apagado"}`;
                        const txt = badge.querySelector(".texto-estado-rele");
                        if (txt) txt.textContent = deshabilitadoAuto ? "Deshabilitado" : (encendido ? "Encendido" : "Apagado");
                    }
                    const sw = document.getElementById(`switch-rele-${r.canal}`);
                    if (sw) sw.checked = enAuto ? !deshabilitadoAuto : encendido;
                });
            }

            function aplicarListaDesdeBackend(lista, silencioso = false) {
                if (!Array.isArray(lista)) return;
                if (silencioso) {
                    if (!modal.hidden || operacionReleEnCurso) return;
                    const activo = document.activeElement;
                    const editandoUi = canalesConBorrador.size > 0
                        || (activo && contTablaReles.contains(activo));
                    if (editandoUi) {
                        actualizarBadgesSilencioso(lista);
                        return;
                    }
                    if (calcularFirmaListaRemota(lista) === calcularFirmaEstadoActual()) return;
                }

                canalesConBorrador.clear();
                borradoresPorCanal.clear();
                estadoOperacionReles.canales = lista.map((r) => {
                    const canalObj = {
                        canal: r.canal,
                        nombre: String(r.nombre || `Relé ${r.canal}`),
                        pinGpio: String(r.pinGpio || "").replace(/\D+/g, ""),
                        encendido: Boolean(r.encendido),
                        modoOperacion: r.modoOperacion === "automatico" ? "automatico" : "manual",
                        logicaDisparo: r.logicaDisparo === "high" ? "high" : "low",
                        mantenerSinConexion: Boolean(r.mantenerSinConexion),
                        reglaAuto: r.reglaAuto && typeof r.reglaAuto === "object" ? { ...r.reglaAuto } : { activa: false }
                    };
                    borradoresPorCanal.set(canalObj.canal, crearBorradorCanal(canalObj));
                    return canalObj;
                });

                renderizarTablaReles();
            }

            async function cargarDesdeBackend() {
                if (!window.AxionApi) return;
                try {
                    const lista = await window.AxionApi.get("/reles");
                    aplicarListaDesdeBackend(lista, false);
                } catch (err) {
                    mostrarToast(err.message || "Error al cargar los relés.");
                }
            }

            async function refrescarSilenciosoDesdeBackend() {
                if (!window.AxionApi) return;
                try {
                    const lista = await window.AxionApi.get("/reles");
                    aplicarListaDesdeBackend(lista, true);
                } catch {
                    // Mantener estado actual en fallos transitorios
                }
            }

            function renderizarTablaPinesInformativa() {
                if (!contTablaPines) return;
                const canales = estadoOperacionReles.canales;
                if (canales.length === 0) {
                    contTablaPines.innerHTML = `<p class="estado-vacio-reles">Sin relés configurados.</p>`;
                    return;
                }

                const filas = canales.map((c) => {
                    const logicaTexto = c.logicaDisparo === "high" ? "Activo en Alto" : "Activo en Bajo";
                    const modoTexto = c.modoOperacion === "automatico" ? "Automático" : "Manual";
                    const estadoClase = c.encendido ? "encendido" : "apagado";
                    const estadoTexto = c.encendido ? "Encendido" : "Apagado";
                    return `
                        <tr>
                            <td><strong>${escaparHtml(c.nombre)}</strong></td>
                            <td><code>GPIO ${escaparHtml(c.pinGpio)}</code></td>
                            <td>${logicaTexto}</td>
                            <td>${modoTexto}</td>
                            <td>
                                <span class="estado-rele-badge ${estadoClase}">
                                    <span class="punto-estado-rele" aria-hidden="true"></span>
                                    <span class="texto-estado-rele">${estadoTexto}</span>
                                </span>
                            </td>
                        </tr>
                    `;
                }).join("");

                contTablaPines.innerHTML = `
                    <table class="tabla-reles tabla-pines-info">
                        <thead>
                            <tr>
                                <th>Relé</th>
                                <th>Pin ESP32-S3</th>
                                <th>Lógica de disparo</th>
                                <th>Modo</th>
                                <th>Estado</th>
                            </tr>
                        </thead>
                        <tbody>${filas}</tbody>
                    </table>
                `;
            }

            function compilarListaPayload(lista, nombreBloque) {
                const salida = [];
                for (let i = 0; i < lista.length; i++) {
                    const item = lista[i];
                    const usaValor = item.condicion.endsWith("_valor");
                    let umbralNum = null;
                    if (usaValor) {
                        umbralNum = Number.parseFloat(item.umbral);
                        if (!Number.isFinite(umbralNum)) {
                            mostrarToast(`Ingresa un valor numérico válido en "${nombreBloque}", condición ${i + 1}.`);
                            return null;
                        }
                    }
                    salida.push({
                        variable: item.condicion === "inverso_encendido" ? null : item.variable,
                        condicion: item.condicion,
                        umbral: umbralNum,
                        conector: i === 0 ? null : (item.conector === "AND" ? "AND" : "OR")
                    });
                }
                return salida;
            }

            function construirPayloadRegla(canalNum, regla) {
                if (!regla || !regla.activa) {
                    return { activa: false, tipo: "ninguna", encender: [], apagar: [] };
                }
                if (regla.tipo === "ciclo") {
                    const onMin = Number.parseInt(regla.encendidoMin, 10);
                    const offMin = Number.parseInt(regla.apagadoMin, 10);
                    if (!Number.isInteger(onMin) || onMin < 1 || onMin > 1440 || !Number.isInteger(offMin) || offMin < 1 || offMin > 1440) {
                        mostrarToast(`Relé ${canalNum}: ingresa minutos válidos entre 1 y 1440.`);
                        return null;
                    }
                    return { activa: true, tipo: "ciclo", encendidoMin: onMin, apagadoMin: offMin };
                }
                if (regla.tipo === "horario") {
                    if (!regla.horaInicio || !regla.horaFin || regla.horaInicio === regla.horaFin) {
                        mostrarToast(`Relé ${canalNum}: selecciona horas de encendido y apagado válidas y distintas.`);
                        return null;
                    }
                    return { activa: true, tipo: "horario", horaInicio: regla.horaInicio, horaFin: regla.horaFin };
                }
                const encenderPayload = compilarListaPayload(regla.encender, `Relé ${canalNum} · Encender si`);
                if (!encenderPayload) return null;
                const apagarPayload = compilarListaPayload(regla.apagar, `Relé ${canalNum} · Apagar si`);
                if (!apagarPayload) return null;
                const payload = {
                    activa: true,
                    tipo: "sensores",
                    encender: encenderPayload,
                    apagar: apagarPayload
                };
                if (regla.usarCiclo) {
                    const onMin = Number.parseInt(regla.encendidoMin, 10);
                    const offMin = Number.parseInt(regla.apagadoMin, 10);
                    if (!Number.isInteger(onMin) || onMin < 1 || onMin > 1440 || !Number.isInteger(offMin) || offMin < 1 || offMin > 1440) {
                        mostrarToast(`Relé ${canalNum}: ingresa minutos válidos entre 1 y 1440.`);
                        return null;
                    }
                    payload.encendidoMin = onMin;
                    payload.apagadoMin = offMin;
                }
                return payload;
            }

            function renderizarDetalleCanal(contDetalle, canalObj, draft) {
                contDetalle.innerHTML = "";

                const panel = document.createElement("div");
                panel.className = "panel-detalle-rele";

                const bloqueLogica = document.createElement("div");
                bloqueLogica.className = "subbloque-regla bloque-logica-individual";
                bloqueLogica.innerHTML = `
                    <div class="cabecera-subbloque-regla">
                        <span class="titulo-subbloque-regla">Lógica de disparo</span>
                    </div>
                    <select class="campo-control select-logica-canal" id="logica-rele-${canalObj.canal}" aria-label="Lógica de disparo">
                        <option value="low"${draft.logicaDisparo === "low" ? " selected" : ""}>Activo en Bajo</option>
                        <option value="high"${draft.logicaDisparo === "high" ? " selected" : ""}>Activo en Alto</option>
                    </select>
                `;
                const selLogica = bloqueLogica.querySelector(".select-logica-canal");
                selLogica.addEventListener("change", () => {
                    draft.logicaDisparo = selLogica.value === "high" ? "high" : "low";
                    canalesConBorrador.add(canalObj.canal);
                });
                panel.appendChild(bloqueLogica);

                if (draft.modoOperacion !== "automatico") {
                    // Comportamiento del relé manual cuando el ESP32 pierde Wi-Fi o no alcanza la API
                    const bloqueSinConexion = document.createElement("div");
                    bloqueSinConexion.className = "subbloque-regla bloque-logica-individual";
                    bloqueSinConexion.innerHTML = `
                        <div class="cabecera-subbloque-regla">
                            <span class="titulo-subbloque-regla">Sin conexión</span>
                        </div>
                        <select class="campo-control select-sin-conexion-canal" id="sin-conexion-rele-${canalObj.canal}" aria-label="Comportamiento sin conexión">
                            <option value="apagar"${!draft.mantenerSinConexion ? " selected" : ""}>Apagar</option>
                            <option value="mantener"${draft.mantenerSinConexion ? " selected" : ""}>Mantener estado</option>
                        </select>
                    `;
                    const selSinConexion = bloqueSinConexion.querySelector(".select-sin-conexion-canal");
                    selSinConexion.addEventListener("change", () => {
                        draft.mantenerSinConexion = selSinConexion.value === "mantener";
                        canalesConBorrador.add(canalObj.canal);
                    });
                    panel.appendChild(bloqueSinConexion);
                }

                if (draft.modoOperacion === "automatico") {
                    const contRegla = document.createElement("div");
                    contRegla.className = "bloque-regla-auto bloque-regla-expandido";
                    const regla = draft.regla;

                    const construirSubBloque = (tipo, titulo, subtitulo, lista, opcionesCond) => {
                        const seccion = document.createElement("div");
                        seccion.className = "subbloque-regla";

                        const header = document.createElement("div");
                        header.className = "cabecera-subbloque-regla";
                        header.innerHTML = `
                            <span class="titulo-subbloque-regla">${titulo}</span>
                            ${subtitulo ? `<span class="ayuda-subbloque-regla">${subtitulo}</span>` : ""}
                        `;
                        seccion.appendChild(header);

                        lista.forEach((item, idx) => {
                            if (idx > 0) {
                                const sep = document.createElement("div");
                                sep.className = "separador-conector-regla";
                                sep.innerHTML = `
                                    <select class="select-conector-regla" aria-label="Conector lógico">
                                        <option value="AND"${item.conector === "AND" ? " selected" : ""}>Y</option>
                                        <option value="OR"${item.conector !== "AND" ? " selected" : ""}>O</option>
                                    </select>
                                `;
                                const selCon = sep.querySelector("select");
                                selCon.addEventListener("change", () => {
                                    item.conector = selCon.value;
                                    draft.reglaModificada = true;
                                    canalesConBorrador.add(canalObj.canal);
                                });
                                seccion.appendChild(sep);
                            }

                            const fila = document.createElement("div");
                            fila.className = "item-condicion-regla";
                            const esInverso = item.condicion === "inverso_encendido";
                            const usaValor = item.condicion.endsWith("_valor");

                            fila.innerHTML = `
                                <div class="fila-superior-condicion">
                                    <select class="campo-control select-sensor-condicion" aria-label="Sensor" ${esInverso ? "hidden" : ""}>
                                        ${construirOpcionesHtml(OPCIONES_SENSORES, item.variable)}
                                    </select>
                                    ${lista.length > 1 ? `<button type="button" class="btn-eliminar-condicion" title="Quitar condición" aria-label="Quitar condición">×</button>` : ""}
                                </div>
                                <select class="campo-control select-op-condicion" aria-label="Condición">
                                    ${construirOpcionesHtml(opcionesCond, item.condicion)}
                                </select>
                                <input
                                    type="number"
                                    step="any"
                                    class="campo-control input-umbral-regla"
                                    placeholder="Valor numérico"
                                    value="${escaparAttr(item.umbral != null ? item.umbral : "")}"
                                    ${usaValor ? "" : "hidden"}
                                />
                            `;

                            const selSensor = fila.querySelector(".select-sensor-condicion");
                            const selOp = fila.querySelector(".select-op-condicion");
                            const inpUmb = fila.querySelector(".input-umbral-regla");
                            const btnDel = fila.querySelector(".btn-eliminar-condicion");

                            selSensor.addEventListener("change", () => {
                                item.variable = selSensor.value;
                                draft.reglaModificada = true;
                                canalesConBorrador.add(canalObj.canal);
                            });

                            selOp.addEventListener("change", () => {
                                item.condicion = selOp.value;
                                selSensor.hidden = item.condicion === "inverso_encendido";
                                inpUmb.hidden = !item.condicion.endsWith("_valor");
                                draft.reglaModificada = true;
                                canalesConBorrador.add(canalObj.canal);
                            });

                            inpUmb.addEventListener("input", () => {
                                item.umbral = inpUmb.value;
                                draft.reglaModificada = true;
                                canalesConBorrador.add(canalObj.canal);
                            });

                            if (btnDel) {
                                btnDel.addEventListener("click", () => {
                                    lista.splice(idx, 1);
                                    if (lista.length > 0) lista[0].conector = null;
                                    draft.reglaModificada = true;
                                    canalesConBorrador.add(canalObj.canal);
                                    renderizarDetalleCanal(contDetalle, canalObj, draft);
                                });
                            }

                            seccion.appendChild(fila);
                        });

                        if (lista.length < 8) {
                            const btnAdd = document.createElement("button");
                            btnAdd.type = "button";
                            btnAdd.className = "btn-agregar-condicion";
                            btnAdd.textContent = "+ Agregar condición";
                            btnAdd.addEventListener("click", () => {
                                lista.push({
                                    variable: tipo === "apagar" ? "nivel_agua" : "ph",
                                    condicion: tipo === "apagar" ? "menor_igual_min" : "fuera_rango",
                                    umbral: "",
                                    conector: "OR"
                                });
                                draft.reglaModificada = true;
                                canalesConBorrador.add(canalObj.canal);
                                renderizarDetalleCanal(contDetalle, canalObj, draft);
                            });
                            seccion.appendChild(btnAdd);
                        }

                        return seccion;
                    };

                    if (!regla.activa) {
                        contRegla.innerHTML = `
                            <div class="regla-vacia-bar">
                                <span class="texto-sin-regla">Sin regla automática</span>
                                <button type="button" class="btn-modal btn-modal-cancelar btn-crear-regla">
                                    + Configurar regla
                                </button>
                            </div>
                        `;
                        contRegla.querySelector(".btn-crear-regla").addEventListener("click", () => {
                            regla.activa = true;
                            regla.tipo = "sensores";
                            regla.encender = [{ variable: "temp_aire", condicion: "mayor_max", umbral: "", conector: null }];
                            regla.apagar = [{ variable: "temp_aire", condicion: "en_rango", umbral: "", conector: null }];
                            draft.reglaModificada = true;
                            canalesConBorrador.add(canalObj.canal);
                            renderizarDetalleCanal(contDetalle, canalObj, draft);
                        });
                    } else {
                        const tipoWrap = document.createElement("div");
                        tipoWrap.className = "subbloque-regla";
                        tipoWrap.innerHTML = `
                            <div class="cabecera-subbloque-regla">
                                <span class="titulo-subbloque-regla">Automatización</span>
                            </div>
                            <select class="campo-control select-tipo-regla" aria-label="Tipo de automatización">
                                <option value="sensores"${regla.tipo === "sensores" ? " selected" : ""}>Sensores</option>
                                <option value="ciclo"${regla.tipo === "ciclo" ? " selected" : ""}>Ciclo</option>
                                <option value="horario"${regla.tipo === "horario" ? " selected" : ""}>Horario</option>
                            </select>
                        `;
                        const selTipo = tipoWrap.querySelector(".select-tipo-regla");
                        selTipo.addEventListener("change", () => {
                            regla.tipo = selTipo.value;
                            if (regla.tipo === "sensores" && regla.encender.length === 0) {
                                regla.encender = [{ variable: "temp_aire", condicion: "mayor_max", umbral: "", conector: null }];
                                regla.apagar = [{ variable: "temp_aire", condicion: "en_rango", umbral: "", conector: null }];
                            }
                            draft.reglaModificada = true;
                            canalesConBorrador.add(canalObj.canal);
                            renderizarDetalleCanal(contDetalle, canalObj, draft);
                        });
                        contRegla.appendChild(tipoWrap);

                        if (regla.tipo === "ciclo") {
                            const secCiclo = document.createElement("div");
                            secCiclo.className = "subbloque-regla";
                            secCiclo.innerHTML = `
                                <div class="cabecera-subbloque-regla">
                                    <span class="titulo-subbloque-regla">Ciclo</span>
                                </div>
                                <div class="grid-regla-tiempo">
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Encendido · min</label>
                                        <input type="number" min="1" max="1440" step="1" class="campo-control inp-ciclo-on" value="${escaparAttr(regla.encendidoMin)}" />
                                    </div>
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Apagado · min</label>
                                        <input type="number" min="1" max="1440" step="1" class="campo-control inp-ciclo-off" value="${escaparAttr(regla.apagadoMin)}" />
                                    </div>
                                </div>
                            `;
                            const inpOn = secCiclo.querySelector(".inp-ciclo-on");
                            const inpOff = secCiclo.querySelector(".inp-ciclo-off");
                            const actualizarResumenCiclo = () => {
                                regla.encendidoMin = inpOn.value;
                                regla.apagadoMin = inpOff.value;
                                draft.reglaModificada = true;
                                canalesConBorrador.add(canalObj.canal);
                            };
                            inpOn.addEventListener("input", actualizarResumenCiclo);
                            inpOff.addEventListener("input", actualizarResumenCiclo);
                            contRegla.appendChild(secCiclo);
                        } else if (regla.tipo === "horario") {
                            const secHorario = document.createElement("div");
                            secHorario.className = "subbloque-regla";
                            secHorario.innerHTML = `
                                <div class="cabecera-subbloque-regla">
                                    <span class="titulo-subbloque-regla">Horario</span>
                                </div>
                                <div class="grid-regla-tiempo">
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Encendido</label>
                                        <input type="time" class="campo-control inp-hora-ini" value="${escaparAttr(regla.horaInicio)}" />
                                    </div>
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Apagado</label>
                                        <input type="time" class="campo-control inp-hora-fin" value="${escaparAttr(regla.horaFin)}" />
                                    </div>
                                </div>
                            `;
                            const inpIni = secHorario.querySelector(".inp-hora-ini");
                            const inpFin = secHorario.querySelector(".inp-hora-fin");
                            const actualizarResumenHorario = () => {
                                regla.horaInicio = inpIni.value;
                                regla.horaFin = inpFin.value;
                                draft.reglaModificada = true;
                                canalesConBorrador.add(canalObj.canal);
                            };
                            inpIni.addEventListener("change", actualizarResumenHorario);
                            inpFin.addEventListener("change", actualizarResumenHorario);
                            contRegla.appendChild(secHorario);
                        } else {
                            const gridConds = document.createElement("div");
                            gridConds.className = "grid-condiciones-expandidas";
                            gridConds.appendChild(construirSubBloque("encender", "Encender si", "", regla.encender, OPCIONES_ENCENDER));
                            gridConds.appendChild(construirSubBloque("apagar", "Apagar si", "", regla.apagar, OPCIONES_APAGAR));
                            contRegla.appendChild(gridConds);

                            const secCiclo = document.createElement("div");
                            secCiclo.className = "subbloque-regla";
                            secCiclo.innerHTML = `
                                <div class="cabecera-subbloque-regla">
                                    <span class="titulo-subbloque-regla">Frecuencia al encender</span>
                                </div>
                                <select class="campo-control select-frecuencia-regla" aria-label="Frecuencia al encender">
                                    <option value="continuo"${!regla.usarCiclo ? " selected" : ""}>Continuo</option>
                                    <option value="ciclo"${regla.usarCiclo ? " selected" : ""}>Por ciclo</option>
                                </select>
                                <div class="grid-regla-tiempo wrap-ciclo-sensor"${regla.usarCiclo ? "" : " hidden"}>
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Encendido · min</label>
                                        <input type="number" min="1" max="1440" step="1" class="campo-control inp-ciclo-on" value="${escaparAttr(regla.encendidoMin)}" />
                                    </div>
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Apagado · min</label>
                                        <input type="number" min="1" max="1440" step="1" class="campo-control inp-ciclo-off" value="${escaparAttr(regla.apagadoMin)}" />
                                    </div>
                                </div>
                            `;
                            const selFrec = secCiclo.querySelector(".select-frecuencia-regla");
                            const wrapCiclo = secCiclo.querySelector(".wrap-ciclo-sensor");
                            const inpOn = secCiclo.querySelector(".inp-ciclo-on");
                            const inpOff = secCiclo.querySelector(".inp-ciclo-off");
                            selFrec.addEventListener("change", () => {
                                regla.usarCiclo = selFrec.value === "ciclo";
                                wrapCiclo.hidden = !regla.usarCiclo;
                                draft.reglaModificada = true;
                                canalesConBorrador.add(canalObj.canal);
                            });
                            const actualizarCiclo = () => {
                                regla.encendidoMin = inpOn.value;
                                regla.apagadoMin = inpOff.value;
                                draft.reglaModificada = true;
                                canalesConBorrador.add(canalObj.canal);
                            };
                            inpOn.addEventListener("input", actualizarCiclo);
                            inpOff.addEventListener("input", actualizarCiclo);
                            contRegla.appendChild(secCiclo);
                        }

                        const acciones = document.createElement("div");
                        acciones.className = "acciones-regla-auto";
                        acciones.innerHTML = `
                            <button type="button" class="btn-modal btn-modal-cancelar btn-quitar-regla">Quitar regla</button>
                        `;
                        acciones.querySelector(".btn-quitar-regla").addEventListener("click", () => {
                            regla.activa = false;
                            regla.encender = [];
                            regla.apagar = [];
                            draft.reglaModificada = true;
                            canalesConBorrador.add(canalObj.canal);
                            renderizarDetalleCanal(contDetalle, canalObj, draft);
                        });
                        contRegla.appendChild(acciones);
                    }

                    panel.appendChild(contRegla);
                }

                contDetalle.appendChild(panel);
            }

            function renderizarTablaReles() {
                const canales = estadoOperacionReles.canales;
                if (btnGuardarConfigReles) {
                    btnGuardarConfigReles.hidden = canales.length === 0;
                }

                if (canales.length === 0) {
                    contTablaReles.innerHTML = `<p class="estado-vacio-reles">No hay relés creados. Agrega uno indicando su nombre y pin GPIO del ESP32-S3.</p>`;
                    return;
                }

                const tabla = document.createElement("table");
                tabla.className = "tabla-reles";
                tabla.innerHTML = `
                    <thead>
                        <tr>
                            <th>Nombre</th>
                            <th>Pin GPIO</th>
                            <th>Modo</th>
                            <th>Estado</th>
                            <th>Acciones</th>
                        </tr>
                    </thead>
                    <tbody></tbody>
                `;
                const tbody = tabla.querySelector("tbody");

                canales.forEach((canalObj) => {
                    const draft = borradoresPorCanal.get(canalObj.canal) || crearBorradorCanal(canalObj);
                    borradoresPorCanal.set(canalObj.canal, draft);
                    const expandida = filasExpandidas.has(canalObj.canal);
                    const esAuto = draft.modoOperacion === "automatico";
                    const enAutoPersistido = canalObj.modoOperacion === "automatico";
                    const deshabilitadoAuto = Boolean(enAutoPersistido && canalObj.reglaAuto && canalObj.reglaAuto.deshabilitadoManual === true);
                    const claseEstado = canalObj.encendido ? "encendido" : "apagado";
                    const textoEstado = deshabilitadoAuto ? "Deshabilitado" : (canalObj.encendido ? "Encendido" : "Apagado");
                    const switchActivo = enAutoPersistido ? !deshabilitadoAuto : canalObj.encendido;

                    const tr = document.createElement("tr");
                    tr.className = "fila-rele";
                    tr.dataset.canal = String(canalObj.canal);
                    tr.innerHTML = `
                        <td data-label="Nombre">
                            <input
                                type="text"
                                id="nombre-rele-${canalObj.canal}"
                                class="campo-control input-nombre-rele"
                                value="${escaparAttr(draft.nombre)}"
                                aria-label="Nombre del relé ${canalObj.canal}"
                            />
                        </td>
                        <td data-label="Pin GPIO">
                            <div class="campo-gpio-prefijo campo-gpio-tabla">
                                <span class="prefijo-gpio" aria-hidden="true">GPIO</span>
                                <input
                                    type="number"
                                    id="pin-rele-${canalObj.canal}"
                                    class="campo-control input-gpio-num"
                                    min="1"
                                    max="48"
                                    step="1"
                                    value="${escaparAttr(draft.pinGpio)}"
                                    aria-label="Pin GPIO del relé ${canalObj.canal}"
                                />
                            </div>
                        </td>
                        <td data-label="Modo">
                            <select id="modo-rele-${canalObj.canal}" class="campo-control select-modo-canal" aria-label="Modo de operación">
                                <option value="manual"${!esAuto ? " selected" : ""}>Manual</option>
                                <option value="automatico"${esAuto ? " selected" : ""}>Automático</option>
                            </select>
                            ${!enAutoPersistido && canalObj.mantenerSinConexion ? `<span class="nota-sin-conexion-rele" title="Mantiene su estado si el ESP32 pierde la conexión">Sin conexión: mantiene</span>` : ""}
                        </td>
                        <td data-label="Estado">
                            <div class="celda-estado-rele">
                                <span class="estado-rele-badge ${claseEstado}" id="badge-rele-${canalObj.canal}">
                                    <span class="punto-estado-rele" aria-hidden="true"></span>
                                    <span class="texto-estado-rele">${textoEstado}</span>
                                </span>
                                <label class="switch-rele" id="wrap-switch-rele-${canalObj.canal}" aria-label="${enAutoPersistido ? "Habilitar o deshabilitar funcionamiento automático de " : "Encender o apagar "}${escaparAttr(draft.nombre)}">
                                    <input type="checkbox" id="switch-rele-${canalObj.canal}" ${switchActivo ? "checked" : ""} />
                                    <span class="slider-rele"></span>
                                </label>
                            </div>
                        </td>
                        <td data-label="Acciones">
                            <div class="acciones-fila-rele">
                                <button type="button" class="btn-modal btn-modal-cancelar btn-expandir-rele" aria-expanded="${expandida ? "true" : "false"}">
                                    ${expandida ? "Ocultar ▴" : "Lógica ▾"}
                                </button>
                                <button type="button" class="btn-modal btn-modal-pausar btn-eliminar-rele">
                                    Eliminar
                                </button>
                            </div>
                        </td>
                    `;

                    const trDetalle = document.createElement("tr");
                    trDetalle.className = "fila-detalle-rele";
                    trDetalle.hidden = !expandida;
                    const tdDetalle = document.createElement("td");
                    tdDetalle.colSpan = 5;
                    trDetalle.appendChild(tdDetalle);

                    if (expandida) {
                        renderizarDetalleCanal(tdDetalle, canalObj, draft);
                    }

                    const inpNombre = tr.querySelector(`#nombre-rele-${canalObj.canal}`);
                    inpNombre.addEventListener("input", () => {
                        draft.nombre = inpNombre.value;
                        canalesConBorrador.add(canalObj.canal);
                    });

                    const inpPin = tr.querySelector(`#pin-rele-${canalObj.canal}`);
                    inpPin.addEventListener("input", () => {
                        draft.pinGpio = inpPin.value;
                        canalesConBorrador.add(canalObj.canal);
                    });

                    const selModo = tr.querySelector(`#modo-rele-${canalObj.canal}`);
                    const btnExpandir = tr.querySelector(".btn-expandir-rele");

                    selModo.addEventListener("change", () => {
                        draft.modoOperacion = selModo.value === "automatico" ? "automatico" : "manual";
                        canalesConBorrador.add(canalObj.canal);
                        if (draft.modoOperacion === "automatico") {
                            filasExpandidas.add(canalObj.canal);
                            trDetalle.hidden = false;
                            btnExpandir.textContent = "Ocultar ▴";
                            btnExpandir.setAttribute("aria-expanded", "true");
                        }
                        if (!trDetalle.hidden) {
                            renderizarDetalleCanal(tdDetalle, canalObj, draft);
                        }
                    });

                    btnExpandir.addEventListener("click", () => {
                        const ahoraExpandida = trDetalle.hidden;
                        trDetalle.hidden = !ahoraExpandida;
                        btnExpandir.textContent = ahoraExpandida ? "Ocultar ▴" : "Lógica ▾";
                        btnExpandir.setAttribute("aria-expanded", ahoraExpandida ? "true" : "false");
                        if (ahoraExpandida) {
                            filasExpandidas.add(canalObj.canal);
                            renderizarDetalleCanal(tdDetalle, canalObj, draft);
                        } else {
                            filasExpandidas.delete(canalObj.canal);
                        }
                    });

                    const toggle = tr.querySelector(`#switch-rele-${canalObj.canal}`);
                    toggle.addEventListener("change", () => {
                        const nuevoEstado = toggle.checked;
                        const esAutoActual = canalObj.modoOperacion === "automatico";
                        const tituloModal = esAutoActual
                            ? (nuevoEstado ? `¿Habilitar funcionamiento de ${canalObj.nombre}?` : `¿Deshabilitar funcionamiento de ${canalObj.nombre}?`)
                            : (nuevoEstado ? `¿Encender ${canalObj.nombre}?` : `¿Apagar ${canalObj.nombre}?`);
                        const mensajeModal = esAutoActual
                            ? (nuevoEstado
                                ? `Se habilitará el funcionamiento automático configurado para "${canalObj.nombre}".`
                                : `Se deshabilitará el funcionamiento automático y se apagará "${canalObj.nombre}" en GPIO ${canalObj.pinGpio}.`)
                            : `Se enviará la orden al ESP32-S3 para ${nuevoEstado ? "encender" : "apagar"} "${canalObj.nombre}" en GPIO ${canalObj.pinGpio}.`;

                        abrirModalConfirmacion({
                            titulo: tituloModal,
                            mensaje: mensajeModal,
                            claseBoton: nuevoEstado ? "btn-modal-activar" : "btn-modal-pausar",
                            onAceptar: async () => {
                                operacionReleEnCurso = true;
                                try {
                                    const resp = await window.AxionApi.patch(`/reles/${canalObj.canal}/estado`, {
                                        encendido: nuevoEstado
                                    });
                                    canalObj.encendido = Boolean(resp.encendido);
                                    if (resp.reglaAuto && typeof resp.reglaAuto === "object") {
                                        canalObj.reglaAuto = { ...resp.reglaAuto };
                                    }
                                    pintarBadges([resp]);
                                    mostrarToast(
                                        esAutoActual
                                            ? `Funcionamiento automático de ${canalObj.nombre} ${nuevoEstado ? "habilitado" : "deshabilitado"}.`
                                            : `${canalObj.nombre} ${canalObj.encendido ? "encendido" : "apagado"}.`
                                    );
                                } catch (err) {
                                    toggle.checked = !nuevoEstado;
                                    mostrarToast(err.message || "No se pudo cambiar el estado del relé.");
                                } finally {
                                    operacionReleEnCurso = false;
                                }
                            },
                            onCancelar: () => {
                                toggle.checked = !nuevoEstado;
                            }
                        });
                    });

                    const btnEliminar = tr.querySelector(".btn-eliminar-rele");
                    btnEliminar.addEventListener("click", () => {
                        abrirModalConfirmacion({
                            titulo: `¿Eliminar ${canalObj.nombre}?`,
                            mensaje: `Se apagará y liberará el pin GPIO ${canalObj.pinGpio} en el ESP32-S3.`,
                            claseBoton: "btn-modal-pausar",
                            onAceptar: async () => {
                                operacionReleEnCurso = true;
                                try {
                                    await window.AxionApi.delete(`/reles/${canalObj.canal}`);
                                    filasExpandidas.delete(canalObj.canal);
                                    canalesConBorrador.delete(canalObj.canal);
                                    borradoresPorCanal.delete(canalObj.canal);
                                    await cargarDesdeBackend();
                                    mostrarToast(`Relé "${canalObj.nombre}" eliminado.`);
                                } catch (err) {
                                    mostrarToast(err.message || "No se pudo eliminar el relé.");
                                } finally {
                                    operacionReleEnCurso = false;
                                }
                            }
                        });
                    });

                    tbody.appendChild(tr);
                    tbody.appendChild(trDetalle);
                });

                contTablaReles.innerHTML = "";
                contTablaReles.appendChild(tabla);
            }

            if (formAgregar) {
                formAgregar.addEventListener("submit", async (e) => {
                    e.preventDefault();
                    limpiarErrorCrear();

                    const nombre = (inputNuevoNombre?.value || "").trim();
                    const pinRaw = (inputNuevoPin?.value || "").trim();
                    if (!nombre) {
                        mostrarErrorCrear("Ingresa el nombre del relé.");
                        return;
                    }
                    if (!/^\d+$/.test(pinRaw)) {
                        mostrarErrorCrear("Ingresa un número de pin GPIO válido.");
                        return;
                    }
                    const gpio = Number.parseInt(pinRaw, 10);
                    if (gpio < 1 || gpio > 48 || GPIOS_RESERVADOS_S3.has(gpio)) {
                        mostrarErrorCrear(`GPIO ${gpio} está reservado en el ESP32-S3, lo usa un sensor o está fuera de rango.`);
                        return;
                    }

                    operacionReleEnCurso = true;
                    try {
                        const creado = await window.AxionApi.post("/reles", {
                            nombre,
                            pinGpio: String(gpio)
                        });
                        if (inputNuevoNombre) inputNuevoNombre.value = "";
                        if (inputNuevoPin) inputNuevoPin.value = "";
                        await cargarDesdeBackend();
                        mostrarToast(`Relé "${creado.nombre}" agregado en GPIO ${creado.pinGpio}.`);
                    } catch (err) {
                        mostrarErrorCrear(err.message || "No se pudo crear el relé.");
                    } finally {
                        operacionReleEnCurso = false;
                    }
                });

                if (inputNuevoNombre) inputNuevoNombre.addEventListener("input", limpiarErrorCrear);
                if (inputNuevoPin) inputNuevoPin.addEventListener("input", limpiarErrorCrear);
            }

            if (btnGuardarConfigReles) {
                btnGuardarConfigReles.addEventListener("click", async () => {
                    const usados = new Set();
                    const cambiosConfig = [];
                    const cambiosRegla = [];

                    for (const canalObj of estadoOperacionReles.canales) {
                        const draft = borradoresPorCanal.get(canalObj.canal);
                        if (!draft) continue;

                        const nombreLimpio = String(draft.nombre || "").trim();
                        if (!nombreLimpio) {
                            mostrarToast(`El nombre del relé ${canalObj.canal} no puede estar vacío.`);
                            return;
                        }

                        const pinStr = String(draft.pinGpio || "").trim();
                        if (!/^\d+$/.test(pinStr)) {
                            mostrarToast(`Pin GPIO inválido en "${nombreLimpio}".`);
                            return;
                        }
                        const numGpio = Number.parseInt(pinStr, 10);
                        if (numGpio < 1 || numGpio > 48 || GPIOS_RESERVADOS_S3.has(numGpio)) {
                            mostrarToast(`GPIO ${numGpio} está reservado en el ESP32-S3 o lo usa un sensor.`);
                            return;
                        }
                        if (usados.has(String(numGpio))) {
                            mostrarToast(`El pin GPIO ${numGpio} está duplicado entre dos relés.`);
                            return;
                        }
                        usados.add(String(numGpio));

                        const huboCambioConfig = nombreLimpio !== canalObj.nombre
                            || String(numGpio) !== canalObj.pinGpio
                            || draft.modoOperacion !== canalObj.modoOperacion
                            || draft.logicaDisparo !== canalObj.logicaDisparo
                            || Boolean(draft.mantenerSinConexion) !== Boolean(canalObj.mantenerSinConexion);

                        if (huboCambioConfig) {
                            cambiosConfig.push({
                                canal: canalObj.canal,
                                payload: {
                                    nombre: nombreLimpio,
                                    pinGpio: String(numGpio),
                                    modoOperacion: draft.modoOperacion,
                                    logicaDisparo: draft.logicaDisparo,
                                    mantenerSinConexion: Boolean(draft.mantenerSinConexion)
                                }
                            });
                        }

                        if (draft.reglaModificada) {
                            const payloadRegla = construirPayloadRegla(canalObj.canal, draft.regla);
                            if (!payloadRegla) return;
                            cambiosRegla.push({ canal: canalObj.canal, payload: payloadRegla });
                        }
                    }

                    operacionReleEnCurso = true;
                    btnGuardarConfigReles.disabled = true;
                    try {
                        for (const item of cambiosConfig) {
                            await window.AxionApi.patch(`/reles/${item.canal}/config`, item.payload);
                        }
                        for (const item of cambiosRegla) {
                            await window.AxionApi.put(`/reles/${item.canal}/regla`, item.payload);
                        }
                        canalesConBorrador.clear();
                        await cargarDesdeBackend();
                        mostrarToast(
                            cambiosConfig.length + cambiosRegla.length > 0
                                ? "Configuración de relés guardada."
                                : "Configuración de relés sincronizada."
                        );
                    } catch (err) {
                        mostrarToast(err.message || "Error al guardar la configuración de relés.");
                    } finally {
                        btnGuardarConfigReles.disabled = false;
                        operacionReleEnCurso = false;
                    }
                });
            }

            btnAceptar.addEventListener("click", () => {
                if (typeof accionConfirmarPendiente === "function") accionConfirmarPendiente();
                cerrarModal(true);
            });
            btnCancelar.addEventListener("click", () => cerrarModal(false));
            modal.addEventListener("click", (e) => {
                if (e.target === modal) cerrarModal(false);
            });
            document.addEventListener("keydown", (e) => {
                if (e.key === "Escape" && !modal.hidden) cerrarModal(false);
            });

            cargarDesdeBackend();
            pollingRelesTimer = setInterval(refrescarSilenciosoDesdeBackend, 5000);
            window.addEventListener("focus", refrescarSilenciosoDesdeBackend);
            document.addEventListener("dashboard:actualizarLecturas", refrescarSilenciosoDesdeBackend);
        })();
    } finally {
        document.addEventListener = __origDocAdd;
        window.addEventListener = __origWinAdd;
        window.MutationObserver = __OrigMO;
    }

    return () => {
        if (pollingRelesTimer) clearInterval(pollingRelesTimer);
        __docListeners.forEach(([t, fn, opts]) => document.removeEventListener(t, fn, opts));
        __winListeners.forEach(([t, fn, opts]) => window.removeEventListener(t, fn, opts));
        __observers.forEach((obs) => obs.disconnect());
    };
}
