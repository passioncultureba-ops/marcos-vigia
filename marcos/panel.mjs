// Lo que dice el Panel de Control de Christian (solo se lee) pasa a la web: lugares, precios, cierre de compra y «Agotado».
// Sin IA y sin dependencias. La respuesta del Panel trae datos de clientes (reservas): se descartan acá mismo,
// no se guardan ni se imprimen. El repositorio y el registro de las corridas son públicos.
import { slug, codigo } from "./repaso.mjs";
import { IDS, idLibreta } from "./museos.mjs";

export const NIVELES = ["The Ticket", "Matchday", "Full Passion"];
const LUGARES = ["lugares_ticket", "lugares_matchday", "lugares_full"];
const PRECIOS = ["precio_ticket", "precio_matchday", "precio_beyond"]; // el Panel sigue llamando «beyond» a Full Passion
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const dia = (f) => `${DIAS[new Date(f + "T00:00:00Z").getUTCDay()]} ${Number(f.slice(8))}/${Number(f.slice(5, 7))}`;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const fallo = (motivo) => Object.assign(new Error(motivo), { motivo });

// Devuelve solo las filas de «Partidos y Museos». Cualquier duda es un error: ante un error no se cambia nada.
export async function leerPanel({ url, clave, pedir = fetch }) {
  let d;
  try {
    const r = await pedir(url, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ accion: "leer", secret: clave, solo: "partidos" }), signal: AbortSignal.timeout(30000)
    });
    d = JSON.parse(await r.text());
  } catch { throw fallo("sin_respuesta"); } // sin el detalle: puede traer la dirección
  if (!d?.ok) throw fallo(d?.error === "clave" ? "clave" : "sin_respuesta");
  if (!Array.isArray(d.partidos)) throw fallo("sin_respuesta");
  if ((d.faltan || []).some((f) => String(f).includes("Partidos y Museos"))) throw fallo("columnas");
  if (d.partidos.length && !("lugares_ticket" in d.partidos[0])) throw fallo("version_vieja");
  return d.partidos;
}

const numero = (v) => (typeof v === "number" && isFinite(v) && v > 0 ? v : null);
const diaDeFila = (f) => (/^\d{4}-\d{2}-\d{2}/.test(f?.fecha || "") ? f.fecha.slice(0, 10) : "");
const estadoDe = (f) => slug(f.estado);
const precioDe = (f, i) => numero(f[PRECIOS[i]]); // «Sin stock» o vacío: ese servicio no se vende
const lugaresDe = (f, i) => (precioDe(f, i) === null ? 0 : Math.floor(numero(f[LUGARES[i]]) || 0));
const esMuseo = (f) => slug(f.tipo) === "museo";

export function equiposDe(nombre, norm) {
  const lados = String(nombre || "").split(/\s+(?:vs\.?|v\.|-|–)\s+/i);
  return lados.length === 2 ? lados.map((x) => slug(norm.equipos?.[x.trim()] || x.trim())) : null;
}

// El precio de un nivel entre varias filas: el único que hay, o null si no hay ninguno o si no coinciden.
const unico = (filas, i) => { const v = [...new Set(filas.map((f) => precioDe(f, i)).filter((x) => x !== null))]; return v.length === 1 ? v[0] : null; };
const distintos = (filas, i) => new Set(filas.map((f) => precioDe(f, i)).filter((x) => x !== null)).size > 1;

