const politicasRepository = require("../repositories/privacy-policies.repository");
const { escapar, renderizarContenido, formatFecha, pagina } = require("../views/privacy-page.view");

function encabezadosSeguros(res) {
  res.set({
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Cache-Control": "public, max-age=300",
  });
}

async function responderVersion(res, version) {
  encabezadosSeguros(res);
  try {
    const numeroVigente = await politicasRepository.numeroVigente();
    const numero = version ?? numeroVigente;
    const p = numero ? await politicasRepository.obtenerTextoPublicado(numero) : null;

    if (!p) {
      return res
        .status(404)
        .type("html")
        .send(pagina("Política de privacidad", "<article><h1>Política de privacidad</h1><p>No hay una versión publicada con ese número.</p></article>"));
    }

    const esVigente = p.version === numeroVigente;
    const meta = esVigente
      ? `Versión ${p.version} · vigente desde el ${formatFecha(p.fecha_publicacion)}`
      : `Versión ${p.version} · publicada el ${formatFecha(p.fecha_publicacion)}`;
    const aviso = esVigente
      ? ""
      : `<p class="aviso">Esta versión ya no está vigente. Se conserva como referencia de lo que aceptaron los pacientes en su momento.</p>`;

    return res
      .status(200)
      .type("html")
      .send(
        pagina(
          "Política de privacidad",
          `<article><h1>Política de privacidad</h1><p class="meta">${escapar(meta)}</p>${aviso}${renderizarContenido(p.contenido)}</article>`,
        ),
      );
  } catch (err) {
    console.error("[privacidad.publica]", err.message);
    return res.status(500).type("html").send(pagina("Política de privacidad", "<article><p>No se pudo cargar la política en este momento.</p></article>"));
  }
}

const privacyPageController = {
  mostrarVigente(req, res) {
    return responderVersion(res, null);
  },

  mostrarVersion(req, res) {
    const version = parseInt(req.params.version, 10);
    if (!Number.isInteger(version) || version <= 0 || String(version) !== req.params.version) {
      encabezadosSeguros(res);
      return res.status(404).type("html").send(pagina("Política de privacidad", "<article><p>Versión no encontrada.</p></article>"));
    }
    return responderVersion(res, version);
  },
};

module.exports = privacyPageController;
