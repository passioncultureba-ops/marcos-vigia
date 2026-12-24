// Pruebas de la corrida y los mensajes, con datos inventados. No habla con Telegram.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armarMensaje, destinos, mandar, sinDiseno, disenoDeChiqui, pedidoNuevo, anotarEnviados } from "./correr.mjs";

const env = { MARCOS_CHATS_PRIVADOS: "1, 2", MARCOS_CHAT_GRUPO: "-9" };

test("la frase para copiar va en el recuadro y se copia con un toque", () => {
  const m = armarMensaje({ para: "privado", texto: "🔎 <b>No publiqué A - B</b>\n> Falta el escudo", copiar: ["armá el escudo de Boca"] }, false);
  assert.match(m, /^🔎 <b>No publiqué A - B<\/b>\n> Falta el escudo/);
  assert.match(m, /> <code>armá el escudo de Boca<\/code>$/);
});

test("en prueba lo dice en cada mensaje", () => {
  assert.match(armarMensaje({ para: "grupo", texto: "Publiqué X" }, true), /^🧪 <b>Prueba<\/b>/);
});

test("sin el diseño, el mensaje queda legible", () => {
  assert.equal(sinDiseno("✅ <b>Publiqué A - B</b>\n> <b>Dom 31/1</b> &amp; más"), "✅ Publiqué A - B\nDom 31/1 & más");
});

test("con el diseño de Chiqui: título y recuadro", { skip: !disenoDeChiqui() && "no está la carpeta de Chiqui" }, () => {
  const html = disenoDeChiqui().diseno(armarMensaje({ para: "grupo", texto: "✅ <b>Publiqué A - B</b>\n> <b>Dom 31/1</b>" }, false));
  assert.match(html, /^<p>✅ <b>Publiqué A - B<\/b><\/p><blockquote><b>Dom 31\/1<\/b><\/blockquote>$/);
});

test("un pedido de ocultar se cumple una sola vez", () => {
  const web = { partidos: [{ id: "a" }, { id: "b", oculto: true }] };
  assert.equal(pedidoNuevo({ ocultar: "a", cuando: "1" }, {}, web), "a");
  assert.equal(pedidoNuevo({ ocultar: "a", cuando: "1" }, { ultimoPedido: "1" }, web), null);
  assert.equal(pedidoNuevo({ ocultar: "b", cuando: "2" }, {}, web), null);
  assert.equal(pedidoNuevo(null, {}, web), null);
});

test("recuerda los últimos avisos que llegaron", () => {
  const r = anotarEnviados(Array(20).fill({ texto: "viejo" }), [{ para: "privado", texto: "🚫 <b>Oculté X</b>" }]);
  assert.equal(r.length, 20);
  assert.equal(r.at(-1).texto, "🚫 Oculté X");
});

test("a quién va cada aviso", () => {
  assert.deepEqual(destinos("privado", env), ["1", "2"]);
  assert.deepEqual(destinos("grupo", env), ["-9"]);
  assert.deepEqual(destinos("christian", env), ["-9"]);
});

test("si uno de los dos privados falla, no se repite; si fallan todos, queda pendiente", async () => {
  const aviso = { para: "privado", texto: "x" };
  assert.deepEqual(await mandar([aviso], env, false, async (chat) => chat === "1"), []);
  assert.deepEqual(await mandar([aviso], env, false, async () => false), [aviso]);
});
