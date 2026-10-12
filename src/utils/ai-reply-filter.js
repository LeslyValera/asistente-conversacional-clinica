const TELEFONO_CLINICA = "(044) 284331";
const LARGO_MAXIMO = 1200;

const RESPUESTA_SEGURA =
  `Para esa consulta te recomiendo comunicarte con la central telefónica de la clínica al ${TELEFONO_CLINICA}.`;

const TLD = "com|pe|net|org|info|biz|app|io|ly|me|co|xyz|site|online|link|click|top|shop|store|live|page|dev|tk|ml|ga|cf|gq";
const PATRON_URL = new RegExp(
  `(?:https?:\\/\\/|www\\.)[^\\s<>"')]+|\\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9-]+)*\\.(?:${TLD})\\b(?:\\/[^\\s<>"')]*)?`,
  "gi",
);
const PATRON_TELEFONO = /\+?\(?\d[\d\s().-]{7,}\d/g;
const PATRON_FECHA_U_HORA = /\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b/g;

const soloDigitos = (texto) => String(texto).replace(/\D/g, "");
const sinFinal = (url) => url.replace(/[.,;:!?]+$/, "");
const normalizarUrl = (url) => sinFinal(url).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");

function hostsPermitidos() {
  return [process.env.BACKEND_URL, process.env.PRIVACIDAD_URL_PUBLICA]
    .filter(Boolean)
    .map((u) => {
      try {
        return new URL(u).host.toLowerCase();
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function urlPermitida(url, contexto, hosts) {
  const limpia = normalizarUrl(url);
  if (hosts.some((h) => limpia === h || limpia.startsWith(`${h}/`))) return true;
  return contexto.toLowerCase().includes(limpia);
}

function telefonoPermitido(candidato, digitosContexto) {
  const digitos = soloDigitos(candidato);
  if (digitos.length < 9) return true;
  if (digitos.endsWith(soloDigitos(TELEFONO_CLINICA))) return true;
  return digitosContexto.includes(digitos);
}

function recortar(texto) {
  if (texto.length <= LARGO_MAXIMO) return texto;
  const corte = texto.slice(0, LARGO_MAXIMO);
  const fin = Math.max(corte.lastIndexOf(". "), corte.lastIndexOf("\n"));
  return `${(fin > LARGO_MAXIMO / 2 ? corte.slice(0, fin + 1) : corte).trim()}…`;
}

function filtrarRespuestaIA(respuesta, { contexto = "" } = {}) {
  const texto = String(respuesta ?? "").trim();
  if (!texto) return { texto: RESPUESTA_SEGURA, motivo: "vacia" };

  const hosts = hostsPermitidos();
  const urls = texto.match(PATRON_URL) || [];
  if (urls.some((u) => !urlPermitida(u, contexto, hosts))) {
    return { texto: RESPUESTA_SEGURA, motivo: "enlace_no_permitido" };
  }

  const digitosContexto = soloDigitos(contexto);
  const telefonos = texto.replace(PATRON_FECHA_U_HORA, " ").match(PATRON_TELEFONO) || [];
  if (telefonos.some((t) => !telefonoPermitido(t, digitosContexto))) {
    return { texto: RESPUESTA_SEGURA, motivo: "telefono_no_permitido" };
  }

  return { texto: recortar(texto), motivo: null };
}

module.exports = { filtrarRespuestaIA, RESPUESTA_SEGURA, LARGO_MAXIMO };
