function resolverApiBaseUrl() {
  const envUrl =
    (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_API_BASE_URL) ||
    "http://localhost:8080/api/v1";

  // Si se abre por IP de red local (ej. http://192.168.0.105:5173) y el .env apunta a localhost,
  // usar automáticamente el mismo hostname de la barra de direcciones para llegar al backend del PC.
  if (
    typeof window !== "undefined" &&
    window.location &&
    window.location.hostname &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1" &&
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(envUrl)
  ) {
    return envUrl.replace(/\/\/(localhost|127\.0\.0\.1)/i, `//${window.location.hostname}`);
  }
  return envUrl;
}

const API_BASE_URL = resolverApiBaseUrl();

const CLAVE_SESION_ADMIN = "axion_sesion_activa";

function obtenerTokenJwt() {
  try {
    const raw =
      localStorage.getItem(CLAVE_SESION_ADMIN) ||
      sessionStorage.getItem(CLAVE_SESION_ADMIN);
    if (!raw) return null;
    const datos = JSON.parse(raw);
    return datos && datos.token ? datos.token : null;
  } catch {
    return null;
  }
}

async function request(path, options = {}) {
  const token = obtenerTokenJwt();
  const esFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers = {
    ...(options.body && !esFormData ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  let resp;
  try {
    resp = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers
    });
  } catch (err) {
    const netErr = new Error("Backend no disponible");
    netErr.isNetworkError = true;
    netErr.cause = err;
    throw netErr;
  }

  if (!resp.ok) {
    if ((resp.status === 401 || resp.status === 403) && !String(path).startsWith("/auth/")) {
      try {
        localStorage.removeItem(CLAVE_SESION_ADMIN);
        sessionStorage.removeItem(CLAVE_SESION_ADMIN);
        if (typeof window.AxionSincronizarSesion === "function") {
          window.AxionSincronizarSesion();
        }
        const rutaActual = window.location.pathname + window.location.search;
        if (!window.location.pathname.startsWith("/login")) {
          const destino = `/login?redirect=${encodeURIComponent(rutaActual)}`;
          if (typeof window.AxionNavigate === "function") {
            window.AxionNavigate(destino);
          } else {
            window.location.href = destino;
          }
        }
      } catch {
        // Ignorar errores de redirección
      }
    }

    let msg = `Error HTTP ${resp.status}`;
    try {
      const errBody = await resp.json();
      if (errBody && (errBody.error || errBody.message)) {
        msg = errBody.error || errBody.message;
      }
    } catch {
      // Ignorar cuerpo no JSON
    }
    const apiErr = new Error(msg);
    apiErr.status = resp.status;
    throw apiErr;
  }

  if (options.rawResponse) return resp;
  const contentType = resp.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return resp.json();
  }
  return resp.text();
}

export const apiGet = (path) => request(path, { method: "GET" });
export const apiPost = (path, body) =>
  request(path, { method: "POST", body: body !== undefined ? JSON.stringify(body) : undefined });
export const apiPut = (path, body) =>
  request(path, { method: "PUT", body: body !== undefined ? JSON.stringify(body) : undefined });
export const apiPatch = (path, body) =>
  request(path, { method: "PATCH", body: body !== undefined ? JSON.stringify(body) : undefined });
export const apiDelete = (path) => request(path, { method: "DELETE" });
export const apiUpload = (path, formData) => request(path, { method: "POST", body: formData });
export async function apiFetchBlobUrl(path) {
  const resp = await request(path, { method: "GET", rawResponse: true });
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

export async function apiPostBlobUrl(path, body) {
  const resp = await request(path, {
    method: "POST",
    body: body !== undefined ? JSON.stringify(body) : undefined,
    rawResponse: true
  });
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

export async function apiDownload(path, filename) {
  const resp = await request(path, { method: "GET", rawResponse: true });
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const AxionApi = {
  API_BASE_URL,
  get: apiGet,
  post: apiPost,
  put: apiPut,
  patch: apiPatch,
  download: apiDownload
};

window.AxionApi = AxionApi;
