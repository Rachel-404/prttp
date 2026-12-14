import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apkRoot = path.resolve(__dirname, "..");
const frontendRoot = path.resolve(apkRoot, "..");
const distDir = path.join(frontendRoot, "dist");
const wwwDir = path.join(apkRoot, "www");
const overlayDir = path.join(apkRoot, "overlay");

console.log("[1/3] Compilando hidroponia.frontend (sin modificar sus archivos)...");
execFileSync(process.execPath, [path.join(frontendRoot, "node_modules/vite/bin/vite.js"), "build"], {
  cwd: frontendRoot,
  stdio: "inherit"
});

if (!fs.existsSync(distDir)) {
  throw new Error(`No se encontró la carpeta dist en ${distDir}`);
}

console.log("[2/3] Copiando dist/ hacia apk/www/...");
fs.rmSync(wwwDir, { recursive: true, force: true });
fs.cpSync(distDir, wwwDir, { recursive: true });

console.log("[3/3] Inyectando apk-bridge.js y apk-mobile-tv.css en apk/www/index.html...");
fs.copyFileSync(
  path.join(overlayDir, "apk-bridge.js"),
  path.join(wwwDir, "apk-bridge.js")
);
fs.copyFileSync(
  path.join(overlayDir, "apk-mobile-tv.css"),
  path.join(wwwDir, "apk-mobile-tv.css")
);

const indexPath = path.join(wwwDir, "index.html");
let html = fs.readFileSync(indexPath, "utf8");

if (!html.includes("/apk-mobile-tv.css")) {
  const buildTs = Date.now();
  html = html.replace(
    "</head>",
    `    <link rel="stylesheet" href="/apk-mobile-tv.css" />\n    <script>window.__AXION_APK_BUILD_TS=${buildTs};</script>\n    <script src="/apk-bridge.js"></script>\n  </head>`
  );
  fs.writeFileSync(indexPath, html, "utf8");
}

console.log("OK: apk/www listo para Capacitor.");
