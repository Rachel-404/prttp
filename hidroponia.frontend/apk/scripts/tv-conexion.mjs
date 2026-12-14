// Resolución de la dirección ADB de la TV, compartida por tv:deploy, tv:view y tv:verify.
//
// La TV toma su IP por DHCP y el puerto de «Depuración inalámbrica» cambia en cada
// reinicio, así que una dirección fija en .tv.local.json deja de servir sin aviso.
// Este módulo prueba lo conocido, busca la TV en la red cuando eso falla y deja
// abierto el puerto 5555, que sí es predecible, para la próxima vez.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const PUERTO_ESTABLE = 5555;

export function rutaConfig(apkRoot) {
  return path.join(apkRoot, '.tv.local.json');
}

export function cargarConfig(apkRoot) {
  const file = rutaConfig(apkRoot);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

export function guardarConfig(apkRoot, cambios) {
  const file = rutaConfig(apkRoot);
  const actual = cargarConfig(apkRoot);
  fs.writeFileSync(file, JSON.stringify({ ...actual, ...cambios }, null, 2) + '\n');
}

export function validarDireccion(valor) {
  if (!/^[a-zA-Z0-9._:-]+$/.test(valor)) throw new Error('Dirección o serie ADB inválida.');
  return valor;
}

function partes(direccion) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(direccion || '');
  return m ? { ip: m[1], puerto: Number(m[2]) } : null;
}

function normalizarMac(valor) {
  return String(valor || '').toLowerCase().replace(/[^0-9a-f]/g, '');
}

// Contexto mínimo: { adb, run }. run(cmd, argv, opciones) devuelve la salida.
function ejecutar(ctx, argv, { acceptableCodes = [0, 1] } = {}) {
  return ctx.run(ctx.adb, argv, { capture: true, acceptableCodes }).trim();
}

export function esTelevision(ctx, serial) {
  const feature = ejecutar(ctx, ['-s', serial, 'shell', 'pm', 'has-feature', 'android.software.leanback']);
  return feature === 'true';
}

function estado(ctx, serial) {
  return ejecutar(ctx, ['-s', serial, 'get-state']);
}

// Intenta dejar la dirección conectada y confirmada como Android TV.
// Antes de llamar a «adb connect» comprueba el puerto: adb tarda unos veinte
// segundos en rendirse ante una dirección muerta, y aquí se prueban varias.
export async function conectar(ctx, direccion) {
  if (!direccion) return false;
  const p = partes(direccion);
  if (p && !(await puertoAbierto(p.ip, p.puerto, 1200))) return false;
  if (direccion.includes(':')) ejecutar(ctx, ['connect', direccion]);
  if (estado(ctx, direccion) !== 'device') return false;
  return esTelevision(ctx, direccion);
}

// Sondeo TCP sin ICMP: la red institucional bloquea multidifusión y «adb mdns
// services» no devuelve nada, así que se prueba el puerto directamente.
function puertoAbierto(ip, puerto, msEspera) {
  return new Promise(resolve => {
    const socket = new net.Socket();
    let resuelto = false;
    const terminar = abierto => {
      if (resuelto) return;
      resuelto = true;
      socket.destroy();
      resolve(abierto);
    };
    socket.setTimeout(msEspera);
    socket.once('connect', () => terminar(true));
    socket.once('timeout', () => terminar(false));
    socket.once('error', () => terminar(false));
    socket.connect(puerto, ip);
  });
}

async function enLotes(valores, tamano, tarea) {
  const salida = [];
  for (let i = 0; i < valores.length; i += tamano) {
    salida.push(...await Promise.all(valores.slice(i, i + tamano).map(tarea)));
  }
  return salida;
}

// Solo se buscan equipos en redes LAN privadas. La dirección de Tailscale se
// prueba directamente; nunca se barre el rango de otros equipos del tailnet.
function esPrivada(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function redesLocales() {
  const redes = new Set();
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const dir of lista || []) {
      if (dir.family === 'IPv4' && !dir.internal && esPrivada(dir.address)) {
        redes.add(dir.address.split('.').slice(0, 3).join('.'));
      }
    }
  }
  return [...redes];
}

