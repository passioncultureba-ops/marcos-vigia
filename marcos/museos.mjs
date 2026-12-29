// Repaso de los recorridos: arma las visitas de la web con los horarios que Chiqui anota en su libreta. Sin IA.
// Reglas de Mariano (CLAUDE.md de Marcos, en _Agentes): desde mañana y hasta un año para adelante, como los vuelos;
// un recorrido por hora, el último una hora antes del cierre y nunca después de las 17; sin visitas los días con un
// partido publicado; si el partido todavía no tiene día (un finde), las visitas de esos días quedan como «tentativo»;
// sin precio ni stock de Christian, todo en «Solicitar».
import { hoyArgentina, codigo } from "./repaso.mjs";

export const ULTIMA_HORA = 17 * 60;
// El número con que la web conoce a cada lugar (Villa Fiorito es el 100).
export const IDS = { "museo-boca-juniors": 0, "museo-river-plate": 1, "museo-argentinos-juniors": 2, "la-casa-de-d10s": 3, "villa-fiorito": 100 };
// Del número de la web al id de la libreta, que es el que va en los avisos.
export const idLibreta = (n) => Object.keys(IDS).find((k) => IDS[k] === n) || "";

const DIA = 86400000;
const CLAVES = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const sumarDias = (f, n) => new Date(Date.parse(f + "T00:00:00Z") + n * DIA).toISOString().slice(0, 10);
// El mismo día del año que viene.
const unAnio = (f) => { const d = new Date(f + "T00:00:00Z"); d.setUTCFullYear(d.getUTCFullYear() + 1); return d.toISOString().slice(0, 10); };
const diaDe = (f) => new Date(f + "T00:00:00Z").getUTCDay();
const dia = (f) => `${DIAS[diaDe(f)]} ${Number(f.slice(8))}/${Number(f.slice(5, 7))}`;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const minutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
const reloj = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const listar = (fechas) => fechas.slice(0, 4).map(dia).join(", ") + (fechas.length > 4 ? ` y ${fechas.length - 4} días más` : "");

export function horas([abre, cierra]) {
  if (abre === cierra) return [abre]; // una sola salida (Villa Fiorito)
  const salidas = [], ultima = Math.min(ULTIMA_HORA, minutos(cierra) - 60);
  for (let m = minutos(abre); m <= ultima; m += 60) salidas.push(reloj(m));
  return salidas;
}

// Los días tomados por un partido publicado. El que Mariano ocultó por un rato sigue contando.
export function diasConPartido(partidos, esperando = {}) {
  return new Set((partidos || []).filter((p) => !p.desde && (!p.oculto || esperando[p.id])).map((p) => p.exactDate || p.iso));
}

// Los días de un partido que todavía no tiene día: ahí las visitas pueden cambiar.
export function diasTentativos(partidos, esperando = {}) {
  const dias = new Set();
  for (const p of partidos || []) if (p.desde && (!p.oculto || esperando[p.id])) for (let f = p.desde; f <= p.hasta; f = sumarDias(f, 1)) dias.add(f);
  return dias;
}

function horarioDelDia(m, fecha) {
  // Un cierre gana siempre; sin fecha de vuelta, sigue cerrado.
  if ((m.cierres || []).some((c) => fecha >= c.desde && (!c.hasta || fecha <= c.hasta))) return null;
  const apertura = (m.aperturas || []).find((a) => a.fecha === fecha);
  return apertura ? apertura.horario : m.horarios?.[CLAVES[diaDe(fecha)]] || null;
}

