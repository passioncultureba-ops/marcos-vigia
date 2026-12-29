// Una corrida de Marcos en GitHub: repasa, guarda y manda los avisos. Sin IA.
// El registro de GitHub es público: acá no se imprimen textos, nombres ni claves.
//
//   node correr.mjs repasar --libreta <libreta.json> --datos <carpeta pcba-web-datos>
//   node correr.mjs mandar
//
// Variables: MARCOS_PRUEBA (solo "no" publica de verdad; con cualquier otra cosa practica sobre una copia),
// MARCOS_BOT_TOKEN, MARCOS_CHATS_PRIVADOS (separados por coma), MARCOS_CHAT_GRUPO,
// PANEL_URL y PANEL_CLAVE_LECTURA (leer la planilla; si faltan, todo queda en «Solicitar»).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { repasar } from "./repaso.mjs";
import { repasarMuseos, aTexto } from "./museos.mjs";
import { leerPanel, aplicarPartidos, aplicarMuseos, anotarLectura, sinDestino } from "./panel.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
// El diseño de los mensajes es el de Chiqui: se usa su mismo archivo (solo se lee), así los dos salen iguales.
export function disenoDeChiqui(carpeta = process.env.CHIQUI_DIR || join(AQUI, "..", "chiqui")) {
  try { return createRequire(import.meta.url)(join(carpeta, "puente", "lib", "diseno.js")); } catch { return null; }
}

// El aviso en la escritura de Chiqui («> » es el recuadro).
export function armarMensaje(a, prueba) {
  const partes = [];
  if (prueba) partes.push("🧪 <b>Prueba</b> <sub>(No publiqué nada en la web)</sub>", "");
  partes.push(a.texto);
  if (a.copiar?.length) partes.push("", "> Tocá para copiar y pedíselo a Claude:", ...a.copiar.map((f) => `> <code>${f.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</code>`));
  return partes.join("\n");
}