// Lo que tiene que mostrar un partido según sus filas del Panel.
function segunPanel(p, filas, norm) {
  const local = slug(p.home), visitante = slug(p.away);
  const delNombre = filas.filter((f) => {
    if (esMuseo(f) || estadoDe(f) === "terminado") return false;
    const e = equiposDe(f.partido, norm);
    return e && e[0] === local && e[1] === visitante;
  });
  const suyas = delNombre.filter((f) => {
    const d = diaDeFila(f);
    return d && (p.desde ? d >= p.desde && d <= p.hasta : d === (p.exactDate || p.iso));
  });
  const datos = { avail: NIVELES.map(() => ({ seats: 0, popular: 0 })), host_sector: null };
  if (!suyas.length) return { datos, motivo: delNombre.length ? "en la planilla está con otra fecha" : "" };

  const porSector = { seats: suyas.filter((f) => slug(f.ubicacion) === "sentado"), popular: suyas.filter((f) => slug(f.ubicacion) === "de-pie") };
  if (porSector.seats.length > 1 || porSector.popular.length > 1) return { datos, motivo: "en la planilla hay filas repetidas" };
  if (suyas.every((f) => estadoDe(f) === "agotado")) datos.agotado = true;

  const conPrecio = [...porSector.seats, ...porSector.popular].filter((f) => NIVELES.some((_, i) => precioDe(f, i) !== null));
  if (!conPrecio.length) return { datos, motivo: "" };

  for (const sector of ["seats", "popular"]) {
    const f = porSector[sector][0];
    if (f && estadoDe(f) !== "agotado") NIVELES.forEach((_, i) => { datos.avail[i][sector] = lugaresDe(f, i); });
  }
  datos.host_sector = "ambos"; // los límites de host ya vienen contados en los «Lugares»
  datos.precios_usd = NIVELES.map((_, i) => unico(conPrecio, i));
  if (NIVELES.some((_, i) => distintos(conPrecio, i))) {
    datos.precios_sector = {};
    for (const sector of ["seats", "popular"]) datos.precios_sector[sector] = NIVELES.map((_, i) => (porSector[sector][0] ? precioDe(porSector[sector][0], i) : null));
  }
  const cierre = [...porSector.popular, ...porSector.seats].map((f) => f.cierre_horas).find((x) => typeof x === "number" && x >= 0 && x <= 720);
  if (cierre !== undefined) datos.cierre_horas = cierre;

  // La web de hoy solo muestra precios si los tres servicios tienen uno y es el mismo en platea y popular.
  const motivo = datos.precios_usd.every((x) => x !== null) ? ""
    : datos.precios_sector ? "la platea y la popular tienen distinto precio" : "hay un servicio sin stock";
  return { datos, motivo: motivo && `la web no puede mostrar el precio porque ${motivo}` };
}

const CAMPOS = ["avail", "precios_usd", "precios_sector", "agotado", "cierre_horas", "host_sector"];
const foto = (p) => JSON.stringify(CAMPOS.map((k) => p[k] ?? null));

export function resumen(p) {
  if (p.agotado) return "Agotado";
  const partes = NIVELES.map((n, i) => {
    const a = p.avail?.[i] || {}, lugares = (a.seats || 0) + (a.popular || 0);
    if (!lugares) return null;
    const precios = [...new Set(p.precios_sector ? ["seats", "popular"].map((s) => p.precios_sector[s][i]) : [p.precios_usd?.[i]])].filter((x) => x != null);
    return `${n}${precios.length ? " USD " + precios.join("/") : ""} (${lugares})`;
  }).filter(Boolean);
  return partes.join(" · ") || "En «Solicitar»";
}

export function aplicarPartidos({ partidos, filas, norm, estado = {} }) {
  const avisos = [], motivos = {};
  const nuevos = partidos.map((p) => {
    if (p.oculto === true) return p;
    const { datos, motivo } = segunPanel(p, filas, norm);
    const n = { ...p };
    for (const k of CAMPOS) if (datos[k] === undefined) delete n[k]; else n[k] = datos[k];
    const nombre = `${esc(p.home)} - ${esc(p.away)}`;
    if (foto(n) !== foto(p) && resumen(n) !== resumen(p)) {
      avisos.push({ para: "grupo", texto: `💵 <b>Actualicé precio y lugares de ${nombre}</b>\n> Antes: <s>${resumen(p)}</s>\n> Ahora: <b>${resumen(n)}</b>\n> ${codigo(p.id)}` });
    }
    if (motivo) {
      motivos[p.id] = motivo;
      if (estado[p.id] !== motivo) avisos.push({ para: "privado", texto: `🔎 <b>Ojo con ${nombre}</b>\n> ${motivo[0].toUpperCase() + motivo.slice(1)}\n> Queda en «Solicitar»` });
    }
    return n;
  });
  return { partidos: nuevos, avisos, estado: motivos };
}

const claveMuseo = (s) => slug(s).replace(/^museo-(de-la-|de-|del-)?/, "");

