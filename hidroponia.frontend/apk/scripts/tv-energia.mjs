// Enciende o apaga la pantalla de la TV sin ir hasta ella.
//
//   npm --prefix hidroponia.frontend/apk run tv:wake    # encender la pantalla
//   npm --prefix hidroponia.frontend/apk run tv:sleep   # apagarla (reposo)
//   node hidroponia.frontend/apk/scripts/tv-energia.mjs --estado
//
// AVISO, comprobado el 14 de diciembre de 2026: una vez dormida, esta TCL deja de
// aceptar conexiones ADB nuevas, por Tailscale y por LAN. Solo sobrevive la sesión
// que ya estuviera abierta. Es decir, --apagar es un viaje de ida: hay que
// despertarla en persona o con el control por infrarrojos. Por eso exige
// --confirmar y no conviene programarlo sin alguien que pueda encenderla.
//
// --encender sí es útil para sacarla del salvapantallas («Dreaming»), que es el
// estado habitual y en el que la TV sigue respondiendo.
//
// Usa el mismo resolutor que el resto de comandos, así que sirve por Tailscale
// desde fuera o por LAN, sin direcciones escritas a mano.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { cargarConfig, resolverTv, validarDireccion } from './tv-conexion.mjs';

const apkRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';
const args = process.argv.slice(2);

if (args.includes('--help')) {
  console.log('node scripts/tv-energia.mjs [--encender | --apagar | --estado] [--device IP:PUERTO]');
  console.log('--encender: despierta la pantalla.  --apagar: la pone en reposo.');
  console.log('--estado: solo informa, sin cambiar nada.');
  process.exit(0);
}
const flagDevice = args.indexOf('--device');
if (flagDevice !== -1 && !args[flagDevice + 1]) throw new Error('Falta la dirección después de --device.');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--device') { i++; continue; }
  if (!['--help', '--encender', '--apagar', '--estado', '--confirmar'].includes(args[i])) {
    throw new Error(`Opción desconocida: ${args[i]}`);
  }
}
const acciones = ['--encender', '--apagar', '--estado'].filter(a => args.includes(a));
if (acciones.length > 1) throw new Error('Indica una sola acción.');
const accion = acciones[0] || '--estado';

// Dormirla la deja sin ADB, así que se avisa antes incluso de intentar conectar.
if (accion === '--apagar' && !args.includes('--confirmar')) {
  console.error('Dormir la pantalla deja la TV sin ADB: no acepta conexiones nuevas ni por');
  console.error('Tailscale ni por LAN, así que después hay que encenderla en persona o con');
  console.error('el control por infrarrojos. Si aun así quieres hacerlo, añade --confirmar.');
  process.exit(1);
}

const config = cargarConfig(apkRoot);
const env = { ...process.env };
const sdk = config.sdkRoot || env.ANDROID_HOME || env.ANDROID_SDK_ROOT ||
  (windows ? path.join(os.homedir(), 'AppData/Local/Android/Sdk') : path.join(os.homedir(), 'Android/Sdk'));
const adb = config.adb || env.ADB || path.join(sdk, 'platform-tools', windows ? 'adb.exe' : 'adb');

function run(command, argv, { capture = false, acceptableCodes = [0] } = {}) {
  const r = spawnSync(command, argv, { env, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', maxBuffer: 8 * 1024 * 1024 });
  if (r.error) throw new Error(`No se pudo ejecutar ${path.basename(command)}: ${r.error.message}`);
  if (!acceptableCodes.includes(r.status)) throw new Error(`${path.basename(command)} terminó con código ${r.status}. ${capture ? (r.stderr || r.stdout || '').trim() : ''}`);
  return (r.stdout || '') + (capture ? r.stderr || '' : '');
}

function estadoPantalla(serial) {
  const energia = run(adb, ['-s', serial, 'shell', 'dumpsys power'], { capture: true, acceptableCodes: [0, 1] });
  const vigilia = /mWakefulness=(\w+)/.exec(energia);
  return vigilia ? vigilia[1] : 'desconocido';
}

const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
  const serial = await resolverTv({ adb, run }, {
    apkRoot,
    config,
    direccion: flagDevice === -1 ? undefined : validarDireccion(args[flagDevice + 1])
  });

  const antes = estadoPantalla(serial);
  if (accion === '--estado') {
    console.log(`TV ${serial}: ${antes}.`);
    process.exit(0);
  }

  const encender = accion === '--encender';
  // SLEEP y WAKEUP en vez de POWER: POWER alterna y en algunos televisores abre
  // el menú de apagado en lugar de dormir la pantalla.
  run(adb, ['-s', serial, 'shell', 'input', 'keyevent', encender ? 'KEYCODE_WAKEUP' : 'KEYCODE_SLEEP'], { capture: true });
  await esperar(4000);
  let despues;
  try {
    despues = estadoPantalla(serial);
  } catch {
    // Al dormirse deja de responder; no poder leer el estado es lo esperado.
    despues = encender ? 'sin respuesta' : 'Asleep';
  }

  const esperado = encender ? 'Awake' : 'Asleep';
  // «Dreaming» es el salvapantallas: la pantalla sigue encendida.
  const logrado = encender ? ['Awake', 'Dreaming'].includes(despues) : despues === 'Asleep';
  console.log(`TV ${serial}: ${antes} → ${despues}${logrado ? '' : ` (se esperaba ${esperado})`}`);
  if (!logrado) {
    console.error('La pantalla no quedó en el estado pedido. Reintenta o comprueba la TV.');
    process.exitCode = 1;
  }
} catch (error) {
  console.error('\nTV: ' + error.message);
  process.exitCode = 1;
}
