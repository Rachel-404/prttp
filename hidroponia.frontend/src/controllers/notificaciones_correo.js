// Tarjeta "Notificaciones por Correo" de Configuración General:
// destinatarios adicionales, intervalo de repetición y correo de prueba.
export default function initNotificacionesCorreo() {
    const form = document.getElementById("form-notificaciones");
    const estadoSmtp = document.getElementById("estado-smtp");
    const inputPrincipal = document.getElementById("correo-principal-alertas");
    const selectIntervalo = document.getElementById("intervalo-correo");
    const textareaExtra = document.getElementById("correos-extra");
    const guiaExtra = document.getElementById("guia-correos-extra");
    const errorBox = document.getElementById("error-notificaciones");
    const btnProbar = document.getElementById("btn-probar-correo");
    const btnGuardar = document.getElementById("btn-guardar-notificaciones");
    const formSensores = document.getElementById("form-alertas-sensores");
    const tbodySensores = document.getElementById("tbody-alertas-sensores");
    const errorSensores = document.getElementById("error-alertas-sensores");
    const btnGuardarSensores = document.getElementById("btn-guardar-alertas-sensores");
    const toast = document.getElementById("toast-config");

    if (!form || !window.AxionApi) return undefined;

    const PATRON_CORREO = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
    let maxExtra = 9;
    let activo = true;
    let toastTimer = null;

    function mostrarToast(texto) {
        if (!toast) return;
        toast.textContent = texto;
        toast.hidden = false;
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
    }

    function mostrarError(texto) {
        if (!errorBox) return;
        errorBox.textContent = texto || "";
        errorBox.hidden = !texto;
    }

    function separarCorreos(texto) {
        return (texto || "")
            .split(/[\s,;]+/)
            .map((c) => c.trim().toLowerCase())
            .filter(Boolean);
    }

    function asegurarOpcionIntervalo(valor) {
        const v = String(valor);
        if (!Array.from(selectIntervalo.options).some((o) => o.value === v)) {
            const op = document.createElement("option");
            op.value = v;
            op.textContent = `Cada ${v} minutos`;
            selectIntervalo.appendChild(op);
        }
        selectIntervalo.value = v;
    }

    function pintar(datos) {
        if (!activo || !datos) return;
        inputPrincipal.value = datos.correoPrincipal || "";
        textareaExtra.value = (datos.correosExtra || []).join("\n");
        if (Number.isFinite(Number(datos.intervaloMin))) asegurarOpcionIntervalo(Number(datos.intervaloMin));
        if (Number.isFinite(Number(datos.maxCorreosExtra))) maxExtra = Number(datos.maxCorreosExtra);
        if (guiaExtra) {
            guiaExtra.textContent = `Hasta ${maxExtra} correos, uno por línea o separados por comas. Todos reciben las mismas alertas.`;
        }
        const total = 1 + (datos.correosExtra || []).length;
        estadoSmtp.textContent = datos.smtpConfigurado
            ? `El envío por correo está activo. Las alertas llegan a ${total} ${total === 1 ? "destinatario" : "destinatarios"}. Si no aparecen, revisen la carpeta de Spam y marquen el correo como "No es spam".`
            : "El servidor no tiene configurado el envío de correo: falta definir SMTP_USER y SMTP_PASS en el archivo .env del backend.";
        btnProbar.disabled = !datos.smtpConfigurado;
        if (Array.isArray(datos.sensores)) {
            pintarSensores(datos.sensores);
        }
    }

    function mostrarErrorSensores(texto) {
        if (!errorSensores) return;
        errorSensores.textContent = texto || "";
        errorSensores.hidden = !texto;
    }

    function actualizarEstadoFilaSensor(tr) {
        const chkActivas = tr.querySelector('input[data-campo="activas"]');
        const chkCorreo = tr.querySelector('input[data-campo="enviarCorreo"]');
        const chkSolo = tr.querySelector('input[data-campo="soloCriticas"]');
        const inpMargen = tr.querySelector('input[data-campo="margenAdvertenciaPct"]');
        const activas = chkActivas ? chkActivas.checked : true;
        const solo = chkSolo ? chkSolo.checked : false;
        if (chkCorreo) chkCorreo.disabled = !activas;
        if (chkSolo) chkSolo.disabled = !activas;
        if (inpMargen) inpMargen.disabled = !activas || solo;
        tr.classList.toggle("fila-sensor-silenciada", !activas);
    }

    function pintarSensores(sensores) {
        if (!tbodySensores) return;
        if (!sensores.length) {
            tbodySensores.innerHTML = '<tr><td colspan="5" class="texto-guia">Sin sensores configurados.</td></tr>';
            return;
        }
        tbodySensores.innerHTML = "";
        sensores.forEach((s) => {
            const tr = document.createElement("tr");
            tr.dataset.modulo = s.modulo;

            const tdNombre = document.createElement("td");
            const strong = document.createElement("strong");
            strong.textContent = s.nombre || s.modulo;
            tdNombre.appendChild(strong);
            tr.appendChild(tdNombre);

            const crearCheck = (campo, marcado, label) => {
                const td = document.createElement("td");
                const chk = document.createElement("input");
                chk.type = "checkbox";
                chk.className = "chk-alerta-sensor";
                chk.dataset.campo = campo;
                chk.checked = Boolean(marcado);
                chk.setAttribute("aria-label", `${label} para ${s.nombre || s.modulo}`);
                chk.addEventListener("change", () => actualizarEstadoFilaSensor(tr));
                td.appendChild(chk);
                return td;
            };

            tr.appendChild(crearCheck("activas", s.activas !== false, "Activar alertas"));
            tr.appendChild(crearCheck("enviarCorreo", s.enviarCorreo !== false, "Enviar correo"));
            tr.appendChild(crearCheck("soloCriticas", Boolean(s.soloCriticas), "Solo críticas"));

            const tdMargen = document.createElement("td");
            const inp = document.createElement("input");
            inp.type = "number";
            inp.className = "campo-control input-margen-alerta";
            inp.dataset.campo = "margenAdvertenciaPct";
            inp.min = "0";
            inp.max = "25";
            inp.step = "0.5";
            inp.value = String(Number.isFinite(Number(s.margenAdvertenciaPct)) ? Number(s.margenAdvertenciaPct) : 5);
            inp.setAttribute("aria-label", `Margen de advertencia en porcentaje para ${s.nombre || s.modulo}`);
            tdMargen.appendChild(inp);
            tr.appendChild(tdMargen);

            actualizarEstadoFilaSensor(tr);
            tbodySensores.appendChild(tr);
        });
    }

    async function guardarSensores(e) {
        e.preventDefault();
        mostrarErrorSensores("");
        if (!tbodySensores) return;
        const filas = Array.from(tbodySensores.querySelectorAll("tr[data-modulo]"));
        const payload = [];
        for (const tr of filas) {
            const modulo = tr.dataset.modulo;
            const activas = Boolean(tr.querySelector('input[data-campo="activas"]')?.checked);
            const enviarCorreo = Boolean(tr.querySelector('input[data-campo="enviarCorreo"]')?.checked);
            const soloCriticas = Boolean(tr.querySelector('input[data-campo="soloCriticas"]')?.checked);
            const margen = Number.parseFloat(tr.querySelector('input[data-campo="margenAdvertenciaPct"]')?.value || "5");
            if (!Number.isFinite(margen) || margen < 0 || margen > 25) {
                mostrarErrorSensores("El margen de advertencia debe estar entre 0% y 25%.");
                return;
            }
            payload.push({ modulo, activas, enviarCorreo, soloCriticas, margenAdvertenciaPct: margen });
        }
        if (btnGuardarSensores) btnGuardarSensores.disabled = true;
        try {
            const res = await window.AxionApi.put("/configuracion/notificaciones/sensores", { sensores: payload });
            if (Array.isArray(res.sensores)) pintarSensores(res.sensores);
            window.dispatchEvent(new CustomEvent("axion:alertasActualizadas"));
            mostrarToast(res.mensaje || "Reglas de alertas por sensor guardadas.");
        } catch (err) {
            mostrarErrorSensores(err.message || "No se pudieron guardar las reglas por sensor.");
        } finally {
            if (btnGuardarSensores) btnGuardarSensores.disabled = false;
        }
    }

    async function cargar() {
        try {
            pintar(await window.AxionApi.get("/configuracion/notificaciones"));
        } catch (err) {
            if (activo) estadoSmtp.textContent = err.message || "No se pudo cargar la configuración de correo.";
        }
    }

    async function guardar(e) {
        e.preventDefault();
        mostrarError("");
        const correos = separarCorreos(textareaExtra.value);
        const invalido = correos.find((c) => !PATRON_CORREO.test(c));
        if (invalido) {
            mostrarError(`Correo no válido: ${invalido}`);
            textareaExtra.focus();
            return;
        }
        const unicos = [...new Set(correos)].filter((c) => c !== inputPrincipal.value.trim().toLowerCase());
        if (unicos.length > maxExtra) {
            mostrarError(`Máximo ${maxExtra} correos adicionales (hay ${unicos.length}).`);
            textareaExtra.focus();
            return;
        }
        btnGuardar.disabled = true;
        try {
            const res = await window.AxionApi.put("/configuracion/notificaciones", {
                correosExtra: unicos,
                intervaloMin: Number(selectIntervalo.value)
            });
            pintar(res);
            mostrarToast(res.mensaje || "Notificaciones guardadas.");
        } catch (err) {
            mostrarError(err.message || "No se pudo guardar la configuración de correo.");
        } finally {
            btnGuardar.disabled = false;
        }
    }

    async function probar() {
        mostrarError("");
        btnProbar.disabled = true;
        const textoOriginal = btnProbar.textContent;
        btnProbar.textContent = "Enviando…";
        try {
            const res = await window.AxionApi.post("/configuracion/probar-correo");
            mostrarToast(res.mensaje || "Correo de prueba enviado.");
        } catch (err) {
            mostrarError(err.message || "No se pudo enviar el correo de prueba.");
        } finally {
            btnProbar.disabled = false;
            btnProbar.textContent = textoOriginal;
        }
    }

    form.addEventListener("submit", guardar);
    if (formSensores) formSensores.addEventListener("submit", guardarSensores);
    btnProbar.addEventListener("click", probar);
    textareaExtra.addEventListener("input", () => mostrarError(""));
    cargar();

    return () => {
        activo = false;
        if (toastTimer) clearTimeout(toastTimer);
        form.removeEventListener("submit", guardar);
        if (formSensores) formSensores.removeEventListener("submit", guardarSensores);
        btnProbar.removeEventListener("click", probar);
    };
}
