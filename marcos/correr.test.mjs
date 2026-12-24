// Pruebas de la corrida y los mensajes, con datos inventados. No habla con Telegram.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armarMensaje, destinos, mandar } from "./correr.mjs";

const env = { MARCOS_CHATS_PRIVADOS: "1, 2", MARCOS_CHAT_GRUPO: "-9" };

test("la frase para copiar va marcada y el texto no rompe el formato", () => {
  const m = armarMensaje({ para: "privado", texto: "Falta <algo> & más", copiar: ["armá el escudo de Boca"] }, false);
  assert.equal(m, "Falta &lt;algo&gt; &amp; más\n<code>armá el escudo de Boca</code>");
});

test("en prueba lo dice en cada mensaje", () => {
  assert.match(armarMensaje({ para: "grupo", texto: "Publiqué X" }, true), /^🧪 Prueba: no publiqué nada/);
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
