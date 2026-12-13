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
            : "El servidor no tiene configurado el envío de correo (SMTP_USER y SMTP_PASS en el .env del backend): no se enviará ninguna alerta.";
        btnProbar.disabled = !datos.smtpConfigurado;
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
    btnProbar.addEventListener("click", probar);
    textareaExtra.addEventListener("input", () => mostrarError(""));
    cargar();

    return () => {
        activo = false;
        if (toastTimer) clearTimeout(toastTimer);
        form.removeEventListener("submit", guardar);
        btnProbar.removeEventListener("click", probar);
    };
}
