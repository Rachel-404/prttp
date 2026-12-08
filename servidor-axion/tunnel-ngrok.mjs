import ngrok from "@ngrok/ngrok";

const AUTHTOKEN = process.env.NGROK_AUTHTOKEN || "";
const DOMAIN = process.env.NGROK_DOMAIN || "arming-unvaried-renovate.ngrok-free.dev";
const ADDR = process.env.NGROK_ADDR || "http://127.0.0.1:8088";

if (!AUTHTOKEN) {
  console.error("[AXION-NGROK] Falta NGROK_AUTHTOKEN");
  process.exit(1);
}

const listener = await ngrok.forward({
  addr: ADDR,
  authtoken: AUTHTOKEN,
  domain: DOMAIN
});

console.log(`[AXION-NGROK] Túnel fijo activo en: ${listener.url()}`);

// Mantener el proceso vivo hasta recibir SIGTERM/SIGINT
const detener = async () => {
  try {
    await listener.close();
  } catch {
    // ignore
  }
  process.exit(0);
};
process.on("SIGTERM", detener);
process.on("SIGINT", detener);
setInterval(() => {}, 60000);
