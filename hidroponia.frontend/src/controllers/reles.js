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
            const TOTAL_CANALES_RELES = 8;
            const DEFAULTS_TECNICOS_RELES = {
                pines: {
                    1: "16",
                    2: "17",
                    3: "18",
                    4: "8",
                    5: "42",
                    6: "41",
                    7: "40",
                    8: "39"
                },
                logicaDisparo: "low"
            };

            let estadoOperacionReles = {
                canales: []
            };

            let estadoTecnicoReles = {
                pines: { ...DEFAULTS_TECNICOS_RELES.pines },
                logicaDisparo: DEFAULTS_TECNICOS_RELES.logicaDisparo
            };

            const gridCanales = document.getElementById("grid-reles-canales");

            const bloqueTecnico = document.getElementById("bloque-tecnico-reles");
            const btnAcordeonTecnico = document.getElementById("btn-acordeon-tecnico-reles");
            const formTecnico = document.getElementById("form-tecnico-reles");
            const selectLogica = document.getElementById("tec-rele-logica");
            const errorTecnico = document.getElementById("error-tecnico-reles");
            const btnRestaurarFabrica = document.getElementById("btn-restaurar-fabrica-reles");

            const modal = document.getElementById("modal-confirmacion-reles");
            const modalTitulo = document.getElementById("modal-reles-titulo");
            const modalMensaje = document.getElementById("modal-reles-mensaje");
            const btnCancelar = document.getElementById("btn-modal-cancelar-reles");
            const btnAceptar = document.getElementById("btn-modal-aceptar-reles");
            const toast = document.getElementById("toast-reles");

            if (!gridCanales || !modal) return;

            let accionConfirmarPendiente = null;
            let accionCancelarPendiente = null;
            let toastTimer = null;

            function mostrarToast(texto) {
                if (!toast) return;
                toast.textContent = texto;
                toast.hidden = false;
                if (toastTimer) clearTimeout(toastTimer);
                toastTimer = setTimeout(() => {
                    toast.hidden = true;
                }, 3000);
            }

            function mostrarErrorTecnico(msg) {
                if (!errorTecnico) return;
                errorTecnico.textContent = msg;
                errorTecnico.hidden = false;
            }

            function limpiarErrorTecnico() {
                if (!errorTecnico) return;
                errorTecnico.textContent = "";
                errorTecnico.hidden = true;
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

            function calcularFirmaEstadoActual() {
                const canalesFirma = estadoOperacionReles.canales
                    .map((c) => `${c.canal}|${c.modoOperacion}|${Boolean(c.encendido)}|${c.nombre}|${estadoTecnicoReles.pines[c.canal] || ""}|${JSON.stringify(c.reglaAuto || {})}`)
                    .join(";");
                return `${estadoTecnicoReles.logicaDisparo}|${canalesFirma}`;
            }

            function calcularFirmaListaRemota(lista) {
                const logica = lista[0].logicaDisparo === "high" ? "high" : "low";
                const canalesFirma = lista
                    .map((r) => {
                        const modo = r.modoOperacion === "automatico" ? "automatico" : "manual";
                        const nombre = String(r.nombre || `Canal ${r.canal}`).replace(/\s*\([^()]+\)/g, "");
                        const pin = r.pinGpio || estadoTecnicoReles.pines[r.canal] || "";
                        return `${r.canal}|${modo}|${Boolean(r.encendido)}|${nombre}|${pin}|${JSON.stringify(r.reglaAuto || {})}`;
                    })
                    .join(";");
                return `${logica}|${canalesFirma}`;
            }

            const canalesConBorrador = new Set();
            let operacionReleEnCurso = false;

            function actualizarBadgesSilencioso(lista) {
                if (!modal.hidden || operacionReleEnCurso) return;
                lista.forEach((r) => {
                    const encendido = Boolean(r.encendido);
                    const canalObj = estadoOperacionReles.canales.find((c) => c.canal === r.canal);
                    if (canalObj) canalObj.encendido = encendido;
                    const badge = document.getElementById(`badge-rele-${r.canal}`);
                    if (badge) {
                        badge.className = `estado-rele-badge ${encendido ? "encendido" : "apagado"}`;
                        const txt = badge.querySelector(".texto-estado-rele");
                        if (txt) txt.textContent = encendido ? "Encendido" : "Apagado";
                    }
                    const sw = document.getElementById(`switch-rele-${r.canal}`);
                    if (sw) sw.checked = encendido;
                });
            }

            function aplicarListaDesdeBackend(lista, silencioso = false) {
                if (!Array.isArray(lista) || lista.length === 0) return;
                if (silencioso) {
                    if (!modal.hidden || operacionReleEnCurso) return;
                    const activo = document.activeElement;
                    const editandoUi = canalesConBorrador.size > 0
                        || (activo && (
                            activo.classList?.contains("input-nombre-rele")
                            || activo.classList?.contains("select-modo-canal")
                            || activo.closest?.(".bloque-regla-auto")
                            || (formTecnico && formTecnico.contains(activo))
                        ));
                    if (editandoUi) {
                        actualizarBadgesSilencioso(lista);
                        return;
                    }
                    if (calcularFirmaListaRemota(lista) === calcularFirmaEstadoActual()) return;
                }
                canalesConBorrador.clear();
                estadoOperacionReles.canales = lista.map((r) => ({
                    canal: r.canal,
                    nombre: String(r.nombre || `Canal ${r.canal}`).replace(/\s*\([^()]+\)/g, ""),
                    encendido: Boolean(r.encendido),
                    modoOperacion: r.modoOperacion === "automatico" ? "automatico" : "manual",
                    reglaAuto: r.reglaAuto && typeof r.reglaAuto === "object" ? { ...r.reglaAuto } : { activa: false }
                }));
                estadoTecnicoReles.logicaDisparo = lista[0].logicaDisparo === "high" ? "high" : "low";
                lista.forEach((r) => {
                    if (r.pinGpio) estadoTecnicoReles.pines[r.canal] = r.pinGpio;
                });
                renderizarTarjetasCanales();
                sincronizarCamposTecnicos();
            }

            async function refrescarSilenciosoDesdeBackend() {
                if (!window.AxionApi) return;
                try {
                    const lista = await window.AxionApi.get("/reles");
                    aplicarListaDesdeBackend(lista, true);
                } catch {
                    // Mantener estado actual si hay fallo transitorio en polling
                }
            }

            async function cargarDesdeBackend() {
                if (!window.AxionApi) return;
                try {
                    const lista = await window.AxionApi.get("/reles");
                    aplicarListaDesdeBackend(lista);
                } catch (err) {
                    mostrarToast(err.message || "No se pudo cargar el estado de los relés desde el servidor.");
                }
            }

            const OPCIONES_SENSORES = [
                ["temp_aire", "Temperatura del Aire"],
                ["humedad_aire", "Humedad del Aire"],
                ["temp_agua", "Temperatura del Agua"],
                ["ph", "Nivel de pH"],
                ["ec", "Conductividad EC"],
                ["tds", "Sólidos Disueltos TDS"],
                ["nivel_agua", "Nivel de Agua"]
            ];

            const OPCIONES_ENCENDER = [
                ["menor_min", "Baja del mínimo configurado"],
                ["menor_igual_min", "Baja o alcanza el mínimo"],
                ["mayor_max", "Supera el máximo configurado"],
                ["mayor_igual_max", "Alcanza o supera el máximo"],
                ["fuera_rango", "Sale del rango normal"],
                ["dentro_rango", "Está dentro del rango normal"],
                ["menor_valor", "Es menor que un valor"],
                ["menor_igual_valor", "Es menor o igual a un valor"],
                ["mayor_valor", "Es mayor que un valor"],
                ["mayor_igual_valor", "Es mayor o igual a un valor"]
            ];

            const OPCIONES_APAGAR = [
                ["en_rango", "Vuelve al rango normal"],
                ["inverso_encendido", "Deja de cumplirse el encendido"],
                ["menor_min", "Baja del mínimo configurado"],
                ["menor_igual_min", "Baja o alcanza el mínimo"],
                ["mayor_max", "Supera el máximo configurado"],
                ["mayor_igual_max", "Alcanza o supera el máximo"],
                ["fuera_rango", "Sale del rango normal"],
                ["menor_valor", "Es menor que un valor"],
                ["menor_igual_valor", "Es menor o igual a un valor"],
                ["mayor_valor", "Es mayor que un valor"],
                ["mayor_igual_valor", "Es mayor o igual a un valor"]
            ];

            function construirOpcionesHtml(lista, valorActual) {
                return lista
                    .map(([val, txt]) => `<option value="${val}"${val === valorActual ? " selected" : ""}>${txt}</option>`)
                    .join("");
            }

            function normalizarReglaCanal(reglaRaw) {
                if (reglaRaw && typeof reglaRaw === "object" && reglaRaw.activa !== false) {
                    const tipoRaw = String(reglaRaw.tipo || "").toLowerCase();
                    if (tipoRaw === "ciclo") {
                        return {
                            activa: true,
                            tipo: "ciclo",
                            encendidoMin: String(reglaRaw.encendidoMin ?? 5),
                            apagadoMin: String(reglaRaw.apagadoMin ?? 5),
                            horaInicio: "18:00",
                            horaFin: "06:00",
                            encender: [],
                            apagar: []
                        };
                    }
                    if (tipoRaw === "horario") {
                        return {
                            activa: true,
                            tipo: "horario",
                            encendidoMin: "5",
                            apagadoMin: "5",
                            horaInicio: reglaRaw.horaInicio || "18:00",
                            horaFin: reglaRaw.horaFin || "06:00",
                            encender: [],
                            apagar: []
                        };
                    }
                    if (Array.isArray(reglaRaw.encender) && reglaRaw.encender.length > 0) {
                        const encender = reglaRaw.encender.map((c, idx) => ({
                            variable: c.variable || "temp_aire",
                            condicion: c.condicion || "mayor_max",
                            umbral: c.umbral != null ? String(c.umbral) : "",
                            conector: idx === 0 ? null : (String(c.conector || "OR").toUpperCase() === "AND" ? "AND" : "OR")
                        }));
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
                            encendidoMin: "5",
                            apagadoMin: "5",
                            horaInicio: "18:00",
                            horaFin: "06:00",
                            encender,
                            apagar
                        };
                    }
                    if (reglaRaw.variable && reglaRaw.variable !== "ninguna") {
                        return {
                            activa: true,
                            tipo: "sensores",
                            encendidoMin: "5",
                            apagadoMin: "5",
                            horaInicio: "18:00",
                            horaFin: "06:00",
                            encender: [{
                                variable: reglaRaw.variable,
                                condicion: reglaRaw.encenderCuando || "menor_min",
                                umbral: reglaRaw.umbralEncendido != null ? String(reglaRaw.umbralEncendido) : "",
                                conector: null
                            }],
                            apagar: [{
                                variable: reglaRaw.variable,
                                condicion: reglaRaw.apagarCuando || "en_rango",
                                umbral: reglaRaw.umbralApagado != null ? String(reglaRaw.umbralApagado) : "",
                                conector: null
                            }]
                        };
                    }
                }
                return {
                    activa: false,
                    tipo: "sensores",
                    encendidoMin: "5",
                    apagadoMin: "5",
                    horaInicio: "18:00",
                    horaFin: "06:00",
                    encender: [],
                    apagar: []
                };
            }

            function renderizarTarjetasCanales() {
                const hayAlgunAuto = estadoOperacionReles.canales.some((c) => c.modoOperacion === "automatico");
                gridCanales.classList.toggle("modo-auto-grid", hayAlgunAuto);

                gridCanales.innerHTML = "";

                estadoOperacionReles.canales.forEach((canalObj) => {
                    const esAutoCanal = canalObj.modoOperacion === "automatico";
                    const card = document.createElement("article");
                    card.className = "tarjeta-canal-rele";
                    card.dataset.canal = String(canalObj.canal);

                    const claseEstado = canalObj.encendido ? "encendido" : "apagado";
                    const textoEstado = canalObj.encendido ? "Encendido" : "Apagado";
                    const borrador = normalizarReglaCanal(canalObj.reglaAuto);

                    card.innerHTML = `
                        <div class="cabecera-canal">
                            <span class="etiqueta-canal-num">Canal ${canalObj.canal}</span>
                            <span class="estado-rele-badge ${claseEstado}" id="badge-rele-${canalObj.canal}">
                                <span class="punto-estado-rele" aria-hidden="true"></span>
                                <span class="texto-estado-rele">${textoEstado}</span>
                            </span>
                        </div>
                        <div class="cuerpo-canal">
                            <label for="nombre-rele-${canalObj.canal}" class="etiqueta-campo">Equipo asignado</label>
                            <input
                                type="text"
                                id="nombre-rele-${canalObj.canal}"
                                class="campo-control input-nombre-rele"
                                value="${canalObj.nombre.replace(/"/g, "&quot;")}"
                            />
                        </div>
                        <div class="cuerpo-canal">
                            <label for="modo-rele-${canalObj.canal}" class="etiqueta-campo">Modo de operación</label>
                            <select
                                id="modo-rele-${canalObj.canal}"
                                class="campo-control select-modo-canal"
                            >
                                <option value="manual"${!esAutoCanal ? " selected" : ""}>Manual</option>
                                <option value="automatico"${esAutoCanal ? " selected" : ""}>Automático</option>
                            </select>
                        </div>
                        <div class="bloque-regla-auto" id="bloque-regla-${canalObj.canal}" ${esAutoCanal ? "" : "hidden"}></div>
                        <div class="pie-canal" ${esAutoCanal ? "hidden" : ""}>
                            <span class="texto-accion-rele">Control manual</span>
                            <label class="switch-rele" aria-label="Encender o apagar Canal ${canalObj.canal}">
                                <input
                                    type="checkbox"
                                    id="switch-rele-${canalObj.canal}"
                                    ${canalObj.encendido ? "checked" : ""}
                                />
                                <span class="slider-rele"></span>
                            </label>
                        </div>
                    `;

                    const selModoCanal = card.querySelector(`#modo-rele-${canalObj.canal}`);
                    selModoCanal.addEventListener("change", async () => {
                        const modoPrevio = canalObj.modoOperacion;
                        const nuevoModo = selModoCanal.value === "automatico" ? "automatico" : "manual";
                        operacionReleEnCurso = true;
                        try {
                            const actualizado = await window.AxionApi.patch(`/reles/${canalObj.canal}/modo`, {
                                modoOperacion: nuevoModo
                            });
                            canalObj.modoOperacion = actualizado.modoOperacion === "automatico" ? "automatico" : "manual";
                            canalObj.encendido = false;
                            canalesConBorrador.delete(canalObj.canal);
                            renderizarTarjetasCanales();
                            mostrarToast(
                                `Canal ${canalObj.canal} cambiado a modo ${canalObj.modoOperacion === "automatico" ? "automático" : "manual"} y apagado.`
                            );
                        } catch (err) {
                            canalObj.modoOperacion = modoPrevio;
                            selModoCanal.value = modoPrevio;
                            mostrarToast(err.message || "No se pudo cambiar el modo del canal.");
                        } finally {
                            operacionReleEnCurso = false;
                        }
                    });

                    const contRegla = card.querySelector(`#bloque-regla-${canalObj.canal}`);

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
                                    value="${item.umbral != null ? String(item.umbral).replace(/"/g, "&quot;") : ""}"
                                    ${usaValor ? "" : "hidden"}
                                />
                            `;

                            const selSensor = fila.querySelector(".select-sensor-condicion");
                            const selOp = fila.querySelector(".select-op-condicion");
                            const inpUmb = fila.querySelector(".input-umbral-regla");
                            const btnDel = fila.querySelector(".btn-eliminar-condicion");

                            selSensor.addEventListener("change", () => {
                                item.variable = selSensor.value;
                                canalesConBorrador.add(canalObj.canal);
                            });

                            selOp.addEventListener("change", () => {
                                item.condicion = selOp.value;
                                selSensor.hidden = item.condicion === "inverso_encendido";
                                inpUmb.hidden = !item.condicion.endsWith("_valor");
                                canalesConBorrador.add(canalObj.canal);
                            });

                            inpUmb.addEventListener("input", () => {
                                item.umbral = inpUmb.value;
                                canalesConBorrador.add(canalObj.canal);
                            });

                            if (btnDel) {
                                btnDel.addEventListener("click", () => {
                                    lista.splice(idx, 1);
                                    if (lista.length > 0) lista[0].conector = null;
                                    canalesConBorrador.add(canalObj.canal);
                                    renderizarBloqueRegla();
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
                                    conector: tipo === "apagar" ? "OR" : "OR"
                                });
                                canalesConBorrador.add(canalObj.canal);
                                renderizarBloqueRegla();
                            });
                            seccion.appendChild(btnAdd);
                        }

                        return seccion;
                    };

                    const compilarListaPayload = (lista, nombreBloque) => {
                        const salida = [];
                        for (let i = 0; i < lista.length; i++) {
                            const item = lista[i];
                            const usaValor = item.condicion.endsWith("_valor");
                            let umbralNum = null;
                            if (usaValor) {
                                umbralNum = Number.parseFloat(item.umbral);
                                if (!Number.isFinite(umbralNum)) {
                                    mostrarToast(`Ingresa un valor numérico válido en "${nombreBloque}" (condición ${i + 1}).`);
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
                    };

                    const renderizarBloqueRegla = () => {
                        contRegla.innerHTML = "";
                        if (!borrador.activa) {
                            contRegla.innerHTML = `
                                <div class="regla-vacia-bar">
                                    <span class="texto-sin-regla">Sin regla automática</span>
                                    <button type="button" class="btn-modal btn-modal-cancelar btn-crear-regla">
                                        + Configurar regla
                                    </button>
                                </div>
                            `;
                            contRegla.querySelector(".btn-crear-regla").addEventListener("click", () => {
                                borrador.activa = true;
                                borrador.tipo = "sensores";
                                borrador.encender = [{ variable: "temp_aire", condicion: "mayor_max", umbral: "", conector: null }];
                                borrador.apagar = [{ variable: "temp_aire", condicion: "en_rango", umbral: "", conector: null }];
                                canalesConBorrador.add(canalObj.canal);
                                renderizarBloqueRegla();
                            });
                            return;
                        }

                        // Selector de tipo de automatización: Sensores | Ciclo repetitivo | Horario diario
                        const tipoWrap = document.createElement("div");
                        tipoWrap.className = "subbloque-regla";
                        tipoWrap.innerHTML = `
                            <div class="cabecera-subbloque-regla">
                                <span class="titulo-subbloque-regla">Tipo de automatización</span>
                            </div>
                            <select class="campo-control select-tipo-regla" aria-label="Tipo de automatización">
                                <option value="sensores"${borrador.tipo === "sensores" ? " selected" : ""}>Por sensores (condiciones)</option>
                                <option value="ciclo"${borrador.tipo === "ciclo" ? " selected" : ""}>Por ciclo repetitivo (min ON / min OFF)</option>
                                <option value="horario"${borrador.tipo === "horario" ? " selected" : ""}>Por intervalo horario (ej. 18:00 a 06:00)</option>
                            </select>
                        `;
                        const selTipo = tipoWrap.querySelector(".select-tipo-regla");
                        selTipo.addEventListener("change", () => {
                            borrador.tipo = selTipo.value;
                            if (borrador.tipo === "sensores" && borrador.encender.length === 0) {
                                borrador.encender = [{ variable: "temp_aire", condicion: "mayor_max", umbral: "", conector: null }];
                                borrador.apagar = [{ variable: "temp_aire", condicion: "en_rango", umbral: "", conector: null }];
                            }
                            canalesConBorrador.add(canalObj.canal);
                            renderizarBloqueRegla();
                        });
                        contRegla.appendChild(tipoWrap);

                        if (borrador.tipo === "ciclo") {
                            const secCiclo = document.createElement("div");
                            secCiclo.className = "subbloque-regla";
                            secCiclo.innerHTML = `
                                <div class="cabecera-subbloque-regla">
                                    <span class="titulo-subbloque-regla">Temporizador cíclico</span>
                                    <span class="ayuda-subbloque-regla">1 a 1440 min</span>
                                </div>
                                <div class="grid-regla-tiempo">
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Encendido (min)</label>
                                        <input type="number" min="1" max="1440" step="1" class="campo-control inp-ciclo-on" value="${borrador.encendidoMin}" />
                                    </div>
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Apagado (min)</label>
                                        <input type="number" min="1" max="1440" step="1" class="campo-control inp-ciclo-off" value="${borrador.apagadoMin}" />
                                    </div>
                                </div>
                                <p class="ayuda-subbloque-regla resumen-tiempo-regla">Repite continuamente: ${borrador.encendidoMin} min encendido y ${borrador.apagadoMin} min apagado.</p>
                            `;
                            const inpOn = secCiclo.querySelector(".inp-ciclo-on");
                            const inpOff = secCiclo.querySelector(".inp-ciclo-off");
                            const resTxt = secCiclo.querySelector(".resumen-tiempo-regla");
                            const actualizarResumenCiclo = () => {
                                borrador.encendidoMin = inpOn.value;
                                borrador.apagadoMin = inpOff.value;
                                resTxt.textContent = `Repite continuamente: ${borrador.encendidoMin || "?"} min encendido y ${borrador.apagadoMin || "?"} min apagado.`;
                                canalesConBorrador.add(canalObj.canal);
                            };
                            inpOn.addEventListener("input", actualizarResumenCiclo);
                            inpOff.addEventListener("input", actualizarResumenCiclo);
                            contRegla.appendChild(secCiclo);
                        } else if (borrador.tipo === "horario") {
                            const secHorario = document.createElement("div");
                            secHorario.className = "subbloque-regla";
                            const textoCruce = (ini, fin) =>
                                ini && fin && ini > fin
                                    ? `Encendido de ${ini} a ${fin} (cruce nocturno hasta el día siguiente).`
                                    : `Encendido diariamente de ${ini || "--:--"} a ${fin || "--:--"}.`;
                            secHorario.innerHTML = `
                                <div class="cabecera-subbloque-regla">
                                    <span class="titulo-subbloque-regla">Intervalo horario diario</span>
                                    <span class="ayuda-subbloque-regla">Soporta cruce nocturno</span>
                                </div>
                                <div class="grid-regla-tiempo">
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Hora encendido</label>
                                        <input type="time" class="campo-control inp-hora-ini" value="${borrador.horaInicio}" />
                                    </div>
                                    <div class="campo-regla-tiempo">
                                        <label class="etiqueta-campo">Hora apagado</label>
                                        <input type="time" class="campo-control inp-hora-fin" value="${borrador.horaFin}" />
                                    </div>
                                </div>
                                <p class="ayuda-subbloque-regla resumen-tiempo-regla">${textoCruce(borrador.horaInicio, borrador.horaFin)}</p>
                            `;
                            const inpIni = secHorario.querySelector(".inp-hora-ini");
                            const inpFin = secHorario.querySelector(".inp-hora-fin");
                            const resTxt = secHorario.querySelector(".resumen-tiempo-regla");
                            const actualizarResumenHorario = () => {
                                borrador.horaInicio = inpIni.value;
                                borrador.horaFin = inpFin.value;
                                resTxt.textContent = textoCruce(borrador.horaInicio, borrador.horaFin);
                                canalesConBorrador.add(canalObj.canal);
                            };
                            inpIni.addEventListener("change", actualizarResumenHorario);
                            inpFin.addEventListener("change", actualizarResumenHorario);
                            contRegla.appendChild(secHorario);
                        } else {
                            contRegla.appendChild(
                                construirSubBloque("encender", "Encender si", "", borrador.encender, OPCIONES_ENCENDER)
                            );
                            contRegla.appendChild(
                                construirSubBloque("apagar", "Apagar si", "Prioridad sobre encendido", borrador.apagar, OPCIONES_APAGAR)
                            );
                        }

                        const acciones = document.createElement("div");
                        acciones.className = "acciones-regla-auto";
                        acciones.innerHTML = `
                            <button type="button" class="btn-modal btn-modal-cancelar btn-quitar-regla">Quitar</button>
                            <button type="button" class="btn-modal btn-modal-activar btn-guardar-regla">Guardar Regla</button>
                        `;

                        acciones.querySelector(".btn-quitar-regla").addEventListener("click", async () => {
                            try {
                                const actualizado = await window.AxionApi.put(`/reles/${canalObj.canal}/regla`, {
                                    activa: false,
                                    tipo: "ninguna",
                                    encender: [],
                                    apagar: []
                                });
                                canalesConBorrador.delete(canalObj.canal);
                                canalObj.reglaAuto = actualizado.reglaAuto || { activa: false };
                                canalObj.encendido = Boolean(actualizado.encendido);
                                renderizarTarjetasCanales();
                                mostrarToast(`Regla eliminada del Canal ${canalObj.canal}.`);
                            } catch (err) {
                                mostrarToast(err.message || "Error al quitar la regla automática.");
                            }
                        });

                        acciones.querySelector(".btn-guardar-regla").addEventListener("click", async () => {
                            let payload;
                            if (borrador.tipo === "ciclo") {
                                const onMin = Number.parseInt(borrador.encendidoMin, 10);
                                const offMin = Number.parseInt(borrador.apagadoMin, 10);
                                if (!Number.isInteger(onMin) || onMin < 1 || onMin > 1440 || !Number.isInteger(offMin) || offMin < 1 || offMin > 1440) {
                                    mostrarToast("Ingresa minutos válidos entre 1 y 1440 para encendido y apagado.");
                                    return;
                                }
                                payload = { activa: true, tipo: "ciclo", encendidoMin: onMin, apagadoMin: offMin };
                            } else if (borrador.tipo === "horario") {
                                if (!borrador.horaInicio || !borrador.horaFin || borrador.horaInicio === borrador.horaFin) {
                                    mostrarToast("Selecciona horas de encendido y apagado válidas y distintas.");
                                    return;
                                }
                                payload = { activa: true, tipo: "horario", horaInicio: borrador.horaInicio, horaFin: borrador.horaFin };
                            } else {
                                const encenderPayload = compilarListaPayload(borrador.encender, "Encender si");
                                if (!encenderPayload) return;
                                const apagarPayload = compilarListaPayload(borrador.apagar, "Apagar si");
                                if (!apagarPayload) return;
                                payload = {
                                    activa: true,
                                    tipo: "sensores",
                                    encender: encenderPayload,
                                    apagar: apagarPayload
                                };
                            }
                            try {
                                const actualizado = await window.AxionApi.put(`/reles/${canalObj.canal}/regla`, payload);
                                canalesConBorrador.delete(canalObj.canal);
                                canalObj.reglaAuto = actualizado.reglaAuto || payload;
                                canalObj.encendido = Boolean(actualizado.encendido);
                                renderizarTarjetasCanales();
                                mostrarToast(`Regla automática guardada para el Canal ${canalObj.canal}.`);
                            } catch (err) {
                                mostrarToast(err.message || "Error al guardar la regla automática.");
                            }
                        });

                        contRegla.appendChild(acciones);
                    };

                    renderizarBloqueRegla();

                    const inputNombre = card.querySelector(`#nombre-rele-${canalObj.canal}`);
                    inputNombre.addEventListener("change", async () => {
                        const limpio = inputNombre.value.trim();
                        if (!limpio) {
                            inputNombre.value = canalObj.nombre;
                            return;
                        }
                        try {
                            const actualizado = await window.AxionApi.patch(`/reles/${canalObj.canal}/nombre`, {
                                nombre: limpio
                            });
                            canalObj.nombre = actualizado.nombre || limpio;
                            inputNombre.value = canalObj.nombre;
                            mostrarToast(`Nombre del Canal ${canalObj.canal} actualizado.`);
                        } catch (err) {
                            inputNombre.value = canalObj.nombre;
                            mostrarToast(err.message || "Error al actualizar el nombre del canal.");
                        }
                    });

                    const toggle = card.querySelector(`#switch-rele-${canalObj.canal}`);
                    toggle.addEventListener("change", () => {
                        const nuevoEstado = toggle.checked;
                        abrirModalConfirmacion({
                            titulo: nuevoEstado
                                ? `¿Encender Canal ${canalObj.canal}?`
                                : `¿Apagar Canal ${canalObj.canal}?`,
                            mensaje: `Se enviará la orden al microcontrolador ESP32-S3 para ${
                                nuevoEstado ? "encender" : "apagar"
                            } "${canalObj.nombre}".`,
                            claseBoton: nuevoEstado ? "btn-modal-activar" : "btn-modal-pausar",
                            onAceptar: async () => {
                                operacionReleEnCurso = true;
                                try {
                                    const resp = await window.AxionApi.patch(`/reles/${canalObj.canal}/estado`, {
                                        encendido: nuevoEstado
                                    });
                                    canalObj.encendido = Boolean(resp.encendido);
                                    renderizarTarjetasCanales();
                                    mostrarToast(`Canal ${canalObj.canal} ${canalObj.encendido ? "encendido" : "apagado"}.`);
                                } catch (err) {
                                    toggle.checked = !nuevoEstado;
                                    mostrarToast(err.message || "No se pudo cambiar el estado del canal.");
                                } finally {
                                    operacionReleEnCurso = false;
                                }
                            },
                            onCancelar: () => {
                                toggle.checked = !nuevoEstado;
                            }
                        });
                    });

                    gridCanales.appendChild(card);
                });
            }

            function sincronizarCamposTecnicos() {
                for (let i = 1; i <= TOTAL_CANALES_RELES; i++) {
                    const inputPin = document.getElementById(`pin-rele-${i}`);
                    if (inputPin) {
                        const soloNum = String(estadoTecnicoReles.pines[i] || "").replace(/\D+/g, "");
                        inputPin.value = soloNum;
                    }
                }
                if (selectLogica) selectLogica.value = estadoTecnicoReles.logicaDisparo;
            }

            if (btnAcordeonTecnico && bloqueTecnico) {
                btnAcordeonTecnico.addEventListener("click", () => {
                    const abierto = bloqueTecnico.classList.toggle("abierto");
                    btnAcordeonTecnico.setAttribute("aria-expanded", abierto ? "true" : "false");
                });
            }

            if (formTecnico) {
                const GPIOS_RESERVADOS_S3 = new Set([
                    0, 3, 19, 20, 22, 23, 24, 25,
                    26, 27, 28, 29, 30, 31, 32,
                    33, 34, 35, 36, 37, 45, 46
                ]);

                formTecnico.addEventListener("submit", async (e) => {
                    e.preventDefault();
                    limpiarErrorTecnico();

                    const nuevosPines = {};
                    const usados = new Set();

                    for (let i = 1; i <= TOTAL_CANALES_RELES; i++) {
                        const val = (document.getElementById(`pin-rele-${i}`)?.value || "").trim();
                        if (!val) {
                            mostrarErrorTecnico(`Indica el pin GPIO para el Relé ${i}.`);
                            return;
                        }
                        const limpio = val.toUpperCase().replace(/^GPIO\s*/, "").trim();
                        if (!/^\d+$/.test(limpio)) {
                            mostrarErrorTecnico(`Formato inválido en Relé ${i}: "${val}". Usa ej. GPIO 16.`);
                            return;
                        }
                        const numGpio = Number.parseInt(limpio, 10);
                        if (numGpio < 1 || numGpio > 48 || GPIOS_RESERVADOS_S3.has(numGpio)) {
                            mostrarErrorTecnico(`GPIO ${numGpio} está reservado en el ESP32-S3.`);
                            return;
                        }
                        const clave = String(numGpio);
                        if (usados.has(clave)) {
                            mostrarErrorTecnico(`El GPIO ${numGpio} está duplicado. Cada relé requiere un pin único.`);
                            return;
                        }
                        usados.add(clave);
                        nuevosPines[i] = clave;
                    }

                    const payloadTecnico = {
                        pines: nuevosPines,
                        logicaDisparo: selectLogica.value === "high" ? "high" : "low"
                    };

                    try {
                        const lista = await window.AxionApi.put("/reles/tecnico", payloadTecnico);
                        aplicarListaDesdeBackend(lista);
                        mostrarToast("Configuración técnica de pines guardada.");
                    } catch (err) {
                        mostrarErrorTecnico(err.message || "Error al guardar la configuración técnica.");
                    }
                });

                for (let i = 1; i <= TOTAL_CANALES_RELES; i++) {
                    const inputPin = document.getElementById(`pin-rele-${i}`);
                    if (inputPin) inputPin.addEventListener("input", limpiarErrorTecnico);
                }
            }

            if (btnRestaurarFabrica) {
                btnRestaurarFabrica.addEventListener("click", () => {
                    abrirModalConfirmacion({
                        titulo: "¿Restaurar valores de fábrica?",
                        mensaje: "Se restablecerán los pines GPIO por defecto y la lógica de disparo Activo en Bajo.",
                        claseBoton: "btn-modal-pausar",
                        onAceptar: async () => {
                            try {
                                const lista = await window.AxionApi.put("/reles/tecnico", DEFAULTS_TECNICOS_RELES);
                                aplicarListaDesdeBackend(lista);
                                limpiarErrorTecnico();
                                mostrarToast("Pines y lógica restaurados a valores de fábrica.");
                            } catch (err) {
                                mostrarToast(err.message || "Error al restaurar valores de fábrica.");
                            }
                        }
                    });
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
