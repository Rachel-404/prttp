import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const LISTEN_HOST = "0.0.0.0";
const LISTEN_PORT = Number(process.env.AXION_WEB_PORT || 8088);
const BACKEND_HOST = "127.0.0.1";
const BACKEND_PORT = Number(process.env.AXION_BACKEND_PORT || 8080);
const DIST_DIR = path.resolve("/home/xoryex/Descargas/prttp/hidroponia.frontend/dist");
const APK_FILE = path.resolve("/home/xoryex/Descargas/prttp/hidroponia.frontend/apk/dist-apk/axion-iot-debug.apk");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg"
};

function proxyApi(req, res) {
  if (req.method === "OPTIONS") {
    const reqHeaders = req.headers["access-control-request-headers"] || "Authorization, Content-Type, X-Device-Key, ngrok-skip-browser-warning";
    res.writeHead(204, {
      "access-control-allow-origin": req.headers.origin || "*",
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers": reqHeaders,
      "access-control-allow-credentials": "true",
      "access-control-max-age": "86400"
    });
    res.end();
    return;
  }

  const headers = { ...req.headers, host: `${BACKEND_HOST}:${BACKEND_PORT}` };
  // Normalizar Origin para que el backend acepte peticiones del túnel HTTPS y del APK sin CORS 403
  if (headers.origin) {
    headers.origin = "http://localhost:5173";
  }

  const upstream = http.request(
    {
      hostname: BACKEND_HOST,
      port: BACKEND_PORT,
      path: req.url,
      method: req.method,
      headers
    },
    (upRes) => {
      const respHeaders = { ...upRes.headers };
      // Reflejar el Origin original del cliente (necesario para APK Capacitor en https://localhost)
      if (req.headers.origin) {
        respHeaders["access-control-allow-origin"] = req.headers.origin;
        respHeaders["access-control-allow-credentials"] = "true";
      }
      res.writeHead(upRes.statusCode || 502, respHeaders);
      upRes.pipe(res);
    }
  );

  upstream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
    }
    res.end(JSON.stringify({ message: "Backend Spring Boot no disponible en puerto 8080." }));
  });

  req.pipe(upstream);
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(DIST_DIR, safePath === "/" ? "index.html" : safePath);

  if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, "index.html");
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME[ext] || "application/octet-stream";
  const esAssetConHash = urlPath.startsWith("/assets/");
  const cacheHeader = esAssetConHash ? "public, max-age=31536000, immutable" : "no-cache";

  res.writeHead(200, {
    "content-type": contentType,
    "cache-control": cacheHeader
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const reqUrl = req.url || "/";
  const reqPath = reqUrl.split("?")[0];
  if (reqPath.startsWith("/api/")) {
    proxyApi(req, res);
    return;
  }
  if (reqPath === "/app-version.json") {
    const corsOrigin = req.headers.origin || "*";
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": corsOrigin,
        "access-control-allow-methods": "GET, OPTIONS",
        "access-control-allow-headers": "Content-Type, ngrok-skip-browser-warning",
        "cache-control": "no-store"
      });
      res.end();
      return;
    }
    if (!fs.existsSync(APK_FILE)) {
      res.writeHead(404, {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": corsOrigin,
        "cache-control": "no-store"
      });
      res.end(JSON.stringify({ disponible: false, error: "APK no compilado" }));
      return;
    }
    const stat = fs.statSync(APK_FILE);
    res.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": corsOrigin,
      "cache-control": "no-store"
    });
    res.end(
      JSON.stringify({
        disponible: true,
        version: "1.1.0",
        buildTimestamp: Math.round(stat.mtimeMs),
        fecha: stat.mtime.toISOString(),
        sizeBytes: stat.size,
        apkUrl: "/axion-iot-debug.apk"
      })
    );
    return;
  }
  if (reqPath === "/axion-iot-debug.apk" && fs.existsSync(APK_FILE)) {
    const stat = fs.statSync(APK_FILE);
    res.writeHead(200, {
      "content-type": "application/vnd.android.package-archive",
      "content-length": stat.size,
      "content-disposition": 'attachment; filename="axion-iot-debug.apk"',
      "access-control-allow-origin": req.headers.origin || "*",
      "cache-control": "no-store"
    });
    fs.createReadStream(APK_FILE).pipe(res);
    return;
  }
  serveStatic(req, res);
});

server.listen(LISTEN_PORT, LISTEN_HOST, () => {
  console.log(`[AXION-WEB] Sirviendo frontend y proxy /api en http://${LISTEN_HOST}:${LISTEN_PORT}`);
});
