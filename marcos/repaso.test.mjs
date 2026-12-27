// Pruebas del repaso con datos inventados. Correr: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { repasar } from "./repaso.mjs";

const norm = JSON.parse(readFileSync(new URL("./normalizar.json", import.meta.url), "utf8"));
const siempre = async () => true;
const AHORA = new Date("2027-01-10T15:00:00Z");
const chiqui = (extra = {}) => ({
  id: "river-boca", local: "River", visitante: "Boca Juniors", fecha: "2027-01-19", hora: "19:00", finde: null,
  estadio: "Estadio Monumental", ciudad: "Buenos Aires", estadio_club: "River Plate", estado: "confirmado",
  autorizado: { cuando: "2027-01-01" }, descartado: null, ...extra
});
const correr = (partidos, web = [], estado = {}, mas = {}) =>
  repasar({ libreta: { partidos }, web: { partidos: web }, estado, norm, existe: siempre, ahora: AHORA, ...mas });
const publicado = async () => (await correr([chiqui()])).web.partidos;
const textos = (r, para) => r.avisos.filter((a) => a.para === para).map((a) => a.texto).join(" | ");

test("publica un partido con OK, en Solicitar, y avisa", async () => {
  const r = await correr([chiqui()]);
  const [p] = r.web.partidos;
  assert.equal(p.home, "River Plate");
  assert.equal(p.confirmed, true);
  assert.equal(p.exactTime, "19:00");
  assert.equal(p.club_estadio, "River Plate");
  assert.deepEqual(p.avail[0], { seats: 0, popular: 0 });
  assert.match(textos(r, "grupo"), /Publiqué River Plate - Boca Juniors/);
  assert.match(textos(r, "christian"), /precio y stock/);
});

test("sin OK no publica", async () => {
  const r = await correr([chiqui({ autorizado: null })]);
  assert.equal(r.web.partidos.length, 0);
  assert.equal(r.avisos.length, 0);
});

test("correr dos veces no repite avisos ni cambia nada", async () => {
  const web = await publicado();
  const r = await correr([chiqui()], web);
  assert.equal(r.cambio, false);
  assert.equal(r.avisos.length, 0);
});

test("tentativo", async () => {
  const [p] = (await correr([chiqui({ estado: "tentativo" })])).web.partidos;
  assert.equal(p.confirmed, false);
  assert.equal(p.exactTime, "19:00");
});

test("solo fin de semana: viernes a lunes", async () => {
  const [p] = (await correr([chiqui({ fecha: null, hora: null, estadio: null, estado: "a_programar", finde: "2027-01-24" })])).web.partidos;
  assert.equal(p.desde, "2027-01-22");
  assert.equal(p.hasta, "2027-01-25");
  assert.equal(p.iso, "2027-01-25");
  assert.equal(p.exactDate, undefined);
});

test("sin ninguna fecha no se publica y avisa una sola vez", async () => {
  const sinFecha = chiqui({ fecha: null, hora: null, estado: "a_programar" });
  const r = await correr([sinFecha]);
  assert.equal(r.web.partidos.length, 0);
  assert.match(textos(r, "privado"), /sin ninguna fecha/);
  assert.equal((await correr([sinFecha], [], r.estado)).avisos.length, 0);
});

test("falta una imagen: no publica; cuando aparece, publica", async () => {
  const existe = async (ruta) => !ruta.startsWith("/estadios/");
  const r = await correr([chiqui()], [], {}, { existe });
  assert.equal(r.web.partidos.length, 0);
  assert.match(textos(r, "privado"), /estadio-monumental-river-plate\.webp/);
  assert.equal((await correr([chiqui()], [], r.estado)).web.partidos.length, 1);
});

test("estadio sin dueño usa la ciudad y saca el paréntesis", async () => {
  const [p] = (await correr([chiqui({ estadio: "Estadio Malvinas Argentinas (X)", ciudad: "Mendoza", estadio_club: null })])).web.partidos;
  assert.equal(p.stadium, "Estadio Malvinas Argentinas");
  assert.equal(p.club_estadio, "Mendoza");
});

