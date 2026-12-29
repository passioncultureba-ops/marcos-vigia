import test from "node:test";
import assert from "node:assert/strict";
import { leerPanel, aplicarPartidos, aplicarMuseos, anotarLectura, equiposDe, resumen, sinDestino } from "./panel.mjs";
import { aTexto } from "./museos.mjs";

const norm = { equipos: { Boca: "Boca Juniors" } };
const partido = {
  id: "boca-palmeiras", iso: "2027-02-18", exactDate: "2027-02-18", exactTime: "21:00", home: "Boca Juniors", away: "Palmeiras",
  avail: [0, 1, 2].map(() => ({ seats: 0, popular: 0 })), host_sector: null
};
const fila = (x = {}) => ({
  fila: 2, fecha: "2027-02-18T21:00", tipo: "Partido", partido: "Boca vs Palmeiras", estado: "Pendiente", ubicacion: "De pie",
  lugares_ticket: 6, lugares_matchday: 4, lugares_full: 2, precio_ticket: 60, precio_matchday: 120, precio_beyond: 200, cierre_horas: "", ...x
});
const aplicar = (filas, p = partido, estado) => aplicarPartidos({ partidos: [p], filas, norm, estado });
const de = (r) => r.partidos[0];

test("pone lugares y precios de la fila, y avisa antes y ahora", () => {
  const r = aplicar([fila()]);
  assert.deepEqual(de(r).avail, [{ seats: 0, popular: 6 }, { seats: 0, popular: 4 }, { seats: 0, popular: 2 }]);
  assert.deepEqual(de(r).precios_usd, [60, 120, 200]);
  assert.equal(de(r).host_sector, "ambos");
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0].texto, /Antes: <s>En «Solicitar»<\/s>/);
  assert.match(r.avisos[0].texto, /The Ticket USD 60 \(6\)/);
});

test("repetir la misma lectura no cambia ni avisa", () => {
  const uno = aplicar([fila()]);
  const dos = aplicar([fila()], de(uno), uno.estado);
  assert.deepEqual(de(dos), de(uno));
  assert.equal(dos.avisos.length, 0);
});

test("dos filas: platea y popular con el mismo precio", () => {
  const r = aplicar([fila(), fila({ ubicacion: "Sentado", lugares_ticket: 3, lugares_matchday: 3, lugares_full: 1 })]);
  assert.deepEqual(de(r).avail[0], { seats: 3, popular: 6 });
  assert.deepEqual(de(r).precios_usd, [60, 120, 200]);
  assert.equal(de(r).precios_sector, undefined);
});

test("precios distintos por sector: no se inventa uno, queda anotado y se avisa una sola vez", () => {
  const filas = [fila(), fila({ ubicacion: "Sentado", precio_ticket: 90 })];
  const r = aplicar(filas);
  assert.deepEqual(de(r).precios_usd, [null, 120, 200]);
  assert.deepEqual(de(r).precios_sector, { seats: [90, 120, 200], popular: [60, 120, 200] });
  assert.ok(r.avisos.some((a) => a.para === "privado" && /distinto precio/.test(a.texto)));
  assert.equal(aplicar(filas, de(r), r.estado).avisos.length, 0);
});

test("«Sin stock» no vende ese servicio aunque haya lugares", () => {
  const r = aplicar([fila({ precio_beyond: "Sin stock" })]);
  assert.deepEqual(de(r).avail[2], { seats: 0, popular: 0 });
  assert.deepEqual(de(r).precios_usd, [60, 120, null]);
  assert.ok(r.avisos.some((a) => /sin stock/.test(a.texto)));
});

test("sin precios, sin fila o fila sin ubicación: queda en «Solicitar»", () => {
  for (const filas of [[], [fila({ precio_ticket: "", precio_matchday: "", precio_beyond: "" })], [fila({ ubicacion: "" })]]) {
    const r = aplicar(filas);
    assert.deepEqual(de(r), partido);
    assert.equal(r.avisos.length, 0);
  }
});

test("Agotado sale de la columna Estado, y si el partido vuelve a tener lugar se saca", () => {
  const r = aplicar([fila({ estado: "Agotado" })]);
  assert.equal(de(r).agotado, true);
  assert.deepEqual(de(r).avail[0], { seats: 0, popular: 0 });
  assert.equal(de(aplicar([fila()], de(r))).agotado, undefined);
});

test("con una sola de las dos filas agotada, no se marca agotado", () => {
  const r = aplicar([fila({ estado: "Agotado" }), fila({ ubicacion: "Sentado" })]);
  assert.equal(de(r).agotado, undefined);
  assert.equal(de(r).avail[0].popular, 0);
  assert.equal(de(r).avail[0].seats, 6);
});

test("otra fecha, localía invertida, terminado o filas repetidas: no se vende", () => {
  for (const filas of [[fila({ fecha: "2027-02-25" })], [fila({ partido: "Palmeiras vs Boca" })], [fila({ estado: "Terminado" })], [fila(), fila()]]) {
    assert.deepEqual(de(aplicar(filas)).avail, partido.avail);
    assert.equal(de(aplicar(filas)).precios_usd, undefined);
  }
  assert.ok(aplicar([fila({ fecha: "2027-02-25" })]).avisos.some((a) => /otra fecha/.test(a.texto)));
});

