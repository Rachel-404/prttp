import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { resolverTv, validarDireccion } from './tv-conexion.mjs';
import { verificarTv, imprimirInforme } from './tv-verificar.mjs';

const apkRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidRoot = path.join(apkRoot, 'android');
const output = path.join(apkRoot, 'dist-apk');
const configPath = path.join(apkRoot, '.tv.local.json');
const config = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
const args = process.argv.slice(2);
const windows = process.platform === 'win32';
const officialPackage = 'com.axion.hidroponia';
const replaceOfficial = args.includes('--official');
const packageId = replaceOfficial ? officialPackage : officialPackage + '.dev';

if (args.includes('--help')) {
  console.log('npm run tv:deploy -- [--device IP:PUERTO] [--check] [--official] [--sin-verificar] [--solo-verificar]');
  console.log('Compila e instala AXIÓN-IOT Desarrollo junto a la aplicación oficial.');
  console.log('--official: actualiza la oficial solo si coincide su firma; conserva sus datos.');
  console.log('--check: comprueba el entorno y la TV sin compilar ni instalar.');
  console.log('--sin-verificar: instala sin comprobar después servidor, latido y ajuste de las vistas.');
  console.log('--solo-verificar: solo comprueba la TV, sin compilar ni instalar.');
  console.log('Sin --device usa la dirección de .tv.local.json y, si no responde, busca la TV en la red.');
  process.exit(0);
}
const deviceFlag = args.indexOf('--device');
if (deviceFlag !== -1 && !args[deviceFlag + 1]) throw new Error('Falta la dirección después de --device.');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--device') { i++; continue; }
  if (!['--check', '--official', '--sin-verificar', '--solo-verificar'].includes(args[i])) throw new Error(`Opción desconocida: ${args[i]}`);
}
const soloVerificar = args.includes('--solo-verificar');
const verificar = !args.includes('--sin-verificar');
const carpetaVerificacion = path.join(apkRoot, 'dist-apk', 'verificacion-tv');

const env = { ...process.env, CI: 'true', VITE_API_BASE_URL: '/api/v1' };
const sdk = config.sdkRoot || env.ANDROID_HOME || env.ANDROID_SDK_ROOT ||
  (windows ? path.join(os.homedir(), 'AppData/Local/Android/Sdk') : path.join(os.homedir(), 'Android/Sdk'));
const javaHome = config.javaHome || env.JAVA_HOME;
if (javaHome) {
  env.JAVA_HOME = javaHome;
  const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path');
  const originalPath = pathKey ? env[pathKey] : '';
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key];
  env.PATH = path.join(javaHome, 'bin') + path.delimiter + originalPath;
}
env.ANDROID_HOME = sdk;
env.ANDROID_SDK_ROOT = sdk;
const java = javaHome ? path.join(javaHome, 'bin', windows ? 'java.exe' : 'java') : 'java';
const adb = config.adb || env.ADB || path.join(sdk, 'platform-tools', windows ? 'adb.exe' : 'adb');