test("dueño sin saber: no publica", async () => {
  const r = await correr([chiqui({ estadio_club: "?" })]);
  assert.equal(r.web.partidos.length, 0);
  assert.match(textos(r, "privado"), /de qué club es/);
});

test("cambio de hora: actualiza y avisa antes y ahora, sin perder precio", async () => {
  const web = await publicado();
  web[0].avail[0] = { seats: 4, popular: 0 };
  const r = await correr([chiqui({ hora: "21:00" })], web);
  assert.equal(r.web.partidos[0].exactTime, "21:00");
  assert.equal(r.web.partidos[0].avail[0].seats, 4);
  assert.match(textos(r, "grupo"), /Antes: .*19:00.*\n> Ahora: .*21:00/);
});

test("a Christian le avisa si cambia el día, la hora o la cancha, y no por otra cosa", async () => {
  const web = await publicado();
  for (const extra of [{ fecha: "2027-01-26" }, { hora: "21:00" }, { estado: "tentativo" }, { estadio: "Estadio Kempes" }]) {
    const r = await correr([chiqui(extra)], structuredClone(web));
    assert.match(textos(r, "christian"), /Christian, cambió River Plate - Boca Juniors<\/b>\n> Antes: .*\n> Ahora: /);
  }
  const otro = await correr([chiqui({ visitante: "Racing" })], structuredClone(web));
  assert.match(textos(otro, "grupo"), /Actualicé/);
  assert.equal(textos(otro, "christian"), "");
});

test("suspendido: oculta sin borrar; si se reprograma, vuelve", async () => {
  const s = await correr([chiqui({ estado: "suspendido" })], await publicado());
  assert.equal(s.web.partidos[0].oculto, true);
  assert.match(textos(s, "christian"), /stock en 0/);
  const v = await correr([chiqui({ fecha: "2027-01-26" })], s.web.partidos, s.estado);
  assert.equal(v.web.partidos[0].oculto, undefined);
  assert.match(textos(v, "grupo"), /Vuelve a verse/);
});

test("un suspendido no se borra porque pasó la fecha", async () => {
  const s = await correr([chiqui({ estado: "suspendido" })], await publicado());
  const r = await correr([chiqui({ estado: "suspendido" })], s.web.partidos, s.estado, { ahora: new Date("2027-02-01T15:00:00Z") });
  assert.equal(r.web.partidos.length, 1);
});

test("desaparece de la libreta sin jugarse: oculta y pregunta, sean 1 o 2", async () => {
  const web = (await correr([chiqui(), chiqui({ id: "otro", local: "Racing", visitante: "Lanús" })])).web.partidos;
  const r = await correr([], web);
  assert.equal(r.web.partidos.filter((p) => p.oculto).length, 2);
  assert.match(textos(r, "privado"), /¿Fue a propósito\?/);
  assert.equal((await correr([], r.web.partidos, r.estado)).avisos.length, 0);
});

test("jugado: el mismo día queda; al día siguiente sale, aunque Chiqui ya lo haya sacado", async () => {
  const web = await publicado();
  const mismoDia = await correr([chiqui()], web, {}, { ahora: new Date("2027-01-19T23:30:00Z") });
  assert.equal(mismoDia.web.partidos.length, 1);
  for (const libreta of [[chiqui()], []]) {
    const r = await correr(libreta, web, {}, { ahora: new Date("2027-01-20T12:00:00Z") });
    assert.equal(r.web.partidos.length, 0);
    assert.match(textos(r, "grupo"), /ya jugados/);
    assert.doesNotMatch(textos(r, "privado"), /propósito/);
  }
});

