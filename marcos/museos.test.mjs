// Pruebas de los recorridos con datos inventados. Correr: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { repasarMuseos, horas, aTexto } from "./museos.mjs";

const AHORA = new Date("2027-01-10T15:00:00Z"); // domingo en Argentina
const todos = (r) => Object.fromEntries(["dom", "lun", "mar", "mie", "jue", "vie", "sab"].map((d) => [d, r]));
const boca = (extra = {}) => ({ id: "museo-boca-juniors", nombre: "Museo Boca", horarios: todos(["10:00", "18:00"]), cierres: [], aperturas: [], ...extra });
const vacio = () => ({ museos: [{ id: 0, club: "Boca Juniors", area: "La Boca", foto: "/x.jpg", activo: false, salidas: [] }] });
const correr = (museos, recorridos = vacio(), partidos = [], estado = {}, mas = {}) =>
  repasarMuseos({ libreta: { museos }, recorridos, partidos, estado, ahora: AHORA, ...mas });
const del = (r, id, fecha) => r.recorridos.museos.find((x) => x.id === id).salidas.filter((s) => s.fecha === fecha).map((s) => s.hora);
const partido = { id: "p", iso: "2027-01-20", exactDate: "2027-01-20" };

test("un recorrido por hora; el último, una hora antes del cierre y nunca después de las 17", () => {
  assert.deepEqual(horas(["10:00", "19:00"]).at(-1), "17:00");
  assert.deepEqual(horas(["10:00", "17:00"]).at(-1), "16:00");
  assert.deepEqual(horas(["13:00", "18:00"]), ["13:00", "14:00", "15:00", "16:00", "17:00"]);
  assert.deepEqual(horas(["10:00", "10:00"]), ["10:00"]);
});

test("publica desde mañana y hasta un año, en Solicitar, y avisa una vez", () => {
  const r = correr([boca()]);
  const m = r.recorridos.museos[0];
  assert.equal(m.activo, true);
  assert.equal(m.foto, "/x.jpg");
  assert.equal(m.salidas[0].fecha, "2027-01-11");
  assert.equal(m.salidas.at(-1).fecha, "2028-01-10");
  const manana = repasarMuseos({ libreta: { museos: [boca()] }, recorridos: r.recorridos, partidos: [], estado: r.estado, ahora: new Date("2027-01-11T15:00:00Z") });
  assert.equal(manana.recorridos.museos[0].salidas.at(-1).fecha, "2028-01-11"); // se corre solo
  assert.equal(manana.avisos.length, 0);
  assert.deepEqual(m.salidas[0].avail, [0, 0, 0]);
  assert.equal(r.avisos.length, 2);
  const otra = correr([boca()], r.recorridos, [], r.estado);
  assert.equal(otra.cambio, false);
  assert.equal(otra.avisos.length, 0);
});

test("el día de partido no hay visitas; uno sin día no saca nada", () => {
  assert.deepEqual(del(correr([boca()], vacio(), [partido]), 0, "2027-01-20"), []);
  const finde = correr([boca()], vacio(), [{ id: "p", iso: "2027-01-25", desde: "2027-01-22", hasta: "2027-01-25" }]).recorridos;
  const del23 = finde.museos[0].salidas.filter((s) => s.fecha === "2027-01-23");
  assert.equal(del23.length, 8);
  assert.ok(del23.every((s) => s.tentativo === true));
  assert.ok(finde.museos[0].salidas.filter((s) => s.fecha === "2027-01-26").every((s) => !s.tentativo));
  assert.deepEqual(JSON.parse(aTexto(finde)), finde);
  assert.match(aTexto(finde), /"avail":\[0,0,0\],"tentativo":true\}/);
});

test("aparece un partido: saca las visitas y avisa; si se suspende, vuelven", () => {
  const a = correr([boca()]);
  const b = correr([boca()], a.recorridos, [partido], a.estado);
  assert.match(b.avisos[0].texto, /Saqué las del Mié 20\/1: hay partido/);
  const c = correr([boca()], b.recorridos, [{ ...partido, oculto: true }], b.estado);
  assert.match(c.avisos[0].texto, /Volví a poner las del Mié 20\/1/);
});

