// Comprobación de la TV después de instalar: que la aplicación abrió, que habla con
// su servidor, que el latido llega y que las tres vistas del panel entran completas
// en la pantalla. Guarda una captura de cada vista como evidencia.
//
// Se apoya en el depurador del WebView, que los APK de depuración exponen por
// localabstract:webview_devtools_remote_<pid>. No instala ni modifica nada.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

const VISTAS = ['Nutrición y clima', 'Salud y térmica', 'Equipos y tendencia'];

function puertoLibre() {
  return new Promise((resolve, reject) => {
    const servidor = net.createServer();
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', () => {
      const { port } = servidor.address();
      servidor.close(() => resolve(port));
    });
  });
}

// Captura binaria: ctx.run decodifica como texto y corrompería el PNG.
function capturarPantalla(ctx, serial, destino) {
  const r = spawnSync(ctx.adb, ['-s', serial, 'exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0 || !r.stdout?.length) return null;
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, r.stdout);
  return destino;
}

class Depurador {
  constructor(url) { this.url = url; this.id = 0; }

  async abrir() {
    this.ws = new WebSocket(this.url);
    this.pendientes = new Map();
    this.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      const resolver = this.pendientes.get(m.id);
      if (!resolver) return;
      this.pendientes.delete(m.id);
      resolver(m.result?.exceptionDetails
        ? { error: m.result.exceptionDetails.exception?.description || 'error en la página' }
        : { valor: m.result?.result?.value });
    });
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('No se pudo abrir el depurador del WebView.')), { once: true });
    });
  }

  evaluar(expresion, { esperarPromesa = false } = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const limite = setTimeout(() => {
        this.pendientes.delete(id);
        reject(new Error('El WebView no respondió al depurador.'));
      }, 20000);
      this.pendientes.set(id, valor => { clearTimeout(limite); resolve(valor); });
      this.ws.send(JSON.stringify({
        id, method: 'Runtime.evaluate',
        params: { expression: expresion, returnByValue: true, awaitPromise: esperarPromesa }
      }));
    });
  }

  cerrar() { try { this.ws?.close(); } catch { /* ya cerrado */ } }
}

/**
 * Comprueba la instalación en la TV. Devuelve { ok, comprobaciones, capturas }.
 * No lanza si una comprobación falla: la registra, para que el informe sea completo.
 */