test("partido sin día: vale cualquier día del fin de semana; el cierre de compra pasa si está", () => {
  const p = { ...partido, desde: "2027-02-19", hasta: "2027-02-22", iso: "2027-02-22", exactDate: undefined };
  const r = aplicar([fila({ fecha: "2027-02-20", cierre_horas: 48 })], p);
  assert.equal(de(r).avail[0].popular, 6);
  assert.equal(de(r).cierre_horas, 48);
});

test("nombres de equipos en la planilla", () => {
  assert.deepEqual(equiposDe("Boca vs Unión", norm), ["boca-juniors", "union"]);
  assert.deepEqual(equiposDe("Boca Juniors - Palmeiras", norm), ["boca-juniors", "palmeiras"]);
  assert.equal(equiposDe("Museo de Boca", norm), null);
});

test("museos: cada salida toma su fila; sin fila, en «Solicitar»", () => {
  const museos = [{ id: 0, club: "Boca Juniors", salidas: [{ fecha: "2027-01-05", hora: "10:00", avail: [0, 0, 0] }, { fecha: "2027-01-05", hora: "11:00", avail: [0, 0, 0] }] }];
  const libreta = { museos: [{ id: "museo-boca-juniors", nombre: "Museo de Boca Juniors" }] };
  const filas = [fila({ tipo: "Museo", partido: "Museo de Boca Juniors", fecha: "2027-01-05T11:00", precio_ticket: 20, precio_matchday: 50, precio_beyond: 90 })];
  const r = aplicarMuseos({ museos, filas, libreta });
  assert.deepEqual(r.museos[0].salidas.map((s) => s.avail), [[0, 0, 0], [6, 4, 2]]);
  assert.deepEqual(r.museos[0].precios_usd, [20, 50, 90]);
  assert.equal(r.avisos.length, 1);
  assert.equal(aplicarMuseos({ museos: r.museos, filas, libreta }).avisos.length, 0);
  // Una fila sin hora no alcanza si ese día hay varias salidas.
  const sinHora = aplicarMuseos({ museos, filas: [{ ...filas[0], fecha: "2027-01-05" }], libreta });
  assert.deepEqual(sinHora.museos[0].salidas.map((s) => s.avail), [[0, 0, 0], [0, 0, 0]]);
});

test("el archivo de recorridos conserva «agotado» en un renglón", () => {
  const t = aTexto({ museos: [{ id: 0, salidas: [{ fecha: "2027-01-05", hora: "10:00", avail: [0, 0, 0], agotado: true }] }] });
  assert.match(t, /\{"fecha":"2027-01-05","hora":"10:00","avail":\[0,0,0\],"agotado":true\}/);
});

const responder = (cuerpo) => async () => ({ text: async () => JSON.stringify(cuerpo) });

test("leer la planilla descarta las reservas y no muestra la clave ni la dirección en el error", async () => {
  const filas = await leerPanel({ url: "u", clave: "c", pedir: responder({ ok: true, partidos: [fila()], reservas: [{ cliente: "x" }], faltan: [] }) });
  assert.equal(filas.length, 1);
  assert.ok(!JSON.stringify(filas).includes("cliente"));
  await assert.rejects(leerPanel({ url: "u", clave: "c", pedir: async () => { throw new Error("https://secreta"); } }), { message: "sin_respuesta" });
});

test("ante una planilla dudosa no se cambia nada", async () => {
  const vieja = { fila: 2, partido: "a vs b", precio_ticket: 1 };
  for (const [cuerpo, motivo] of [
    [{ ok: false, error: "clave" }, "clave"],
    [{ ok: true, partidos: [vieja] }, "version_vieja"],
    [{ ok: true, partidos: [], faltan: ["Partidos y Museos: columna Fecha y hora"] }, "columnas"]
  ]) await assert.rejects(leerPanel({ url: "u", clave: "c", pedir: responder(cuerpo) }), { message: motivo });
});

test("si la planilla no se puede leer, avisa recién a la tercera y una sola vez", () => {
  let lectura = {}, avisos = 0;
  for (let i = 0; i < 5; i++) { const r = anotarLectura(lectura, "sin_respuesta"); lectura = r.lectura; avisos += r.avisos.length; }
  assert.equal(avisos, 1);
  assert.equal(anotarLectura(lectura, undefined).avisos.length, 1);
  assert.equal(anotarLectura({}, undefined).avisos.length, 0);
});

test("resumen de un partido agotado", () => assert.equal(resumen({ agotado: true }), "Agotado"));

test("un nombre de la planilla que no está en la web se avisa una sola vez", () => {
  const filas = [fila(), fila({ partido: "Vélez vs Lanús" }), fila({ tipo: "Museo", partido: "Museo raro" })];
  const datos = { filas, partidos: [partido], museos: [{ id: 0, club: "Boca Juniors" }], libreta: {}, norm };
  const r = sinDestino(datos);
  assert.deepEqual(r.sueltas, ["Museo raro", "Vélez vs Lanús"]);
  assert.equal(r.avisos.length, 1);
  assert.equal(sinDestino({ ...datos, antes: r.sueltas }).avisos.length, 0);
});