test("sacar a pedido: vuelve a los 10 minutos si Chiqui no lo sacó", async () => {
  const o = await correr([chiqui()], await publicado(), {}, { ocultar: "river-boca" });
  assert.equal(o.web.partidos[0].oculto, true);
  const antes = await correr([chiqui()], o.web.partidos, o.estado, { ahora: new Date(AHORA.getTime() + 9 * 60000) });
  assert.equal(antes.web.partidos[0].oculto, true);
  const despues = await correr([chiqui()], o.web.partidos, o.estado, { ahora: new Date(AHORA.getTime() + 11 * 60000) });
  assert.equal(despues.web.partidos[0].oculto, undefined);
  assert.match(textos(despues, "privado"), /volvió a verse en la web: no recibí la orden de Chiqui/);
  assert.match(textos(despues, "privado"), /se la tenés que dar a Chiqui.*\n.*<code>Sacá el partido /);
});

test("sacar a pedido y Chiqui lo saca: queda oculto sin preguntar", async () => {
  const o = await correr([chiqui()], await publicado(), {}, { ocultar: "river-boca" });
  const r = await correr([], o.web.partidos, o.estado);
  assert.equal(r.web.partidos[0].oculto, true);
  assert.equal(r.avisos.length, 0);
});

test("reprogramado después del día viejo: se actualiza, no se borra", async () => {
  const web = await publicado();
  web[0].avail[0] = { seats: 4, popular: 0 };
  const r = await correr([chiqui({ fecha: "2027-02-02" })], web, {}, { ahora: new Date("2027-01-21T12:00:00Z") });
  assert.equal(r.web.partidos[0].iso, "2027-02-02");
  assert.equal(r.web.partidos[0].avail[0].seats, 4);
  assert.doesNotMatch(textos(r, "grupo"), /ya jugados/);
});

test("se queda sin fecha: oculta y avisa; cuando vuelve la fecha, se ve", async () => {
  const s = await correr([chiqui({ fecha: null, hora: null, estado: "a_programar" })], await publicado());
  assert.equal(s.web.partidos[0].oculto, true);
  assert.match(textos(s, "privado"), /ya no tiene su fecha/);
  const v = await correr([chiqui()], s.web.partidos, s.estado);
  assert.equal(v.web.partidos[0].oculto, undefined);
});

test("descartado: oculta y avisa, sin preguntar", async () => {
  const r = await correr([chiqui({ descartado: { cuando: "x" } })], await publicado());
  assert.equal(r.web.partidos[0].oculto, true);
  assert.match(textos(r, "grupo"), /Descartado/);
  assert.equal(textos(r, "privado"), "");
});

test("escudos y foto: busca lo mismo que la web", async () => {
  const pedidos = [];
  await correr([chiqui()], [], {}, { existe: async (ruta) => { pedidos.push(ruta); return !ruta.includes("-river-plate.webp"); } });
  assert.ok(pedidos.includes("/escudos/river.png"));
  assert.ok(pedidos.includes("/estadios/estadio-monumental.webp"));
});

test("el aviso de imagen trae la frase para copiar", async () => {
  const r = await correr([chiqui()], [], {}, { existe: async (ruta) => ruta === "/escudos/river.png" });
  assert.deepEqual(r.avisos.find((a) => a.para === "privado").copiar, ["armá el escudo de Boca Juniors", "armá la imagen de Estadio Monumental (River Plate)"]);
});

test("nombre corto de la libreta: se publica el nombre que tiene escudo en la web", async () => {
  const pedidos = [];
  const r = await correr([chiqui({ local: "Boca", visitante: "Newell's" })], [], {}, { existe: async (ruta) => { pedidos.push(ruta); return true; } });
  assert.equal(r.web.partidos[0].home, "Boca Juniors");
  assert.ok(pedidos.includes("/escudos/boca-juniors.png"));
  assert.ok(pedidos.includes("/escudos/newell-s-old-boys.png"));
});

test("libreta rota: no cambia nada", async () => {
  await assert.rejects(repasar({ libreta: {}, web: { partidos: [] }, norm, existe: siempre }), /no se cambia nada/);
});
