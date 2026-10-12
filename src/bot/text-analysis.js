const fechas = require("../utils/dates");
const { SERVICIOS_SOAT, ASEGURADORAS_SOAT, PALABRAS_INTENCION_PARTICULAR, PALABRAS_INTENCION_SOAT, PALABRAS_INTERROGATIVAS, PALABRAS_REINICIO } = require("./catalogs");

function distanciaLevenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0),
      );
  return dp[m][n];
}

function normalizarTexto(t) {
  return t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function encontrarServicioSOAT(texto) {
  const limpio = normalizarTexto(texto.trim());
  if (limpio.length < 3) return null;

  for (const servicio of SERVICIOS_SOAT) {
    const norm = normalizarTexto(servicio);
    if (norm.includes(limpio) || limpio.includes(norm.split(" ")[0]))
      return servicio;
  }

  let mejor = null;
  let mejorDist = Infinity;
  for (const servicio of SERVICIOS_SOAT) {
    const norm = normalizarTexto(servicio);
    const primera = norm.split(" ")[0];
    const truncada = primera.slice(0, limpio.length);
    const d = Math.min(
      distanciaLevenshtein(limpio, primera),
      distanciaLevenshtein(limpio, truncada),
    );
    if (d < mejorDist) {
      mejorDist = d;
      mejor = servicio;
    }
  }

  const umbral = Math.max(2, Math.floor(limpio.length * 0.35));
  return mejorDist <= umbral ? mejor : null;
}

const PEDIDO_EXPLICITO_PARTICULAR =
  /\b(quiero|quisiera|necesito|deseo|puedo|podria|me gustaria)\b(\s+\S+){0,3}?\s+(agendar|reservar|sacar|programar|atenderme|una cita|cita)\b/;
const PEDIDO_EXPLICITO_SOAT =
  /\b(reprogramar|reagendar)\b|\b(quiero|quisiera|necesito|deseo|puedo|podria)\b(\s+\S+){0,3}?\s+cambiar\b/;
const PIDE_INFORMACION =
  /\b(horario|horarios|precio|precios|costo|costos|cuesta|tarifa|ubicacion|direccion|donde quedan|telefono|pago|pagos|yape|plin|requisitos|atienden)\b/;

function detectarIntencion(texto) {
  const limpio = texto.trim().toLowerCase();
  if (limpio === "1") return "Particular";
  if (limpio === "2") return "Seguro SOAT";
  const sinTildes = normalizarTexto(limpio);
  if (esPreguntaExplicita(texto) || PIDE_INFORMACION.test(sinTildes)) {
    if (PEDIDO_EXPLICITO_SOAT.test(sinTildes)) return "Seguro SOAT";
    if (PEDIDO_EXPLICITO_PARTICULAR.test(sinTildes)) return "Particular";
    return null;
  }
  if (PALABRAS_INTENCION_SOAT.some((p) => limpio.includes(p)))
    return "Seguro SOAT";
  if (PALABRAS_INTENCION_PARTICULAR.some((p) => limpio.includes(p)))
    return "Particular";
  return null;
}

function pareceUnaPregunta(texto) {
  const limpio = texto.trim().toLowerCase();
  if (limpio.length === 0) return false;
  if (/^\d+$/.test(limpio)) return false;
  if (limpio.length <= 3) return false;
  if (limpio.includes("?") || limpio.includes("¿")) return true;
  if (
    PALABRAS_INTERROGATIVAS.some(
      (p) => limpio.startsWith(p) || limpio.includes(` ${p} `),
    )
  )
    return true;
  const palabras = limpio.split(/\s+/);
  if (palabras.length > 4 && !/\d/.test(limpio)) return true;
  return false;
}

function esPreguntaExplicita(texto) {
  const limpio = texto.trim().toLowerCase();
  if (limpio.length <= 3 || /^\d+$/.test(limpio)) return false;
  if (limpio.includes("?") || limpio.includes("¿")) return true;
  return PALABRAS_INTERROGATIVAS.some(
    (p) => limpio.startsWith(p) || limpio.includes(` ${p} `),
  );
}

function quiereReiniciar(texto) {
  const limpio = texto.trim().toLowerCase();
  if (limpio === "no") return true;
  return PALABRAS_REINICIO.some((p) => limpio === p || limpio.includes(p));
}

function soloPrimerNombre(nombres) {
  return String(nombres || "").trim().split(/\s+/)[0] || "";
}

function encontrarAseguradoraSOAT(texto) {
  const num = parseInt(texto.trim(), 10);
  if (num >= 1 && num <= ASEGURADORAS_SOAT.length) {
    return ASEGURADORAS_SOAT[num - 1];
  }

  const limpio = texto
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

  return (
    ASEGURADORAS_SOAT.find((a) => {
      const norm = a.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      return norm.includes(limpio) || limpio.includes(norm.split(" ")[0]);
    }) || null
  );
}

function parsearFecha(texto) {
  const limpio = texto.trim();
  const match = limpio.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (!match) return null;

  const dia = parseInt(match[1], 10);
  const mes = parseInt(match[2], 10);
  const anio = parseInt(match[3], 10);

  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;

  const iso = `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  return fechas.esFechaISOValida(iso) ? iso : null;
}

module.exports = { distanciaLevenshtein, normalizarTexto, encontrarServicioSOAT, encontrarAseguradoraSOAT, detectarIntencion, pareceUnaPregunta, esPreguntaExplicita, quiereReiniciar, soloPrimerNombre, parsearFecha };
