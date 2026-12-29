// Repaso de Marcos: deja los partidos de la web igual que la libreta de Chiqui. Sin IA y sin dependencias (Node o Bun).
// Reglas: CLAUDE.md de Marcos, en _Agentes. No sube nada a GitHub ni manda mensajes: devuelve qué habría que avisar.
//
// Ver qué haría:   node repaso.mjs --libreta libreta.json --datos <carpeta pcba-web-datos> [--estado estado.json]
// Escribirlo:      agregar --aplicar
// Sacar a pedido:  agregar --ocultar <id>   (se vuelve a ver a los 10 minutos si Chiqui no lo saca de la libreta)
// Probar imágenes contra la copia local de la web: --web-local <carpeta public>   (sin eso mira passioncultureba.com)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
export const MINUTOS_OCULTO = 10;
const DIA = 86400000;

const esFecha = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z"));
const esHora = (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const texto = (s) => (typeof s === "string" && s.trim() ? s.trim() : "");
const sumarDias = (f, n) => new Date(Date.parse(f + "T00:00:00Z") + n * DIA).toISOString().slice(0, 10);
export const hoyArgentina = (ahora) => new Date(ahora.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
// El mismo nombre de archivo que arma la web.
export const slug = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const sinParentesis = (s) => String(s || "").replace(/\s*\([^)]*\)/g, "").trim();
const equipoWeb = (norm, n) => norm.equipos?.[n] || n;
// Los avisos van en la escritura de Chiqui (título y recuadro «> »): los datos se escapan para no romperla.
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const dm = (f) => `${Number(f.slice(8))}/${Number(f.slice(5, 7))}`;
const dia = (f) => `${DIAS[new Date(f + "T00:00:00Z").getUTCDay()]} ${dm(f)}`;

// Lo que la libreta dice de un partido, en el formato de la web. null = no se puede mostrar (la web exige una fecha).
export function comoEnLaWeb(c, norm) {
  let iso, desde, hasta;
  if (esFecha(c.fecha)) iso = c.fecha;
  else if (esFecha(c.finde)) { desde = sumarDias(c.finde, -2); hasta = sumarDias(c.finde, 1); iso = hasta; } // viernes a lunes
  else return null;
  const conDiaYHora = esFecha(c.fecha) && esHora(c.hora) && (c.estado === "confirmado" || c.estado === "tentativo");
  const p = {
    id: c.id, iso, confirmed: conDiaYHora && c.estado === "confirmado",
    home: equipoWeb(norm, texto(c.local)), away: equipoWeb(norm, texto(c.visitante)),
    stadium: sinParentesis(texto(c.estadio))
  };
  if (conDiaYHora) { p.exactDate = c.fecha; p.exactTime = c.hora; }
  if (desde) { p.desde = desde; p.hasta = hasta; }
  // Dueño del estadio y, si no tiene, la ciudad: con eso la web encuentra la foto.
  const dueno = c.estadio_club && c.estadio_club !== "?" ? c.estadio_club : (c.estadio_club === "?" ? "" : texto(c.ciudad));
  if (p.stadium && dueno) p.club_estadio = dueno;
  return p;
}

// Qué falta para poder mostrar el partido. En "pedidos" deja la frase lista para copiar y pedirle cada imagen a Claude.
export async function queFalta(c, p, norm, existe, pedidos = []) {
  const falta = [];
  if (!p.home || !p.away) falta.push("los equipos");
  for (const [crudo, web] of [[texto(c.local), p.home], [texto(c.visitante), p.away]]) {
    if (!crudo) continue;
    const nombres = [...new Set([norm.escudos?.[slug(web)], slug(web)].filter(Boolean))];
    let hay = false;
    for (const n of nombres) if (await existe(`/escudos/${n}.png`)) { hay = true; break; }
    if (!hay) {
      falta.push(`el escudo de ${web} (${nombres[0]}.png)`);
      pedidos.push(`armá el escudo de ${crudo}`);
    }
  }
  if (p.stadium) {
    if (c.estadio_club === "?") falta.push(`saber de qué club es ${p.stadium}`);
    else if (!p.club_estadio) falta.push(`la ciudad de ${p.stadium}`);
    else {
      const archivo = `${slug(p.stadium)}-${slug(p.club_estadio)}.webp`;
      if (!(await existe(`/estadios/${archivo}`)) && !(await existe(`/estadios/${slug(p.stadium)}.webp`))) {
        falta.push(`la foto de ${p.stadium} (${archivo})`);
        pedidos.push(`armá la imagen de ${p.stadium} (${p.club_estadio})`);
      }
    }
  }
  return falta;
}

const CAMPOS = ["iso", "confirmed", "exactDate", "exactTime", "desde", "hasta", "home", "away", "stadium", "club_estadio"];
const SE_AVISAN = ["iso", "confirmed", "exactDate", "exactTime", "desde", "hasta", "home", "away", "stadium"];
const nombre = (p) => `${esc(p.home)} - ${esc(p.away)}`;
export function cuando(p) {
  if (p.desde) return `Finde ${dm(p.desde)} al ${dm(p.hasta)} · a programar`;
  if (!p.exactDate) return `${dia(p.iso)} · hora a confirmar`;
  return `${dia(p.exactDate)} · ${p.exactTime}${p.confirmed ? "" : " (tentativo)"}`;
}
const describir = (p) => `${cuando(p)}${p.stadium ? " · " + esc(p.stadium) : ""}`;
// El id de la libreta va en todo aviso del grupo: con eso Christian sabe de qué partido se habla.
export const codigo = (id) => `<code>${esc(id)}</code>`;
const paraChristian = (titulo, pedido, ...ids) => `📢 <b>Christian, ${titulo}</b>\n> ${pedido}\n> ${ids.map(codigo).join(", ")}`;

// El corazón: no toca archivos ni internet. Devuelve los datos nuevos, la memoria nueva y los avisos.
export async function repasar({ libreta, web, estado = {}, norm, existe, ahora = new Date(), ocultar = null }) {
  if (!libreta || !Array.isArray(libreta.partidos)) throw new Error("La libreta no tiene la lista 'partidos': no se cambia nada");
  if (!web || !Array.isArray(web.partidos)) throw new Error("partidos.json no tiene la lista 'partidos': no se cambia nada");
  const hoy = hoyArgentina(ahora);
  const mem = {
    ocultos: { ...(estado.ocultos || {}) },           // id -> "suspendido" | "fuera" | "mariano"
    esperando: { ...(estado.esperando || {}) },       // id -> hora límite de la orden de Chiqui
    faltantes: { ...(estado.faltantes || {}) }        // id -> lo último que se avisó que falta
  };
  const avisos = [], borrados = [], fuera = [];
  const aviso = (para, t, copiar = []) => avisos.push({ para, texto: t, ...(copiar.length ? { copiar } : {}) });
  const olvidar = (id) => { delete mem.ocultos[id]; delete mem.esperando[id]; delete mem.faltantes[id]; };
  const deChiqui = new Map(libreta.partidos.filter((c) => c && c.id && c.autorizado && !c.descartado).map((c) => [c.id, c]));
  const descartados = new Set(libreta.partidos.filter((c) => c && c.descartado).map((c) => c.id));
  const partidos = web.partidos.map((p) => ({ ...p }));
  const termino = (p) => (p.hasta || p.iso) < hoy;

  if (ocultar) {
    const p = partidos.find((x) => x.id === ocultar);
    if (!p) throw new Error(`El partido ${ocultar} no está en la web`);
    p.oculto = true;
    mem.ocultos[p.id] = "mariano";
    mem.esperando[p.id] = new Date(ahora.getTime() + MINUTOS_OCULTO * 60000).toISOString();
    aviso("privado", `🚫 <b>Oculté ${nombre(p)} por un rato</b>\n> <b>Esta orden se la tenés que dar a Chiqui</b>\n> Copiá y mandale: <code>Sacá el partido ${nombre(p)}</code>\n> Si en ${MINUTOS_OCULTO} minutos Chiqui no lo saca, vuelve a verse y te aviso`);
    aviso("christian", paraChristian(`oculté ${nombre(p)}`, "Poné el stock en 0", p.id));
  }

  const quedan = [];
  for (const p of partidos) {
    const c = deChiqui.get(p.id);
    const suspendido = c?.estado === "suspendido" || (!c && mem.ocultos[p.id] === "suspendido");
    // Terminado: al día siguiente sale de la web (un suspendido no cuenta). Si Chiqui ya lo pasó a otra fecha, no terminó.
    const enLibreta = c ? comoEnLaWeb(c, norm) : null;
    if (!suspendido && termino(p) && (!c || (esFecha(c.fecha) && termino(enLibreta)))) { borrados.push(`> ${nombre(p)} · ${dia(p.iso)} · ${codigo(p.id)}`); olvidar(p.id); continue; }
    quedan.push(p);

    if (!c) { // Ya no está en la libreta (o perdió el OK).
      if (mem.ocultos[p.id] === "mariano") { delete mem.esperando[p.id]; mem.ocultos[p.id] = "fuera"; continue; } // llegó la orden de Chiqui
      if (p.oculto !== true) {
        p.oculto = true;
        mem.ocultos[p.id] = "fuera";
        if (descartados.has(p.id)) {
          aviso("grupo", `🚫 <b>Oculté ${nombre(p)}</b> <sub>(Descartado)</sub>\n> ${codigo(p.id)}`);
          aviso("christian", paraChristian(`se descartó ${nombre(p)}`, "Poné el stock en 0", p.id));
        } else fuera.push(p);
      }
      continue;
    }

    if (suspendido) {
      if (p.oculto !== true) {
        p.oculto = true;
        aviso("grupo", `🚫 <b>Se suspendió ${nombre(p)}: lo oculté</b>\n> Era: <s>${describir(p)}</s>\n> ${codigo(p.id)}`);
        aviso("christian", paraChristian(`se suspendió ${nombre(p)}`, "Poné el stock en 0", p.id));
      }
      mem.ocultos[p.id] = "suspendido";
      delete mem.esperando[p.id];
      continue;
    }

    if (mem.esperando[p.id]) {
      if (ahora < new Date(mem.esperando[p.id])) continue; // oculto a pedido, todavía esperando a Chiqui
      delete p.oculto; olvidar(p.id);
      aviso("privado", `↩️ <b>${nombre(p)} volvió a verse en la web: no recibí la orden de Chiqui</b>\n> <b>Para sacarlo, la orden se la tenés que dar a Chiqui</b>\n> Copiá y mandale: <code>Sacá el partido ${nombre(p)}</code>`);
      aviso("christian", paraChristian(`${nombre(p)} vuelve a verse`, "Restaurá el stock", p.id));
    }

    const nuevo = enLibreta;
    if (!nuevo || !nuevo.home || !nuevo.away) { // Se quedó sin fecha o sin equipos: no se deja a la vista el dato viejo.
      if (p.oculto !== true) {
        p.oculto = true;
        aviso("privado", `🚫 <b>Oculté ${nombre(p)}</b>\n> La libreta ya no tiene su fecha o sus equipos`);
        aviso("christian", paraChristian(`oculté ${nombre(p)}`, "Poné el stock en 0", p.id));
      }
      mem.ocultos[p.id] = "sin_datos";
      continue;
    } else {
      const distintos = CAMPOS.filter((k) => p[k] !== nuevo[k]);
      if (distintos.length) {
        // Un equipo o un estadio nuevo sin imagen no se pone hasta que la imagen esté.
        const cambiaImagen = distintos.some((k) => ["home", "away", "stadium", "club_estadio"].includes(k));
        const pedidos = [];
        const falta = cambiaImagen ? await queFalta(c, nuevo, norm, existe, pedidos) : [];
        const frenados = falta.length ? ["home", "away", "stadium", "club_estadio"] : [];
        const antes = describir(p), nombreAntes = nombre(p);
        const avisar = distintos.some((k) => SE_AVISAN.includes(k) && !frenados.includes(k));
        for (const k of CAMPOS) {
          if (frenados.includes(k)) continue;
          if (nuevo[k] === undefined) delete p[k]; else p[k] = nuevo[k];
        }
        if (avisar) aviso("grupo", `🔄 <b>Actualicé ${nombre(p)}</b>\n> Antes: <s>${nombreAntes === nombre(p) ? "" : nombreAntes + " · "}${antes}</s>\n> Ahora: <b>${describir(p)}</b>\n> ${codigo(p.id)}`);
        // A Christian, solo si cambia el día, la hora o la cancha.
        if (describir(p) !== antes) aviso("christian", `📢 <b>Christian, cambió ${nombre(p)}</b>\n> Antes: <s>${antes}</s>\n> Ahora: <b>${describir(p)}</b>\n> ${codigo(p.id)}`);
        if (falta.length && mem.faltantes[p.id] !== falta.join("; ")) aviso("privado", `🔎 <b>No pude actualizar todo ${nombre(p)}</b>\n> Falta ${esc(falta.join("; "))}`, pedidos);
        if (falta.length) mem.faltantes[p.id] = falta.join("; "); else delete mem.faltantes[p.id];
      }
    }

    if (p.oculto === true && mem.ocultos[p.id]) { // volvió a la libreta o se reprogramó
      delete p.oculto; delete mem.ocultos[p.id];
      aviso("grupo", `✅ <b>Vuelve a verse ${nombre(p)}</b>\n> <b>${describir(p)}</b>\n> ${codigo(p.id)}`);
      aviso("christian", paraChristian(`${nombre(p)} vuelve a verse`, "Restaurá el stock", p.id));
    }
  }

  // Partidos con OK que todavía no están en la web.
  const enWeb = new Set(quedan.map((p) => p.id));
  for (const c of deChiqui.values()) {
    if (enWeb.has(c.id) || c.estado === "suspendido") continue;
    const p = comoEnLaWeb(c, norm);
    let falta;
    const pedidos = [];
    if (!p) falta = [`una fecha o un fin de semana (la web no muestra partidos sin ninguna fecha)`];
    else if (termino(p)) continue;
    else falta = await queFalta(c, p, norm, existe, pedidos);
    if (falta.length) {
      const t = falta.join("; ");
      if (mem.faltantes[c.id] !== t) aviso("privado", `🔎 <b>No publiqué ${esc(c.local || "?")} - ${esc(c.visitante || "?")}</b>\n> Falta ${esc(t)}`, pedidos);
      mem.faltantes[c.id] = t;
      continue;
    }
    delete mem.faltantes[c.id];
    p.avail = [0, 1, 2].map(() => ({ seats: 0, popular: 0 })); // sin datos de Christian: todo en «Solicitar»
    p.host_sector = null;
    quedan.push(p);
    aviso("grupo", `✅ <b>Publiqué ${nombre(p)}</b> <sub>(En «Solicitar»)</sub>\n> <b>${cuando(p)}</b>${p.stadium ? "\n> " + esc(p.stadium) : ""}\n> ${codigo(p.id)}`);
    aviso("christian", paraChristian(`publiqué ${nombre(p)}`, "Necesito precio y stock", p.id));
  }

  if (fuera.length) {
    aviso("privado", `❓ <b>Oculté ${fuera.map(nombre).join(", ")}: ya no está en la libreta</b>\n> ¿Fue a propósito?\n> Si no, pedile a Chiqui que lo vuelva a anotar`);
    aviso("christian", paraChristian(`oculté ${fuera.map(nombre).join(", ")}`, "Poné el stock en 0", ...fuera.map((p) => p.id)));
  }
  if (borrados.length) aviso("grupo", `☑️ <b>Saqué de la web los partidos ya jugados</b>\n${(borrados.length > 3 ? borrados.map((b) => ">" + b) : borrados).join("\n")}`);

  const cambio = JSON.stringify(quedan) !== JSON.stringify(web.partidos);
  return {
    web: cambio ? { ...web, actualizado: ahora.toISOString().slice(0, 16) + "Z", partidos: quedan } : web,
    estado: mem, avisos, cambio
  };
}

// ---------- uso por consola ----------
async function principal(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) {
    const v = argv[i + 1];
    a[argv[i].slice(2)] = v === undefined || v.startsWith("--") ? true : argv[++i];
  }
  if (typeof a.libreta !== "string" || typeof a.datos !== "string") throw new Error("Faltan --libreta y --datos");
  const leer = (r) => JSON.parse(readFileSync(r, "utf8"));
  const rPartidos = join(a.datos, "partidos.json");
  const rEstado = typeof a.estado === "string" ? a.estado : join(AQUI, "estado.json");
  const existe = typeof a["web-local"] === "string"
    ? async (ruta) => existsSync(join(a["web-local"], ruta))
    : async (ruta) => {
      const r = await fetch("https://passioncultureba.com" + ruta, { method: "HEAD", signal: AbortSignal.timeout(8000) });
      return r.ok && String(r.headers.get("content-type") || "").startsWith("image/");
    };
  const r = await repasar({
    libreta: leer(a.libreta), web: leer(rPartidos), estado: existsSync(rEstado) ? leer(rEstado) : {},
    norm: leer(join(AQUI, "normalizar.json")), existe,
    ocultar: typeof a.ocultar === "string" ? a.ocultar : null
  });
  if (a.aplicar) {
    if (r.cambio) writeFileSync(rPartidos, JSON.stringify(r.web, null, 2) + "\n");
    writeFileSync(rEstado, JSON.stringify(r.estado, null, 2) + "\n");
  }
  console.log(JSON.stringify({ aplicado: !!a.aplicar, cambio: r.cambio, quedan: r.web.partidos.length, avisos: r.avisos }, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal(process.argv.slice(2)).catch((e) => { console.log(JSON.stringify({ error: e.message })); process.exit(1); });
}
