const incidenciasRepository = require("../repositories/incidents.repository");

const TELEFONO_CLINICA = "(044) 284331";

const SQLSTATE = /^[0-9A-Z]{5}$/;

function clasificar(err) {
  if (!err) return "DESCONOCIDO";

  if (err.tipoIncidencia) return err.tipoIncidencia;

  if (err.moreInfo || (typeof err.code === "number" && err.status)) return "TWILIO";

  if (err.severity || (typeof err.code === "string" && SQLSTATE.test(err.code))) return "BD";

  if (/especialidad/i.test(err.message || "")) return "ESPECIALIDAD";

  return "DESCONOCIDO";
}

const MENSAJES = {
  BD: `Tuvimos un problema con nuestro sistema y no pude guardar tu información. ` +
      `Vuelve a escribirme en unos minutos, o llámanos al ${TELEFONO_CLINICA} si es urgente.`,

  RENIEC: `No pudimos verificar tu DNI con el registro nacional en este momento. ` +
      `Revisa que el número esté correcto e inténtalo de nuevo; si el problema sigue, ` +
      `llámanos al ${TELEFONO_CLINICA}.`,

  TWILIO: `Estamos teniendo problemas para enviarte mensajes. ` +
      `Si no recibes respuesta, llámanos al ${TELEFONO_CLINICA}.`,

  ESPECIALIDAD: `Esa especialidad dejó de estar disponible mientras conversábamos. ` +
      `Escríbeme de nuevo para elegir otra, o llámanos al ${TELEFONO_CLINICA}.`,

  MERCADO_PAGO: `No pudimos generar tu enlace de pago en este momento. ` +
      `Escribe *regenerar* en unos minutos o llámanos al ${TELEFONO_CLINICA}.`,

  IA: `En este momento no puedo responder esa consulta. ` +
      `Llámanos al ${TELEFONO_CLINICA} y te ayudamos.`,

  DESCONOCIDO: `Ocurrió un error inesperado. Por favor llámanos al ${TELEFONO_CLINICA} ` +
      `y lo resolvemos contigo.`,
};

function enmascararNumeros(texto) {
  return String(texto).replace(/\+?\d[\d\s-]{6,}\d/g, (m) => `***${m.replace(/\D/g, "").slice(-4)}`);
}

const incidenciasService = {
  TELEFONO_CLINICA,
  clasificar,
  enmascararNumeros,

  mensajeParaPaciente(tipo) {
    return MENSAJES[tipo] || MENSAJES.DESCONOCIDO;
  },

  async registrar({ tipo, pasoSesion, telefono, idSesion, dni, mensaje, codigo }) {
    try {
      await incidenciasRepository.registrar({
        tipo,
        pasoSesion: pasoSesion || null,
        telefono: telefono || null,
        idSesion: idSesion || null,
        dni: dni || null,
        mensaje: mensaje ? enmascararNumeros(mensaje).slice(0, 2000) : null,
        codigo: codigo ? String(codigo).slice(0, 40) : null,
      });
    } catch (err) {
      console.error("[Incidencias] No se pudo registrar la incidencia:", err.message);
    }
  },

  async desdeError(err, contexto = {}) {
    const tipo = clasificar(err);
    console.error(`[Incidencia ${tipo}] ${err?.message || "sin mensaje"}`);
    await incidenciasService.registrar({
      tipo,
      mensaje: err?.message,
      codigo: err?.code,
      ...contexto,
    });
    return { tipo, mensaje: incidenciasService.mensajeParaPaciente(tipo) };
  },

  async existeConCodigo(tipo, codigo) {
    return incidenciasRepository.existeConCodigo(tipo, codigo);
  },

  async sinContacto({ contexto, dni, idCita }) {
    await incidenciasService.registrar({
      tipo: "SIN_CONTACTO",
      pasoSesion: contexto,
      dni,
      mensaje: `No se pudo avisar al paciente${idCita ? ` de la cita #${idCita}` : ""}: no tiene teléfono registrado.`,
    });
  },
};

module.exports = incidenciasService;
