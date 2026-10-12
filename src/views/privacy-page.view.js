const ESTILOS = `
  body { margin: 0; background: #f4f6f8; color: #333; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.6; }
  main { max-width: 720px; margin: 0 auto; padding: 32px 20px 56px; }
  article { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 28px 24px; }
  h1 { font-size: 1.4rem; margin: 0 0 4px; }
  .meta { color: #666; font-size: .85rem; margin: 0 0 20px; }
  .aviso { background: #fff6e5; color: #7a5200; border-radius: 6px; padding: 10px 12px; font-size: .9rem; margin: 0 0 20px; }
  h2 { font-size: 1rem; margin: 22px 0 6px; color: #026f7d; }
  p { margin: 0 0 12px; white-space: pre-line; }
  footer { color: #777; font-size: .8rem; margin-top: 18px; text-align: center; }
`;

function escapar(texto) {
  return String(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderizarContenido(contenido) {
  return String(contenido)
    .split(/\n\s*\n/)
    .map((bloque) => bloque.trim())
    .filter(Boolean)
    .map((bloque) => {
      const lineas = bloque.split("\n");
      const primera = lineas[0].trim();
      if (primera.endsWith(":") && primera.length <= 120) {
        const titulo = `<h2>${escapar(primera.slice(0, -1))}</h2>`;
        const resto = lineas.slice(1).join("\n").trim();
        return resto ? `${titulo}<p>${escapar(resto)}</p>` : titulo;
      }
      return `<p>${escapar(bloque)}</p>`;
    })
    .join("\n");
}

function formatFecha(fechaISO) {
  return new Date(`${fechaISO}T12:00:00`).toLocaleDateString("es-PE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function pagina(titulo, cuerpo) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapar(titulo)}</title>
<style>${ESTILOS}</style>
</head>
<body><main>${cuerpo}</main></body>
</html>`;
}

module.exports = { escapar, renderizarContenido, formatFecha, pagina };
