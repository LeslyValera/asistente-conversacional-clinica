const transaccion = require("../repositories/transaction");
const politicasRepository = require("../repositories/privacy-policies.repository");
const consentimientosRepository = require("../repositories/consents.repository");
const auditoriaService = require("../services/audit.service");
const consentimientoService = require("../services/consent.service");
const whatsappService = require("../services/whatsapp.service");

const LIMITE_CONTENIDO = 50000;

function limiteResumen() {
  return (
    consentimientoService.LIMITE_CUERPO_WHATSAPP -
    consentimientoService.construirCuerpoWhatsapp("").length
  );
}

function normalizarSaltos(texto) {
  return String(texto ?? "").replace(/\r\n/g, "\n");
}

function validarBorrador({ resumen_chat, contenido }) {
  if (resumen_chat.length > limiteResumen()) {
    return `El mensaje del chat no puede superar ${limiteResumen()} caracteres (límite de WhatsApp para mensajes con botones).`;
  }
  if (contenido.length > LIMITE_CONTENIDO) {
    return `La política completa no puede superar ${LIMITE_CONTENIDO} caracteres.`;
  }
  return null;
}

const privacidadController = {
  async obtenerGestion(req, res) {
    try {
      const [borrador, versiones, aceptacionesActivas] = await Promise.all([
        politicasRepository.obtenerBorrador(),
        politicasRepository.listarVersionesConDecisiones(),
        consentimientosRepository.contarAceptacionesActivas(),
      ]);

      return res.status(200).json({
        borrador,
        versiones,
        vigente: versiones[0]?.version ?? null,
        aceptaciones_activas: aceptacionesActivas,
        url_publica: consentimientoService.urlPublica(),
        limite_resumen: limiteResumen(),
        limite_contenido: LIMITE_CONTENIDO,
        marca_ejemplo: consentimientoService.MARCA_EJEMPLO,
      });
    } catch (err) {
      console.error("[privacidad.obtenerGestion]", err.message);
      return res
        .status(500)
        .json({ error: "Error al consultar el aviso de privacidad." });
    }
  },

  async guardarBorrador(req, res) {
    const datos = {
      resumen_chat: normalizarSaltos(req.body?.resumen_chat),
      contenido: normalizarSaltos(req.body?.contenido),
    };
    const error = validarBorrador(datos);
    if (error) return res.status(400).json({ error });

    try {
      const existente = await politicasRepository.obtenerBorrador();
      const borrador = existente
        ? await politicasRepository.actualizarBorrador(existente.id, datos)
        : await politicasRepository.crearBorrador(datos);
      return res.status(200).json({ success: true, borrador });
    } catch (err) {
      console.error("[privacidad.guardarBorrador]", err.message);
      return res.status(500).json({ error: "Error al guardar el borrador." });
    }
  },

  async publicar(req, res) {
    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();
      await politicasRepository.bloquearParaPublicar(tx.db);

      const borrador = await politicasRepository.obtenerBorrador(tx.db);
      const resumen = borrador?.resumen_chat?.trim() || "";
      const contenido = borrador?.contenido?.trim() || "";

      if (!resumen || !contenido) {
        await tx.revertir();
        return res.status(400).json({
          error:
            "No se puede publicar: el mensaje del chat y la política completa son obligatorios.",
        });
      }
      const error = validarBorrador({ resumen_chat: resumen, contenido });
      if (error) {
        await tx.revertir();
        return res.status(400).json({ error });
      }
      if (
        resumen.includes(consentimientoService.MARCA_EJEMPLO) ||
        contenido.includes(consentimientoService.MARCA_EJEMPLO)
      ) {
        await tx.revertir();
        return res.status(400).json({
          error: `Quita la marca "${consentimientoService.MARCA_EJEMPLO}" y completa el texto antes de publicar.`,
        });
      }

      const anterior = await politicasRepository.obtenerUltimaPublicada(tx.db);
      if (
        anterior &&
        anterior.resumen_chat === resumen &&
        anterior.contenido === contenido
      ) {
        await tx.revertir();
        return res.status(409).json({
          error:
            "El texto es igual a la versión vigente. Publicar sin cambios obligaría a los pacientes a aceptar de nuevo sin motivo.",
        });
      }

      const version = (anterior?.version || 0) + 1;
      const cuerpo = consentimientoService.construirCuerpoWhatsapp(resumen);

      let contentSid;
      try {
        contentSid = await whatsappService.crearContenidoConsentimiento(
          version,
          cuerpo,
        );
      } catch (errTwilio) {
        await tx.revertir();
        console.error("[privacidad.publicar] Twilio:", errTwilio.message);
        return res.status(502).json({
          error: `No se pudo crear el mensaje con botones en Twilio (${errTwilio.message}). No se publicó nada.`,
        });
      }

      const publicada = await politicasRepository.publicar(
        {
          version,
          resumen,
          contenido,
          cuerpo,
          contentSid,
          publicadoPor: req.usuario?.id || null,
          publicadoPorNombre: req.usuario?.nombre || null,
        },
        tx.db,
      );

      await auditoriaService.registrar(tx.db, {
        tipo: "POLITICA_PUBLICADA",
        usuario: req.usuario,
        mensaje:
          `Aviso de privacidad AVISO-v${version} publicado por ${req.usuario?.nombre || "sistema"}.` +
          (anterior
            ? ` Reemplaza a AVISO-v${anterior.version}.`
            : " Primera versión.") +
          (contentSid
            ? ` Twilio Content SID: ${contentSid}.`
            : " Sin plantilla de Twilio (se enviará como texto)."),
        estadoAnterior: anterior ? `AVISO-v${anterior.version}` : null,
        estadoNuevo: `AVISO-v${version}`,
        estadoHttp: 201,
      });

      await tx.confirmar();
      return res
        .status(201)
        .json({
          success: true,
          version: publicada.version,
          content_sid: contentSid,
        });
    } catch (err) {
      await tx.revertir();
      console.error("[privacidad.publicar]", err.message);
      return res
        .status(500)
        .json({ error: "Error interno al publicar la versión." });
    } finally {
      tx.liberar();
    }
  },

  async obtenerVersion(req, res) {
    const version = parseInt(req.params.version, 10);
    if (!Number.isInteger(version) || version <= 0) {
      return res.status(400).json({ error: "Versión inválida." });
    }
    try {
      const publicada = await politicasRepository.obtenerVersionPublicada(version);
      if (!publicada) return res.status(404).json({ error: "Versión no encontrada." });
      return res.status(200).json(publicada);
    } catch (err) {
      console.error("[privacidad.obtenerVersion]", err.message);
      return res.status(500).json({ error: "Error al consultar la versión." });
    }
  },
};

module.exports = privacidadController;
