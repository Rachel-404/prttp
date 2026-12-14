// Abre la pantalla de la TV en una ventana de la computadora, con teclado y mouse.
// Resuelve la dirección de la TV con tv-conexion.mjs, así que sigue funcionando
// aunque su IP haya cambiado por DHCP o se haya reiniciado.
//
//   npm --prefix hidroponia.frontend/apk run tv:view
//   node hidroponia.frontend/apk/scripts/tv-scrcpy.mjs --device IP:PUERTO
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { cargarConfig, resolverTv, validarDireccion } from './tv-conexion.mjs';

const apkRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';
const args = process.argv.slice(2);
const TITULO = 'AXION-IOT - TV TCL';

if (args.includes('--help')) {
  console.log('npm run tv:view -- [--device IP:PUERTO] [--aviso]');
  console.log('Abre la pantalla de la TV con scrcpy. Flechas y Enter navegan; clic derecho vuelve atrás.');
  console.log('--aviso: muestra los errores en una ventana, para el acceso directo del escritorio.');
  process.exit(0);
}
const flagDevice = args.indexOf('--device');
if (flagDevice !== -1 && !args[flagDevice + 1]) throw new Error('Falta la dirección después de --device.');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--device') { i++; continue; }
  if (!['--help', '--aviso'].includes(args[i])) throw new Error(`Opción desconocida: ${args[i]}`);
}
const avisoGrafico = args.includes('--aviso');

// Desde un acceso directo la consola desaparece al terminar, así que el error se
// muestra en una ventana, como hacía el lanzador anterior.
function mostrarAviso(mensaje) {
  if (!avisoGrafico || !windows) return;
  spawnSync('powershell.exe', ['-NoProfile', '-Command',
    'Add-Type -AssemblyName PresentationFramework; ' +
    '[System.Windows.MessageBox]::Show($env:AXION_MENSAJE, "AXIÓN-IOT - Conexión TV") | Out-Null'
  ], { env: { ...process.env, AXION_MENSAJE: mensaje } });
}

const config = cargarConfig(apkRoot);
const env = { ...process.env };
const sdk = config.sdkRoot || env.ANDROID_HOME || env.ANDROID_SDK_ROOT ||
  (windows ? path.join(os.homedir(), 'AppData/Local/Android/Sdk') : path.join(os.homedir(), 'Android/Sdk'));
const adb = config.adb || env.ADB || path.join(sdk, 'platform-tools', windows ? 'adb.exe' : 'adb');
env.ADB = adb; // scrcpy debe usar el mismo adb que el resto del flujo

function run(command, argv, { capture = false, acceptableCodes = [0] } = {}) {
  const r = spawnSync(command, argv, { env, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', maxBuffer: 8 * 1024 * 1024 });
  if (r.error) throw new Error(`No se pudo ejecutar ${path.basename(command)}: ${r.error.message}`);
  if (!acceptableCodes.includes(r.status)) throw new Error(`${path.basename(command)} terminó con código ${r.status}. ${capture ? (r.stderr || r.stdout || '').trim() : ''}`);
  return (r.stdout || '') + (capture ? r.stderr || '' : '');
}

function buscarScrcpy() {
  const candidatos = [config.scrcpy, env.SCRCPY].filter(Boolean);
  const carpeta = path.join(os.homedir(), '.codex/tools/scrcpy');
  if (fs.existsSync(carpeta)) {
    for (const hijo of fs.readdirSync(carpeta)) {
      candidatos.push(path.join(carpeta, hijo, windows ? 'scrcpy.exe' : 'scrcpy'));
    }
  }
  const encontrado = candidatos.find(c => c && fs.existsSync(c));
  if (encontrado) return encontrado;
  // Último recurso: que esté en el PATH.
  const prueba = spawnSync(windows ? 'scrcpy.exe' : 'scrcpy', ['--version'], { encoding: 'utf8' });
  if (!prueba.error) return windows ? 'scrcpy.exe' : 'scrcpy';
  throw new Error(
    'No se encontró scrcpy. Instálalo desde https://github.com/Genymobile/scrcpy/releases y\n' +
    'anota la ruta de su ejecutable en scrcpy dentro de .tv.local.json.'
  );
}

function yaAbierto() {
  const r = windows
    ? spawnSync('tasklist', ['/FI', 'IMAGENAME eq scrcpy.exe', '/NH'], { encoding: 'utf8' })
    : spawnSync('pgrep', ['-x', 'scrcpy'], { encoding: 'utf8' });
  return /scrcpy/i.test(r.stdout || '');
}

try {
  if (yaAbierto()) {
    console.log('scrcpy ya está abierto con la TV. Busca la ventana «' + TITULO + '».');
    process.exit(0);
  }
  const scrcpy = buscarScrcpy();
  const serial = await resolverTv({ adb, run }, {
    apkRoot,
    config,
    direccion: flagDevice === -1 ? undefined : validarDireccion(args[flagDevice + 1])
  });
  console.log(`Abriendo la TV ${serial} con ${path.basename(scrcpy)}…`);

  const opciones = [
    '--serial', serial,
    '--no-audio',
    '--max-size=1280',
    '--max-fps=30',
    '--video-bit-rate=4M',
    '--keyboard=sdk',
    '--mouse=sdk',
    '--window-title', TITULO,
    '--window-width=1100'
  ];
  const proceso = spawn(scrcpy, opciones, { env, cwd: path.dirname(scrcpy), detached: true, stdio: 'ignore' });
  proceso.unref();
  console.log('Listo. Flechas y Enter navegan, clic izquierdo selecciona, clic derecho vuelve atrás, Alt+F pantalla completa.');
  console.log('Al cerrar la ventana, la aplicación sigue funcionando en la TV.');
} catch (error) {
  console.error('\nTV: ' + error.message);
  mostrarAviso(error.message);
  process.exitCode = 1;
}
