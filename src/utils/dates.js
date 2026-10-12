const ZONA = "America/Lima";

function partesLima(fecha = new Date()) {
  const texto = fecha.toLocaleString("sv-SE", { timeZone: ZONA, hour12: false });
  const [dia, hora] = texto.split(" ");
  return { dia, hora: hora.slice(0, 5) };
}

function hoyLima() {
  return partesLima().dia;
}

function ahoraLimaISO() {
  const { dia, hora } = partesLima();
  return `${dia}T${hora}`;
}

function aFechaISO(valor) {
  if (!valor) return null;
  if (valor instanceof Date) {
    if (isNaN(valor)) return null;
    const y = valor.getFullYear();
    const m = String(valor.getMonth() + 1).padStart(2, "0");
    const d = String(valor.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const iso = String(valor).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

function esFechaISOValida(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return false;
  const [y, m, d] = iso.split("-").map(Number);
  const f = new Date(Date.UTC(y, m - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

function sumarDias(iso, dias) {
  const [y, m, d] = iso.split("-").map(Number);
  const f = new Date(Date.UTC(y, m - 1, d + dias));
  return f.toISOString().slice(0, 10);
}

function esFechaHoraPasada(fechaHora) {
  const normalizada = String(fechaHora || "").replace(" ", "T").slice(0, 16);
  return normalizada < ahoraLimaISO();
}

function formatFechaLarga(valor, { conAnio = false } = {}) {
  const iso = aFechaISO(valor);
  if (!iso) return "fecha por confirmar";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-PE", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(conAnio ? { year: "numeric" } : {}),
  });
}

function formatHora12(hora24) {
  if (!hora24) return "hora por confirmar";
  const [h, m] = String(hora24).split(":").map(Number);
  if (isNaN(h)) return String(hora24);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${String(m || 0).padStart(2, "0")} ${ampm}`;
}

module.exports = {
  ZONA,
  hoyLima,
  ahoraLimaISO,
  aFechaISO,
  esFechaISOValida,
  sumarDias,
  esFechaHoraPasada,
  formatFechaLarga,
  formatHora12,
};
