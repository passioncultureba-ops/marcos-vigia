// Una corrida de Marcos en GitHub: repasa, guarda y manda los avisos. Sin IA.
// El registro de GitHub es público: acá no se imprimen textos, nombres ni claves.
//
//   node correr.mjs repasar --libreta <libreta.json> --datos <carpeta pcba-web-datos>
//   node correr.mjs mandar
//
// Variables: MARCOS_PRUEBA (solo "no" publica de verdad; con cualquier otra cosa practica sobre una copia),
// MARCOS_BOT_TOKEN, MARCOS_CHATS_PRIVADOS (separados por coma), MARCOS_CHAT_GRUPO.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { repasar } from "./repaso.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const escapar = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function armarMensaje(a, prueba) {
  const partes = [];
  if (prueba) partes.push("🧪 Prueba: no publiqué nada en la web.");
  if (a.para === "christian") partes.push("<b>Christian</b>");
  partes.push(escapar(a.texto));
  for (const frase of a.copiar || []) partes.push(`<code>${escapar(frase)}</code>`); // en Telegram se copia con un toque
  return partes.join("\n");
}

export const destinos = (para, env) => (para === "privado"
  ? String(env.MARCOS_CHATS_PRIVADOS || "").split(",")
  : [env.MARCOS_CHAT_GRUPO || ""]).map((s) => s.trim()).filter(Boolean);

// Devuelve los avisos que no le llegaron a nadie, para probar de nuevo en la próxima corrida.
export async function mandar(avisos, env, prueba, enviar) {
  const pendientes = [];
  for (const a of avisos) {
    let llego = false;
    for (const chat of destinos(a.para, env)) if (await enviar(chat, armarMensaje(a, prueba))) llego = true;
    if (!llego) pendientes.push(a);
  }
  return pendientes;
}

async function porTelegram(chat, text) {
  for (let intento = 0; intento < 2; intento++) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${process.env.MARCOS_BOT_TOKEN}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10000)
      });
      if (r.ok) return true;
      console.log("Telegram respondió " + r.status);
    } catch { console.log("No se pudo hablar con Telegram"); } // sin el detalle: la dirección lleva la clave
  }
  return false;
}

const leer = (ruta, si) => (existsSync(ruta) ? JSON.parse(readFileSync(ruta, "utf8")) : si);
const escribir = (ruta, obj) => { mkdirSync(dirname(ruta), { recursive: true }); writeFileSync(ruta, JSON.stringify(obj, null, 2) + "\n"); };
const existeEnWeb = async (ruta) => {
  const r = await fetch("https://passioncultureba.com" + ruta, { method: "HEAD", signal: AbortSignal.timeout(8000) });
  return r.ok && String(r.headers.get("content-type") || "").startsWith("image/");
};

async function principal([paso, ...resto]) {
  const prueba = process.env.MARCOS_PRUEBA !== "no";
  const base = prueba ? join(AQUI, "prueba") : AQUI;
  const rEstado = join(base, "estado.json");
  const rAvisos = join(process.env.RUNNER_TEMP || tmpdir(), "marcos-avisos.json");
  const opcion = (n) => { const i = resto.indexOf("--" + n); if (i < 0 || !resto[i + 1]) throw new Error("Falta --" + n); return resto[i + 1]; };

  if (paso === "repasar") {
    // En prueba no se toca la web: se trabaja sobre una copia propia.
    const rPartidos = join(prueba ? base : opcion("datos"), "partidos.json");
    const antes = leer(rEstado, {});
    const r = await repasar({
      libreta: JSON.parse(readFileSync(opcion("libreta"), "utf8")),
      web: prueba ? leer(rPartidos, { partidos: [] }) : JSON.parse(readFileSync(rPartidos, "utf8")),
      estado: antes, norm: leer(join(AQUI, "normalizar.json"), {}), existe: existeEnWeb
    });
    if (r.cambio) escribir(rPartidos, r.web);
    escribir(rEstado, { ...r.estado, pendientes: antes.pendientes || [] });
    escribir(rAvisos, r.avisos);
    console.log(`${prueba ? "Prueba" : "Real"}: ${r.web.partidos.length} partidos, ${r.avisos.length} avisos.`);
  } else if (paso === "mandar") {
    const estado = leer(rEstado, {});
    const avisos = [...(estado.pendientes || []), ...leer(rAvisos, [])];
    estado.pendientes = await mandar(avisos, process.env, prueba, porTelegram);
    escribir(rEstado, estado);
    console.log(`Mandados ${avisos.length - estado.pendientes.length} de ${avisos.length}.`);
  } else throw new Error("Paso desconocido: usar repasar o mandar");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // El mensaje de error puede traer datos de la libreta: solo se muestra el tipo.
  principal(process.argv.slice(2)).catch((e) => { console.log("Falló la corrida: " + e.name + " " + (e.code || "")); process.exit(1); });
}