test("un partido ocultado por un rato no devuelve las visitas", () => {
  const r = correr([boca()], vacio(), [{ ...partido, oculto: true }], {}, { esperando: { p: "x" } });
  assert.deepEqual(del(r, 0, "2027-01-20"), []);
});

test("cierres, aperturas y cambios de horario", () => {
  const a = correr([boca()]);
  const b = correr([boca({ cierres: [{ desde: "2027-01-15", hasta: "2027-01-16" }] })], a.recorridos, [], a.estado);
  assert.deepEqual(del(b, 0, "2027-01-15"), []);
  assert.match(b.avisos[0].texto, /Cambiaron los horarios de Museo Boca/);
  const c = correr([boca({ horarios: todos(null), aperturas: [{ fecha: "2027-01-17", horario: ["13:00", "18:00"] }] })]);
  assert.equal(c.recorridos.museos[0].salidas.length, 5);
});

test("cierre, cambio de horario y reapertura de un museo: le avisa a Christian; un partido, no", () => {
  const christian = (r) => r.avisos.filter((x) => x.para === "christian").map((x) => x.texto).join("\n");
  const a = correr([boca()]);
  const cerrado = correr([boca({ cierres: [{ desde: "2027-01-15", hasta: "2027-01-16" }] })], a.recorridos, [], a.estado);
  assert.match(christian(cerrado), /Cupo en 0 y bloqueado · Museo Boca: Vie 15\/1, Sáb 16\/1 · <code>museo-boca-juniors<\/code>$/);
  const reabre = correr([boca()], cerrado.recorridos, [], cerrado.estado);
  assert.match(christian(reabre), /Restituí el cupo · Museo Boca: Vie 15\/1, Sáb 16\/1 · <code>museo-boca-juniors<\/code>$/);
  const antes = correr([boca({ horarios: todos(["10:00", "17:00"]) })], a.recorridos, [], a.estado);
  assert.match(christian(antes), /Cupo en 0 y bloqueado · Museo Boca: .* \(17:00\) · <code>museo-boca-juniors<\/code>$/);
  const conPartido = correr([boca()], a.recorridos, [partido], a.estado);
  assert.equal(christian(conPartido), "");
  const sinPartido = correr([boca()], conPartido.recorridos, [], conPartido.estado);
  assert.equal(christian(sinPartido), "");
});

test("conserva el stock que ya estaba; Villa Fiorito es el 100; un lugar nuevo avisa y no se publica", () => {
  const a = correr([boca()]);
  a.recorridos.museos[0].salidas[0].avail = [4, 4, 4];
  assert.deepEqual(correr([boca()], a.recorridos, [], a.estado).recorridos.museos[0].salidas[0].avail, [4, 4, 4]);
  const f = correr([{ ...boca(), id: "villa-fiorito", horarios: { ...todos(["10:00", "10:00"]), dom: null } }, { ...boca(), id: "otro", nombre: "Otro" }]);
  assert.deepEqual(del(f, 100, "2027-01-11"), ["10:00"]);
  assert.deepEqual(del(f, 100, "2027-01-17"), []);
  assert.match(f.avisos[0].texto, /lugar nuevo/);
});

test("sin la lista de Chiqui no toca nada", () => {
  assert.equal(correr([]).cambio, false);
});

test("el archivo se vuelve a leer igual", () => {
  const r = correr([boca()]).recorridos;
  assert.deepEqual(JSON.parse(aTexto(r)), r);
  assert.match(aTexto(r), /\{"fecha":"2027-01-11","hora":"10:00","avail":\[0,0,0\]\}/);
});

test("el aviso de un partido publicado lleva su id", async () => {
  const { repasar } = await import("./repaso.mjs");
  const libreta = { partidos: [{ id: "a-b-2027-02-01", autorizado: true, local: "A", visitante: "B", fecha: "2027-02-01", hora: "18:00" }] };
  const r = await repasar({ libreta, web: { partidos: [] }, norm: {}, existe: async () => true, ahora: new Date("2027-01-10T12:00:00Z") });
  const delGrupo = r.avisos.filter((a) => a.para !== "privado");
  assert.equal(delGrupo.length, 2);
  for (const a of delGrupo) assert.match(a.texto, /<code>a-b-2027-02-01<\/code>/);
});