export const sinDiseno = (t) => t.replace(/^> ?/gm, "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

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

// El pedido de ocultar que deja el Marcos que conversa: se cumple una sola vez.
export const pedidoNuevo = (pedido, estado, web) => (pedido?.ocultar && pedido.cuando !== estado.ultimoPedido
  && web.partidos.some((p) => p.id === pedido.ocultar && !p.oculto) ? pedido.ocultar : null);

// Los últimos 20 avisos que llegaron, sin números de chat: el Marcos que conversa los lee para seguir el hilo.
export const anotarEnviados = (antes, llegaron, ahora = new Date()) => [...(antes || []), ...llegaron.map((a) => ({ cuando: ahora.toISOString(), para: a.para, texto: sinDiseno(a.texto) }))].slice(-20);

async function porTelegram(chat, escrito) {
  const d = disenoDeChiqui();
  const api = async (metodo, cuerpo) => {
    try {
      const r = await fetch(`https://api.telegram.org/bot${process.env.MARCOS_BOT_TOKEN}/${metodo}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chat, ...cuerpo }), signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) console.log(`Telegram respondió ${r.status} a ${metodo}`);
      return r.ok;
    } catch { console.log("No se pudo hablar con Telegram"); return false; } // sin el detalle: la dirección lleva la clave
  };
  if (d && await api("sendRichMessage", { rich_message: { html: d.diseno(escrito) } })) return true;
  if (!d) console.log("No encontré el diseño de Chiqui: mando texto común");
  // Si no entra el diseño, el aviso llega igual en texto común.
  return api("sendMessage", { text: sinDiseno(escrito).slice(0, 4000), link_preview_options: { is_disabled: true } });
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
    const web = prueba ? leer(rPartidos, { partidos: [] }) : JSON.parse(readFileSync(rPartidos, "utf8"));
    const pedido = leer(join(AQUI, "pedidos.json"), null);
    const libreta = JSON.parse(readFileSync(opcion("libreta"), "utf8"));
    const r = await repasar({
      libreta,
      web, ocultar: pedidoNuevo(pedido, antes, web),
      estado: antes, norm: leer(join(AQUI, "normalizar.json"), {}), existe: existeEnWeb
    });
    // Precio y lugares salen de la planilla. Si no se puede leer, la web queda como estaba.
    const norm = leer(join(AQUI, "normalizar.json"), {});
    let filas = null, lectura = antes.panel || {}, motivosPanel = antes.sinPrecio || {}, sueltas = antes.sueltas || [];
    const avisosPanel = [];
    if (process.env.PANEL_URL && process.env.PANEL_CLAVE_LECTURA) {
      let motivo;
      try { filas = await leerPanel({ url: process.env.PANEL_URL, clave: process.env.PANEL_CLAVE_LECTURA }); }
      catch (e) { motivo = e.motivo || "sin_respuesta"; console.log("No pude leer la planilla: " + motivo); }
      const l = anotarLectura(lectura, motivo);
      lectura = l.lectura;
      avisosPanel.push(...l.avisos);
    }
    let webFinal = r.web;
    if (filas) {
      const a = aplicarPartidos({ partidos: r.web.partidos, filas, norm, estado: motivosPanel });
      motivosPanel = a.estado;
      avisosPanel.push(...a.avisos);
      if (JSON.stringify(a.partidos) !== JSON.stringify(r.web.partidos)) webFinal = { ...r.web, actualizado: new Date().toISOString().slice(0, 16) + "Z", partidos: a.partidos };
    }
    if (webFinal !== web) escribir(rPartidos, webFinal);
    // Los recorridos, con los partidos ya al día. En prueba se parte de una copia de los de la web.
    const rRecorridos = join(prueba ? base : opcion("datos"), "recorridos.json");
    const m = repasarMuseos({
      libreta, partidos: r.web.partidos, esperando: r.estado.esperando, estado: antes.museos || {},
      recorridos: leer(rRecorridos, leer(join(opcion("datos"), "recorridos.json"), { museos: [] }))
    });
    let recorridos = m.recorridos, cambioRecorridos = m.cambio;
    if (filas) {
      const a = aplicarMuseos({ museos: recorridos.museos, filas, libreta });
      avisosPanel.push(...a.avisos);
      if (JSON.stringify(a.museos) !== JSON.stringify(recorridos.museos)) {
        recorridos = { ...recorridos, actualizado: new Date().toISOString().slice(0, 16) + "Z", museos: a.museos };
        cambioRecorridos = true;
      }
    }
    if (filas) {
      const s = sinDestino({ filas, partidos: webFinal.partidos, museos: recorridos.museos, libreta, norm, antes: sueltas });
      sueltas = s.sueltas;
      avisosPanel.push(...s.avisos);
    }
    if (cambioRecorridos) {
      mkdirSync(dirname(rRecorridos), { recursive: true });
      writeFileSync(rRecorridos, aTexto(recorridos));
    }
    if (!prueba) writeFileSync(join(AQUI, "museos.json"), aTexto(recorridos));
    // Copia de lo publicado, para que el Marcos que conversa lo lea sin tener acceso a los datos de la web.
    if (!prueba) escribir(join(AQUI, "web.json"), webFinal);
    escribir(rEstado, { ...r.estado, ...(pedido?.cuando ? { ultimoPedido: pedido.cuando } : {}), pendientes: antes.pendientes || [], enviados: antes.enviados || [], museos: m.estado, panel: lectura, sinPrecio: motivosPanel, sueltas });
    const avisos = [...r.avisos, ...m.avisos, ...avisosPanel];
    escribir(rAvisos, avisos);
    console.log(`${prueba ? "Prueba" : "Real"}: ${webFinal.partidos.length} partidos, ${recorridos.museos.reduce((n, x) => n + (x.salidas?.length || 0), 0)} visitas, ${avisos.length} avisos.`);
  } else if (paso === "mandar") {
    const estado = leer(rEstado, {});
    const avisos = [...(estado.pendientes || []), ...leer(rAvisos, [])];
    estado.pendientes = await mandar(avisos, process.env, prueba, porTelegram);
    estado.enviados = anotarEnviados(estado.enviados, avisos.filter((a) => !estado.pendientes.includes(a)));
    escribir(rEstado, estado);
    console.log(`Mandados ${avisos.length - estado.pendientes.length} de ${avisos.length}.`);
  } else throw new Error("Paso desconocido: usar repasar o mandar");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // El mensaje de error puede traer datos de la libreta: solo se muestra el tipo.
  principal(process.argv.slice(2)).catch((e) => { console.log("Falló la corrida: " + e.name + " " + (e.code || "")); process.exit(1); });
}
