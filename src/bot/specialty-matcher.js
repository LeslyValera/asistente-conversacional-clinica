const { distanciaLevenshtein } = require("./text-analysis");

const RELLENO = new Set([
  "quiero", "quisiera", "necesito", "busco", "deseo", "una", "un", "cita", "con", "de", "del", "para",
  "el", "la", "los", "las", "en", "al", "a", "mi", "me", "por", "favor", "medico", "medica", "doctor",
  "doctora", "dr", "dra", "especialista", "especialidad", "consulta", "sacar", "agendar", "ver", "atenderme",
  "tienen", "tiene", "hay", "atienden", "atiende", "cuentan", "cuenta", "ofrecen", "ofrece", "ustedes",
  "algun", "alguna", "alguno", "clinica", "aqui", "servicio",
]);
const CONECTORES = new Set(["y", "e", "de", "del", "la", "el", "en"]);
const SINONIMOS = {
  dentista: "odontologia",
  odontologo: "odontologia",
  oculista: "oftalmologia",
  obstetra: "obstetricia",
  psiquiatra: "psiquiatria",
  pediatra: "pediatria",
  geriatra: "geriatria",
};
const MAXIMO_SUGERENCIAS = 6;
const TERMINACION_DE_ESPECIALIDAD = /(ia|ica|ura|cion)$/;

const quitarTildes = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");
const normalizar = (t) =>
  quitarTildes(String(t || "").toLowerCase())
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function aFormaDeEspecialidad(palabra) {
  if (SINONIMOS[palabra]) return SINONIMOS[palabra];
  return palabra
    .replace(/olog[oa]s?$/, "ologia")
    .replace(/iatras?$/, "iatria")
    .replace(/cirujan[oa]s?$/, "cirugia");
}

function palabrasClave(texto) {
  return normalizar(texto)
    .split(" ")
    .filter((p) => p && !RELLENO.has(p))
    .map(aFormaDeEspecialidad);
}

function palabrasDeEspecialidad(nombre) {
  return normalizar(nombre)
    .split(" ")
    .filter((p) => p && !CONECTORES.has(p));
}

function coincidePalabra(consulta, palabra) {
  return palabra === consulta || (consulta.length >= 4 && palabra.startsWith(consulta));
}

function seParece(consulta, palabra) {
  if (consulta.length < 5 || consulta[0] !== palabra[0]) return false;
  if (Math.abs(consulta.length - palabra.length) > 2) return false;
  return distanciaLevenshtein(consulta, palabra) <= (consulta.length <= 6 ? 1 : 2);
}

function nombreLegible(texto) {
  const original = String(texto || "")
    .toLowerCase()
    .replace(/[^a-záéíóúüñ ]/g, " ")
    .split(/\s+/)
    .filter((p) => p && !RELLENO.has(quitarTildes(p)));
  const convertidas = original.map((p) => {
    const sinTilde = quitarTildes(p);
    if (SINONIMOS[sinTilde]) return SINONIMOS[sinTilde].replace(/ia$/, "ía");
    return p
      .replace(/[oó]log[oa]s?$/, "ología")
      .replace(/iatras?$/, "iatría")
      .replace(/cirujan[oa]s?$/, "cirugía")
      .replace(/logia$/, "logía")
      .replace(/iatria$/, "iatría")
      .replace(/grafia$/, "grafía")
      .replace(/patia$/, "patía")
      .replace(/cirugia$/, "cirugía")
      .replace(/cion$/, "ción");
  });
  const nombre = convertidas.join(" ").trim();
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

function pareceNombreDeEspecialidad(palabras) {
  if (palabras.length === 0 || palabras.length > 4) return false;
  if (!palabras.every((p) => /^[a-zñ]+$/.test(p))) return false;
  const ultima = palabras[palabras.length - 1];
  return ultima.length >= 5 && TERMINACION_DE_ESPECIALIDAD.test(ultima);
}

function buscarEspecialidad(texto, especialidades) {
  const consulta = palabrasClave(texto);
  if (consulta.length === 0) return { tipo: "no_reconocida" };

  const exacta = especialidades.find((e) => palabrasDeEspecialidad(e).join(" ") === consulta.join(" "));
  if (exacta) return { tipo: "encontrada", especialidad: exacta };

  let candidatas = especialidades.filter((e) => {
    const palabras = palabrasDeEspecialidad(e);
    return consulta.every((c) => palabras.some((p) => coincidePalabra(c, p)));
  });

  if (candidatas.length === 0) {
    const principal = [...consulta].sort((a, b) => b.length - a.length)[0];
    candidatas = especialidades.filter((e) => palabrasDeEspecialidad(e).some((p) => seParece(principal, p)));
  }

  if (candidatas.length === 1) return { tipo: "encontrada", especialidad: candidatas[0] };
  if (candidatas.length > 1 && candidatas.length <= MAXIMO_SUGERENCIAS) return { tipo: "sugerencias", opciones: candidatas };
  if (candidatas.length === 0 && pareceNombreDeEspecialidad(consulta)) {
    return { tipo: "no_ofrecida", nombreSolicitado: nombreLegible(texto) };
  }
  return { tipo: "no_reconocida" };
}

module.exports = { buscarEspecialidad, nombreLegible };