function run(command, argv, { cwd = apkRoot, capture = false, acceptableCodes = [0] } = {}) {
  const r = spawnSync(command, argv, { cwd, env, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', maxBuffer: 8 * 1024 * 1024 });
  if (r.error) throw new Error(`No se pudo ejecutar ${path.basename(command)}: ${r.error.message}`);
  if (!acceptableCodes.includes(r.status)) throw new Error(`${path.basename(command)} terminó con código ${r.status}. ${capture ? (r.stderr || r.stdout || '').trim() : ''}`);
  return (r.stdout || '') + (capture ? r.stderr || '' : '');
}

function sdkTool(name) {
  const folder = path.join(sdk, 'build-tools');
  const versions = fs.existsSync(folder) ? fs.readdirSync(folder).filter(v => /^\d+\.\d+\.\d+$/.test(v)).sort((a,b) => b.localeCompare(a, undefined, { numeric:true })) : [];
  const file = versions.map(v => path.join(folder, v, name)).find(f => fs.existsSync(f));
  if (!file) throw new Error(`Falta ${name} en el SDK. Instala build-tools;34.0.0.`);
  return file;
}

function certificates(apkFile) {
  const jar = sdkTool(path.join('lib', 'apksigner.jar'));
  const text = run(java, ['-jar', jar, 'verify', '--print-certs', apkFile], { capture:true });
  const hashes = [...text.matchAll(/Signer #\d+ certificate SHA-256 digest:\s*([a-f0-9]+)/gi)].map(m => m[1].toLowerCase()).sort();
  if (!hashes.length) throw new Error(`No se pudo leer la firma de ${apkFile}.`);
  return hashes.join(',');
}

// La resolución vive en tv-conexion.mjs: prueba la dirección guardada, reabre el
// puerto 5555 y, si la IP cambió por DHCP, busca la TV en la red local.
function selectTv() {
  return resolverTv({ adb, run }, {
    apkRoot,
    config,
    direccion: deviceFlag === -1 ? undefined : validarDireccion(args[deviceFlag + 1])
  });
}

try {
  if (soloVerificar) {
    const tv = await selectTv();
    console.log(`Comprobando ${packageId} en ${tv}…`);
    const informe = await verificarTv({ adb, run }, { serial: tv, packageId, carpeta: carpetaVerificacion });
    imprimirInforme(informe);
    process.exit(informe.ok ? 0 : 1);
  }
  const javaVersion = run(java, ['-version'], { capture:true });
  if (!/version "17[.\"]/.test(javaVersion)) throw new Error('Este APK (Capacitor 6 / Gradle 8.2.1) necesita JDK 17. Configura javaHome en .tv.local.json; el backend sigue usando Java 21.');
  if (!fs.existsSync(path.join(sdk, 'platforms/android-34/android.jar'))) throw new Error('Falta Android SDK Platform 34 en ' + sdk);
  sdkTool(path.join('lib', 'apksigner.jar'));
  if (!fs.existsSync(path.join(apkRoot, 'node_modules/@capacitor/cli/bin/capacitor'))) throw new Error('Faltan dependencias del APK. Ejecuta npm ci en hidroponia.frontend/apk.');
  const serial = await selectTv();
  console.log(`TV seleccionada: ${serial}. JDK 17 y SDK 34 disponibles. Aplicación: ${packageId}.`);
  if (args.includes('--check')) process.exit(0);

  fs.mkdirSync(output, { recursive:true });
  // La configuración local solo afecta los procesos de este comando.
  fs.writeFileSync(path.join(androidRoot, 'local.properties'), 'sdk.dir=' + sdk.replaceAll('\\', '/') + '\n');
  const installedPackages = run(adb, ['-s', serial, 'shell', 'pm', 'list', 'packages', packageId], { capture:true }).split(/\r?\n/).map(l => l.trim());
  const installed = installedPackages.includes('package:' + packageId)
    ? run(adb, ['-s', serial, 'shell', 'pm', 'path', packageId], { capture:true }).split(/\r?\n/).find(l => l.startsWith('package:'))
    : null;
  let previousApk;
  if (installed) {
    previousApk = path.join(output, replaceOfficial ? 'tv-oficial-anterior.apk' : 'tv-desarrollo-anterior.apk');
    run(adb, ['-s', serial, 'pull', installed.slice(8).trim(), previousApk]);
  }
  console.log('[1/6] Compilando frontend y preparando recursos del APK…');
  run(process.execPath, [path.join(apkRoot, 'scripts/prepare-www.mjs')]);
  console.log('[2/6] Sincronizando Capacitor y configuración Android…');
  run(process.execPath, [path.join(apkRoot, 'node_modules/@capacitor/cli/bin/capacitor'), 'sync', 'android']);
  run(process.execPath, [path.join(apkRoot, 'scripts/configure-android.mjs')]);
  // Los iconos y splash ya están versionados. No requieren Bash ni ImageMagick para cada prueba.
  console.log('[3/6] Generando APK con Gradle y Java 17…');
  run(java, ['-classpath', path.join(androidRoot, 'gradle/wrapper/gradle-wrapper.jar'), 'org.gradle.wrapper.GradleWrapperMain', 'assembleDebug', ...(!replaceOfficial ? ['-PaxionTvDevelopment=true'] : []), '--no-daemon', '--console=plain'], { cwd:androidRoot });
  const built = path.join(androidRoot, 'app/build/outputs/apk/debug/app-debug.apk');
  const apkFile = path.join(output, replaceOfficial ? 'axion-iot-debug.apk' : 'axion-iot-tv-desarrollo.apk');
  if (!fs.existsSync(built)) throw new Error('Gradle no generó el APK esperado.');
  fs.copyFileSync(built, apkFile);

  console.log('[4/6] Comprobando paquete y firma antes de actualizar…');
  const badging = run(sdkTool(windows ? 'aapt.exe' : 'aapt'), ['dump', 'badging', apkFile], { capture:true });
  if (!badging.includes(`package: name='${packageId}'`)) throw new Error('El APK generado no corresponde a AXIÓN-IOT.');
  const signature = certificates(apkFile);
  if (previousApk && certificates(previousApk) !== signature) throw new Error(`La firma no coincide con la aplicación instalada. No se ha instalado ni borrado nada en la TV. Usa la misma debug.keystore de la compilación anterior. El APK generado está en ${apkFile}.`);
  console.log('[5/6] Actualizando y abriendo AXIÓN-IOT…');
  const installation = run(adb, ['-s', serial, 'install', '-r', apkFile], { capture:true });
  if (!/\bSuccess\b/.test(installation)) throw new Error('ADB no confirmó la instalación: ' + installation);
  run(adb, ['-s', serial, 'shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
  run(adb, ['-s', serial, 'shell', 'am', 'start', '-W', '-n', `${packageId}/${officialPackage}.MainActivity`]);
  console.log('Instalado conservando sus datos y abierto en la TV.');

  let informe = null;
  if (verificar) {
    console.log('[6/6] Comprobando servidor, latido y ajuste de las tres vistas…');
    informe = await verificarTv({ adb, run }, { serial, packageId, carpeta: carpetaVerificacion });
    imprimirInforme(informe);
    if (!informe.ok) process.exitCode = 1;
  } else {
    console.log('[6/6] Verificación omitida por --sin-verificar.');
  }

  const report = {
    device: serial, apk: apkFile, sha256Certificate: signature,
    installedAt: new Date().toISOString(), package: packageId,
    verificacion: informe ? { ok: informe.ok, comprobaciones: informe.comprobaciones, capturas: informe.capturas } : 'omitida'
  };
  fs.writeFileSync(path.join(output, 'ultima-instalacion-tv.json'), JSON.stringify(report, null, 2));
} catch (error) {
  console.error('\nTV: ' + error.message);
  process.exitCode = 1;
}
