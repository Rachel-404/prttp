export default function initController() {
    const __docListeners = [];
    const __winListeners = [];
    const __observers = [];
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
            const MODULO = "temp_agua";
            const RESOLUCIONES_VALIDAS = [9, 10, 11, 12];
            const GPIOS_RESERVADOS_S3 = new Set([
                0, 3, 19, 20, 22, 23, 24, 25,
                26, 27, 28, 29, 30, 31, 32,
                33, 34, 35, 36, 37, 45, 46
            ]);

            const DEFAULTS_TECNICOS_TEMP = {
                pinData: "7",
                resolucionBits: 12
            };

            const estadoModuloTemp = {
                activo: true,
                tempMinimaAgua: 18.0,
                tempMaximaAgua: 24.0,
                compensarOtrosSensores: true,
                offsetCelsius: 0.0
            };

            let estadoTecnicoTemp = { ...DEFAULTS_TECNICOS_TEMP };

            const btnEstado = document.getElementById("btn-estado-temp");
            const txtEstado = document.getElementById("estado-temp");
            const formControl = document.getElementById("form-control-temp");
            const inputTempMin = document.getElementById("temp-minimo-agua");
            const inputTempMax = document.getElementById("temp-maximo-agua");
            const btnCompensarOtros = document.getElementById("btn-compensar-otros");
            const txtCompensarOtros = document.getElementById("texto-compensar-otros");
            const errorControl = document.getElementById("error-control-temp");

            const inputOffset = document.getElementById("offset-temp-calibracion");
            const btnAplicarAjuste = document.getElementById("btn-aplicar-ajuste-temp");
            const errorCalibracion = document.getElementById("error-calibracion-temp");

            const formTecnico = document.getElementById("form-tecnico-temp");
            const inputPinData = document.getElementById("tec-temp-pin-data");
            const selectResolucion = document.getElementById("tec-temp-resolucion");
            const errorTecnico = document.getElementById("error-tecnico-temp");
            const btnRestaurarFabrica = document.getElementById("btn-restaurar-fabrica-temp");

            const modal = document.getElementById("modal-confirmacion-temp");
            const modalTitulo = document.getElementById("modal-temp-titulo");
            const modalMensaje = document.getElementById("modal-temp-mensaje");
            const btnCancelar = document.getElementById("btn-modal-cancelar-temp");
            const btnAceptar = document.getElementById("btn-modal-aceptar-temp");
            const toastTemp = document.getElementById("toast-temp");

            if (!btnEstado || !txtEstado || !modal || !formControl) return;

            let accionConfirmarPendiente = null;
            let toastTimer = null;

            function mostrarToast(texto) {
                if (!toastTemp) return;
                toastTemp.textContent = texto;
                toastTemp.hidden = false;
                if (toastTimer) clearTimeout(toastTimer);
                toastTimer = setTimeout(() => {
                    toastTemp.hidden = true;
                }, 3000);
            }

            function abrirModalConfirmacion({ titulo, mensaje, claseBoton, onAceptar }) {
                accionConfirmarPendiente = onAceptar;
                modalTitulo.textContent = titulo;
                modalMensaje.textContent = mensaje;
                btnAceptar.className = `btn-modal ${claseBoton || "btn-modal-activar"}`;
                modal.hidden = false;
                btnCancelar.focus();
            }

            function cerrarModalConfirmacion() {
                modal.hidden = true;
                accionConfirmarPendiente = null;
            }

            function aplicarDesdeBackend(cfg) {
                if (!cfg) return;
                if (typeof cfg.activo === "boolean") estadoModuloTemp.activo = cfg.activo;
                if (Number.isFinite(Number(cfg.minNormal))) estadoModuloTemp.tempMinimaAgua = Number(cfg.minNormal);
                if (Number.isFinite(Number(cfg.maxNormal))) estadoModuloTemp.tempMaximaAgua = Number(cfg.maxNormal);

                const p = cfg.parametrosTecnicos || {};
                if (typeof p.compensarOtros === "boolean") estadoModuloTemp.compensarOtrosSensores = p.compensarOtros;
                if (Number.isFinite(Number(p.offsetCelsius))) estadoModuloTemp.offsetCelsius = Number(p.offsetCelsius);
                if (p.pinData != null) {
                    const num = (String(p.pinData).match(/(\d+)/) || [])[1];
                    if (num) estadoTecnicoTemp.pinData = num;
                }
                const bits = Number.parseInt(p.resolucionBits, 10);
                if (RESOLUCIONES_VALIDAS.includes(bits)) estadoTecnicoTemp.resolucionBits = bits;

                sincronizarFormulario();
            }

            async function cargarDesdeBackend() {
                if (!window.AxionApi) return;
                try {
                    const cfg = await window.AxionApi.get(`/sensores/${MODULO}`);
                    aplicarDesdeBackend(cfg);
                } catch (err) {
                    mostrarToast(err.message || "No se pudo cargar la configuración de temperatura del agua.");
                }
            }

            async function guardarControlEnBackend() {
                await window.AxionApi.put(`/sensores/${MODULO}/control`, {
                    activo: estadoModuloTemp.activo,
                    minNormal: estadoModuloTemp.tempMinimaAgua,
                    maxNormal: estadoModuloTemp.tempMaximaAgua
                });
                const cfg = await window.AxionApi.put(`/sensores/${MODULO}/tecnico`, {
                    compensarOtros: estadoModuloTemp.compensarOtrosSensores
                });
                aplicarDesdeBackend(cfg);
            }

            async function guardarTecnicoEnBackend() {
                const cfg = await window.AxionApi.put(`/sensores/${MODULO}/tecnico`, {
                    ...estadoTecnicoTemp,
                    offsetCelsius: estadoModuloTemp.offsetCelsius
                });
                aplicarDesdeBackend(cfg);
            }

            function actualizarIndicadorVisual(activo) {
                btnEstado.classList.toggle("activo", activo);
                btnEstado.classList.toggle("inactivo", !activo);
                btnEstado.setAttribute("aria-pressed", activo ? "true" : "false");
                txtEstado.textContent = activo ? "Activo" : "Pausado";
            }

            function actualizarBotonCompensacion(activada) {
                if (!btnCompensarOtros || !txtCompensarOtros) return;
                btnCompensarOtros.classList.toggle("activo", activada);
                btnCompensarOtros.classList.toggle("inactivo", !activada);
                btnCompensarOtros.setAttribute("aria-pressed", activada ? "true" : "false");
                txtCompensarOtros.textContent = activada ? "Activada" : "Desactivada";
            }

            function sincronizarFormulario() {
                actualizarIndicadorVisual(estadoModuloTemp.activo);
                if (inputTempMin) inputTempMin.value = estadoModuloTemp.tempMinimaAgua.toFixed(1);
                if (inputTempMax) inputTempMax.value = estadoModuloTemp.tempMaximaAgua.toFixed(1);
                actualizarBotonCompensacion(estadoModuloTemp.compensarOtrosSensores);
                if (inputOffset) inputOffset.value = estadoModuloTemp.offsetCelsius.toFixed(1);
                if (inputPinData) inputPinData.value = estadoTecnicoTemp.pinData;
                if (selectResolucion) selectResolucion.value = String(estadoTecnicoTemp.resolucionBits);
            }

            function mostrarError(el, msg) {
                if (!el) return;
                el.textContent = msg;
                el.hidden = false;
            }

            function limpiarError(el) {
                if (!el) return;
                el.textContent = "";
                el.hidden = true;
            }

            btnEstado.addEventListener("click", () => {
                const nuevoEstado = !estadoModuloTemp.activo;
                abrirModalConfirmacion({
                    titulo: nuevoEstado ? "¿Reactivar sonda DS18B20 de temperatura?" : "¿Pausar monitoreo de temperatura?",
                    mensaje: nuevoEstado
                        ? "El sistema reanudará la lectura continua de la temperatura del agua."
                        : "Se suspenderán las alertas térmicas del agua temporalmente.",
                    claseBoton: nuevoEstado ? "btn-modal-activar" : "btn-modal-pausar",
                    onAceptar: async () => {
                        const prev = estadoModuloTemp.activo;
                        estadoModuloTemp.activo = nuevoEstado;
                        try {
                            await guardarControlEnBackend();
                            mostrarToast(nuevoEstado ? "Sonda DS18B20 activada." : "Sonda DS18B20 pausada.");
                        } catch (err) {
                            estadoModuloTemp.activo = prev;
                            sincronizarFormulario();
                            mostrarToast(err.message || "Error al actualizar el estado de la sonda.");
                        }
                    }
                });
            });

            if (btnCompensarOtros) {
                btnCompensarOtros.addEventListener("click", () => {
                    actualizarBotonCompensacion(!btnCompensarOtros.classList.contains("activo"));
                });
            }

            formControl.addEventListener("submit", async (e) => {
                e.preventDefault();
                limpiarError(errorControl);

                const tempMin = Number.parseFloat(inputTempMin.value);
                const tempMax = Number.parseFloat(inputTempMax.value);

                if (!Number.isFinite(tempMin) || !Number.isFinite(tempMax) || tempMin >= tempMax) {
                    mostrarError(errorControl, "La Temperatura Mínima debe ser menor que la Temperatura Máxima.");
                    return;
                }

                estadoModuloTemp.tempMinimaAgua = Number(tempMin.toFixed(1));
                estadoModuloTemp.tempMaximaAgua = Number(tempMax.toFixed(1));
                estadoModuloTemp.compensarOtrosSensores = btnCompensarOtros
                    ? btnCompensarOtros.classList.contains("activo")
                    : true;

                try {
                    await guardarControlEnBackend();
                    mostrarToast("Configuración térmica guardada.");
                } catch (err) {
                    mostrarError(errorControl, err.message || "Error al guardar en el servidor.");
                }
            });

            if (btnAplicarAjuste && inputOffset) {
                btnAplicarAjuste.addEventListener("click", () => {
                    limpiarError(errorCalibracion);
                    const offset = Number.parseFloat(inputOffset.value);
                    if (!Number.isFinite(offset) || offset < -20 || offset > 20) {
                        mostrarError(errorCalibracion, "Ingresa una desviación entre -20.0 y +20.0 °C.");
                        return;
                    }
                    abrirModalConfirmacion({
                        titulo: "¿Aplicar ajuste de desviación térmica?",
                        mensaje: `Se guardará un offset de ${offset.toFixed(1)} °C para la sonda DS18B20.`,
                        claseBoton: "btn-modal-activar",
                        onAceptar: async () => {
                            estadoModuloTemp.offsetCelsius = Number(offset.toFixed(1));
                            try {
                                await guardarTecnicoEnBackend();
                                mostrarToast("Offset térmico guardado.");
                            } catch (err) {
                                mostrarToast(err.message || "Error al guardar el offset térmico.");
                            }
                        }
                    });
                });
            }

            if (formTecnico) {
                formTecnico.addEventListener("submit", async (e) => {
                    e.preventDefault();
                    limpiarError(errorTecnico);

                    const rawPin = String(inputPinData ? inputPinData.value : "7").trim();
                    const numPin = Number.parseInt(rawPin, 10);
                    const resolucionBits = Number.parseInt(selectResolucion ? selectResolucion.value : "12", 10);

                    if (!Number.isFinite(numPin) || numPin < 1 || numPin > 48 || GPIOS_RESERVADOS_S3.has(numPin)) {
                        mostrarError(errorTecnico, "Indica un pin GPIO válido del ESP32-S3: del 1 al 48, no reservado.");
                        return;
                    }
                    if (!RESOLUCIONES_VALIDAS.includes(resolucionBits)) {
                        mostrarError(errorTecnico, "Selecciona una resolución válida entre 9 y 12 bits.");
                        return;
                    }

                    estadoTecnicoTemp = {
                        pinData: String(numPin),
                        resolucionBits
                    };
                    try {
                        await guardarTecnicoEnBackend();
                        mostrarToast("Configuración técnica DS18B20 guardada.");
                    } catch (err) {
                        mostrarError(errorTecnico, err.message || "Error al guardar la configuración técnica.");
                    }
                });
            }

            if (btnRestaurarFabrica) {
                btnRestaurarFabrica.addEventListener("click", () => {
                    abrirModalConfirmacion({
                        titulo: "¿Restaurar valores de fábrica?",
                        mensaje: "Se restablecerán el pin DATA en GPIO 7 y la resolución de 12 bits.",
                        claseBoton: "btn-modal-pausar",
                        onAceptar: async () => {
                            estadoTecnicoTemp = { ...DEFAULTS_TECNICOS_TEMP };
                            try {
                                await guardarTecnicoEnBackend();
                                limpiarError(errorTecnico);
                                mostrarToast("Valores técnicos restaurados de fábrica.");
                            } catch (err) {
                                mostrarToast(err.message || "Error al restaurar valores de fábrica.");
                            }
                        }
                    });
                });
            }

            btnAceptar.addEventListener("click", () => {
                if (typeof accionConfirmarPendiente === "function") accionConfirmarPendiente();
                cerrarModalConfirmacion();
            });
            btnCancelar.addEventListener("click", cerrarModalConfirmacion);
            modal.addEventListener("click", (e) => {
                if (e.target === modal) cerrarModalConfirmacion();
            });

            sincronizarFormulario();
            cargarDesdeBackend();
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
    };
}