// Busca televisores por el puerto ADB estable, una red /24 por vez y parando en
// cuanto encuentra alguna, para no barrer redes de más.
async function buscarPorPuerto(ctx, bases, puerto) {
  for (const base of bases) {
    const candidatas = [];
    for (let h = 1; h < 255; h++) candidatas.push(`${base}.${h}`);
    const abiertos = (await enLotes(candidatas, 254, async ip =>
      (await puertoAbierto(ip, puerto, 900)) ? ip : null)).filter(Boolean);
    const televisores = [];
    for (const ip of abiertos) {
      if (await conectar(ctx, `${ip}:${puerto}`)) televisores.push(`${ip}:${puerto}`);
    }
    if (televisores.length) return televisores;
  }
  return [];
}

// Último recurso para ubicar la TV cuando su puerto ADB está cerrado: su MAC en la
// tabla ARP. Da la IP, no el puerto, que solo se lee en la pantalla de la TV.
function ipPorMac(mac) {
  const buscada = normalizarMac(mac);
  if (!buscada) return null;
  const comando = process.platform === 'win32' ? ['arp', ['-a']] : ['arp', ['-an']];
  const r = spawnSync(comando[0], comando[1], { encoding: 'utf8' });
  for (const linea of (r.stdout || '').split(/\r?\n/)) {
    const ip = /(\d{1,3}(?:\.\d{1,3}){3})/.exec(linea);
    const fisica = /([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}/.exec(linea);
    if (ip && fisica && normalizarMac(fisica[0]) === buscada) return ip[1];
  }
  return null;
}

// Reabre el puerto 5555 tras entrar por el puerto variable de depuración
// inalámbrica, para que la próxima reconexión no dependa de la pantalla de la TV.
const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

async function asegurarPuertoEstable(ctx, serial) {
  const p = partes(serial);
  if (!p || p.puerto === PUERTO_ESTABLE) return serial;
  const estable = `${p.ip}:${PUERTO_ESTABLE}`;
  ejecutar(ctx, ['-s', serial, 'tcpip', String(PUERTO_ESTABLE)], { acceptableCodes: [0, 1] });
  for (let intento = 0; intento < 6; intento++) {
    await esperar(1200); // adbd se reinicia al abrir el puerto
    if (await conectar(ctx, estable)) return estable;
  }
  return serial;
}

/**
 * Deja una Android TV conectada y devuelve su dirección ADB.
 * Una dirección explícita manda. Con tailscaleDevice se intenta primero esa TV
 * y después su dirección LAN guardada, sin descubrir ni elegir otra televisión.
 * Sin Tailscale conserva el descubrimiento local.
 */
export async function resolverTv(ctx, { apkRoot, config = {}, direccion, guardar = true, silencioso = false } = {}) {
  const avisar = texto => { if (!silencioso) console.log(texto); };
  const intentos = [];
  const agregar = valor => { if (valor && !intentos.includes(valor)) intentos.push(valor); };
  const remota = config.tailscaleDevice && validarDireccion(config.tailscaleDevice);
  const recordar = serial => {
    if (!guardar || !apkRoot) return;
    const esRemota = remota && (serial === remota ||
      (partes(serial) && partes(remota) && partes(serial).ip === partes(remota).ip));
    const campo = esRemota ? 'tailscaleDevice' : 'device';
    if (serial !== config[campo]) guardarConfig(apkRoot, { [campo]: serial });
  };

  // Una dirección explícita manda: si no responde, se avisa en vez de usar otra TV.
  if (direccion) {
    agregar(validarDireccion(direccion));
  } else {
    agregar(remota);
    agregar(config.device && validarDireccion(config.device));
    const previa = partes(config.device);
    if (previa && previa.puerto !== PUERTO_ESTABLE) agregar(`${previa.ip}:${PUERTO_ESTABLE}`);
  }
  const guardada = partes(config.device);

  for (const candidata of intentos) {
    if (await conectar(ctx, candidata)) {
      const final = await asegurarPuertoEstable(ctx, candidata);
      recordar(final);
      if (remota && !direccion) avisar(candidata === remota
        ? `TV conectada por Tailscale en ${final}.`
        : `Tailscale no responde; usando la dirección LAN conocida ${final}.`);
      if (final !== candidata) avisar(`TV reconectada en el puerto estable ${final}.`);
      return final;
    }
  }

  if (direccion) throw new Error(`No se pudo conectar con la TV en ${direccion}. No se eligió otra en su lugar.`);
  if (remota) throw new Error(
    `No se pudo conectar con la TV por Tailscale (${remota}) ni por su dirección LAN guardada.\n` +
    'Comprueba que Tailscale esté conectado en ambos equipos y que la política permita TCP al puerto ADB.\n' +
    'Si la TV se reinició, puede ser necesario reabrir ADB 5555 desde la red de la TV.\n' +
    'No se buscó otra televisión. Para indicar una dirección nueva usa --device IP:PUERTO.'
  );

  // Televisores ya presentes en «adb devices», por ejemplo tras conectar por USB.
  const conectados = ctx.run(ctx.adb, ['devices'], { capture: true })
    .split(/\r?\n/).filter(l => /\tdevice$/.test(l)).map(l => l.split('\t')[0]);
  const televisores = conectados.filter(s => esTelevision(ctx, s));
  if (televisores.length === 1) {
    const final = await asegurarPuertoEstable(ctx, televisores[0]);
    if (guardar && apkRoot && final !== config.device) guardarConfig(apkRoot, { device: final });
    return final;
  }
  if (televisores.length > 1) {
    throw new Error(`Hay varias Android TV conectadas (${televisores.join(', ')}). Indica cuál con --device IP:PUERTO.`);
  }

  // Búsqueda en la red: la IP pudo cambiar por DHCP.
  // Primero la tabla ARP, que suele conservar la TV y responde al instante.
  const ipArp = ipPorMac(config.mac);
  if (ipArp && await conectar(ctx, `${ipArp}:${PUERTO_ESTABLE}`)) {
    const final = `${ipArp}:${PUERTO_ESTABLE}`;
    avisar(`TV localizada por su MAC en ${final}.`);
    if (guardar && apkRoot) guardarConfig(apkRoot, { device: final });
    return final;
  }

  avisar('La dirección guardada no responde. Buscando la TV en la red local…');
  const bases = [...new Set([
    ...(guardada && esPrivada(guardada.ip) ? [guardada.ip.split('.').slice(0, 3).join('.')] : []),
    ...(config.red && esPrivada(String(config.red)) ? [String(config.red).split('.').slice(0, 3).join('.')] : []),
    ...redesLocales()
  ])];
  const encontradas = await buscarPorPuerto(ctx, bases, PUERTO_ESTABLE);
  if (encontradas.length === 1) {
    avisar(`TV encontrada en ${encontradas[0]}.`);
    if (guardar && apkRoot) guardarConfig(apkRoot, { device: encontradas[0] });
    return encontradas[0];
  }
  if (encontradas.length > 1) {
    throw new Error(`Se encontraron varias Android TV (${encontradas.join(', ')}). Indica cuál con --device IP:PUERTO.`);
  }

  const ip = ipPorMac(config.mac);
  if (ip) {
    throw new Error(
      `La TV está en ${ip}, pero su puerto ADB está cerrado. Eso ocurre después de reiniciarla.\n` +
      'En la TV: Ajustes → Sistema → Opciones de desarrollador → Depuración inalámbrica, y lee ahí la\n' +
      `dirección principal con su puerto. Luego ejecuta una sola vez:\n` +
      `  node hidroponia.frontend/apk/scripts/deploy-tv.mjs --device ${ip}:PUERTO --check\n` +
      'Ese comando reabre el puerto 5555 y guarda la dirección; las siguientes veces ya no hará falta.'
    );
  }
  throw new Error(
    'No se encontró ninguna Android TV. Comprueba que esté encendida, en la misma red que esta\n' +
    'computadora y con la depuración habilitada. Si conoces su dirección, pásala con --device IP:PUERTO.\n' +
    'Para que la búsqueda automática pueda ubicarla, anota su MAC en mac dentro de .tv.local.json.'
  );
}