export function repasarMuseos({ libreta, recorridos, partidos, esperando = {}, estado = {}, ahora = new Date() }) {
  if (!recorridos || !Array.isArray(recorridos.museos)) throw new Error("recorridos.json no tiene la lista 'museos': no se cambia nada");
  // Sin la lista de Chiqui no se toca nada.
  if (!Array.isArray(libreta?.museos) || !libreta.museos.length) return { recorridos, estado, avisos: [], cambio: false };

  const hoy = hoyArgentina(ahora), hasta = unAnio(hoy);
  const ocupados = diasConPartido(partidos, esperando), tentativos = diasTentativos(partidos, esperando);
  const fechas = [];
  for (let f = sumarDias(hoy, 1); f <= hasta; f = sumarDias(f, 1)) fechas.push(f);
  const mem = { hasta, nuevos: [...(estado.nuevos || [])], ocupados: [...ocupados].sort() };
  const avisos = [], museos = recorridos.museos.map((x) => ({ ...x }));
  const nombres = new Map();

  for (const m of libreta.museos) {
    const id = IDS[m.id];
    if (id === undefined) {
      if (!mem.nuevos.includes(m.id)) {
        mem.nuevos.push(m.id);
        avisos.push({ para: "privado", texto: `🔎 <b>No publiqué las visitas de ${esc(m.nombre)}</b>\n> Es un lugar nuevo y la web todavía no lo conoce\n> Pedíselo a Claude` });
      }
      continue;
    }
    let entrada = museos.find((x) => x.id === id);
    if (!entrada) museos.push(entrada = { id });
    nombres.set(id, m.nombre);
    const antes = new Map((entrada.salidas || []).map((s) => [s.fecha + "T" + s.hora, s]));
    entrada.salidas = fechas.filter((f) => !ocupados.has(f)).flatMap((f) => {
      const rango = horarioDelDia(m, f);
      return rango ? horas(rango).map((hora) => ({ fecha: f, hora, avail: antes.get(f + "T" + hora)?.avail || [0, 0, 0], ...(tentativos.has(f) ? { tentativo: true } : {}), ...(antes.get(f + "T" + hora)?.agotado ? { agotado: true } : {}) })) : [];
    });
    entrada.activo = entrada.salidas.length > 0;
  }
  // Un museo que Chiqui ya no tiene no muestra fechas.
  for (const x of museos) if (!nombres.has(x.id) && (x.salidas || []).length) { x.salidas = []; x.activo = false; nombres.set(x.id, x.club || "un lugar"); }

  const conVisitas = museos.filter((x) => x.salidas?.length);
  if (!estado.hasta) { // primera vez
    if (conVisitas.length) {
      avisos.push({ para: "grupo", texto: `✅ <b>Publiqué los recorridos</b> <sub>(En «Solicitar»)</sub>\n> <b>${conVisitas.length} lugares</b> · hasta el ${dia(hasta)}/${hasta.slice(0, 4)}\n> Sin visitas los días de partido` });
      avisos.push({ para: "christian", texto: `📢 <b>Christian, publiqué los recorridos</b>\n> Necesito precio y stock` });
    }
  } else {
    // Solo se avisa lo que cambia dentro de lo que ya estaba publicado: los días que entran o se van solos no.
    const enVentana = (f) => f > hoy && f <= estado.hasta;
    const clave = (s) => s.fecha + "T" + s.hora;
    const habia = new Set(recorridos.museos.flatMap((x) => (x.salidas || []).map((s) => s.fecha)));
    // Volvió porque se liberó el día de un partido, no porque el museo reabrió.
    const eraDePartido = (f) => (estado.ocupados ? estado.ocupados.includes(f) : !habia.has(f));
    // Los días y, si no es el día entero, las horas.
    const cuales = (salidas, quedan) => {
      const sueltas = [...new Set(salidas.filter((s) => quedan.some((q) => q.fecha === s.fecha)).map((s) => s.hora))].sort();
      return listar([...new Set(salidas.map((s) => s.fecha))].sort()) + (sueltas.length ? ` (${sueltas.join(", ")})` : "");
    };
    const sacadas = new Set(), vueltas = new Set(), cambiaron = new Set(), paraChristian = [];
    for (const x of museos) {
      const vieja = (recorridos.museos.find((y) => y.id === x.id)?.salidas || []).filter((s) => enVentana(s.fecha));
      const nueva = (x.salidas || []).filter((s) => enVentana(s.fecha));
      const v = new Set(vieja.map(clave)), n = new Set(nueva.map(clave));
      const cerradas = [], abiertas = []; // solo lo que cambia por el museo: los días de partido no van acá
      for (const s of vieja) if (!n.has(clave(s))) { if (ocupados.has(s.fecha)) sacadas.add(s.fecha); else cerradas.push(s); }
      for (const s of nueva) if (!v.has(clave(s))) { if (eraDePartido(s.fecha)) vueltas.add(s.fecha); else abiertas.push(s); }
      if (cerradas.length || abiertas.length) cambiaron.add(x.id);
      const nombre = esc(nombres.get(x.id)), id = codigo(idLibreta(x.id));
      if (cerradas.length) paraChristian.push(`> Cupo en 0 y bloqueado · ${nombre}: ${cuales(cerradas, nueva)} · ${id}`);
      if (abiertas.length) paraChristian.push(`> Restituí el cupo · ${nombre}: ${cuales(abiertas, vieja)} · ${id}`);
    }
    const lineas = [];
    if (sacadas.size) lineas.push(`> Saqué las del ${listar([...sacadas].sort())}: hay partido`);
    if (vueltas.size) lineas.push(`> Volví a poner las del ${listar([...vueltas].sort())}`);
    if (cambiaron.size) lineas.push(`> Cambiaron los horarios de ${[...cambiaron].map((id) => `${esc(nombres.get(id))} ${codigo(idLibreta(id))}`).join(", ")}`);
    if (lineas.length) avisos.push({ para: "grupo", texto: `🏛️ <b>Cambié las visitas de los recorridos</b>\n${lineas.join("\n")}` });
    if (paraChristian.length) avisos.push({ para: "christian", texto: `📢 <b>Christian, cambiaron las visitas</b>\n${paraChristian.join("\n")}` });
  }

  const cambio = JSON.stringify(museos) !== JSON.stringify(recorridos.museos);
  return { recorridos: cambio ? { ...recorridos, actualizado: ahora.toISOString().slice(0, 16) + "Z", museos } : recorridos, estado: mem, avisos, cambio };
}

// Cada salida en un renglón: si no, el archivo queda enorme.
export const aTexto = (r) => JSON.stringify(r, null, 1).replace(/\{\s+"fecha": "([^"]+)",\s+"hora": "([^"]+)",\s+"avail": \[\s+([\d,\s]+?)\s+\](,\s+"tentativo": true)?(,\s+"agotado": true)?\s+\}/g,
  (_, f, h, a, t, g) => `{"fecha":"${f}","hora":"${h}","avail":[${a.replace(/\s+/g, "")}]${t ? ',"tentativo":true' : ""}${g ? ',"agotado":true' : ""}}`) + "\n";