export async function verificarTv(ctx, { serial, packageId, carpeta }) {
  const comprobaciones = [];
  const capturas = [];
  const anotar = (nombre, ok, detalle) => comprobaciones.push({ nombre, ok, detalle });

  const foco = ctx.run(ctx.adb, ['-s', serial, 'shell', 'dumpsys', 'window'], { capture: true, acceptableCodes: [0, 1] });
  anotar('La aplicación está en primer plano', foco.includes(packageId),
    foco.includes(packageId) ? packageId : 'otra aplicación tiene el foco');

  const pid = ctx.run(ctx.adb, ['-s', serial, 'shell', 'pidof', packageId], { capture: true, acceptableCodes: [0, 1] }).trim();
  if (!pid) {
    anotar('El WebView responde', false, 'la aplicación no está en ejecución');
    return { ok: false, comprobaciones, capturas };
  }

  const local = await puertoLibre();
  ctx.run(ctx.adb, ['-s', serial, 'forward', `tcp:${local}`, `localabstract:webview_devtools_remote_${pid}`], { capture: true });
  const depurador = new Depurador();
  try {
    let paginas = [];
    for (let intento = 0; intento < 10 && !paginas.length; intento++) {
      try {
        const r = await fetch(`http://127.0.0.1:${local}/json`, { signal: AbortSignal.timeout(5000) });
        paginas = (await r.json()).filter(p => p.type === 'page' && p.webSocketDebuggerUrl);
      } catch { await esperar(1500); }
    }
    if (!paginas.length) {
      anotar('El WebView responde', false, 'el depurador no listó ninguna página');
      return { ok: false, comprobaciones, capturas };
    }
    depurador.url = paginas[0].webSocketDebuggerUrl;
    await depurador.abrir();
    anotar('El WebView responde', true, paginas[0].title || 'página abierta');

    const servidor = (await depurador.evaluar("localStorage.getItem('axion_apk_server_url') || ''")).valor;
    anotar('Servidor configurado', Boolean(servidor), servidor || 'sin servidor guardado');

    // El panel deja el último resumen en window.__axionUltimoResumen al recibir datos.
    let resumen = null;
    for (let intento = 0; intento < 12 && !resumen; intento++) {
      resumen = (await depurador.evaluar(`(function(){
        var r = window.__axionUltimoResumen;
        if (!r) return null;
        var l = (r.ultimaLectura && r.ultimaLectura.ts) || null;
        return JSON.stringify({ ultimaLectura: l });
      })()`)).valor;
      if (!resumen) await esperar(2500);
    }
    anotar('Llegan datos del servidor', Boolean(resumen),
      resumen ? `última lectura ${JSON.parse(resumen).ultimaLectura || 'sin marca de tiempo'}` : 'no llegó ningún resumen');

    // Se reenvía el latido con el identificador real de esta pantalla, el mismo que la
    // aplicación manda cada minuto, para no crear un registro falso en el servidor.
    const latido = (await depurador.evaluar(`(async function(){
      var id = localStorage.getItem('axion_tv_id');
      if (!id) return 'SIN-ID';
      try {
        var base = (localStorage.getItem('axion_apk_server_url') || '').replace(/\\/+$/, '') + '/api/v1';
        var r = await fetch(base + '/pantallas/latido', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': '1' },
          body: JSON.stringify({ id: id, version: 'tv:verify', modelo: navigator.userAgent.slice(0, 80) })
        });
        return 'HTTP ' + r.status + ' (pantalla ' + id + ')';
      } catch (e) { return 'FALLA: ' + e.message; }
    })()`, { esperarPromesa: true })).valor;
    anotar('El servidor acepta el latido', /HTTP 2\d\d/.test(String(latido)),
      latido === 'SIN-ID' ? 'la pantalla aún no tiene identificador asignado' : String(latido));

    const hayPestanas = (await depurador.evaluar("document.querySelectorAll('.dash-tab-btn').length")).valor;
    if (!hayPestanas) {
      anotar('Las tres vistas entran en pantalla', false, 'no se encontraron las pestañas del panel');
    } else {
      const rotando = (await depurador.evaluar(
        "(document.querySelector('.dash-autorotate-btn')||{getAttribute:function(){return null}}).getAttribute('aria-pressed')")).valor;

      for (let i = 0; i < Math.min(hayPestanas, VISTAS.length); i++) {
        await depurador.evaluar(`document.querySelectorAll('.dash-tab-btn')[${i}].click()`);
        await esperar(2200);
        const medida = (await depurador.evaluar(`(function(){
          var e = document.scrollingElement || document.documentElement;
          var boton = document.querySelectorAll('.dash-tab-btn')[${i}];
          return JSON.stringify({
            vertical: e.scrollHeight - e.clientHeight,
            horizontal: e.scrollWidth - e.clientWidth,
            etiqueta: (boton ? boton.textContent : '').trim(),
            activa: Boolean(boton && boton.classList.contains('activo')),
            panelVisible: document.querySelectorAll('.dash-tab-panel.activo').length
          });
        })()`)).valor;
        const m = JSON.parse(medida || '{}');
        const etiqueta = m.etiqueta || VISTAS[i] || `vista ${i + 1}`;
        if (!m.activa || m.panelVisible !== 1) {
          anotar(`Vista «${etiqueta}» se pudo abrir`, false,
            `la pestaña no quedó activa (paneles visibles: ${m.panelVisible})`);
          continue;
        }
        const cabe = (m.vertical ?? 99) <= 2 && (m.horizontal ?? 99) <= 2;
        anotar(`Vista «${etiqueta}» entra completa`, cabe,
          cabe ? 'sin desplazamiento' : `sobra ${m.vertical}px en alto y ${m.horizontal}px en ancho`);
        if (carpeta) {
          const archivo = capturarPantalla(ctx, serial, path.join(carpeta, `vista-${i + 1}.png`));
          if (archivo) capturas.push(archivo);
        }
      }

      // seleccionarPestana apaga la rotación automática; se restaura como estaba.
      if (rotando === 'true') {
        await depurador.evaluar("document.querySelector('.dash-autorotate-btn').click()");
        anotar('Rotación automática restaurada', true, 'quedó activa, como antes de comprobar');
      }
    }
  } finally {
    depurador.cerrar();
    ctx.run(ctx.adb, ['-s', serial, 'forward', '--remove', `tcp:${local}`], { capture: true, acceptableCodes: [0, 1] });
  }

  return { ok: comprobaciones.every(c => c.ok), comprobaciones, capturas };
}

export function imprimirInforme({ ok, comprobaciones, capturas }) {
  for (const c of comprobaciones) console.log(`  ${c.ok ? 'OK ' : 'NO '} ${c.nombre}${c.detalle ? ' — ' + c.detalle : ''}`);
  if (capturas.length) console.log(`  Capturas: ${capturas.join(', ')}`);
  console.log(ok ? 'Verificación completa: la TV quedó funcionando.' : 'Verificación con observaciones: revisa las líneas marcadas con NO.');
}