// Visitas: cada salida toma los lugares de su fila (mismo museo, día y hora). Sin fila, en «Solicitar».
export function aplicarMuseos({ museos, filas, libreta }) {
  const avisos = [], tocados = [];
  const deMuseo = filas.filter((f) => esMuseo(f) && estadoDe(f) !== "terminado");
  const nuevos = museos.map((x) => {
    const chiqui = (libreta?.museos || []).find((m) => IDS[m.id] === x.id);
    const nombres = new Set([chiqui?.nombre, chiqui?.id, x.club].filter(Boolean).map(claveMuseo));
    const suyas = deMuseo.filter((f) => nombres.has(claveMuseo(f.partido)));
    const porDia = new Map();
    for (const s of x.salidas || []) porDia.set(s.fecha, (porDia.get(s.fecha) || 0) + 1);
    const usadas = [], cambiaron = [];
    const salidas = (x.salidas || []).map((s) => {
      // Una fila sin hora solo sirve si ese día hay una única salida.
      const de = suyas.filter((f) => f.fecha === `${s.fecha}T${s.hora}` || (f.fecha === s.fecha && porDia.get(s.fecha) === 1));
      const vende = de.filter((f) => estadoDe(f) !== "agotado" && NIVELES.some((_, i) => precioDe(f, i) !== null));
      usadas.push(...vende);
      const n = {
        fecha: s.fecha, hora: s.hora,
        avail: NIVELES.map((_, i) => (vende.length ? Math.min(...vende.map((f) => lugaresDe(f, i))) : 0)),
        ...(s.tentativo ? { tentativo: true } : {}),
        ...(de.length && de.every((f) => estadoDe(f) === "agotado") ? { agotado: true } : {})
      };
      if (JSON.stringify(n.avail) !== JSON.stringify(s.avail) || !!n.agotado !== !!s.agotado) cambiaron.push(s.fecha);
      return n;
    });
    const n = { ...x, ...(x.salidas ? { salidas } : {}) };
    if (usadas.length) n.precios_usd = NIVELES.map((_, i) => unico(usadas, i)); else delete n.precios_usd;
    if (cambiaron.length || JSON.stringify(n.precios_usd) !== JSON.stringify(x.precios_usd)) {
      const fechas = [...new Set(cambiaron)].sort();
      tocados.push(`> ${esc(chiqui?.nombre || x.club)}${fechas.length ? ": " + fechas.slice(0, 4).map(dia).join(", ") + (fechas.length > 4 ? ` y ${fechas.length - 4} días más` : "") : ""} · ${codigo(idLibreta(x.id))}`);
    }
    return n;
  });
  if (tocados.length) avisos.push({ para: "grupo", texto: `💵 <b>Actualicé precio y lugares de las visitas</b>\n${tocados.join("\n")}` });
  return { museos: nuevos, avisos };
}

const MOTIVOS = {
  sin_respuesta: "La planilla no contesta",
  clave: "La planilla rechaza mi clave de lectura",
  columnas: "En la planilla falta una columna o cambió de nombre",
  version_vieja: "El programa de la planilla está viejo: falta publicar la versión nueva"
};

// Avisa una sola vez, recién a la tercera corrida seguida sin poder leer, y avisa cuando vuelve.
export function anotarLectura(antes = {}, motivo) {
  const avisos = [];
  if (!motivo) {
    if (antes.avisado) avisos.push({ para: "privado", texto: "✅ <b>Volví a leer la planilla</b>" });
    return { lectura: {}, avisos };
  }
  const veces = (antes.veces || 0) + 1, avisar = veces >= 3 && antes.avisado !== motivo;
  if (avisar) avisos.push({ para: "privado", texto: `⚠️ <b>No puedo leer la planilla</b>\n> ${MOTIVOS[motivo] || MOTIVOS.sin_respuesta}\n> La web queda como estaba` });
  return { lectura: { veces, ...(avisar ? { avisado: motivo } : antes.avisado ? { avisado: antes.avisado } : {}) }, avisos };
}

// Filas con precio cuyo nombre no es de ningún partido ni museo publicado: se avisa una vez, para que no queden en silencio.
export function sinDestino({ filas, partidos, museos, libreta, norm, antes = [] }) {
  const deWeb = new Set(partidos.map((p) => `${slug(p.home)}|${slug(p.away)}`));
  const lugares = new Set(museos.flatMap((x) => {
    const chiqui = (libreta?.museos || []).find((m) => IDS[m.id] === x.id);
    return [chiqui?.nombre, chiqui?.id, x.club].filter(Boolean).map(claveMuseo);
  }));
  const sueltas = [...new Set(filas.filter((f) => f.partido && estadoDe(f) !== "terminado" && NIVELES.some((_, i) => precioDe(f, i) !== null))
    .filter((f) => (esMuseo(f) ? !lugares.has(claveMuseo(f.partido)) : !deWeb.has((equiposDe(f.partido, norm) || []).join("|"))))
    .map((f) => String(f.partido).trim()))].sort();
  const nuevas = sueltas.filter((n) => !antes.includes(n));
  const avisos = nuevas.length ? [{ para: "privado", texto: `🔎 <b>Hay precios en la planilla que no pude ubicar en la web</b>\n${nuevas.map((n) => "> " + esc(n)).join("\n")}\n> No está publicado o el nombre está escrito distinto` }] : [];
  return { sueltas, avisos };
}
